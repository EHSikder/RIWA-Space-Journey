import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { isPlaced, type Ait } from '../../game/ait/engine';
import { cmGeom, smGeom } from '../../game/ait/geometry';
import type { Plan } from '../../game/ait/types';
import { fillDraft } from '../../game/draft';
import { planOf, useGame } from '../../game/store';
import type { Design } from '../../sim/design/design';
import { setLevels, type RoundSolid } from '../levels';
import { usePbr } from '../materials';
import { player } from '../playerState';
import { cmStand, CM_STAND, smStand, SM_STAND, type StandGeom, type Surface } from './stands';
import { siteOrigin } from './poses';
import { isHorizontal, SITE_SURFACES } from '../siteLayout';
import type { Site } from '../../game/ait/campaign';

const RAIL_H = 1.05;

export function useStandMats() {
  // open grating lets light through: no shadows from the decks, a light galvanised finish
  const grating = usePbr('metal_plate', [3, 3], { color: '#e3e7ec', metalness: 0.5 });
  return useMemo(
    () => ({
      grating,
      steel: new THREE.MeshStandardMaterial({ color: '#7d8590', roughness: 0.45, metalness: 0.8 }),
      rail: new THREE.MeshStandardMaterial({ color: '#e8b923', roughness: 0.5, metalness: 0.3 }),
      kick: new THREE.MeshStandardMaterial({ color: '#d7dbe0', roughness: 0.5, metalness: 0.5 }),
    }),
    [grating],
  );
}
export type StandMats = ReturnType<typeof useStandMats>;

export function RingDeck({ cx, cz, y, r0, r1, mats, gapAngles = [] }: { cx: number; cz: number; y: number; r0: number; r1: number; mats: StandMats; gapAngles?: [number, number][] }) {
  const geo = useMemo(() => {
    const s = new THREE.Shape();
    s.absarc(0, 0, r1, 0, Math.PI * 2, false);
    const h = new THREE.Path();
    h.absarc(0, 0, r0, 0, Math.PI * 2, true);
    s.holes.push(h);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false, curveSegments: 72 });
    g.rotateX(-Math.PI / 2);
    return g;
  }, [r0, r1]);
  // railing posts on the outer edge, skipping the stair bridges
  const posts = useMemo(() => {
    const out: number[] = [];
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      if (gapAngles.some(([a0, a1]) => angleIn(a, a0, a1))) continue;
      out.push(a);
    }
    return out;
  }, [gapAngles]);
  return (
    <group position={[cx, y - 0.12, cz]}>
      <mesh geometry={geo} material={mats.grating} receiveShadow />
      {posts.map((a) => (
        <mesh key={a} material={mats.rail} position={[Math.cos(a) * (r1 - 0.05), 0.12 + RAIL_H / 2, Math.sin(a) * (r1 - 0.05)]}>
          <cylinderGeometry args={[0.022, 0.022, RAIL_H, 6]} />
        </mesh>
      ))}
      {[0.55, RAIL_H].map((h) => (
        <mesh key={h} material={mats.rail} position={[0, 0.12 + h, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[r1 - 0.05, 0.02, 6, 96, Math.PI * 2]} />
        </mesh>
      ))}
      <mesh material={mats.kick} position={[0, 0.2, 0]}>
        <cylinderGeometry args={[r0 + 0.02, r0 + 0.02, 0.16, 72, 1, true]} />
      </mesh>
    </group>
  );
}

const angleIn = (a: number, a0: number, a1: number) => {
  const n = (x: number) => ((x % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const d = n(a - a0), w = n(a1 - a0);
  return d <= w;
};

export function Rect({ s, mats }: { s: Extract<Surface, { kind: 'rect' }>; mats: StandMats }) {
  return (
    <mesh material={mats.grating} position={[(s.x0 + s.x1) / 2, s.y - 0.06, (s.z0 + s.z1) / 2]} receiveShadow>
      <boxGeometry args={[s.x1 - s.x0, 0.12, s.z1 - s.z0]} />
    </mesh>
  );
}

/** A flight of stairs drawn as treads on two stringers, with handrails. */
export function Flight({ s, mats }: { s: Extract<Surface, { kind: 'ramp' }>; mats: StandMats }) {
  const run = s.x1 - s.x0, rise = s.yE - s.yW;
  const n = Math.max(6, Math.round(Math.abs(rise) / 0.18));
  const zm = (s.z0 + s.z1) / 2, w = s.z1 - s.z0;
  const ang = Math.atan2(rise, run);
  const len = Math.hypot(run, rise);
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const t = (i + 0.5) / n;
        return (
          <mesh key={i} material={mats.grating} position={[s.x0 + run * t, s.yW + rise * t - 0.03, zm]}>
            <boxGeometry args={[run / n + 0.02, 0.04, w - 0.1]} />
          </mesh>
        );
      })}
      {[s.z0 + 0.04, s.z1 - 0.04].map((z) => (
        <group key={z}>
          <mesh material={mats.steel} position={[(s.x0 + s.x1) / 2, (s.yW + s.yE) / 2 - 0.12, z]} rotation={[0, 0, ang]}>
            <boxGeometry args={[len, 0.2, 0.05]} />
          </mesh>
          <mesh material={mats.rail} position={[(s.x0 + s.x1) / 2, (s.yW + s.yE) / 2 + RAIL_H, z]} rotation={[0, 0, ang]}>
            <boxGeometry args={[len, 0.04, 0.04]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function StandTower({ g, mats }: { g: StandGeom; mats: StandMats }) {
  const t = g.tower;
  const xs = [Math.min(...t.landings.map((l) => l.x0)), Math.max(...t.landings.map((l) => l.x1))];
  const zs = [t.landings[0].z0, t.landings[0].z1];
  const top = Math.max(...t.landings.map((l) => l.y));
  return (
    <group>
      {t.flights.map((f) => <Flight key={f.id} s={f} mats={mats} />)}
      {t.landings.map((l) => <Rect key={l.id} s={l} mats={mats} />)}
      {t.bridges.map((b) => <Rect key={b.id} s={b} mats={mats} />)}
      {/* columns at the tower corners */}
      {[Math.min(...xs), Math.max(...xs)].flatMap((x) => zs.map((z) => (
        <mesh key={`${x}${z}`} material={mats.steel} position={[x, top / 2, z]} castShadow>
          <boxGeometry args={[0.14, top, 0.14]} />
        </mesh>
      )))}
    </group>
  );
}

/** Where the bridges meet a ring (angle range to leave the railing open). */
function bridgeGaps(g: StandGeom, y: number): [number, number][] {
  return g.tower.bridges
    .filter((b) => Math.abs(b.y - y) < 1e-6)
    .map((b) => {
      const a0 = Math.atan2(b.z1 - g.cz, b.x0 - g.cx), a1 = Math.atan2(b.z1 - g.cz, b.x1 - g.cx);
      return [Math.min(a0, a1) - 0.08, Math.max(a0, a1) + 0.08] as [number, number];
    });
}

function SmStandMesh({ g, mats }: { g: StandGeom; mats: StandMats }) {
  return (
    <group>
      {g.platforms.map((p) => (
        <RingDeck key={p.id} cx={g.cx} cz={g.cz} y={p.y} r0={p.r0} r1={p.r1} mats={mats} gapAngles={bridgeGaps(g, p.y)} />
      ))}
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const top = g.platforms[g.platforms.length - 1].y;
        return (
          <mesh key={i} material={mats.steel} position={[g.cx + Math.cos(a) * (SM_STAND.radius - 0.4), top / 2, g.cz + Math.sin(a) * (SM_STAND.radius - 0.4)]} castShadow>
            <boxGeometry args={[0.26, top, 0.26]} />
          </mesh>
        );
      })}
      <StandTower g={g} mats={mats} />
    </group>
  );
}

function CmStandMesh({ g, mats, retracted }: { g: StandGeom; mats: StandMats; retracted: boolean }) {
  const p2 = useRef<THREE.Group>(null);
  const open = useRef(0);
  useFrame((_, dt) => {
    const target = retracted ? 1 : 0;
    open.current += Math.sign(target - open.current) * Math.min(Math.abs(target - open.current), dt * 0.6);
    if (p2.current) {
      p2.current.scale.setScalar(1 + open.current * 0.45);
      p2.current.visible = open.current < 0.98;
    }
  });
  const [lo, hi] = g.platforms;
  return (
    <group>
      {/* support ring the crew module sits on */}
      <mesh material={mats.steel} position={[g.cx, CM_STAND.top / 2, g.cz]} castShadow>
        <cylinderGeometry args={[2.3, 2.5, CM_STAND.top, 48, 1, true]} />
      </mesh>
      <mesh material={mats.kick} position={[g.cx, CM_STAND.top - 0.03, g.cz]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.25, 0.06, 8, 64]} />
      </mesh>
      <RingDeck cx={g.cx} cz={g.cz} y={lo.y} r0={lo.r0} r1={lo.r1} mats={mats} gapAngles={bridgeGaps(g, lo.y)} />
      <group ref={p2} position={[g.cx, 0, g.cz]}>
        <RingDeck cx={0} cz={0} y={hi.y} r0={hi.r0} r1={hi.r1 * 0.7} mats={mats} gapAngles={[]} />
      </group>
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        return (
          <mesh key={i} material={mats.steel} position={[g.cx + Math.cos(a) * (CM_STAND.radius - 0.4), lo.y / 2, g.cz + Math.sin(a) * (CM_STAND.radius - 0.4)]} castShadow>
            <boxGeometry args={[0.2, lo.y, 0.2]} />
          </mesh>
        );
      })}
      <StandTower g={g} mats={mats} />
    </group>
  );
}

/** The upper crew-module platform folds back whenever the crew module is lifted. */
export const cmPlatformRetracted = (ait: Ait, craneOp: boolean) => ait.cm !== 'stand' || craneOp;

/**
 * Walkable levels and solid volumes for the current build: rebuilt when the stands or the spacecraft
 * change shape (tanks close the service module; a crew module on its stand has a cabin you can enter).
 */
function computeLevels(plan: Plan, ait: Ait, design: Design, sm: StandGeom, cm: StandGeom, craneOp: boolean, site: Site) {
  const g = smGeom(design), c = cmGeom(design);
  // the stack's own origin: the stand, a test fixture, or a launch-site building (lying on its side in the hangar)
  const [ox, oy, oz] = siteOrigin(site);
  const horizontal = isHorizontal(site);
  const surfaces: Surface[] = [...sm.surfaces, ...SITE_SURFACES];
  const obstacles: Surface[] = [];
  const solids: RoundSolid[] = [];
  const placed = (id: string) => !!plan.byId[id] && isPlaced(plan.byId[id], ait.items[id]);
  const deck = SM_STAND.deck;
  // service module
  if (placed('sm.aft')) {
    const tanks = ['sm.tank1', 'sm.tank2', 'sm.tank3', 'sm.tank4'].some(placed);
    if (!tanks) {
      // the open frame: technicians stand on the bulkhead to fit the engine and its actuators
      surfaces.push({ kind: 'ring', id: 'sm-aft', y: deck + g.aftH, cx: SM_STAND.x, cz: SM_STAND.z, r0: g.holeR + 0.1, r1: g.R - 0.15 });
      for (let k = 0; k < 8; k++) if (placed(`sm.long${k + 1}`)) {
        const a = (k * Math.PI) / 4;
        solids.push({ x: SM_STAND.x + (g.R - 0.08) * Math.cos(a), z: SM_STAND.z + (g.R - 0.08) * Math.sin(a), r: 0.08, y0: deck, y1: deck + g.L });
      }
      if (placed('sm.engine')) solids.push({ x: SM_STAND.x, z: SM_STAND.z, r: 0.5, y0: deck, y1: deck + 0.9 });
    } else if (!horizontal) {
      const top = oy + g.L + (placed('sm.cma') ? g.adapterH : 0);
      solids.push({ x: ox, z: oz, r: g.R + 0.05, y0: oy, y1: top });
    }
  }
  if (placed('sm.engine') && !horizontal) {
    solids.push({ x: ox, z: oz, r: Math.max(0.6, (plan.byId['sm.engine'].dims as Record<string, number>).exitR), y0: Math.max(0, oy - deck), y1: oy });
  }
  if (ait.cm === 'stack' && !horizontal) {
    const base = oy + g.L + g.adapterH + c.shieldT;
    solids.push({ x: ox, z: oz, r: c.Rb + 0.05, y0: base - c.shieldT, y1: base + c.H });
  }
  // crew module stand: pedestal, platforms, cabin
  surfaces.push(...cm.surfaces.filter((s) => !(cmPlatformRetracted(ait, craneOp) && s.kind === 'ring' && s.id === 'cm-p1')));
  obstacles.push({ kind: 'ring', id: 'cm-pedestal', y: CM_STAND.top, cx: CM_STAND.x, cz: CM_STAND.z, r0: 0, r1: 2.6 });
  const co = plan.byId['cm.co'];
  const hatchShut = co && ait.items['cm.co'] && ait.items['cm.co'].step > co.steps.findIndex((x) => x.kind === 'hatch');
  if (placed('cm.pv') && ait.cm === 'stand' && !craneOp) {
    const y = CM_STAND.top + c.floorY;
    if (!hatchShut) {
      surfaces.push({ kind: 'ring', id: 'cabin', y, cx: CM_STAND.x, cz: CM_STAND.z, r0: 0, r1: c.interiorWalkR });
      surfaces.push({ kind: 'rect', id: 'hatch', y, x0: CM_STAND.x - c.hatchHalfW + 0.05, x1: CM_STAND.x + c.hatchHalfW - 0.05, z0: CM_STAND.z - (c.Rb + 0.5), z1: CM_STAND.z - c.interiorWalkR + 0.2 });
    }
  }
  const key = JSON.stringify([
    g.L, c.Rb, placed('sm.aft'), ['sm.tank1', 'sm.tank2', 'sm.tank3', 'sm.tank4'].some(placed), Array.from({ length: 8 }, (_, k) => placed(`sm.long${k + 1}`)),
    placed('sm.engine'), placed('sm.cma'), ait.cm, placed('cm.pv'), hatchShut, craneOp, site,
  ]);
  return { world: { surfaces, obstacles, solids, nav: [...sm.nav, ...cm.nav], links: [...sm.navLinks, ...cm.navLinks] }, key };
}

export function Stands() {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const craneJob = useGame((s) => s.craneJob);
  const plan = planOf(draft);
  const design = useMemo(() => fillDraft(draft), [draft]);
  const sm = useMemo(() => smStand(smGeom(design)), [design]);
  const cm = useMemo(() => cmStand(cmGeom(design)), [design]);
  const mats = useStandMats();
  const craneOp = craneJob?.kind === 'op';
  const site = useGame((s) => s.campaign.stackAt);
  const levels = useMemo(() => computeLevels(plan, ait, design, sm, cm, craneOp, site), [plan, ait, design, sm, cm, craneOp, site]);
  useEffect(() => {
    setLevels(levels.world, levels.key);
    // anyone left on a surface that disappeared (closed hatch, retracted platform) steps back to safety
    if (player.y > 0.3) {
      const foot = cm.tower.foot;
      const still = levels.world.surfaces.some((s) => {
        if (s.kind === 'ring') return Math.abs(s.y - player.y) < 0.05 && Math.hypot(player.x - s.cx, player.z - s.cz) >= s.r0 && Math.hypot(player.x - s.cx, player.z - s.cz) <= s.r1;
        if (s.kind === 'rect') return Math.abs(s.y - player.y) < 0.05 && player.x >= s.x0 && player.x <= s.x1 && player.z >= s.z0 && player.z <= s.z1;
        return player.x >= s.x0 && player.x <= s.x1 && player.z >= s.z0 && player.z <= s.z1;
      });
      if (!still) Object.assign(player, { x: foot.x - 0.8, z: foot.z, y: 0 });
    }
  }, [levels, cm]);
  return (
    <>
      <SmStandMesh g={sm} mats={mats} />
      <CmStandMesh g={cm} mats={mats} retracted={cmPlatformRetracted(ait, craneOp)} />
    </>
  );
}
