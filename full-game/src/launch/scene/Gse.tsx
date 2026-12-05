/**
 * Ground support equipment that moves: Mobile Launcher 1 (SLS), Crawler-Transporter 2, Falcon Heavy's
 * transporter-erector, Vulcan's mobile launch platform; and the fixed service structure at Pad 39A.
 * All procedural from published dimensions; shared by the pad scene and the walkable buildings.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { BASE_HEIGHT, TOWER_HEIGHT } from '../../sim/ascent/flight';
import type { Stack } from '../../sim/ascent/stack';

/** Mobile launcher base: 48.8 × 41.1 × 7.6 m. Local frame: base bottom at y = 0. */
export const ML_BASE_H = 7.6;
/** Pedestal height at the pad and in the VAB (base bottom). */
export const ML_PEDESTAL = BASE_HEIGHT - 2 - ML_BASE_H;
const TOWER_Z = -19;

/** Steel lattice (cross-braced) as an alpha-tested texture. */
export function latticeTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = '#fff';
  g.lineWidth = 14;
  g.strokeRect(0, 0, 256, 256);
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(0, 0); g.lineTo(256, 256);
  g.moveTo(256, 0); g.lineTo(0, 256);
  g.stroke();
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(0, 128); g.lineTo(256, 128);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export function LatticeTower({ w, h, position, color = '#9aa1a8', repeat = 2.2, d }: { w: number; h: number; position: [number, number, number]; color?: string; repeat?: number; d?: number }) {
  const depth = d ?? w;
  const tex = useMemo(() => {
    const t = latticeTexture();
    t.repeat.set(1, (h / w) * (1 / repeat) * 2);
    return t;
  }, [w, h, repeat]);
  return (
    <group position={position}>
      <mesh position={[0, h / 2, 0]} castShadow>
        <boxGeometry args={[w, h, depth]} />
        <meshStandardMaterial color={color} alphaMap={tex} alphaTest={0.5} side={THREE.DoubleSide} metalness={0.4} roughness={0.6} />
      </mesh>
      <mesh position={[0, h / 2, 0]}>
        <boxGeometry args={[w * 0.35, h, depth * 0.35]} />
        <meshStandardMaterial color="#6d737a" metalness={0.3} roughness={0.7} />
      </mesh>
    </group>
  );
}

/** Umbilical arm from the tower to the vehicle; swings away (about the tower hinge) when `open` rises to 1. */
function Arm({ y, reach, width = 3, open }: { y: number; reach: number; width?: number; open: () => number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.rotation.y = -open() * 1.45;
  });
  return (
    <group ref={ref} position={[5.5, y, TOWER_Z + 6]}>
      <mesh position={[-5.5, 0, reach / 2]} castShadow>
        <boxGeometry args={[width, 2.6, reach]} />
        <meshStandardMaterial color="#a7adb3" metalness={0.5} roughness={0.5} />
      </mesh>
    </group>
  );
}

/**
 * Mobile Launcher 1 with its 118 m tower and umbilical arms. Local frame: base bottom at y = 0, vehicle
 * centre at x = z = 0, tower to the north. `release` (0…1) swings the arms away at liftoff.
 */
export function MobileLauncher({ stack, release = () => 0 }: { stack: Stack; release?: () => number }) {
  const deck = ML_BASE_H;
  // world heights above the vehicle base, shifted into the launcher's frame
  const at = (aboveBase: number) => aboveBase + ML_BASE_H + 2;
  return (
    <group>
      {[
        [0, -15.3, 48.8, 10.5],
        [0, 15.3, 48.8, 10.5],
        [-18.4, 0, 12, 20],
        [18.4, 0, 12, 20],
      ].map(([x, z, w, d], i) => (
        <mesh key={`b${i}`} position={[x, deck / 2, z]} castShadow receiveShadow>
          <boxGeometry args={[w, deck, d]} />
          <meshStandardMaterial color="#8a8f95" metalness={0.35} roughness={0.65} />
        </mesh>
      ))}
      {/* tail service mast umbilicals */}
      {[[-3.2, 5.6], [3.2, 5.6]].map(([x, z], i) => (
        <mesh key={`t${i}`} position={[x, deck + 5, z]} castShadow>
          <boxGeometry args={[2.2, 10, 2.6]} />
          <meshStandardMaterial color="#c9ccd0" metalness={0.3} roughness={0.5} />
        </mesh>
      ))}
      <LatticeTower w={12} h={TOWER_HEIGHT} position={[0, deck, TOWER_Z - 6]} />
      <mesh position={[0, deck + TOWER_HEIGHT + 1, TOWER_Z - 6]}>
        <boxGeometry args={[13, 2, 13]} />
        <meshStandardMaterial color="#8a8f95" />
      </mesh>
      <Arm y={at(stack.smX0 + 2)} reach={10.5} open={release} />
      <Arm y={at(70)} reach={9.5} open={release} />
      <Arm y={at(Math.min(62, stack.vehicle.stages[1].x1 - 3))} reach={8} open={release} />
      <Arm y={at(45)} reach={8} open={release} />
    </group>
  );
}

/** Crawler-Transporter 2: 40 × 35 m, four double-tracked trucks, deck 6.1 m (JEL cylinders). Local: ground at y = 0, facing −z. */
export function Crawler() {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7d838a', roughness: 0.7, metalness: 0.3 }), []);
  const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2c2f', roughness: 0.9 }), []);
  const red = useMemo(() => new THREE.MeshStandardMaterial({ color: '#b03a2e', roughness: 0.6 }), []);
  return (
    <group>
      <mesh material={mat} position={[0, 4.6, 0]} castShadow receiveShadow>
        <boxGeometry args={[34.7, 3, 39.9]} />
      </mesh>
      {[[-13.5, -15], [13.5, -15], [-13.5, 15], [13.5, 15]].map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          {[-1.9, 1.9].map((dx) => (
            <mesh key={dx} material={dark} position={[dx, 1.5, 0]} castShadow>
              <boxGeometry args={[3.0, 3.0, 12]} />
            </mesh>
          ))}
          <mesh material={mat} position={[0, 3.3, 0]}>
            <cylinderGeometry args={[1.1, 1.1, 1.2, 16]} />
          </mesh>
        </group>
      ))}
      {/* the two operator cabs at opposite corners */}
      {[[-16.5, -19.5], [16.5, 19.5]].map(([x, z], i) => (
        <mesh key={`r${i}`} material={red} position={[x, 6.6, z]}>
          <boxGeometry args={[2.4, 2.2, 2.4]} />
        </mesh>
      ))}
    </group>
  );
}
export const CRAWLER_DECK = 6.1;

/**
 * The transporter's wheeled carriage that the erector lies on while it drives. Local: ground at y = 0,
 * the hinge end at z = 0, the carriage running back along +z under the horizontal strongback.
 */
export function TeCarriage({ length, height }: { length: number; height: number }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c2c6ca', roughness: 0.6, metalness: 0.4 }), []);
  const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2c2f', roughness: 0.9 }), []);
  const frames = [0.08, 0.36, 0.64, 0.92];
  return (
    <group>
      {frames.map((f) => (
        <group key={f} position={[0, 0, length * f]}>
          {[-3, 3].map((x) => (
            <mesh key={x} material={mat} position={[x, (height + 1.4) / 2, 0]} castShadow>
              <boxGeometry args={[1.1, height - 1.4, 1.1]} />
            </mesh>
          ))}
          <mesh material={mat} position={[0, height - 0.4, 0]} castShadow>
            <boxGeometry args={[7.2, 0.8, 1.4]} />
          </mesh>
          <mesh material={dark} position={[0, 0.7, 0]}>
            <boxGeometry args={[8.4, 1.4, 3]} />
          </mesh>
        </group>
      ))}
      {[-3, 3].map((x) => (
        <mesh key={x} material={mat} position={[x, 1.8, length / 2]}>
          <boxGeometry args={[0.8, 0.8, length]} />
        </mesh>
      ))}
    </group>
  );
}

/** Falcon Heavy's transporter-erector: strongback and hinge at the base. Local: hinge at origin, strongback along +y (vertical). */
export function TransporterErector({ length }: { length: number }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#d8dadc', roughness: 0.6, metalness: 0.4 }), []);
  return (
    <group>
      <LatticeTower w={4} d={4} h={length} position={[0, 0, -7.5]} color="#cfd2d5" repeat={1.6} />
      {[0.25, 0.5, 0.75].map((f) => (
        <mesh key={f} material={mat} position={[0, length * f, -4]}>
          <boxGeometry args={[6, 1.2, 4]} />
        </mesh>
      ))}
    </group>
  );
}

/** Vulcan's mobile launch platform: deck 14 m above the rails, the vehicle base 2 m above the deck. */
export const MLP_DECK = BASE_HEIGHT - 2;

/** Vulcan's mobile launch platform with its umbilical tower. Local: rails at y = 0. */
export function LaunchPlatform() {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8d9298', roughness: 0.7, metalness: 0.3 }), []);
  const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2d3034', roughness: 0.8, metalness: 0.4 }), []);
  const h = MLP_DECK - 1.2;
  return (
    <group>
      {/* four box legs over the exhaust opening, on rail bogies */}
      {[[-7.5, -7.5], [7.5, -7.5], [-7.5, 7.5], [7.5, 7.5]].map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh material={mat} position={[0, 1.2 + h / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[7, h, 7]} />
          </mesh>
          <mesh material={dark} position={[0, 0.6, 0]}>
            <boxGeometry args={[5, 1.2, 6.4]} />
          </mesh>
        </group>
      ))}
      {/* deck with the opening for the engines and boosters */}
      {[[0, -8.5, 22, 5], [0, 8.5, 22, 5], [-8.5, 0, 5, 12], [8.5, 0, 5, 12]].map(([x, z, w, d], i) => (
        <mesh key={`d${i}`} material={mat} position={[x, MLP_DECK - 1, z]} castShadow receiveShadow>
          <boxGeometry args={[w, 2, d]} />
        </mesh>
      ))}
      <LatticeTower w={7} h={58} position={[0, MLP_DECK, -11]} color="#a9aeb3" repeat={1.8} />
    </group>
  );
}

/** Pad 39A's fixed service structure (its crew access arm is drawn with the launch-day walkway). */
export function FixedServiceStructure() {
  return (
    <group>
      <LatticeTower w={12} h={88} position={[0, 0, -24]} color="#8f959b" />
    </group>
  );
}
