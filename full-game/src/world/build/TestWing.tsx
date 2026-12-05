import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { TESTS } from '../../game/ait/campaign';
import { useGame } from '../../game/store';
import { TEST_CONSOLE, TEST_SITES, TVAC } from '../layout';
import { canvasTexture } from '../materials';
import { SM_STAND } from './stands';

/**
 * The environmental test wing east of the high bay: a reverberant acoustic room, the vibration lab with an
 * electrodynamic shaker on a seismic block, a thermal-vacuum chamber and an anechoic EMC chamber. Each has
 * a test fixture the integrated stack is set down on.
 */

const steel = new THREE.MeshStandardMaterial({ color: '#7d8590', roughness: 0.45, metalness: 0.8 });
const dark = new THREE.MeshStandardMaterial({ color: '#1f242b', roughness: 0.6, metalness: 0.4 });
const yellow = new THREE.MeshStandardMaterial({ color: '#e8b923', roughness: 0.5, metalness: 0.3 });
const concrete = new THREE.MeshStandardMaterial({ color: '#b9bcc0', roughness: 0.9 });
const chamberSteel = new THREE.MeshStandardMaterial({ color: '#8f969f', roughness: 0.4, metalness: 0.85, side: THREE.DoubleSide });
const shroud = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.9, metalness: 0.1, side: THREE.DoubleSide });
const absorber = new THREE.MeshStandardMaterial({ color: '#2a4f9e', roughness: 0.95 });
const horn = new THREE.MeshStandardMaterial({ color: '#3a3f47', roughness: 0.7, side: THREE.DoubleSide });

/** Yellow test fixture (same height as the SM stand deck): the stack is set down on it. */
function Fixture({ x, z }: { x: number; z: number }) {
  const h = SM_STAND.deck;
  return (
    <group position={[x, 0, z]}>
      <mesh material={yellow} position={[0, h - 0.15, 0]} castShadow>
        <cylinderGeometry args={[2.2, 2.4, 0.3, 40, 1, true]} />
      </mesh>
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2;
        return (
          <mesh key={i} material={yellow} position={[Math.cos(a) * 2.1, (h - 0.3) / 2, Math.sin(a) * 2.1]} castShadow>
            <boxGeometry args={[0.25, h - 0.3, 0.25]} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Pyramidal RF absorbers lining a room (instanced). */
function Absorbers({ x0, x1, z0, z1, h }: { x0: number; x1: number; z0: number; z1: number; h: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const cells = useMemo(() => {
    const out: THREE.Matrix4[] = [];
    const s = 0.6;
    const q = new THREE.Quaternion();
    const add = (p: THREE.Vector3, normal: THREE.Vector3) => {
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      out.push(new THREE.Matrix4().compose(p, q.clone(), new THREE.Vector3(1, 1, 1)));
    };
    for (let x = x0 + s / 2; x < x1; x += s) for (let y = s / 2; y < h; y += s * 1.5) {
      add(new THREE.Vector3(x, y, z1 - 0.25), new THREE.Vector3(0, 0, -1));
    }
    for (let z = z0 + 1; z < z1; z += s) for (let y = s / 2; y < h; y += s * 1.5) {
      add(new THREE.Vector3(x0 + 0.25, y, z), new THREE.Vector3(1, 0, 0));
      add(new THREE.Vector3(x1 - 0.25, y, z), new THREE.Vector3(-1, 0, 0));
    }
    return out;
  }, [x0, x1, z0, z1, h]);
  useLayoutEffect(() => {
    if (!ref.current) return;
    cells.forEach((m, i) => ref.current!.setMatrixAt(i, m));
    ref.current.instanceMatrix.needsUpdate = true;
  }, [cells]);
  return <instancedMesh ref={ref} args={[undefined, absorber, cells.length]}><coneGeometry args={[0.3, 0.5, 4]} /></instancedMesh>;
}

function Acoustic() {
  const t = TEST_SITES.acoustic;
  return (
    <group>
      <Fixture x={t.x} z={t.z} />
      {/* horn mouths on the north wall */}
      {[60, 63.5, 67].map((x) => (
        <mesh key={x} material={horn} position={[x, 3, -21.2]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.9, 0.35, 1.2, 20, 1, true]} />
        </mesh>
      ))}
      {[[58.5, -10], [68.5, -18], [58.5, -19]].map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh material={steel} position={[0, 1.4, 0]}><cylinderGeometry args={[0.015, 0.015, 2.8, 6]} /></mesh>
          <mesh material={dark} position={[0, 2.85, 0]}><cylinderGeometry args={[0.02, 0.02, 0.12, 8]} /></mesh>
        </group>
      ))}
      <mesh material={concrete} position={[63.5, 14, -14.25]}>
        <boxGeometry args={[13, 0.4, 14.5]} />
      </mesh>
    </group>
  );
}

function Vibe() {
  const t = TEST_SITES.vibe;
  return (
    <group position={[t.x, 0, t.z]}>
      <mesh material={concrete} position={[0, 0.15, 0]} receiveShadow>
        <boxGeometry args={[6.8, 0.3, 6.8]} />
      </mesh>
      {/* shaker body under the head expander, the stack sits on a fixture over it */}
      <mesh material={dark} position={[0, 1.1, 0]} castShadow>
        <cylinderGeometry args={[1.3, 1.5, 1.6, 32]} />
      </mesh>
      <mesh material={steel} position={[0, 2.0, 0]}>
        <cylinderGeometry args={[1.9, 1.9, 0.2, 32]} />
      </mesh>
      <Fixture x={0} z={0} />
      {/* slip table and its drive, alongside */}
      <mesh material={steel} position={[-2.6, 0.5, 0]}>
        <boxGeometry args={[1.2, 0.4, 2.6]} />
      </mesh>
    </group>
  );
}

function Tvac() {
  const [d0, d1] = TVAC.door;
  // three.js cylinder θ goes from +z toward +x; convert the door angle (x→z convention) and leave it open
  const theta = (a: number) => Math.PI / 2 - a;
  const open = theta(d0) - theta(d1);
  return (
    <group position={[TVAC.x, 0, TVAC.z]}>
      <mesh material={chamberSteel} position={[0, TVAC.height / 2, 0]} castShadow>
        <cylinderGeometry args={[TVAC.r, TVAC.r, TVAC.height, 64, 1, true, theta(d0), Math.PI * 2 - open]} />
      </mesh>
      <mesh material={shroud} position={[0, TVAC.height / 2, 0]}>
        <cylinderGeometry args={[TVAC.r - 0.4, TVAC.r - 0.4, TVAC.height - 0.6, 48, 1, true, theta(d0), Math.PI * 2 - open]} />
      </mesh>
      <mesh material={chamberSteel} position={[0, TVAC.height, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <circleGeometry args={[TVAC.r, 48]} />
      </mesh>
      {/* the door, swung open */}
      <group position={[Math.cos(d1) * TVAC.r, 0, Math.sin(d1) * TVAC.r]} rotation={[0, -0.9, 0]}>
        <mesh material={chamberSteel} position={[-2.6, TVAC.height * 0.42, 0]}>
          <boxGeometry args={[5.4, TVAC.height * 0.84, 0.3]} />
        </mesh>
      </group>
      {/* liquid-nitrogen lines */}
      {[-0.4, 0, 0.4].map((dz, i) => (
        <mesh key={i} material={steel} position={[TVAC.r + 0.4, TVAC.height / 2, dz]}>
          <cylinderGeometry args={[0.08, 0.08, TVAC.height, 10]} />
        </mesh>
      ))}
      <Fixture x={0} z={0} />
    </group>
  );
}

function Emc() {
  const t = TEST_SITES.emc;
  return (
    <group>
      <Absorbers x0={76.2} x1={92.8} z0={6.2} z1={21.3} h={13} />
      <mesh material={absorber} position={[84.5, 13.6, 13.75]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[17, 15.5]} />
      </mesh>
      <Fixture x={t.x} z={t.z} />
      {/* measurement antenna on its mast */}
      <group position={[t.x - 5, 0, t.z + 3]}>
        <mesh material={steel} position={[0, 1.5, 0]}><cylinderGeometry args={[0.04, 0.04, 3, 8]} /></mesh>
        <mesh material={dark} position={[0.3, 3.0, 0]} rotation={[0, 0, Math.PI / 2]}><coneGeometry args={[0.35, 0.8, 4, 1, true]} /></mesh>
      </group>
    </group>
  );
}

/** The test conductor's console, with a status board for every test. */
function Console() {
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const tex = useMemo(() => canvasTexture(512, 384, '#08111f', []), []);
  const last = useRef(0);
  useFrame(() => {
    const now = performance.now();
    if (now - last.current < 1500) return;
    last.current = now;
    const c = useGame.getState().campaign;
    const ctx = (tex.image as HTMLCanvasElement).getContext('2d')!;
    ctx.fillStyle = '#08111f';
    ctx.fillRect(0, 0, 512, 384);
    ctx.fillStyle = '#5ad1ff';
    ctx.font = '700 28px "Segoe UI", Arial';
    ctx.fillText('TEST CAMPAIGN', 20, 40);
    ctx.font = '500 20px Consolas, monospace';
    TESTS.forEach((t, i) => {
      const r = c.tests[t.id];
      ctx.fillStyle = r.status === 'passed' ? '#4fd18b' : r.status === 'failed' ? '#ff5d5d' : r.status === 'running' ? '#ffb547' : '#8fa3ba';
      ctx.fillText(`${t.name.slice(0, 30).padEnd(30)} ${r.status.toUpperCase()}`, 20, 80 + i * 36);
    });
    tex.needsUpdate = true;
  });
  return (
    <group position={[TEST_CONSOLE.x, 0, TEST_CONSOLE.z]} rotation-y={-Math.PI / 2}>
      <mesh material={steel} position={[0, 0.5, 0]}><boxGeometry args={[1.8, 1.0, 0.7]} /></mesh>
      <mesh position={[0, 1.45, -0.2]} rotation={[-0.15, 0, 0]}>
        <planeGeometry args={[1.6, 1.2]} />
        <meshStandardMaterial ref={mat} map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.9} />
      </mesh>
    </group>
  );
}

/** A red beacon over every chamber that is running a test. */
function Beacons() {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    const c = useGame.getState().campaign;
    const running = TESTS.find((t) => c.tests[t.id].status === 'running');
    const sites = ['acoustic', 'vibe', 'tvac', 'emc'] as const;
    sites.forEach((s, i) => {
      const m = refs.current[i];
      if (!m) return;
      const on = running?.site === s;
      (m.material as THREE.MeshBasicMaterial).color.setRGB(on ? 3 * (0.5 + 0.5 * Math.sin(clock.elapsedTime * 8)) : 0.25, on ? 0.2 : 0.05, 0.05);
    });
  });
  const pos = [[63.5, 14.5, -7.2], [82, 8, -9.5], [TVAC.x, TVAC.height + 0.6, TVAC.z], [84.5, 14.5, 5.8]];
  return (
    <>
      {pos.map((p, i) => (
        <mesh key={i} ref={(m) => { refs.current[i] = m; }} position={p as [number, number, number]}>
          <sphereGeometry args={[0.25, 12, 10]} />
          <meshBasicMaterial color="#400" toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}

export function TestWing() {
  return (
    <group>
      <Acoustic />
      <Vibe />
      <Tvac />
      <Emc />
      <Console />
      <Beacons />
      <pointLight position={[66, 16, -2]} intensity={70} distance={60} decay={2} color="#eef4ff" />
      <pointLight position={[86, 16, 2]} intensity={70} distance={60} decay={2} color="#eef4ff" />
    </group>
  );
}
