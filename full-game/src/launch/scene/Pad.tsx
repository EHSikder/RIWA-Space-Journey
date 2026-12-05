/**
 * The launch complex, procedural from published dimensions:
 *  - pad deck on its 14 m mound with the flame trench and the crawler ramp;
 *  - SLS: Mobile Launcher 1 on its pad mounts (when it is not still on the crawler);
 *  - Falcon Heavy at 39A: the fixed service structure (the transporter-erector comes with the rocket);
 *  - three lightning towers with catenary wires, the water tower, LH2 and LOX spheres;
 *  - landmarks: the Vehicle Assembly Building, the other pads.
 */
import { useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { FixedServiceStructure, LatticeTower, ML_PEDESTAL, MobileLauncher } from './Gse';
import { pathAt, rolloutPath } from '../rollout';
import * as THREE from 'three';
import { BASE_HEIGHT } from '../../sim/ascent/flight';
import type { Stack } from '../../sim/ascent/stack';
import { enu } from '../frame';
import { env } from './env';
import { GROUND_Y } from './Ground';
import { llToXZ, SITES } from './terrainTex';


function flagTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 380;
  c.height = 200;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 13; i++) {
    g.fillStyle = i % 2 ? '#e8e8e8' : '#b22234';
    g.fillRect(0, (i * 200) / 13, 380, 200 / 13 + 1);
  }
  g.fillStyle = '#3c3b6e';
  g.fillRect(0, 0, 152, (200 * 7) / 13);
  g.fillStyle = '#eee';
  for (let r = 0; r < 9; r++) for (let k = 0; k < (r % 2 ? 5 : 6); k++) g.fillRect(8 + k * 25 + (r % 2 ? 12 : 0), 6 + r * 11.5, 4, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function Catenary({ a, b, sag }: { a: THREE.Vector3; b: THREE.Vector3; sag: number }) {
  const geo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const f = i / 40;
      const p = a.clone().lerp(b, f);
      p.y -= sag * 4 * f * (1 - f);
      pts.push(p);
    }
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, [a, b, sag]);
  return (
    <line>
      <primitive object={geo} attach="geometry" />
      <lineBasicMaterial color="#2a2d31" />
    </line>
  );
}

/** `showMl`: the launcher stands on its pad mounts (false while the crawler is still bringing it). */
export function Pad({ stack, showMl = true }: { stack: Stack; showMl?: boolean }) {
  const concrete = useTexture({
    map: `${import.meta.env.BASE_URL}assets/textures/pbr/smooth_concrete_floor/diff.jpg`,
    normalMap: `${import.meta.env.BASE_URL}assets/textures/pbr/smooth_concrete_floor/nor.jpg`,
  });
  useMemo(() => {
    for (const t of [concrete.map, concrete.normalMap]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(40, 40);
    }
    concrete.map.colorSpace = THREE.SRGBColorSpace;
  }, [concrete]);
  const flag = useMemo(flagTexture, []);

  // umbilicals let go at liftoff
  const release = () => Math.min(1, Math.max(0, env.t * 1.2));
  const sls = stack.vehicle.id.startsWith('sls');
  const mlRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (mlRef.current) mlRef.current.visible = showMl;
  });
  // the ramp up to the pad deck (the crawler's 5% ramp, the erector's ramp, Vulcan's rail embankment)
  const ramp = useMemo(() => {
    const p = rolloutPath(stack.vehicle.id);
    const a = pathAt(p, p.rampStart);
    const b = pathAt(p, p.length);
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const w = p.kind === 'crawler' ? 40 : p.kind === 'te' ? 16 : 12;
    // pitched so the pad end (+z local) is up
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, yaw: Math.atan2(b.x - a.x, b.z - a.z), len, w, rail: p.kind === 'rail', pitch: -Math.atan2(-GROUND_Y, len) };
  }, [stack]);

  const mound = useMemo(() => {
    const g = new THREE.CylinderGeometry(150, 290, -GROUND_Y + 0.5, 8, 1, false);
    g.translate(0, (GROUND_Y - 0.5) / 2, 0);
    return g;
  }, []);

  const landmarks = useMemo(() => {
    const out: { key: string; pos: [number, number] }[] = [];
    for (const k of ['lc39a', 'lc39b', 'slc41'] as const) if (k !== enu.pad) out.push({ key: k, pos: llToXZ(SITES[k]) });
    return out;
  }, []);
  const vab = useMemo(() => llToXZ(SITES.vab), []);

  const lt = useMemo(() => [new THREE.Vector3(-175, 180, -95), new THREE.Vector3(175, 180, -95), new THREE.Vector3(0, 180, 205)], []);

  return (
    <group>
      {/* pad deck and mound */}
      <mesh geometry={mound} receiveShadow castShadow>
        <meshStandardMaterial color="#b9b6ad" map={concrete.map} normalMap={concrete.normalMap} roughness={0.9} />
      </mesh>
      {/* flame trench running north */}
      <mesh position={[0, -4.5, -95]} receiveShadow>
        <boxGeometry args={[18, 9, 150]} />
        <meshStandardMaterial color="#3a3835" roughness={1} />
      </mesh>
      <mesh position={[0, -1, -170]} rotation-x={0.35}>
        <boxGeometry args={[22, 2, 30]} />
        <meshStandardMaterial color="#56524c" roughness={1} />
      </mesh>

      {/* pad mounts */}
      {sls && [[-22, -14], [22, -14], [-22, 0], [22, 0], [-22, 14], [22, 14]].map(([x, z], i) => (
        <mesh key={`m${i}`} position={[x, ML_PEDESTAL / 2, z]} castShadow>
          <boxGeometry args={[3, ML_PEDESTAL, 3]} />
          <meshStandardMaterial color="#5f646a" />
        </mesh>
      ))}
      {/* sound-suppression water: the rainbirds */}
      {[[-26, -9], [26, -9], [-26, 9], [26, 9]].map(([x, z], i) => (
        <mesh key={`r${i}`} position={[x, 2, z]}>
          <cylinderGeometry args={[0.35, 0.5, 4, 8]} />
          <meshStandardMaterial color="#6e7378" />
        </mesh>
      ))}
      {sls && (
        <group ref={mlRef} position={[0, ML_PEDESTAL, 0]}>
          <MobileLauncher stack={stack} release={release} />
        </group>
      )}
      {stack.vehicle.id === 'falcon_heavy' && <FixedServiceStructure />}
      <group position={[ramp.x, GROUND_Y / 2 - 0.3, ramp.z]} rotation={[ramp.pitch, ramp.yaw, 0, 'YXZ']}>
        <mesh receiveShadow>
          <boxGeometry args={[ramp.w, 0.6, ramp.len]} />
          <meshStandardMaterial color={ramp.rail ? '#8a857c' : '#b3afa6'} map={concrete.map} roughness={0.95} />
        </mesh>
        {ramp.rail && [-2.5, 2.5].map((x) => (
          <mesh key={x} position={[x, 0.45, 0]}>
            <boxGeometry args={[0.2, 0.3, ramp.len]} />
            <meshStandardMaterial color="#6d6f72" metalness={0.8} roughness={0.35} />
          </mesh>
        ))}
      </group>
      {stack.vehicle.id === 'falcon_heavy' && (
        // the launch mount: the erector's hinge and the hold-downs, over the flame trench
        <group>
          {[[-7.5, -3.5], [7.5, -3.5], [-7.5, 3.5], [7.5, 3.5]].map(([x, z], i) => (
            <mesh key={i} position={[x, (BASE_HEIGHT - 0.5) / 2, z]} castShadow>
              <boxGeometry args={[2.2, BASE_HEIGHT - 0.5, 2.2]} />
              <meshStandardMaterial color="#7b8086" metalness={0.4} roughness={0.6} />
            </mesh>
          ))}
          {[-3.5, 3.5].map((z) => (
            <mesh key={z} position={[0, BASE_HEIGHT - 1, z]} castShadow>
              <boxGeometry args={[17, 1.2, 1.6]} />
              <meshStandardMaterial color="#7b8086" metalness={0.4} roughness={0.6} />
            </mesh>
          ))}
        </group>
      )}

      {/* lightning protection */}
      {lt.map((p, i) => (
        <group key={i}>
          <LatticeTower w={5} h={150} position={[p.x, GROUND_Y, p.z]} color="#b7bcc1" repeat={1.4} />
          <mesh position={[p.x, GROUND_Y + 150 + 15, p.z]}>
            <cylinderGeometry args={[0.4, 0.9, 30, 8]} />
            <meshStandardMaterial color="#d9d3c3" />
          </mesh>
        </group>
      ))}
      <Catenary a={lt[0]} b={lt[1]} sag={22} />
      <Catenary a={lt[1]} b={lt[2]} sag={30} />
      <Catenary a={lt[2]} b={lt[0]} sag={30} />

      {/* water tower, LH2 and LOX spheres */}
      <group position={[-330, GROUND_Y, -260]}>
        {[[-6, -6], [6, -6], [-6, 6], [6, 6]].map(([x, z], i) => (
          <mesh key={i} position={[x, 38, z]} castShadow>
            <cylinderGeometry args={[0.7, 0.9, 76, 8]} />
            <meshStandardMaterial color="#c3c7cb" />
          </mesh>
        ))}
        <mesh position={[0, 82, 0]} castShadow>
          <sphereGeometry args={[12, 24, 16]} />
          <meshStandardMaterial color="#e9ebec" roughness={0.6} />
        </mesh>
      </group>
      <mesh position={[300, GROUND_Y + 14, -380]} castShadow>
        <sphereGeometry args={[14, 32, 20]} />
        <meshStandardMaterial color="#eef0f1" roughness={0.5} />
      </mesh>
      <mesh position={[-380, GROUND_Y + 12, 300]} castShadow>
        <sphereGeometry args={[12, 32, 20]} />
        <meshStandardMaterial color="#e3e6e8" roughness={0.5} />
      </mesh>

      {/* Vehicle Assembly Building */}
      <group position={[vab[0], GROUND_Y, vab[1]]}>
        <mesh position={[0, 80, 0]} castShadow>
          <boxGeometry args={[158, 160, 218]} />
          <meshStandardMaterial color="#c9c9c4" roughness={0.85} />
        </mesh>
        <mesh position={[0, 35, 160]}>
          <boxGeometry args={[150, 70, 100]} />
          <meshStandardMaterial color="#bdbdb6" roughness={0.85} />
        </mesh>
        <mesh position={[40, 95, 109.2]}>
          <planeGeometry args={[64, 34]} />
          <meshStandardMaterial map={flag} roughness={0.9} />
        </mesh>
      </group>

      {/* the other launch complexes */}
      {landmarks.map((l) => (
        <group key={l.key} position={[l.pos[0], 0, l.pos[1]]}>
          <mesh geometry={mound}>
            <meshStandardMaterial color="#b0ada5" roughness={0.9} />
          </mesh>
          <LatticeTower w={12} h={l.key === 'slc41' ? 90 : 105} position={[0, 0, -20]} color="#8f959b" />
        </group>
      ))}
    </group>
  );
}
