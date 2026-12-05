/**
 * Launch morning at the pad: the crew access arm and its white room on the service tower, the Astrovan
 * ride up to the pad, and the walk (third person) from the van to the tower elevator, along the arm and in
 * through the hatch, crewmates behind you and the closeout crew waiting in the white room.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { create } from 'zustand';
import { useGame } from '../../game/store';
import { fillDraft } from '../../game/draft';
import type { LaunchVehicleId } from '../../sim/design/catalog';
import type { AscentSim } from '../../sim/ascent/flight';
import { Character, newBody, type Body } from '../../world/Character';
import { keys } from '../keys';
import { useLaunch } from '../launchState';
import { inRect, padAccess, type PadAccess } from '../padAccess';
import { pathAt, rolloutPath } from '../rollout';
import { env } from './env';
import { say } from '../voice';

// ------------------------------------------------------------------ the crew access arm
/** Swung toward the vehicle until the count retracts it (or always away outside the career count). */
function armAngle(): number {
  const st = useLaunch.getState();
  const c = useGame.getState().count;
  const counting = st.setup?.countdown && (st.stage === 'ride' || st.stage === 'pad' || st.stage === 'cabin');
  return counting && c && !c.caaRetracted ? 0 : 1.6;
}

export function CrewAccessArm({ sim }: { sim: AscentSim }) {
  const a = useMemo(() => padAccess(sim.stack), [sim]);
  const hinge = useRef<THREE.Group>(null);
  const angle = useRef(armAngle());
  const mats = useMemo(() => ({
    frame: new THREE.MeshStandardMaterial({ color: '#a7adb3', metalness: 0.5, roughness: 0.5 }),
    floor: new THREE.MeshStandardMaterial({ color: '#6d737a', metalness: 0.4, roughness: 0.7 }),
    glass: new THREE.MeshStandardMaterial({ color: '#c9d6e2', transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide, depthWrite: false }),
    white: new THREE.MeshStandardMaterial({ color: '#eef1f4', roughness: 0.6, side: THREE.DoubleSide }),
    yellow: new THREE.MeshStandardMaterial({ color: '#e8b923', roughness: 0.5, metalness: 0.3 }),
  }), []);
  useFrame((_, dt) => {
    const target = armAngle();
    angle.current += Math.sign(target - angle.current) * Math.min(Math.abs(target - angle.current), dt * 0.12);
    if (hinge.current) hinge.current.rotation.y = -angle.current;
  });
  const L = a.whiteRoom.z0 - a.towerFront;
  const wrL = a.whiteRoom.z1 - a.whiteRoom.z0;
  return (
    <group>
      {/* the elevator from the pad deck to the arm level, beside the tower */}
      <group position={[a.foot.x, 0, a.foot.z]}>
        {[[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]].map(([x, z], i) => (
          <mesh key={i} material={mats.yellow} position={[x, (a.armY + 3) / 2, z]}><boxGeometry args={[0.18, a.armY + 3, 0.18]} /></mesh>
        ))}
        <mesh material={mats.floor} position={[0, a.armY - 0.1, 0]}><boxGeometry args={[3, 0.2, 3]} /></mesh>
      </group>
      {/* the landing and the walkway along the tower face */}
      {a.arm.slice(0, 2).map((r, i) => (
        <mesh key={i} material={mats.floor} position={[(r.x0 + r.x1) / 2, a.armY - 0.1, (r.z0 + r.z1) / 2]} receiveShadow>
          <boxGeometry args={[r.x1 - r.x0, 0.2, r.z1 - r.z0]} />
        </mesh>
      ))}
      {/* the arm swings on its hinge at the tower face */}
      <group position={[1.2, a.armY, a.towerFront]}>
        <group ref={hinge}>
          <group position={[-1.2, 0, 0]}>
            <mesh material={mats.floor} position={[0, -0.1, L / 2]} receiveShadow><boxGeometry args={[2.4, 0.2, L]} /></mesh>
            {[-1.25, 1.25].map((x) => (
              <mesh key={x} material={mats.glass} position={[x, 1.35, L / 2]}><boxGeometry args={[0.05, 2.7, L]} /></mesh>
            ))}
            <mesh material={mats.frame} position={[0, 2.75, L / 2]}><boxGeometry args={[2.6, 0.12, L]} /></mesh>
            {/* frames along the gangway: two posts and a header each */}
            {Array.from({ length: Math.max(2, Math.floor(L / 2.5)) + 1 }, (_, k) => {
              const z = (k / Math.max(2, Math.floor(L / 2.5))) * L;
              return (
                <group key={k} position={[0, 0, z]}>
                  {[-1.27, 1.27].map((x) => <mesh key={x} material={mats.frame} position={[x, 1.35, 0]}><boxGeometry args={[0.1, 2.7, 0.1]} /></mesh>)}
                  <mesh material={mats.frame} position={[0, 2.7, 0]}><boxGeometry args={[2.6, 0.1, 0.1]} /></mesh>
                </group>
              );
            })}
            {/* the white room around the hatch */}
            <group position={[0, 0, L]}>
              <mesh material={mats.floor} position={[0, -0.1, wrL / 2]}><boxGeometry args={[3.4, 0.2, wrL]} /></mesh>
              {[-1.7, 1.7].map((x) => (
                <mesh key={x} material={mats.white} position={[x, 1.45, wrL / 2]}><boxGeometry args={[0.08, 2.9, wrL]} /></mesh>
              ))}
              <mesh material={mats.white} position={[0, 2.9, wrL / 2]}><boxGeometry args={[3.4, 0.08, wrL]} /></mesh>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

// ------------------------------------------------------------------ the Astrovan
function vanRoute(lv: LaunchVehicleId, a: PadAccess): THREE.Vector3[] {
  const p = rolloutPath(lv);
  const pts: THREE.Vector3[] = [];
  for (let s = Math.max(0, p.length - 520); s <= p.length - 50; s += 20) {
    const q = pathAt(p, s);
    pts.push(new THREE.Vector3(q.x + Math.cos(q.heading) * 14, q.y + 0.02, q.z + Math.sin(q.heading) * 14));
  }
  pts.push(new THREE.Vector3(40, 0, 30), new THREE.Vector3(a.van.x + 2, 0, a.van.z + 10), new THREE.Vector3(a.van.x, 0, a.van.z));
  return pts;
}

/** Live ride state, shared with the HUD. */
export const ride = { s: 0, length: 1, done: false };

function Van({ group }: { group: React.RefObject<THREE.Group | null> }) {
  const mats = useMemo(() => ({
    // polished aluminium reads dark without reflections to show: keep it a bright satin finish
    body: new THREE.MeshStandardMaterial({ color: '#dfe3e7', metalness: 0.3, roughness: 0.35 }),
    glass: new THREE.MeshStandardMaterial({ color: '#141a22', metalness: 0.5, roughness: 0.15 }),
    tyre: new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.9 }),
    stripe: new THREE.MeshStandardMaterial({ color: '#1f4e9a', roughness: 0.5 }),
  }), []);
  return (
    <group ref={group}>
      <mesh material={mats.body} position={[0, 1.75, 0]} castShadow><boxGeometry args={[2.6, 2.5, 9.5]} /></mesh>
      <mesh material={mats.glass} position={[0, 2.3, 0]}><boxGeometry args={[2.62, 0.7, 8.6]} /></mesh>
      <mesh material={mats.glass} position={[0, 2.2, -4.76]}><boxGeometry args={[2.3, 0.9, 0.05]} /></mesh>
      <mesh material={mats.stripe} position={[0, 1.3, 0]}><boxGeometry args={[2.63, 0.18, 9.4]} /></mesh>
      {[-3.2, 0, 3.2].flatMap((z) => [-1.25, 1.25].map((x) => (
        <mesh key={`${x}${z}`} material={mats.tyre} position={[x, 0.45, z]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.45, 0.45, 0.3, 16]} /></mesh>
      )))}
    </group>
  );
}

export function Astrovan({ sim }: { sim: AscentSim }) {
  const a = useMemo(() => padAccess(sim.stack), [sim]);
  const route = useMemo(() => vanRoute(sim.stack.vehicle.id as LaunchVehicleId, a), [sim, a]);
  const curve = useMemo(() => new THREE.CatmullRomCurve3(route, false, 'centripetal', 0.2), [route]);
  const van = useRef<THREE.Group>(null);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useEffect(() => {
    ride.s = 0;
    ride.length = curve.getLength();
    ride.done = false;
  }, [curve]);
  const tmp = useMemo(() => ({ p: new THREE.Vector3(), t: new THREE.Vector3(), c: new THREE.Vector3() }), []);
  useFrame((_, dtRaw) => {
    const st = useLaunch.getState().stage;
    const g = van.current;
    if (!g) return;
    g.visible = st === 'ride' || st === 'pad' || st === 'cabin';
    if (!g.visible) return;
    const dt = Math.min(dtRaw, 0.05);
    if (st === 'ride' && !ride.done) {
      const left = ride.length - ride.s;
      ride.s = Math.min(ride.length, ride.s + Math.min(14, 2 + left * 0.25) * dt);
      if (left < 0.05) {
        ride.done = true;
        say('CREW', 'Astrovan is at the pad.');
        useLaunch.getState().setStage('pad');
      }
    }
    const u = st === 'ride' ? ride.s / ride.length : 1;
    curve.getPointAt(Math.min(1, u), tmp.p);
    curve.getTangentAt(Math.min(0.999, u), tmp.t);
    g.position.copy(tmp.p);
    g.rotation.set(0, Math.atan2(-tmp.t.x, -tmp.t.z), 0);
    if (st !== 'ride') return;
    // three shots: alongside, from the pad with the rocket behind, then the arrival
    if (u < 0.4) {
      const side = new THREE.Vector3(-tmp.t.z, 0, tmp.t.x).normalize();
      tmp.c.copy(tmp.p).addScaledVector(side, -12).addScaledVector(tmp.t, 6);
      tmp.c.y = tmp.p.y + 2.2;
      camera.position.copy(tmp.c);
      camera.lookAt(tmp.p.x, tmp.p.y + 1.6, tmp.p.z);
      camera.fov = 50;
    } else if (u < 0.82) {
      camera.position.set(-30, 8, 70);
      camera.lookAt(tmp.p.x, tmp.p.y + 1.5, tmp.p.z);
      camera.fov = 42;
    } else {
      camera.position.set(a.van.x - 14, 3, a.van.z + 18);
      camera.lookAt(tmp.p.x, tmp.p.y + 1.5, tmp.p.z);
      camera.fov = 55;
    }
    camera.up.set(0, 1, 0);
    camera.updateProjectionMatrix();
    env.cameraAlt = camera.position.y;
  });
  return <Van group={van} />;
}

// ------------------------------------------------------------------ the walk to the hatch
interface PadPrompt {
  text: string | null;
  set: (t: string | null) => void;
}
export const usePadPrompt = create<PadPrompt>((set) => ({ text: null, set: (text) => set({ text }) }));

const WALK = 1.7;
const RUN = 3.4;

export function PadWalk({ sim }: { sim: AscentSim }) {
  const a = useMemo(() => padAccess(sim.stack), [sim]);
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const crewSize = useGame((s) => fillDraft(s.draft).crewSize);
  // out of the van's door on its west side, facing the tower
  const me = useRef<Body>(newBody(a.van.x - 8, 0, a.van.z, Math.PI / 2));
  const mates = useRef<Body[]>(Array.from({ length: 3 }, (_, i) => newBody(a.van.x - 7, 0, a.van.z + 1.6 + i * 1.4, Math.PI / 2)));
  const closeout = useRef<Body[]>([
    newBody(-1.0, a.armY, a.whiteRoom.z0 + 1.6, 0),
    newBody(1.0, a.armY, a.whiteRoom.z0 + 1.0, 0),
  ]);
  const trail = useRef<THREE.Vector3[]>([]);
  // camera behind you and above the van's roof
  const look = useRef({ yaw: Math.PI / 2 + 0.35, pitch: 0.45, dist: 6, drag: false, x: 0, y: 0 });
  const n = Math.max(0, Math.min(3, crewSize - 1));

  useEffect(() => {
    const el = gl.domElement;
    const down = (e: PointerEvent) => Object.assign(look.current, { drag: true, x: e.clientX, y: e.clientY });
    const up = () => (look.current.drag = false);
    const move = (e: PointerEvent) => {
      const l = look.current;
      if (!l.drag || useLaunch.getState().stage !== 'pad') return;
      l.yaw -= (e.clientX - l.x) * 0.006;
      l.pitch = Math.max(-0.3, Math.min(1.2, l.pitch + (e.clientY - l.y) * 0.004));
      l.x = e.clientX;
      l.y = e.clientY;
    };
    const wheel = (e: WheelEvent) => (look.current.dist = Math.max(2, Math.min(14, look.current.dist + Math.sign(e.deltaY) * 0.5)));
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointermove', move);
    el.addEventListener('wheel', wheel, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointermove', move);
      el.removeEventListener('wheel', wheel);
    };
  }, [gl]);

  // development aid: the walkers from the console
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window as unknown as Record<string, unknown>, { __pad: { me: me.current, mates: mates.current, look: look.current, access: a } });
  });

  const allowed = (x: number, z: number, y: number) => (y < 1 ? inRect(a.ground, x, z) : a.arm.some((r) => inRect(r, x, z)));

  // E: the elevator, the hatch
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'KeyE' || useLaunch.getState().stage !== 'pad') return;
      const b = me.current;
      const atFoot = Math.hypot(b.x - a.foot.x, b.z - a.foot.z) < 2.2;
      if (atFoot) {
        const upNow = b.y < 1;
        const y = upNow ? a.armY : 0;
        b.y = y;
        trail.current = [];
        mates.current.forEach((m, i) => Object.assign(m, { x: a.foot.x + 0.6 * (i + 1), y, z: a.foot.z + 0.8 }));
        say('CLOSEOUT', upNow ? 'Elevator at the crew access arm level. Welcome up.' : 'Elevator at the pad deck.');
        return;
      }
      if (b.y > 1 && b.z > a.whiteRoom.z1 - 1.3) {
        useGame.getState().doGate('ingress');
        say('CLOSEOUT', 'Commander is in the hatch. Strapping in now.');
        useLaunch.getState().setStage('cabin');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [a]);

  useFrame((_, dtRaw) => {
    const st = useLaunch.getState().stage;
    const on = st === 'pad';
    me.current.visible = on;
    mates.current.forEach((m, i) => (m.visible = on && i < n));
    closeout.current.forEach((c) => (c.visible = on));
    if (!on) return;
    const dt = Math.min(dtRaw, 0.05);
    const b = me.current;
    const l = look.current;
    // movement relative to the camera
    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? RUN : WALK;
    let moving = false;
    if (f || r) {
      const fx = -Math.sin(l.yaw), fz = -Math.cos(l.yaw);
      const rx = -fz, rz = fx;
      let dx = (fx * f + rx * r) * speed * dt;
      let dz = (fz * f + rz * r) * speed * dt;
      const len = Math.hypot(dx, dz);
      if (len > speed * dt) { dx *= (speed * dt) / len; dz *= (speed * dt) / len; }
      for (const [tx, tz] of [[b.x + dx, b.z + dz], [b.x + dx, b.z], [b.x, b.z + dz]]) {
        if (allowed(tx, tz, b.y)) {
          if (tx !== b.x || tz !== b.z) moving = true;
          b.yaw = Math.atan2(-(tx - b.x), -(tz - b.z));
          b.x = tx;
          b.z = tz;
          break;
        }
      }
    }
    b.anim = moving ? (speed > WALK ? 'jog' : 'walk') : 'idle';
    // crewmates follow in single file
    const last = trail.current[trail.current.length - 1];
    if (!last || Math.hypot(last.x - b.x, last.z - b.z) > 0.3) trail.current.push(new THREE.Vector3(b.x, b.y, b.z));
    if (trail.current.length > 60) trail.current.shift();
    mates.current.forEach((m, i) => {
      const idx = trail.current.length - 1 - (i + 1) * 5;
      if (idx < 0) { m.anim = 'idle'; return; }
      const p = trail.current[idx];
      const d = Math.hypot(p.x - m.x, p.z - m.z);
      m.anim = d > 0.05 ? 'walk' : 'idle';
      if (d > 0.01) m.yaw = Math.atan2(-(p.x - m.x), -(p.z - m.z));
      const k = Math.min(1, (WALK * 1.4 * dt) / Math.max(d, 1e-3));
      m.x += (p.x - m.x) * k;
      m.z += (p.z - m.z) * k;
      m.y = p.y;
    });
    closeout.current.forEach((c) => (c.yaw = Math.atan2(-(b.x - c.x), -(b.z - c.z))));
    // prompts
    const atFoot = Math.hypot(b.x - a.foot.x, b.z - a.foot.z) < 2.2;
    const atHatch = b.y > 1 && b.z > a.whiteRoom.z1 - 1.3;
    const text = atFoot ? (b.y < 1 ? 'E: ride the elevator up to the crew access arm' : 'E: ride the elevator down') : atHatch ? 'E: climb in through the hatch' : null;
    if (usePadPrompt.getState().text !== text) usePadPrompt.getState().set(text);
    // third-person camera
    const head = new THREE.Vector3(b.x, b.y + 1.55, b.z);
    const dist = b.y > 1 ? Math.min(l.dist, 3) : l.dist;
    camera.position.set(
      head.x + Math.sin(l.yaw) * Math.cos(l.pitch) * dist,
      head.y + Math.sin(l.pitch) * dist,
      head.z + Math.cos(l.yaw) * Math.cos(l.pitch) * dist,
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(head);
    camera.fov = 60;
    camera.updateProjectionMatrix();
    env.cameraAlt = camera.position.y;
  });

  return (
    <>
      <Character body={me.current} look="ocss" />
      {mates.current.map((m, i) => <Character key={i} body={m} look="ocss" />)}
      {closeout.current.map((c, i) => <Character key={`c${i}`} body={c} look="tech" />)}
    </>
  );
}
