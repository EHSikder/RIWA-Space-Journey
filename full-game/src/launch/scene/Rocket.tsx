/**
 * The integrated stack, built from the vehicle data (stage lengths, diameters, engine positions) and the
 * player's spacecraft: every stage unit, gimballing engines with their plumes, separated stages tumbling
 * away, the launch abort tower, and the crew module after an abort.
 */
import { useFrame } from '@react-three/fiber';
import { vehiclePose } from './Rollout';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { AscentSim, Debris, EngineRun } from '../../sim/ascent/flight';
import { qFromAxes, vcross, vnorm, type V3 } from '../../sim/ascent/frames';
import type { Stack } from '../../sim/ascent/stack';
import type { EngineType, LaunchVehicleDef, StageDef } from '../../sim/ascent/vehicles';
import { attitudeToScene, bodyToModel, dirToScene, toScene } from '../frame';
import { plumeFragment, plumeVertex } from '../shaders';
import { env, uni } from './env';

// ------------------------------------------------------------------ materials
function foamTexture(base: string, ribs: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.05})`;
    g.fillRect(Math.random() * 512, Math.random() * 1024, 2 + Math.random() * 6, 6 + Math.random() * 30);
  }
  g.strokeStyle = 'rgba(0,0,0,0.12)';
  g.lineWidth = 3;
  for (let i = 1; i < ribs; i++) {
    g.beginPath();
    g.moveTo(0, (i * 1024) / ribs);
    g.lineTo(512, (i * 1024) / ribs);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function useMaterials() {
  return useMemo(() => {
    const orange = new THREE.MeshStandardMaterial({ color: '#d47a3a', map: foamTexture('#c86a2c', 12), roughness: 0.85 });
    const tan = new THREE.MeshStandardMaterial({ color: '#c99a62', map: foamTexture('#b98a55', 8), roughness: 0.85 });
    const white = new THREE.MeshStandardMaterial({ color: '#eceeef', roughness: 0.55, metalness: 0.05 });
    const grey = new THREE.MeshStandardMaterial({ color: '#9aa0a6', roughness: 0.6, metalness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: '#2b2d30', roughness: 0.7, metalness: 0.2 });
    const black = new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.6 });
    const nozzle = new THREE.MeshStandardMaterial({ color: '#4a4643', roughness: 0.45, metalness: 0.8, side: THREE.DoubleSide });
    const nozzleHot = new THREE.MeshStandardMaterial({ color: '#5a4b40', roughness: 0.4, metalness: 0.7, side: THREE.DoubleSide, emissive: new THREE.Color('#ff7a2a'), emissiveIntensity: 0 });
    const mli = new THREE.MeshStandardMaterial({ color: '#c8b27a', roughness: 0.35, metalness: 0.6 });
    const cm = new THREE.MeshStandardMaterial({ color: '#b8bcc0', roughness: 0.5, metalness: 0.4 });
    const shield = new THREE.MeshStandardMaterial({ color: '#5b4a3a', roughness: 0.9 });
    const chute = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.8, side: THREE.DoubleSide });
    const chuteRed = new THREE.MeshStandardMaterial({ color: '#d0402c', roughness: 0.8, side: THREE.DoubleSide });
    // the boost protective cover is double-sided: from the cabin it blocks the windows until it is jettisoned
    const bpc = new THREE.MeshStandardMaterial({ color: '#eceeef', roughness: 0.55, side: THREE.DoubleSide });
    return { orange, tan, white, grey, dark, black, nozzle, nozzleHot, mli, cm, shield, chute, chuteRed, bpc };
  }, []);
}
type Mats = ReturnType<typeof useMaterials>;

// ------------------------------------------------------------------ engines and plumes
const NOZZLE: Record<string, { L: number; re: number; plume: PlumeKind }> = {
  'RS-25': { L: 3.1, re: 1.15, plume: 'hydrolox' },
  'Five-segment booster': { L: 4.0, re: 1.9, plume: 'solid' },
  'RL10B-2': { L: 4.15, re: 1.07, plume: 'hydrolox' },
  'RL10C-3': { L: 2.3, re: 0.75, plume: 'hydrolox' },
  'Merlin 1D': { L: 1.6, re: 0.46, plume: 'kerolox' },
  'Merlin 1D Vacuum': { L: 4.0, re: 1.65, plume: 'kerolox' },
  'BE-4': { L: 3.0, re: 0.95, plume: 'methalox' },
  'GEM 63XL': { L: 2.0, re: 0.6, plume: 'solid' },
  'RL10C-X': { L: 2.5, re: 0.75, plume: 'hydrolox' },
};
type PlumeKind = 'solid' | 'hydrolox' | 'kerolox' | 'methalox';
const PLUME: Record<PlumeKind, { core: [number, number, number]; edge: [number, number, number]; diamonds: number; soot: number; length: number; opacity: number }> = {
  solid: { core: [14, 10, 5.5], edge: [6, 2.6, 0.7], diamonds: 0.1, soot: 0, length: 34, opacity: 1 },
  hydrolox: { core: [2.4, 2.5, 3.6], edge: [0.7, 0.55, 0.95], diamonds: 1, soot: 0, length: 14, opacity: 0.8 },
  kerolox: { core: [10, 6.5, 2.6], edge: [3.4, 1.3, 0.35], diamonds: 0.6, soot: 0.7, length: 34, opacity: 1 },
  methalox: { core: [3.5, 4.2, 8], edge: [2.2, 1.2, 0.9], diamonds: 0.8, soot: 0, length: 24, opacity: 0.9 },
};

export const nozzleOf = (e: EngineType) => NOZZLE[e.name] ?? { L: 2, re: 0.8, plume: 'hydrolox' as PlumeKind };

function nozzleProfile(L: number, re: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const rt = re * 0.32;
  pts.push(new THREE.Vector2(rt * 1.9, 0.35));
  pts.push(new THREE.Vector2(rt * 1.4, 0.1));
  for (let i = 0; i <= 16; i++) {
    const f = i / 16;
    pts.push(new THREE.Vector2(rt + (re - rt) * Math.pow(f, 0.62), -f * L));
  }
  return pts;
}
const nozzleGeometry = (L: number, re: number) => new THREE.LatheGeometry(nozzleProfile(L, re), 28);

const plumeGeo = (() => {
  const g = new THREE.CylinderGeometry(1, 1, 1, 28, 48, true);
  g.translate(0, -0.5, 0);
  return g;
})();

function makePlumeMaterial(kind: PlumeKind) {
  const p = PLUME[kind];
  return new THREE.ShaderMaterial({
    vertexShader: plumeVertex,
    fragmentShader: plumeFragment,
    uniforms: {
      uExpand: { value: 0 }, uLength: { value: 10 }, uRadius: { value: 1 }, uTime: uni.uTime,
      uCore: { value: new THREE.Vector3(...p.core) }, uEdge: { value: new THREE.Vector3(...p.edge) },
      uDiamonds: { value: p.diamonds }, uOpacity: { value: p.opacity }, uLevel: { value: 0 }, uSoot: { value: p.soot },
      uExposure: uni.uExposure,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function Engine({ e, mats }: { e: EngineRun; mats: Mats }) {
  const n = nozzleOf(e.type);
  const geo = useMemo(() => nozzleGeometry(n.L, n.re), [n.L, n.re]);
  const outer = useMemo(() => makePlumeMaterial(n.plume), [n.plume]);
  const inner = useMemo(() => {
    const m = makePlumeMaterial(n.plume);
    m.uniforms.uOpacity.value *= 1.6;
    return m;
  }, [n.plume]);
  const g = useRef<THREE.Group>(null);
  const plume = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!g.current || !plume.current) return;
    // gimbal: deflection toward body y/z = model z/x
    g.current.rotation.set(e.gy, 0, -e.gz, 'XYZ');
    const level = e.level;
    plume.current.visible = level > 0.01;
    if (!plume.current.visible) return;
    const exp = Math.min(1, Math.max(0, 1 - env.pressure));
    const kind = PLUME[n.plume];
    const len = n.re * kind.length * (1 + 3.5 * exp * exp) * (0.6 + 0.4 * level);
    for (const m of [outer, inner]) {
      m.uniforms.uExpand.value = exp;
      m.uniforms.uLength.value = len;
      m.uniforms.uRadius.value = n.re * 0.98;
      m.uniforms.uLevel.value = Math.min(1.2, level) / (1 + 2.5 * exp);
      m.uniforms.uDiamonds.value = kind.diamonds * Math.max(0, 1 - exp * 1.6);
    }
  });
  const [mx, my, mz] = bodyToModel(e.at[0], e.at[1], e.at[2]);
  return (
    <group position={[mx, my, mz]} ref={g}>
      <mesh geometry={geo} material={mats.nozzle} castShadow />
      <group ref={plume} position={[0, -n.L, 0]}>
        <mesh geometry={plumeGeo} material={outer} frustumCulled={false} renderOrder={10} />
        <mesh geometry={plumeGeo} material={inner} frustumCulled={false} renderOrder={11} scale={[0.45, 0.55, 0.45]} />
      </group>
    </group>
  );
}

// ------------------------------------------------------------------ stage bodies
function cyl(r0: number, r1: number, x0: number, x1: number, mat: THREE.Material, seg = 48) {
  return (
    <mesh position={[0, (x0 + x1) / 2, 0]} material={mat} castShadow receiveShadow>
      <cylinderGeometry args={[r1, r0, x1 - x0, seg, 1, false]} />
    </mesh>
  );
}

function nose(r: number, x0: number, h: number, mat: THREE.Material) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const f = i / 16;
    pts.push(new THREE.Vector2(r * Math.sqrt(1 - f * f), x0 + f * h));
  }
  return (
    <mesh material={mat} castShadow>
      <latheGeometry args={[pts, 40]} />
    </mesh>
  );
}

/** One unit of a stage, centred on its own axis (model coordinates, y = body x). */
export function StageBody({ s, mats }: { s: StageDef; mats: Mats }) {
  const r = s.radius;
  switch (s.look) {
    case 'sls-core':
      return (
        <group>
          {cyl(r, r, 6.5, s.x1, mats.orange)}
          {cyl(r * 1.0, r, 0.8, 6.5, mats.orange)}
          {cyl(r * 0.96, r, -0.4, 0.8, mats.dark)}
          {cyl(r * 1.003, r * 1.003, 43, 47.5, mats.orange)}
        </group>
      );
    case 'srb':
      return (
        <group>
          {cyl(r, r, 2, s.x1 - 4, mats.white)}
          {[10, 20, 30, 40].map((x) => (
            <group key={x}>{cyl(r * 1.012, r * 1.012, x - 0.3, x + 0.3, mats.grey)}</group>
          ))}
          {cyl(r * 1.45, r, -2, 2, mats.white)}
          {nose(r, s.x1 - 4, 4, mats.white)}
          {cyl(r * 1.01, r * 1.01, s.x1 - 9, s.x1 - 4, mats.black)}
        </group>
      );
    case 'falcon':
      return (
        <group>
          {cyl(r, r, 0, s.x1 - (s.role === 'booster' ? 4 : 0), mats.white)}
          {s.role === 'booster' && nose(r, s.x1 - 4, 4, mats.white)}
          {cyl(r * 1.01, r * 1.01, -0.2, 1, mats.black)}
        </group>
      );
    case 'falcon-s2':
      return cyl(r, r, s.x0 + 4, s.x1, mats.white);
    case 'vulcan':
      return (
        <group>
          {cyl(r, r, 0, s.x1, mats.tan)}
          {cyl(r * 1.01, r * 1.01, -0.3, 1.2, mats.dark)}
        </group>
      );
    case 'gem':
      return (
        <group>
          {cyl(r, r, s.x0 + 1.5, s.x1 - 2, mats.white)}
          {nose(r, s.x1 - 2, 2, mats.white)}
          {cyl(r * 1.2, r, s.x0, s.x0 + 1.5, mats.dark)}
        </group>
      );
    case 'icps':
      return cyl(r, r, 73.5, s.x1, mats.white);
    case 'eus':
      return cyl(r, r, s.x0 + 1.6, s.x1, mats.orange);
    case 'centaur':
      return cyl(r, r, s.x0 + 1.5, s.x1, mats.white);
  }
}

function StageUnit({ sim, stageIndex, unit, mats }: { sim: AscentSim; stageIndex: number; unit: number; mats: Mats }) {
  const s = sim.stack.vehicle.stages[stageIndex];
  const [uy, uz] = s.units[unit];
  const engines = sim.engines.filter((e) => e.stage === stageIndex && e.unit === unit);
  const [mx, , mz] = bodyToModel(0, uy, uz);
  return (
    <group>
      <group position={[mx, 0, mz]}>
        <StageBody s={s} mats={mats} />
      </group>
      {engines.map((e, i) => (
        <Engine key={i} e={e} mats={mats} />
      ))}
    </group>
  );
}

function Adapters({ sim, stageId, mats }: { sim: AscentSim; stageId: string; mats: Mats }) {
  return (
    <>
      {sim.stack.vehicle.adapters.filter((a) => a.withStage === stageId).map((a) => (
        <group key={a.name}>{cyl(a.r0, a.r1, a.x0, a.x1, a.look === 'interstage' ? mats.black : a.look === 'lvsa' ? mats.white : mats.grey)}</group>
      ))}
    </>
  );
}

/**
 * The launch vehicle alone and at rest (stages, engines, adapters), for the integration buildings: model
 * frame, y = body x, the vehicle base at y = 0, the payload interface at y = payloadBaseX.
 */
export function LaunchVehicleModel({ vehicle }: { vehicle: LaunchVehicleDef }) {
  const mats = useMaterials();
  const engines = useMemo(
    () => vehicle.stages.flatMap((s) => s.units.flatMap(([uy, uz]) => s.engineAt.map(([ex, ey, ez]) => ({ n: nozzleOf(s.engine), at: bodyToModel(ex, uy + ey, uz + ez) })))),
    [vehicle],
  );
  const geos = useMemo(() => engines.map((e) => nozzleGeometry(e.n.L, e.n.re)), [engines]);
  return (
    <group>
      {vehicle.stages.map((s, i) => s.units.map(([uy, uz], u) => {
        const [mx, , mz] = bodyToModel(0, uy, uz);
        return <group key={`${i}-${u}`} position={[mx, 0, mz]}><StageBody s={s} mats={mats} /></group>;
      }))}
      {vehicle.adapters.map((a) => (
        <group key={a.name}>{cyl(a.r0, a.r1, a.x0, a.x1, a.look === 'interstage' ? mats.black : a.look === 'lvsa' ? mats.white : mats.grey)}</group>
      ))}
      {engines.map((e, i) => <mesh key={i} geometry={geos[i]} material={mats.nozzle} position={e.at} castShadow />)}
    </group>
  );
}

// ------------------------------------------------------------------ spacecraft
function SpacecraftParts({ stack, mats, parts }: { stack: Stack; mats: Mats; parts: { fairing: () => boolean; las: () => boolean; sm: () => boolean; cm: () => boolean } }) {
  const sc = stack.spacecraft;
  const R = sc.capsuleDiameter / 2;
  const fairing = useRef<THREE.Group>(null);
  const las = useRef<THREE.Group>(null);
  const sm = useRef<THREE.Group>(null);
  const cmRef = useRef<THREE.Group>(null);
  useFrame(() => {
    if (fairing.current) fairing.current.visible = parts.fairing();
    if (las.current) las.current.visible = parts.las();
    if (sm.current) sm.current.visible = parts.sm();
    if (cmRef.current) cmRef.current.visible = parts.cm();
  });
  const smR = sc.smDiameter / 2;
  return (
    <group>
      <group ref={sm}>
        {cyl(smR, smR, stack.smX0 + 0.6, stack.cmX0 - 0.3, mats.mli)}
        {cyl(R * 0.98, R * 0.98, stack.cmX0 - 0.3, stack.cmX0, mats.grey)}
        {/* stowed array wings */}
        {[0, 1, 2, 3].map((i) => {
          const a = (i * Math.PI) / 2 + Math.PI / 4;
          return (
            <mesh key={i} position={[Math.cos(a) * (smR + 0.08), (stack.smX0 + stack.cmX0) / 2, Math.sin(a) * (smR + 0.08)]} rotation-y={-a}>
              <boxGeometry args={[0.12, 3.2, 1.6]} />
              <meshStandardMaterial color="#1d2a4a" roughness={0.3} metalness={0.5} />
            </mesh>
          );
        })}
      </group>
      <group ref={fairing}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} position={[0, (stack.smX0 + stack.cmX0) / 2, 0]} rotation-y={(i * Math.PI * 2) / 3} material={mats.white} castShadow>
            <cylinderGeometry args={[R + 0.05, R + 0.05, stack.cmX0 - stack.smX0, 32, 1, true, 0.02, (Math.PI * 2) / 3 - 0.04]} />
          </mesh>
        ))}
      </group>
      <group ref={cmRef}>
        <CrewModuleMesh stack={stack} mats={mats} />
      </group>
      <group ref={las}>
        <LasMesh stack={stack} mats={mats} />
      </group>
    </group>
  );
}

function CrewModuleMesh({ stack, mats, at = stack.cmX0 }: { stack: Stack; mats: Mats; at?: number }) {
  const sc = stack.spacecraft;
  const R = sc.capsuleDiameter / 2;
  return (
    <group>
      {cyl(R, R * 0.36, at + 0.15, at + sc.capsuleHeight, mats.cm)}
      {cyl(R * 0.98, R, at, at + 0.15, mats.shield)}
      {cyl(R * 0.36, R * 0.3, at + sc.capsuleHeight, at + sc.capsuleHeight + 0.4, mats.grey)}
    </group>
  );
}

function LasMesh({ stack, mats }: { stack: Stack; mats: Mats }) {
  const sc = stack.spacecraft;
  const R = sc.capsuleDiameter / 2 + 0.06;
  const x0 = stack.cmX0;
  const top = stack.lasX1;
  const cmTop = x0 + sc.capsuleHeight + 0.6;
  return (
    <group>
      {/* boost protective cover over the crew module */}
      {cyl(R, R * 0.33, x0 - 0.1, cmTop, mats.bpc)}
      {/* abort motor with its four scarfed nozzles */}
      {cyl(0.55, 0.55, cmTop, top - 3.2, mats.white)}
      {[0, 1, 2, 3].map((i) => {
        const a = (i * Math.PI) / 2;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.8, cmTop + 1.4, Math.sin(a) * 0.8]} rotation={[Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5]} material={mats.dark}>
            <cylinderGeometry args={[0.2, 0.32, 1.1, 12, 1, true]} />
          </mesh>
        );
      })}
      {/* attitude control motor ring and the nose */}
      {cyl(0.62, 0.62, top - 3.2, top - 2.2, mats.grey)}
      {nose(0.62, top - 2.2, 2.2, mats.white)}
    </group>
  );
}

// ------------------------------------------------------------------ the whole stack
export function Rocket({ sim }: { sim: AscentSim }) {
  const mats = useMaterials();
  const root = useRef<THREE.Group>(null);
  const stageRefs = useRef<(THREE.Group | null)[]>([]);
  const units = useMemo(() => sim.stack.vehicle.stages.flatMap((s, i) => s.units.map((_, u) => ({ stage: i, unit: u }))), [sim]);
  const vapor = useRef<THREE.Mesh>(null);
  const vaporMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, roughness: 1 }), []);

  useFrame(() => {
    const g = root.current;
    if (!g) return;
    vehiclePose(sim, g.position, g.quaternion);
    // after a break-up the vehicle disappears into its fireball
    g.visible = !(sim.lostAt !== null && sim.t - sim.lostAt > 0.4 && /broke|breach/i.test(sim.lostReason));
    units.forEach((u, i) => {
      const ref = stageRefs.current[i];
      if (!ref) return;
      const st = sim.stages[u.stage];
      ref.visible = st.attached || st.stuckUnit === u.unit;
    });
    // Prandtl–Glauert condensation collar through the transonic region in humid Florida air
    if (vapor.current) {
      const m = env.mach;
      const strength = Math.max(0, 1 - Math.abs(m - 1.0) / 0.12) * Math.max(0, 1 - sim.altitude / 14_000);
      vaporMat.opacity = strength * 0.55;
      vapor.current.visible = strength > 0.01;
    }
  });

  const stack = sim.stack;
  const parts = useMemo(() => ({
    fairing: () => sim.payload.fairing,
    las: () => sim.payload.las,
    sm: () => sim.payload.sm,
    cm: () => sim.payload.cm,
  }), [sim]);
  const coreTop = stack.vehicle.stages[1].x1;
  return (
    <>
      <group ref={root}>
        {units.map((u, i) => (
          <group key={i} ref={(el) => { stageRefs.current[i] = el; }}>
            <StageUnit sim={sim} stageIndex={u.stage} unit={u.unit} mats={mats} />
            {u.unit === 0 && <Adapters sim={sim} stageId={stack.vehicle.stages[u.stage].id} mats={mats} />}
          </group>
        ))}
        <SpacecraftParts stack={stack} mats={mats} parts={parts} />
        <mesh ref={vapor} position={[0, coreTop - 6, 0]} material={vaporMat} renderOrder={5}>
          <cylinderGeometry args={[stack.vehicle.stages[1].radius + 2.5, stack.vehicle.stages[1].radius + 9, 22, 40, 1, true]} />
        </mesh>
      </group>
      <DebrisField sim={sim} mats={mats} />
      <AbortCapsule sim={sim} mats={mats} />
    </>
  );
}

function DebrisField({ sim, mats }: { sim: AscentSim; mats: Mats }) {
  // a fixed pool sized for every separation a flight can have
  const pool = useMemo(() => {
    const out: { kind: Debris['kind']; stage: number; unit: number }[] = [];
    sim.stack.vehicle.stages.forEach((s, i) => s.units.forEach((_, u) => { if (s.role !== 'upper') out.push({ kind: 'stage', stage: i, unit: u }); }));
    out.push({ kind: 'fairing', stage: -1, unit: 0 }, { kind: 'las', stage: -1, unit: 0 });
    return out;
  }, [sim]);
  return (
    <group>
      {pool.map((p, k) => (
        <DebrisPiece key={k} sim={sim} kind={p.kind} stage={p.stage} unit={p.unit} mats={mats} />
      ))}
    </group>
  );
}

/** A separated piece, following whichever debris record matches it. */
function DebrisPiece({ sim, kind, stage, unit, mats }: { sim: AscentSim; kind: Debris['kind']; stage: number; unit: number; mats: Mats }) {
  const ref = useRef<THREE.Group>(null);
  const s = stage >= 0 ? sim.stack.vehicle.stages[stage] : null;
  const center = s ? bodyToModel((s.x0 + s.x1) / 2, s.units[unit][0], s.units[unit][1]) : kind === 'las' ? bodyToModel(sim.stack.cmX0 + 5, 0, 0) : bodyToModel(sim.stack.smX0 + 2, 0, 0);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const d = sim.debris.find((x) => x.kind === kind && x.stage === stage && x.unit === unit);
    g.visible = !!d && sim.t - d.t0 < 600;
    if (!d) return;
    toScene(sim.toEcef(d.r), g.position);
    attitudeToScene(sim.qToEcef(d.q), g.quaternion);
  });
  return (
    <group ref={ref} visible={false}>
      <group position={[-center[0], -center[1], -center[2]]}>
        {s && (
          <group position={[bodyToModel(0, s.units[unit][0], s.units[unit][1])[0], 0, bodyToModel(0, s.units[unit][0], s.units[unit][1])[2]]}>
            <StageBody s={s} mats={mats} />
          </group>
        )}
        {s && sim.engines.filter((e) => e.stage === stage && e.unit === unit).map((e, i) => {
          const n = nozzleOf(e.type);
          const [mx, my, mz] = bodyToModel(e.at[0], e.at[1], e.at[2]);
          return <mesh key={i} position={[mx, my, mz]} material={mats.nozzle}><latheGeometry args={[nozzleProfile(n.L, n.re), 20]} /></mesh>;
        })}
        {kind === 'las' && <LasMesh stack={sim.stack} mats={mats} />}
        {kind === 'fairing' && [0, 1, 2].map((i) => (
          <mesh key={i} position={[Math.cos((i * 2 * Math.PI) / 3) * 3, (sim.stack.smX0 + sim.stack.cmX0) / 2, Math.sin((i * 2 * Math.PI) / 3) * 3]} rotation-y={(i * Math.PI * 2) / 3} material={mats.white}>
            <cylinderGeometry args={[sim.stack.spacecraft.capsuleDiameter / 2 + 0.05, sim.stack.spacecraft.capsuleDiameter / 2 + 0.05, sim.stack.cmX0 - sim.stack.smX0, 24, 1, true, 0.02, (Math.PI * 2) / 3 - 0.04]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** The crew module (with the tower while it is attached) after an abort, and its parachutes. */
function AbortCapsule({ sim, mats }: { sim: AscentSim; mats: Mats }) {
  const ref = useRef<THREE.Group>(null);
  const tower = useRef<THREE.Group>(null);
  const drogue = useRef<THREE.Group>(null);
  const mains = useRef<THREE.Group>(null);
  const motor = useRef<THREE.Group>(null);
  const motorMat = useMemo(() => makePlumeMaterial('solid'), []);
  const stack = sim.stack;
  const h = stack.spacecraft.capsuleHeight;
  useFrame(() => {
    const g = ref.current;
    const a = sim.abort;
    if (!g) return;
    g.visible = !!a && a.phase !== 'landed';
    if (!a) return;
    toScene(sim.toEcef(a.r), g.position);
    // orientation from the capsule axis (apex direction)
    const ax = vnorm(a.axis);
    let side: V3 = vcross(ax, [0, 0, 1]);
    if (Math.hypot(...side) < 1e-3) side = [1, 0, 0];
    side = vnorm(side);
    const z = vcross(ax, side);
    const q = qFromAxes(ax, side, z);
    attitudeToScene(sim.qToEcef(q), g.quaternion);
    if (tower.current) tower.current.visible = a.lasOn;
    if (drogue.current) drogue.current.visible = a.phase === 'drogue';
    if (mains.current) {
      mains.current.visible = a.phase === 'main';
      const f = Math.min(1, a.mainArea / 2300);
      mains.current.scale.setScalar(0.25 + 0.75 * f);
    }
    if (motor.current) {
      motor.current.visible = a.phase === 'motor' && a.t < 4;
      motorMat.uniforms.uLevel.value = 1;
      motorMat.uniforms.uLength.value = 18;
      motorMat.uniforms.uRadius.value = 0.5;
      motorMat.uniforms.uExpand.value = Math.min(1, 1 - env.pressure);
    }
  });
  const lasLocal = useMemo(() => -stack.cmX0, [stack]);
  return (
    <group ref={ref} visible={false}>
      <group position={[0, lasLocal, 0]}>
        <CrewModuleMesh stack={stack} mats={mats} />
        <group ref={tower}>
          <LasMesh stack={stack} mats={mats} />
          <group ref={motor} position={[0, stack.cmX0 + h + 2, 0]}>
            {[0, 1, 2, 3].map((i) => {
              const a = (i * Math.PI) / 2;
              return (
                <group key={i} position={[Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9]} rotation={[Math.sin(a) * 2.3, 0, -Math.cos(a) * 2.3]}>
                  <mesh geometry={plumeGeo} material={motorMat} frustumCulled={false} />
                </group>
              );
            })}
          </group>
        </group>
      </group>
      <group ref={drogue} position={[0, h + 14, 0]}>
        {[-1.6, 1.6].map((x) => (
          <mesh key={x} position={[x, 0, 0]} material={mats.chuteRed}>
            <sphereGeometry args={[3.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
          </mesh>
        ))}
      </group>
      <group ref={mains} position={[0, h + 40, 0]}>
        {[0, 1, 2].map((i) => {
          const a = (i * Math.PI * 2) / 3;
          return (
            <group key={i}>
              <mesh position={[Math.cos(a) * 16, 0, Math.sin(a) * 16]} rotation={[Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3]} material={i % 2 ? mats.chuteRed : mats.chute}>
                <sphereGeometry args={[17, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2.2]} />
              </mesh>
              {/* risers from the capsule's apex to the canopy skirt */}
              {[-1, 1].map((k) => {
                const sk = new THREE.Vector3(Math.cos(a) * 16 + Math.cos(a + k * 0.9) * 15, -1, Math.sin(a) * 16 + Math.sin(a + k * 0.9) * 15);
                const base = new THREE.Vector3(0, -38, 0);
                const mid = sk.clone().add(base).multiplyScalar(0.5);
                const len = sk.distanceTo(base);
                const dir = sk.clone().sub(base).normalize();
                return (
                  <mesh key={k} position={mid} quaternion={new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)} material={mats.dark}>
                    <cylinderGeometry args={[0.06, 0.06, len, 4]} />
                  </mesh>
                );
              })}
            </group>
          );
        })}
      </group>
    </group>
  );
}

/** Engine state for the effects: positions of the nozzle exits in the scene. */
export function nozzleExitScene(sim: AscentSim, e: EngineRun, out: THREE.Vector3): THREE.Vector3 {
  const n = nozzleOf(e.type);
  const pose = sim.pose();
  const pos = toScene(pose.origin, new THREE.Vector3());
  const q = attitudeToScene(pose.q, new THREE.Quaternion());
  const [mx, my, mz] = bodyToModel(e.at[0] - n.L, e.at[1], e.at[2]);
  return out.set(mx, my, mz).applyQuaternion(q).add(pos);
}

export { dirToScene };
