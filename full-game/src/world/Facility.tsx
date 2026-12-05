import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  BASE_ROOMS as ROOMS, BRIEF_SCREEN, CM_STAND, CRANE_CONSOLE, MY_DESK, REVIEW_TABLE, ROLLUP_DOOR, SM_STAND, STORES, SUIT_RACK, SYSTEMS_CONSOLE,
  SYSTEMS_SCREEN, TOOL_BOARD, WALL_THICKNESS, WALLS, WO_BOARD, type Wall,
} from './layout';
import { canvasTexture, usePbr } from './materials';
import { doors } from './playerState';

const MODEL = (id: string) => `${import.meta.env.BASE_URL}assets/models/${id}.glb`;

/** A CC0 prop placed at real scale. Clones so one GLB can be reused many times. */
export function Prop({ id, position, rotation = 0, scale = 1, shadows = true }: { id: string; position: [number, number, number]; rotation?: number; scale?: number; shadows?: boolean }) {
  const { scene } = useGLTF(MODEL(id));
  const obj = useMemo(() => {
    const o = scene.clone(true);
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = shadows;
        c.receiveShadow = true;
      }
    });
    return o;
  }, [scene, shadows]);
  return <primitive object={obj} position={position} rotation={[0, rotation, 0]} scale={scale} />;
}

// ------------------------------------------------------------------ walls
function wallPieces(w: Wall) {
  const horizontal = w.z0 === w.z1;
  const a0 = horizontal ? w.x0 : w.z0;
  const a1 = horizontal ? w.x1 : w.z1;
  const cuts = [...(w.gaps ?? [])].sort((p, q) => p[0] - q[0]);
  const solid: [number, number][] = [];
  const openings: [number, number][] = [];
  let s = a0;
  for (const [g0, g1] of cuts) {
    solid.push([s, g0]);
    openings.push([g0, g1]);
    s = g1;
  }
  solid.push([s, a1]);
  return { horizontal, solid: solid.filter(([p, q]) => q - p > 1e-3), openings };
}

/** Wire-mesh fence for the bonded-stores cage. */
const fence = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = '#c9ced6';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(64, 64); ctx.moveTo(64, 0); ctx.lineTo(0, 64);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(30, 8);
  return new THREE.MeshStandardMaterial({ map: t, alphaMap: t, transparent: true, alphaTest: 0.3, metalness: 0.8, roughness: 0.4, side: THREE.DoubleSide, color: '#d7dbe1' });
})();

function WallMesh({ w, plaster, metal, glass, frame }: { w: Wall; plaster: THREE.Material; metal: THREE.Material; glass: THREE.Material; frame: THREE.Material }) {
  const { horizontal, solid, openings } = wallPieces(w);
  const t = WALL_THICKNESS;
  const box = (p0: number, p1: number, y0: number, y1: number, m: THREE.Material, key: string, thick = t) => {
    const len = p1 - p0;
    const mid = (p0 + p1) / 2;
    const pos: [number, number, number] = horizontal ? [mid, (y0 + y1) / 2, w.z0] : [w.x0, (y0 + y1) / 2, mid];
    const size: [number, number, number] = horizontal ? [len, y1 - y0, thick] : [thick, y1 - y0, len];
    return (
      <mesh key={key} material={m} position={pos} receiveShadow castShadow={w.kind === 'metal'}>
        <boxGeometry args={size} />
      </mesh>
    );
  };
  const out: React.ReactNode[] = [];
  solid.forEach(([p0, p1], i) => {
    if (w.kind === 'window') {
      // sill wall, glazing band, header
      out.push(box(p0, p1, 0, 0.9, plaster, `s${i}`));
      out.push(box(p0, p1, 0.9, 3.0, glass, `g${i}`, 0.04));
      out.push(box(p0, p1, 3.0, w.height, plaster, `h${i}`));
      for (let m = p0; m <= p1 + 1e-6; m += 2.4) out.push(box(m - 0.04, m + 0.04, 0.9, 3.0, frame, `m${i}-${m}`, 0.1));
    } else if (w.kind === 'glass') {
      out.push(box(p0, p1, 0, w.height, glass, `g${i}`, 0.04));
      for (let m = p0; m <= p1 + 1e-6; m += 1.25) out.push(box(m - 0.03, m + 0.03, 0, w.height, frame, `m${i}-${m}`, 0.08));
      out.push(box(p0, p1, w.height - 0.08, w.height, frame, `top${i}`, 0.08));
    } else if (w.kind === 'fence') {
      out.push(box(p0, p1, 0, w.height, fence, `f${i}`, 0.02));
      for (let m = p0; m <= p1 + 1e-6; m += 2) out.push(box(m - 0.03, m + 0.03, 0, w.height, frame, `fp${i}-${m}`, 0.06));
      out.push(box(p0, p1, w.height - 0.05, w.height, frame, `ft${i}`, 0.06));
    } else {
      out.push(box(p0, p1, 0, w.height, w.kind === 'metal' ? metal : plaster, `w${i}`));
    }
  });
  // header above each opening
  openings.forEach(([p0, p1], i) => {
    if (w.height > 2.6) out.push(box(p0, p1, 2.6, w.height, w.kind === 'glass' ? frame : w.kind === 'metal' ? metal : plaster, `o${i}`));
  });
  return <>{out}</>;
}

/** Sliding door leaves; they read the live door state each frame. */
function Doors({ glass, frame }: { glass: THREE.Material; frame: THREE.Material }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    doors.forEach((d, i) => {
      const g = refs.current[i];
      if (!g) return;
      const slide = d.open * (d.width / 2);
      const [l, r] = g.children as THREE.Object3D[];
      if (d.alongX) {
        l.position.x = -d.width / 4 - slide;
        r.position.x = d.width / 4 + slide;
      } else {
        l.position.z = -d.width / 4 - slide;
        r.position.z = d.width / 4 + slide;
      }
    });
  });
  return (
    <>
      {doors.map((d, i) => (
        <group key={d.id} ref={(g) => { refs.current[i] = g; }} position={[d.x, d.height / 2, d.z]}>
          {[0, 1].map((k) => (
            <group key={k}>
              <mesh material={d.id === 'entrance' || d.id === 'review' ? glass : frame}>
                <boxGeometry args={d.alongX ? [d.width / 2, d.height, 0.05] : [0.05, d.height, d.width / 2]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </>
  );
}

// ------------------------------------------------------------------ signage
export function Sign({ text, sub, position, rotation = 0, width = 3, height = 0.6, bg = '#0f1724', fg = '#e8eef7', accent = '#5ad1ff' }: {
  text: string; sub?: string; position: [number, number, number]; rotation?: number; width?: number; height?: number; bg?: string; fg?: string; accent?: string;
}) {
  const tex = useMemo(() => {
    const W = 1024;
    const H = Math.round((W * height) / width);
    return canvasTexture(W, H, bg, [
      { text, size: H * (sub ? 0.38 : 0.5), y: sub ? H * 0.38 : H * 0.52, align: 'center', color: fg, weight: 700 },
      ...(sub ? [{ text: sub, size: H * 0.2, y: H * 0.76, align: 'center' as const, color: accent, weight: 500 }] : []),
    ], (ctx) => {
      ctx.fillStyle = accent;
      ctx.fillRect(0, H - 6, W, 6);
    });
  }, [text, sub, width, height, bg, fg, accent]);
  return (
    <mesh position={position} rotation={[0, rotation, 0]}>
      <planeGeometry args={[width, height]} />
      <meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.35} roughness={0.6} />
    </mesh>
  );
}

/** Painted safety markings on the high-bay floor. */
function FloorMarkings() {
  const yellow = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e8b923', roughness: 0.55 }), []);
  const red = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c8352e', roughness: 0.55 }), []);
  const strip = (x: number, z: number, w: number, d: number, m: THREE.Material, k: string) => (
    <mesh key={k} material={m} position={[x, 0.006, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[w, d]} />
    </mesh>
  );
  return (
    <>
      {[SM_STAND, CM_STAND].map((st) => (
        <group key={st.x}>
          <mesh material={red} position={[st.x, 0.007, st.z]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[st.radius + 0.25, st.radius + 0.33, 96]} />
          </mesh>
        </group>
      ))}
      {/* receiving bay box and walkway lanes */}
      {strip(33.5, 10.8, 40, 0.12, yellow, 'r1')}
      {strip(13.6, 15.6, 0.12, 9.6, yellow, 'r2')}
      {strip(53.6, 15.6, 0.12, 9.6, yellow, 'r3')}
      {strip(13.2, -9, 2.4, 0.12, yellow, 'e1')}
      {strip(16.2, -19.9, 6.4, 0.12, yellow, 'tc')}
    </>
  );
}

// ------------------------------------------------------------------ lights
function CeilingPanels({ x0, x1, z0, z1, y, stepX, stepZ, size }: { x0: number; x1: number; z0: number; z1: number; y: number; stepX: number; stepZ: number; size: [number, number] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const positions = useMemo(() => {
    const p: [number, number][] = [];
    for (let x = x0 + stepX / 2; x < x1; x += stepX) for (let z = z0 + stepZ / 2; z < z1; z += stepZ) p.push([x, z]);
    return p;
  }, [x0, x1, z0, z1, stepX, stepZ]);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    const m = new THREE.Matrix4();
    positions.forEach(([x, z], i) => {
      m.makeRotationX(Math.PI / 2);
      m.setPosition(x, y - 0.01, z);
      mesh.current!.setMatrixAt(i, m);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  }, [positions, y]);
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, positions.length]}>
      <planeGeometry args={size} />
      <meshBasicMaterial color={[4.5, 4.4, 4.1]} toneMapped={false} side={THREE.DoubleSide} />
    </instancedMesh>
  );
}

/** Spotlight aimed at the integration stand (its target must live in the scene graph). */
function StandSpot({ x, z, tx, tz, shadow }: { x: number; z: number; tx: number; tz: number; shadow: boolean }) {
  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(tx, 4, tz);
    return o;
  }, [tx, tz]);
  return (
    <>
      <primitive object={target} />
      <spotLight
        position={[x, 20, z]}
        target={target}
        angle={0.42}
        penumbra={0.6}
        intensity={520}
        distance={60}
        decay={2}
        castShadow={shadow}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0004}
        color="#f6f8ff"
      />
    </>
  );
}

function Lights() {
  return (
    <>
      <hemisphereLight args={['#dfe8ff', '#4a4038', 0.35]} />
      {/* Every light costs every pixel in forward rendering, so a few large area lights stand in for the
          many troffers drawn on the ceiling. */}
      {/* office: soft ceiling troffers */}
      {[-24, -16, -8].map((x) => (
        <rectAreaLight key={x} position={[x, 3.55, -3]} rotation={[-Math.PI / 2, 0, 0]} width={7} height={18} intensity={2.4} color="#fff4e8" />
      ))}
      <rectAreaLight position={[-7, 3.55, 10]} rotation={[-Math.PI / 2, 0, 0]} width={8} height={6} intensity={2.2} color="#fff4e8" />
      {/* gowning room */}
      <rectAreaLight position={[3, 2.95, -9]} rotation={[-Math.PI / 2, 0, 0]} width={8} height={7} intensity={3} color="#f2f6ff" />
      {/* high bay: cool high-bay luminaires + spotlights on the stand */}
      {[[20, -10], [20, 10], [46, -10], [46, 10]].map(([x, z]) => (
        <pointLight key={`${x}${z}`} position={[x, 21, z]} intensity={150} distance={70} decay={2} color="#eef4ff" />
      ))}
      {[SM_STAND, CM_STAND].flatMap((st, k) => [[-8, 9], [8, -9]].map(([dx, dz], i) => (
        <StandSpot key={`${k}${i}`} x={st.x + dx} z={st.z + dz} tx={st.x} tz={st.z} shadow={i === 0} />
      )))}
    </>
  );
}

// ------------------------------------------------------------------ the building
export function Facility() {
  const carpet = usePbr('dirty_carpet', [14, 14], { color: '#8a94a6', metalness: 0 });
  const rubber = usePbr('rubber_tiles', [5, 5], { color: '#b8c2cf', metalness: 0 });
  const epoxy = usePbr('smooth_concrete_floor', [11, 11], { color: '#bfc5cc', metalness: 0, noColorMap: true, normalScale: 0.4 });
  const plaster = usePbr('white_plaster_02', [6, 1.2], { color: '#eef0f2', metalness: 0, normalScale: 0.5 });
  const ceiling = usePbr('ceiling_interior', [12, 12], { metalness: 0 });
  const panels = usePbr('box_profile_metal_sheet', [12, 6], { color: '#d9dee4', metalness: 0.15, normalScale: 0.6, noColorMap: true });

  const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#a8c4d8', transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.1, depthWrite: false }), []);
  const frame = useMemo(() => new THREE.MeshStandardMaterial({ color: '#3c4350', roughness: 0.4, metalness: 0.7 }), []);
  const sky = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.85, 2.2), toneMapped: true }), []);
  const ground = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7d8a5a', roughness: 1 }), []);
  const truss = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: 0.5, metalness: 0.6 }), []);
  const grille = useMemo(() => new THREE.MeshStandardMaterial({ color: '#9aa3ad', roughness: 0.4, metalness: 0.7 }), []);

  const floorFor = (f: string) => (f === 'carpet' ? carpet : f === 'rubber' ? rubber : epoxy);

  return (
    <group>
      <Lights />
      {/* floors and ceilings */}
      {ROOMS.filter((r) => r.id !== 'review').map((r) => (
        <group key={r.id}>
          <mesh material={floorFor(r.floor)} position={[(r.x0 + r.x1) / 2, 0, (r.z0 + r.z1) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[r.x1 - r.x0, r.z1 - r.z0]} />
          </mesh>
          {r.id !== 'highbay' && r.id !== 'testwing' && (
            <mesh material={ceiling} position={[(r.x0 + r.x1) / 2, r.height, (r.z0 + r.z1) / 2]} rotation={[Math.PI / 2, 0, 0]}>
              <planeGeometry args={[r.x1 - r.x0, r.z1 - r.z0]} />
            </mesh>
          )}
        </group>
      ))}
      <CeilingPanels x0={-30} x1={-2} z0={-14} z1={14} y={3.6} stepX={3} stepZ={3.5} size={[1.2, 0.6]} />
      <CeilingPanels x0={-2} x1={8} z0={-14} z1={-4} y={3.0} stepX={2.5} stepZ={2.5} size={[1.2, 0.6]} />
      {/* high-bay roof, trusses and luminaires */}
      <mesh material={panels} position={[33, 24, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[44, 44]} />
      </mesh>
      {[15, 22, 29, 36, 43, 50].map((x) => (
        <mesh key={x} material={truss} position={[x, 23.2, 0]}>
          <boxGeometry args={[0.35, 1.4, 44]} />
        </mesh>
      ))}
      <CeilingPanels x0={11} x1={55} z0={-22} z1={22} y={22.2} stepX={7.5} stepZ={7.5} size={[1.4, 1.4]} />
      {/* test wing roof */}
      <mesh material={panels} position={[75, 18, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[40, 44]} />
      </mesh>
      <CeilingPanels x0={55} x1={95} z0={-22} z1={22} y={17.6} stepX={8} stepZ={8} size={[1.4, 1.4]} />
      {/* clean-room return-air grilles along the base of the walls */}
      {[[33, -21.85, 44, 0], [33, 21.85, 44, 0], [54.85, 0, 44, Math.PI / 2]].map(([x, z, w, rot], i) => (
        <mesh key={i} material={grille} position={[x, 0.6, z]} rotation={[0, rot, 0]}>
          <boxGeometry args={[w, 0.8, 0.06]} />
        </mesh>
      ))}

      {WALLS.map((w, i) => (
        <WallMesh key={i} w={w} plaster={plaster} metal={panels} glass={glass} frame={frame} />
      ))}
      <Doors glass={glass} frame={frame} />

      {/* the world outside the office windows: bright Florida sky over flat coastal scrub */}
      <mesh material={sky} position={[-16, 8, -40]}>
        <planeGeometry args={[120, 30]} />
      </mesh>
      <mesh material={sky} position={[-16, 8, 40]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[120, 30]} />
      </mesh>
      <mesh material={sky} position={[-55, 8, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[120, 30]} />
      </mesh>
      <mesh material={ground} position={[-16, -0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[140, 120]} />
      </mesh>

      {/* roll-up receiving door */}
      <mesh position={[(ROLLUP_DOOR.x0 + ROLLUP_DOOR.x1) / 2, 6, ROLLUP_DOOR.z - 0.12]}>
        <boxGeometry args={[ROLLUP_DOOR.x1 - ROLLUP_DOOR.x0, 12, 0.1]} />
        <meshStandardMaterial color="#c3c8cf" metalness={0.6} roughness={0.35} />
      </mesh>
      {Array.from({ length: 24 }, (_, i) => (
        <mesh key={i} position={[(ROLLUP_DOOR.x0 + ROLLUP_DOOR.x1) / 2, 0.25 + i * 0.5, ROLLUP_DOOR.z - 0.18]}>
          <boxGeometry args={[ROLLUP_DOOR.x1 - ROLLUP_DOOR.x0, 0.03, 0.02]} />
          <meshStandardMaterial color="#8e959e" metalness={0.7} roughness={0.4} />
        </mesh>
      ))}
      <FloorMarkings />

      {/* signage */}
      <Sign text="RIWA MISSION INTEGRATION CENTER" sub="Far-Side Relay · Crewed Lunar Mission" position={[-29.88, 2.6, 2]} rotation={Math.PI / 2} width={5.5} height={1.1} />
      <Sign text="ENGINEERING" sub="Spacecraft design workstations" position={[-17, 3.15, 13.88]} rotation={Math.PI} width={4} height={0.7} />
      <Sign text="GOWNING ROOM" sub="Clean-room garments required beyond this point" position={[-2.12, 2.75, -11.3]} rotation={-Math.PI / 2} width={2.8} height={0.6} accent="#ffb547" />
      <Sign text="AIR SHOWER" sub="Gowned personnel only" position={[7.88, 2.4, -11.5]} rotation={-Math.PI / 2} width={2.2} height={0.5} accent="#ffb547" />
      <Sign text="HIGH BAY · ISO 8 CLEAN ROOM" sub="Flight hardware. Gown, mask, gloves at all times." position={[11.12, 4.2, -9]} rotation={Math.PI / 2} width={5} height={0.9} accent="#ffb547" />
      <Sign text="RECEIVING" sub="Crane pallets · keep clear" position={[33, 13, 21.85]} rotation={Math.PI} width={5} height={0.9} />
      <Sign text="BONDED STORES" sub="Parts issued against a work order only" position={[STORES.counter.x, 2.95, STORES.counter.z + 0.05]} width={3.2} height={0.55} />
      <Sign text="TOOL CRIB" sub="Calibrated tools · sign out and back in" position={[(TOOL_BOARD.x0 + TOOL_BOARD.x1) / 2, 3.0, TOOL_BOARD.z + 0.05]} width={3.4} height={0.6} accent="#ffb547" />
      <Sign text="WORK ORDERS" position={[WO_BOARD.x + 0.02, 4.0, WO_BOARD.z]} rotation={Math.PI / 2} width={3} height={0.45} />
      <Sign text="SERVICE MODULE STAND" position={[SM_STAND.x, 12.5, -21.85]} width={6} height={0.8} />
      <Sign text="ENVIRONMENTAL TEST WING" sub="Acoustic · Vibration · Thermal vacuum · EMC" position={[54.88, 11, 0]} rotation={-Math.PI / 2} width={7} height={1.2} accent="#ffb547" />
      <Sign text="CREW MODULE STAND" position={[CM_STAND.x, 12.5, -21.85]} width={6} height={0.8} />
      <Sign text="BRIDGE CRANE · SWL 20 t" position={[33, 19.2, -21.85]} width={6} height={0.8} bg="#e8b923" fg="#111111" accent="#111111" />
      <Sign text="REVIEW BOARD" position={[-8.4, 3.05, 5.9]} rotation={Math.PI} width={2.4} height={0.45} />
      <Sign text="SYSTEMS ENGINEERING" position={[SYSTEMS_SCREEN.x - 0.02, 3.35, SYSTEMS_SCREEN.z]} rotation={-Math.PI / 2} width={3.4} height={0.42} />

      <Props />
    </group>
  );
}

function Props() {
  return (
    <>
      {/* office */}
      <Prop id="binder_notebook" position={[MY_DESK.x - 0.3, 0.76, MY_DESK.z + 0.05]} rotation={0.4} />
      <Prop id="classic_laptop" position={[MY_DESK.x + 0.45, 0.76, MY_DESK.z - 0.05]} rotation={Math.PI} scale={0.85} />
      <Prop id="desk_lamp_arm_01" position={[MY_DESK.x + 0.75, 0.76, MY_DESK.z - 0.3]} rotation={Math.PI} />
      <Prop id="CoffeeCart_01" position={[-28.3, 0, -11.5]} rotation={Math.PI / 2} />
      {[[-29.2, 12.8], [-29.2, -13], [-13, -13.2], [-3, 4.6]].map(([x, z], i) => (
        <Prop key={i} id={i % 2 ? 'potted_plant_02' : 'potted_plant_01'} position={[x, 0, z]} />
      ))}
      {[[-29.6, 4], [-2.4, -6]].map(([x, z], i) => (
        <Prop key={i} id="korean_fire_extinguisher_01" position={[x, 0, z]} rotation={i ? -Math.PI / 2 : Math.PI / 2} />
      ))}
      {[[-29.2, -4.5], [-29.2, -6.0]].map(([x, z], i) => (
        <Prop key={i} id="drawer_cabinet" position={[x, 0, z]} rotation={Math.PI / 2} scale={0.75} />
      ))}
      <Prop id="security_camera_01" position={[-29.7, 3.3, 13.5]} rotation={Math.PI * 0.75} />
      {/* review room */}
      {[-1.6, -0.5, 0.6, 1.7].map((dx, i) => (
        <Prop key={i} id="modern_arm_chair_01" position={[REVIEW_TABLE.x + dx, 0, REVIEW_TABLE.z + 1.35]} rotation={Math.PI} scale={0.85} />
      ))}
      {[-1.6, -0.5, 0.6, 1.7].map((dx, i) => (
        <Prop key={`b${i}`} id="modern_arm_chair_01" position={[REVIEW_TABLE.x + dx, 0, REVIEW_TABLE.z - 1.35]} scale={0.85} />
      ))}
      <Prop id="office_notepads" position={[REVIEW_TABLE.x, 0.76, REVIEW_TABLE.z]} scale={0.6} />
      <Prop id="clipboard" position={[REVIEW_TABLE.x - 1.4, 0.76, REVIEW_TABLE.z + 0.2]} rotation={0.3} />
      {/* gowning room: shelves of garment packs */}
      {[0.5, 4.5].map((x, i) => (
        <Prop key={i} id="steel_frame_shelves_01" position={[x, 0, -13.5]} scale={0.1} />
      ))}
      <Prop id="WetFloorSign_01" position={[6.6, 0, -5.2]} />
      {/* high bay */}
      <Prop id="tool_cart" position={[30.6, 0, 7.6]} rotation={0.4} />
      <Prop id="tool_cart" position={[48.6, 0, -1.2]} rotation={-0.6} />
      <Prop id="hand_truck" position={[12.4, 0, 20.6]} rotation={0.8} />
      <Prop id="security_camera_01" position={[11.3, 8, 21]} rotation={Math.PI * 0.75} />
      <Prop id="security_camera_01" position={[54.6, 8, -21.4]} rotation={-Math.PI * 0.25} />
      <Prop id="korean_fire_extinguisher_01" position={[11.5, 0, -14]} rotation={Math.PI / 2} />
      <Prop id="WetFloorSign_01" position={[53.5, 0, -20.5]} />
    </>
  );
}

// re-export for other modules that place furniture next to stations
export { BRIEF_SCREEN, CRANE_CONSOLE, SUIT_RACK, SYSTEMS_CONSOLE };
