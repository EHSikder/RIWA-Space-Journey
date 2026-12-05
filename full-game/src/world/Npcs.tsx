import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { mountOf, woHours } from '../game/ait/engine';
import { fillDraft } from '../game/draft';
import { planOf, useGame } from '../game/store';
import type { NavNode } from './build/stands';
import { itemFrame, worldPoint } from './build/poses';
import { Character, newBody, type Anim, type Body, type Look } from './Character';
import { QA_DESK, STORES, WO_DESK } from './layout';
import { findPath3, workSpot } from './levels';
import { player } from './playerState';

/**
 * Colleagues who move: the QA inspector walks to wherever you call her from and inspects the job; each
 * technician with an assigned order draws the part at stores, carries it to the stand and works on it.
 */

const WALK = 1.35;

interface Walker {
  body: Body;
  path: NavNode[];
  /** Where the current path leads (to know when to re-plan). */
  goal: NavNode | null;
  arrived: boolean;
}

const newWalker = (x: number, z: number, yaw: number): Walker => ({ body: newBody(x, 0, z, yaw), path: [], goal: null, arrived: true });

/** Moves a walker toward a goal along the level-aware path; returns true when there. */
function walkTo(w: Walker, goal: NavNode, dt: number, workAnim: Anim = 'idle'): boolean {
  const b = w.body;
  if (!w.goal || Math.hypot(w.goal.x - goal.x, w.goal.z - goal.z, w.goal.y - goal.y) > 0.3) {
    w.goal = goal;
    w.path = findPath3({ x: b.x, z: b.z, y: b.y }, goal).slice(1);
    w.arrived = false;
  }
  let step = WALK * dt;
  while (w.path.length && step > 0) {
    const n = w.path[0];
    const d = Math.hypot(n.x - b.x, n.z - b.z, n.y - b.y);
    if (d < 1e-3) { w.path.shift(); continue; }
    const k = Math.min(1, step / d);
    const dx = n.x - b.x, dz = n.z - b.z;
    if (Math.hypot(dx, dz) > 1e-3) b.yaw = Math.atan2(-dx, -dz);
    b.x += (n.x - b.x) * k;
    b.y += (n.y - b.y) * k;
    b.z += (n.z - b.z) * k;
    step -= d * k;
    if (k >= 1) w.path.shift();
  }
  w.arrived = w.path.length === 0;
  b.anim = w.arrived ? workAnim : 'walk';
  b.rate = 1;
  return w.arrived;
}

const face = (w: Walker, x: number, z: number) => {
  w.body.yaw = Math.atan2(-(x - w.body.x), -(z - w.body.z));
};

function QaInspector() {
  const home = useMemo<NavNode>(() => ({ x: QA_DESK.x - 0.9, z: QA_DESK.z + 0.4, y: 0 }), []);
  const w = useRef(newWalker(home.x, home.z, -Math.PI / 2));
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const call = useGame.getState().qaCall;
    if (call) {
      // stop a step away from you, then look the job over
      const dx = w.current.body.x - player.x, dz = w.current.body.z - player.z;
      const d = Math.hypot(dx, dz) || 1;
      const goal = { x: player.x + (dx / d) * 1.2, z: player.z + (dz / d) * 1.2, y: player.y };
      if (walkTo(w.current, goal, dt, 'interact')) face(w.current, player.x, player.z);
    } else if (walkTo(w.current, home, dt, 'idle')) w.current.body.yaw = -Math.PI / 2;
  });
  return <Character body={w.current.body} look="qa" />;
}

const TECH_HOMES: NavNode[] = [
  { x: WO_DESK.x + 1.6, z: WO_DESK.z - 1.6, y: 0 },
  { x: WO_DESK.x + 1.6, z: WO_DESK.z + 1.4, y: 0 },
  { x: WO_DESK.x + 2.6, z: WO_DESK.z - 0.2, y: 0 },
];

function Technician({ index }: { index: number }) {
  const home = TECH_HOMES[index];
  const w = useRef(newWalker(home.x, home.z, -Math.PI / 2));
  const spot = useRef<{ wo: string; at: NavNode; look: NavNode } | null>(null);
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const g = useGame.getState();
    const t = g.techs[index];
    if (!t?.wo) {
      spot.current = null;
      w.current.body.carry = false;
      if (walkTo(w.current, home, dt, 'talk')) w.current.body.yaw = Math.PI / 2;
      return;
    }
    const plan = planOf(g.draft);
    const d = plan.byId[t.wo];
    if (!d) return;
    // where on the spacecraft the job is, and where to stand for it
    if (!spot.current || spot.current.wo !== t.wo) {
      const design = fillDraft(g.draft);
      const st = g.ait.items[t.wo];
      const mount = mountOf(d, st) ?? d.mounts[0];
      const f = itemFrame(plan, g.ait, design, d, mount);
      const p = f ? worldPoint(f.origin, f.mount, [0.2, 0.4, 0]) : [home.x, 0, home.z];
      const at = workSpot(p[0], p[1], p[2], 2.2) ?? { x: p[0], z: p[2], y: 0 };
      spot.current = { wo: t.wo, at, look: { x: p[0], y: p[1], z: p[2] } };
    }
    const total = woHours(d) * 1.25 + 1;
    const start = t.doneAt - total;
    const f = Math.min(1, Math.max(0, (g.ait.clock - start) / total));
    const counter = { x: STORES.counter.x, z: STORES.counter.z + 1.0, y: 0 };
    if (f < 0.12 && d.carry === 'hand') {
      w.current.body.carry = false;
      walkTo(w.current, counter, dt, 'pickup');
    } else {
      w.current.body.carry = d.carry === 'hand' && !w.current.arrived;
      const there = walkTo(w.current, spot.current.at, dt, spot.current.look.y < spot.current.at.y + 0.7 ? 'kneel' : 'interact');
      if (there) face(w.current, spot.current.look.x, spot.current.look.z);
    }
  });
  const look: Look = 'tech';
  return <Character body={w.current.body} look={look} />;
}

export function Npcs() {
  return (
    <>
      <QaInspector />
      {[0, 1, 2].map((i) => <Technician key={i} index={i} />)}
    </>
  );
}
