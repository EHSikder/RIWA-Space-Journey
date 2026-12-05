/**
 * The flight scene: the real Earth, Moon, Sun and stars around the ship (floating origin on the ship, or
 * on the Earth in the map view), the ship as designed and built, pointed by its attitude mode, and three
 * cameras — the commander's couch with the glass cockpit, a chase view outside, and the map with the
 * predicted path. The driver advances the flight with warped time each frame.
 */
import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { gmst } from '../sim/core/time';
import { Earth } from '../render/Earth';
import { AutoExposure } from '../render/exposure';
import { frame, KM } from '../render/frame';
import { Moon } from '../render/Moon';
import { Stars, Sun } from '../render/Sky';
import { shipLayout } from '../render/ship/layout';
import { ShipModel } from '../render/ship/ShipModel';
import { drawDu, DU_H, DU_W, hitDu } from './displays';
import { duAction } from './actions';
import { flight, useFlight } from './flightState';
import type { FlightSim } from './flightSim';
import { predictPath } from './predict';

const basis = new THREE.Matrix4();
const ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3();
let uiClock = 0;

/** Where the ship's nose (+y, the capsule apex) points in each attitude mode, and its roll reference. */
export function attitudeQuaternion(sim: FlightSim, out: THREE.Quaternion): THREE.Quaternion {
  const s = sim.s, t = sim.t;
  const m = sim.ephem.position(t), mv = sim.ephem.velocity(t), sun = sim.ephem.sun(t);
  const nearMoon = Math.hypot(s[0] - m.x, s[1] - m.y, s[2] - m.z) < 6.6e7;
  const r = nearMoon ? new THREE.Vector3(s[0] - m.x, s[1] - m.y, s[2] - m.z) : new THREE.Vector3(s[0], s[1], s[2]);
  const v = nearMoon ? new THREE.Vector3(s[3] - mv.x, s[4] - mv.y, s[5] - mv.z) : new THREE.Vector3(s[3], s[4], s[5]);
  const toSun = new THREE.Vector3(sun.x - s[0], sun.y - s[1], sun.z - s[2]).normalize();
  const normal = r.clone().cross(v).normalize();
  let nose: THREE.Vector3;
  switch (sim.attitude) {
    case 'prograde': nose = v.clone().normalize(); break;
    case 'retrograde': nose = v.clone().normalize().negate(); break;
    case 'earth': nose = new THREE.Vector3(-s[0], -s[1], -s[2]).normalize(); break;
    case 'moon': nose = new THREE.Vector3(m.x - s[0], m.y - s[1], m.z - s[2]).normalize(); break;
    case 'burn': nose = sim.burnDir ? new THREE.Vector3(sim.burnDir.x, sim.burnDir.y, sim.burnDir.z) : v.clone().normalize(); break;
    default:
      // sun-tracking cruise: nose across the Sun line, arrays (z) facing it
      nose = toSun.clone().cross(normal).normalize();
      if (nose.lengthSq() < 0.5) nose = new THREE.Vector3(0, 0, 1);
  }
  let zRef = sim.attitude === 'sun' ? toSun : normal;
  if (Math.abs(zRef.dot(nose)) > 0.95) zRef = new THREE.Vector3(1, 0, 0);
  ay.copy(nose);
  ax.copy(ay).cross(zRef).normalize();
  az.copy(ax).cross(ay).normalize();
  return out.setFromRotationMatrix(basis.makeBasis(ax, ay, az));
}

/** Advance the flight and publish the frame. Mounted first. */
function FlightDriver() {
  const camera = useFlight((s) => s.camera);
  useFrame((_, delta) => {
    const sim = flight.sim;
    if (!sim) return;
    const ui = useFlight.getState();
    const dt = Math.min(delta, 0.1);
    if (!ui.paused) sim.advance(dt * ui.warp);
    const p = sim.position;
    const m = sim.ephem.position(sim.t);
    const origin = camera === 'map' ? { x: 0, y: 0, z: 0 } : p;
    frame.origin = origin;
    frame.earth.set(-origin.x * KM, -origin.y * KM, -origin.z * KM);
    frame.moon.set((m.x - origin.x) * KM, (m.y - origin.y) * KM, (m.z - origin.z) * KM);
    frame.probe.set((p.x - origin.x) * KM, (p.y - origin.y) * KM, (p.z - origin.z) * KM);
    const sun = sim.ephem.sun(sim.t);
    const sl = Math.hypot(sun.x, sun.y, sun.z);
    frame.sunDir.set(sun.x / sl, sun.y / sl, sun.z / sl);
    frame.earthRotation = gmst(sim.t);
    const axes = sim.ephem.bodyAxes(sim.t);
    ax.set(axes.x.x, axes.x.y, axes.x.z);
    ay.set(axes.y.x, axes.y.y, axes.y.z);
    az.set(axes.z.x, axes.z.y, axes.z.z);
    frame.moonQuaternion.setFromRotationMatrix(basis.makeBasis(ax, ay, az));
    // the predicted path every couple of real seconds
    const now = performance.now();
    if (now - flight.predAt > 2000) {
      flight.predAt = now;
      flight.pred = predictPath(sim.s, sim.t, sim.model, 8);
    }
    uiClock += dt;
    if (uiClock > 0.25) {
      uiClock = 0;
      ui.bump();
    }
  }, -10);
  return null;
}

/** The ship at the floating origin, as built, turned to its attitude. Hidden from the couch. */
function Ship() {
  const sim = flight.sim!;
  const layout = useMemo(() => shipLayout(sim.design), [sim.design]);
  const g = useRef<THREE.Group>(null);
  const camera = useFlight((s) => s.camera);
  useFrame(() => {
    if (!g.current || !flight.sim) return;
    g.current.position.copy(frame.probe);
    attitudeQuaternion(flight.sim, g.current.quaternion);
  });
  const relayAboard = sim.relay.status === 'stowed';
  return (
    <group ref={g} visible={camera === 'chase'}>
      <group scale={KM} position={[0, 0, 0]}>
        <group position={[0, -layout.totalHeight / 2, 0]}>
          <ShipModel l={layout} show={{ sm: true, engine: true, aux: true, radiators: true, arrays: true, battery: true, hga: true, transmitter: true, relay: relayAboard, cma: true, cm: true, avionics: true, optnav: true, eclss: true, shelter: true, provisions: true, las: false }} />
        </group>
      </group>
    </group>
  );
}

function windowAlpha(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#000';
  for (let i = 0; i < 4; i++) {
    const u = ((i + 0.5) / 4) * 512;
    g.beginPath();
    g.roundRect(u - 46, 96, 92, 84, 16);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

/** Where the three display units hang, in cabin metres (y toward the apex, crew lying on their backs). */
// left to right as the commander sees them (the view's right is cabin −x)
const DU_POS: [number, number, number][] = [[0.44, 1.66, -0.22], [0, 1.72, -0.3], [-0.44, 1.66, -0.22]];
const EYE = new THREE.Vector3(0, 1.05, 0.25);

/** The cabin seen from the commander's couch: walls with four windows and the three display units. */
function Cockpit() {
  const sim = flight.sim!;
  const layout = useMemo(() => shipLayout(sim.design), [sim.design]);
  const R = layout.capsule.baseRadius;
  const root = useRef<THREE.Group>(null);
  const alpha = useMemo(windowAlpha, []);
  const camera = useThree((s) => s.camera);
  const mode = useFlight((s) => s.camera);
  const look = useRef({ yaw: 0, pitch: 0, drag: false, x: 0, y: 0 });
  const { canvases, textures } = useMemo(() => {
    const canvases = [0, 1, 2].map(() => {
      const c = document.createElement('canvas');
      c.width = DU_W;
      c.height = DU_H;
      return c;
    });
    const textures = canvases.map((c) => {
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    });
    return { canvases, textures };
  }, []);
  const ctxs = useMemo(() => canvases.map((c) => c.getContext('2d')!), [canvases]);
  const lastDraw = useRef(0);
  const q = useMemo(() => new THREE.Quaternion(), []);
  // the lying crew's view: cabin +y ahead, −z toward the top of the field of view (a right-handed basis)
  const base = useMemo(() => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, -1, 0))), []);
  const head = useMemo(() => new THREE.Quaternion(), []);
  const euler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);
  const duQuat = useMemo(() => DU_POS.map((p) => {
    const o = new THREE.Object3D();
    o.position.set(...p);
    // screen "up" for the reclined crew is cabin −z
    o.up.set(0, 0, -1);
    o.lookAt(EYE);
    return o.quaternion.clone();
  }), []);

  // mouse-look while dragging on empty space
  useEffect(() => {
    const el = document.querySelector('.flight-canvas canvas') as HTMLCanvasElement | null;
    if (!el) return;
    const down = (e: PointerEvent) => { look.current.drag = true; look.current.x = e.clientX; look.current.y = e.clientY; };
    const move = (e: PointerEvent) => {
      const L = look.current;
      if (!L.drag) return;
      L.yaw -= (e.clientX - L.x) * 0.004;
      L.pitch = Math.max(-1.3, Math.min(1.3, L.pitch - (e.clientY - L.y) * 0.004));
      L.x = e.clientX;
      L.y = e.clientY;
    };
    const up = () => { look.current.drag = false; };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, []);

  useFrame(() => {
    const s = flight.sim;
    if (!s || !root.current) return;
    attitudeQuaternion(s, q);
    root.current.position.copy(frame.probe);
    root.current.quaternion.copy(q);
    if (mode === 'cockpit') {
      // eye at the couch, looking up at the displays; the head turns with the drag
      const eye = EYE.clone().multiplyScalar(KM).applyQuaternion(q).add(frame.probe);
      camera.position.copy(eye);
      // tilted up the field of view toward the display panel, turned by the drag
      euler.set(look.current.pitch + 0.62, look.current.yaw, 0);
      head.setFromEuler(euler);
      camera.quaternion.copy(q).multiply(base).multiply(head);
      (camera as THREE.PerspectiveCamera).near = 1e-5;
      (camera as THREE.PerspectiveCamera).updateProjectionMatrix();
    }
    const now = performance.now();
    if (now - lastDraw.current > 250) {
      lastDraw.current = now;
      const pages = useFlight.getState().pages;
      ctxs.forEach((g, i) => drawDu(g, pages[i], i, s));
      textures.forEach((t) => (t.needsUpdate = true));
    }
  });

  const click = (i: number) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (!e.uv) return;
    const page = useFlight.getState().pages[i];
    const a = hitDu(page, i, flight.sim, e.uv.x, e.uv.y);
    if (a) duAction(i, a);
  };

  return (
    <group ref={root} visible={mode === 'cockpit'}>
      <group scale={KM}>
        <mesh position={[0, 1.6, 0]}>
          <cylinderGeometry args={[R * 0.34, R * 0.92, 2.9, 48, 1, true]} />
          <meshStandardMaterial color="#c9ccd0" roughness={0.85} side={THREE.BackSide} alphaMap={alpha} alphaTest={0.5} />
        </mesh>
        <mesh position={[0, 0.25, 0]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[R * 0.92, 40]} />
          <meshStandardMaterial color="#8d939a" roughness={0.9} />
        </mesh>
        {[[-0.55, 0.15], [0.55, 0.15], [-0.75, 0.95], [0.85, 0.95]].slice(0, sim.design.crewSize).map(([x, z], i) => (
          <mesh key={i} position={[x, 0.78, z]}>
            <boxGeometry args={[0.6, 0.2, 1.8]} />
            <meshStandardMaterial color="#3a4048" roughness={0.9} />
          </mesh>
        ))}
        {/* the display panel and its three units */}
        <mesh position={[0, 1.76, -0.36]} rotation-x={Math.PI / 2 - 0.62}>
          <boxGeometry args={[1.5, 0.42, 0.04]} />
          <meshStandardMaterial color="#20252b" roughness={0.7} />
        </mesh>
        {textures.map((t, i) => (
          <mesh key={i} position={DU_POS[i]} quaternion={duQuat[i]} onClick={click(i)}>
            <planeGeometry args={[0.46, 0.29]} />
            <meshBasicMaterial map={t} toneMapped={false} />
          </mesh>
        ))}
        {/* no physical falloff: the scene is in kilometres, so 1/d² would blaze at cabin distances */}
        <pointLight position={[0, 1.4, 0.3]} intensity={0.9} decay={0} distance={0} color="#dfe8ff" />
        <ambientLight intensity={0.15} />
      </group>
    </group>
  );
}

/** Development aid: drive the flight from the console. */
function DevHandle() {
  const state = useThree();
  if (import.meta.env.DEV) Object.assign(window as unknown as Record<string, unknown>, { __r3f: state, __flight: flight, __useFlight: useFlight });
  return null;
}

/** Sunlight on the ship from the real Sun direction (off inside: three.js light passes through walls). */
function SunLight() {
  const l = useRef<THREE.DirectionalLight>(null);
  const mode = useFlight((s) => s.camera);
  useFrame(() => {
    if (!l.current) return;
    l.current.position.copy(frame.probe).addScaledVector(frame.sunDir, 1);
    l.current.target.position.copy(frame.probe);
    l.current.target.updateMatrixWorld();
  });
  return <directionalLight ref={l} intensity={mode === 'cockpit' ? 0 : 2.2} />;
}

/** The predicted path drawn in the map (geocentric, the map's origin). */
function PathLine() {
  const line = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 2000), 3));
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#5fe08a', toneMapped: false }));
    l.frustumCulled = false;
    return l;
  }, []);
  const lastAt = useRef(-1);
  useFrame(() => {
    const p = flight.pred;
    if (!p || flight.predAt === lastAt.current) return;
    lastAt.current = flight.predAt;
    const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    const n = Math.min(2000, p.inertial.length / 3);
    for (let i = 0; i < n; i++) attr.setXYZ(i, p.inertial[i * 3] * KM, p.inertial[i * 3 + 1] * KM, p.inertial[i * 3 + 2] * KM);
    attr.needsUpdate = true;
    line.geometry.setDrawRange(0, n);
    (line.material as THREE.LineBasicMaterial).color.set(p.impact ? '#ff5a4f' : '#5fe08a');
  });
  return <primitive object={line} />;
}

/** A screen-sized marker in the map view: the ship, the Earth, the Moon. */
function Marker({ of, color, size }: { of: 'probe' | 'earth' | 'moon'; color: string; size: number }) {
  const m = useRef<THREE.Mesh>(null);
  useFrame(({ camera }) => {
    if (!m.current) return;
    m.current.position.copy(frame[of]);
    m.current.scale.setScalar(camera.position.distanceTo(frame[of]) * size);
  });
  return (
    <mesh ref={m}>
      <octahedronGeometry args={[1, of === 'probe' ? 0 : 2]} />
      <meshBasicMaterial color={color} toneMapped={false} />
    </mesh>
  );
}

function Views() {
  const mode = useFlight((s) => s.camera);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useEffect(() => {
    if (mode === 'chase') {
      camera.near = 1e-5;
      camera.position.set(0.03, -0.045, 0.02);
    } else if (mode === 'map') {
      // the Earth–Moon system from above the Moon's orbit, a little to one side
      camera.near = 1;
      const mid = frame.moon.clone().multiplyScalar(0.5);
      camera.position.copy(mid).add(new THREE.Vector3(0, 0, 700_000)).add(frame.moon.clone().cross(new THREE.Vector3(0, 0, 1)).normalize().multiplyScalar(-250_000));
    }
    camera.updateProjectionMatrix();
  }, [mode, camera]);
  if (mode === 'chase')
    return <OrbitControls makeDefault enablePan={false} target={[0, 0, 0]} minDistance={0.012} maxDistance={5} enableDamping dampingFactor={0.08} />;
  if (mode === 'map')
    return (
      <>
        <OrbitControls makeDefault enablePan target={frame.moon.clone().multiplyScalar(0.5)} minDistance={10_000} maxDistance={3_000_000} enableDamping dampingFactor={0.08} />
        <PathLine />
        <Marker of="probe" color="#ffb547" size={0.008} />
        <Marker of="earth" color="#5a9cff" size={0.011} />
        <Marker of="moon" color="#c3c7cc" size={0.009} />
      </>
    );
  return null;
}

export function FlightCanvas() {
  const active = useFlight((s) => s.active);
  if (!active || !flight.sim) return null;
  return (
    <div className="flight-canvas" style={{ position: 'absolute', inset: 0 }}>
      <Canvas
        flat
        dpr={[1, 2]}
        gl={{ logarithmicDepthBuffer: true, antialias: false, powerPreference: 'high-performance' }}
        camera={{ fov: 60, near: 1e-5, far: 1e10, position: [0.03, -0.04, 0.02], up: [0, 0, 1] }}
      >
        <FlightDriver />
        <DevHandle />
        <Views />
        <AutoExposure />
        <Suspense fallback={null}>
          <Stars />
          <Earth />
          <Moon />
          <Ship />
          <Cockpit />
        </Suspense>
        <Sun />
        <ambientLight intensity={0.05} />
        <SunLight />
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur intensity={0.8} luminanceThreshold={3.5} luminanceSmoothing={0.3} radius={0.75} />
          <ToneMapping mode={ToneMappingMode.AGX} />
        </EffectComposer>
      </Canvas>
    </div>
  );
}
