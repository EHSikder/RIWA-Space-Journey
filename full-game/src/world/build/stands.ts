import type { CmGeom, SmGeom } from '../../game/ait/geometry';

/**
 * Work stands in the high bay: where the two modules are built, with access platforms and a switchback
 * stair tower on the north side of each. Pure geometry (metres, world frame: x east, z south, y up).
 */

export const SM_STAND = { x: 26, z: 4, deck: 3.6, radius: 4.4, hole: 1.6 };
export const CM_STAND = { x: 44, z: 4, top: 1.2, radius: 4.5 };

export type Surface =
  | { kind: 'rect'; id: string; y: number; x0: number; z0: number; x1: number; z1: number; walk?: boolean }
  | { kind: 'ring'; id: string; y: number; cx: number; cz: number; r0: number; r1: number; walk?: boolean }
  | { kind: 'ramp'; id: string; x0: number; z0: number; x1: number; z1: number; yW: number; yE: number };

export interface NavNode {
  x: number;
  z: number;
  y: number;
}

export interface Tower {
  /** Flight ramps (x from W to E; yW/yE heights at each end). */
  flights: Extract<Surface, { kind: 'ramp' }>[];
  landings: Extract<Surface, { kind: 'rect' }>[];
  bridges: Extract<Surface, { kind: 'rect' }>[];
  /** Explicit nav edges up and down the flights. */
  links: [NavNode, NavNode][];
  nodes: NavNode[];
  /** Floor point at the foot of the stairs (lane A, west end). */
  foot: NavNode;
}

export interface Platform {
  id: string;
  y: number;
  r0: number;
  r1: number;
}

export interface StandGeom {
  id: 'sm' | 'cm';
  cx: number;
  cz: number;
  platforms: Platform[];
  tower: Tower;
  surfaces: Surface[];
  /** Non-walkable undersides (block anyone trying to walk beneath them). */
  obstacles: Surface[];
  nav: NavNode[];
  navLinks: [NavNode, NavNode][];
}

const LANE = 1.4;
const RUN = 3.6;
const LAND = 1.2;

/** Switchback stair tower north of a stand, rising through `levels` (first is the floor, 0). */
function tower(cx: number, innerZ: number, levels: number[], id: string): Tower {
  const zB1 = innerZ, zB0 = innerZ - LANE, zA1 = zB0, zA0 = zB0 - LANE;
  const xW = cx - RUN / 2, xE = cx + RUN / 2;
  const flights: Tower['flights'] = [];
  const landings: Tower['landings'] = [];
  const links: [NavNode, NavNode][] = [];
  const nodes: NavNode[] = [];
  for (let i = 0; i < levels.length - 1; i++) {
    const eastward = i % 2 === 0;
    const [z0, z1] = eastward ? [zA0, zA1] : [zB0, zB1];
    const [lo, hi] = [levels[i], levels[i + 1]];
    flights.push({ kind: 'ramp', id: `${id}-f${i}`, x0: xW, x1: xE, z0, z1, yW: eastward ? lo : hi, yE: eastward ? hi : lo });
    const zm = (z0 + z1) / 2;
    const a = { x: eastward ? xW - 0.3 : xE + 0.3, z: zm, y: lo };
    const b = { x: eastward ? xE + 0.3 : xW - 0.3, z: zm, y: hi };
    if (i === 0) a.x = xW - 0.6;
    links.push([a, b]);
    nodes.push(a, b);
    landings.push({ kind: 'rect', id: `${id}-l${i}`, y: hi, x0: eastward ? xE : xW - LAND, x1: eastward ? xE + LAND : xW, z0: zA0, z1: zB1 });
  }
  return { flights, landings, bridges: [], links, nodes, foot: { x: xW - 0.6, z: (zA0 + zA1) / 2, y: 0 } };
}

/** Ring platforms needed to reach `topY` (world) from a first level at `firstY`. */
function levelsUpTo(firstY: number, topY: number, spacing: number): number[] {
  const out = [firstY];
  while (out[out.length - 1] + 2.55 < topY) out.push(out[out.length - 1] + spacing);
  return out;
}

export function smStand(g: SmGeom): StandGeom {
  const { x: cx, z: cz, deck, radius } = SM_STAND;
  const topY = deck + g.L + g.adapterH + 0.6;
  const heights = levelsUpTo(deck, topY, 2.0);
  const platforms: Platform[] = heights.map((y, i) => ({ id: `sm-p${i}`, y, r0: i === 0 ? SM_STAND.hole : g.R + 0.4, r1: radius }));
  // stair landings alternate W/E: floor → 1.8 (E) → deck 3.6 (W) → 5.6 (E) → …
  const levels = [0, deck / 2, ...heights];
  const t = tower(cx, cz - radius - 0.1, levels, 'smt');
  const ringEdge = (dx: number) => cz - Math.sqrt(Math.max(0, radius * radius - dx * dx));
  // bridge each platform level from its landing to the ring
  for (let i = 1; i < t.landings.length; i++) {
    const l = t.landings[i];
    const dx = Math.min(Math.abs(l.x0 - cx), Math.abs(l.x1 - cx));
    t.bridges.push({ kind: 'rect', id: `smt-b${i}`, y: l.y, x0: l.x0, x1: l.x1, z0: l.z1 - 0.01, z1: ringEdge(dx) + 0.3 });
  }
  return finish('sm', cx, cz, platforms, t);
}

export function cmStand(c: CmGeom): StandGeom {
  const { x: cx, z: cz, top, radius } = CM_STAND;
  const p1 = top + c.floorY;
  const p2 = Math.max(p1 + 1.6, top + c.H - 1.15);
  const platforms: Platform[] = [
    { id: 'cm-p0', y: p1, r0: c.Rb + 0.3, r1: radius },
    { id: 'cm-p1', y: p2, r0: c.outerR(p2 - top) + 0.3, r1: radius },
  ];
  const t = tower(cx, cz - radius - 0.1, [0, p1, p2], 'cmt');
  const ringEdge = (dx: number) => cz - Math.sqrt(Math.max(0, radius * radius - dx * dx));
  for (const l of t.landings) {
    const dx = Math.min(Math.abs(l.x0 - cx), Math.abs(l.x1 - cx));
    t.bridges.push({ kind: 'rect', id: `cmt-b${l.id}`, y: l.y, x0: l.x0, x1: l.x1, z0: l.z1 - 0.01, z1: ringEdge(dx) + 0.3 });
  }
  return finish('cm', cx, cz, platforms, t);
}

function finish(id: 'sm' | 'cm', cx: number, cz: number, platforms: Platform[], t: Tower): StandGeom {
  const surfaces: Surface[] = [
    ...platforms.map((p) => ({ kind: 'ring' as const, id: p.id, y: p.y, cx, cz, r0: p.r0, r1: p.r1 })),
    ...t.flights,
    ...t.landings,
    ...t.bridges,
  ];
  // ring nav nodes: 8 per platform at mid radius, plus a node where each bridge meets its ring
  const nav: NavNode[] = [...t.nodes];
  const navLinks: [NavNode, NavNode][] = [...t.links];
  for (const p of platforms) {
    const rm = (p.r0 + p.r1) / 2;
    const ring = Array.from({ length: 8 }, (_, k) => ({ x: cx + rm * Math.cos((k * Math.PI) / 4), z: cz + rm * Math.sin((k * Math.PI) / 4), y: p.y }));
    nav.push(...ring);
    ring.forEach((n, k) => navLinks.push([n, ring[(k + 1) % 8]]));
  }
  for (const b of t.bridges) {
    const bx = (b.x0 + b.x1) / 2;
    const landing = { x: bx, z: (t.landings[0].z0 + t.landings[0].z1) / 2, y: b.y };
    const end = { x: bx, z: b.z1 - 0.2, y: b.y };
    nav.push(landing, end);
    navLinks.push([landing, end]);
    // join the landing to the flight ends at that height
    for (const [a, c] of t.links) for (const n of [a, c]) if (Math.abs(n.y - b.y) < 1e-6 && Math.abs(n.x - bx) < 1.5) navLinks.push([n, landing]);
    const ring = nav.filter((n) => Math.abs(n.y - b.y) < 1e-6 && Math.hypot(n.x - cx, n.z - cz) > 1);
    const near = ring.sort((p, q) => Math.hypot(p.x - end.x, p.z - end.z) - Math.hypot(q.x - end.x, q.z - end.z)).slice(0, 2);
    for (const n of near) if (n !== end) navLinks.push([end, n]);
  }
  const obstacles: Surface[] = [];
  return { id, cx, cz, platforms, tower: t, surfaces, obstacles, nav, navLinks };
}

/** Height of a surface at (x, z), or null if outside it. */
export function surfaceY(s: Surface, x: number, z: number): number | null {
  switch (s.kind) {
    case 'rect':
      return x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 ? s.y : null;
    case 'ring': {
      const r = Math.hypot(x - s.cx, z - s.cz);
      return r >= s.r0 && r <= s.r1 ? s.y : null;
    }
    case 'ramp': {
      if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) return null;
      const t = (x - s.x0) / (s.x1 - s.x0);
      return s.yW + (s.yE - s.yW) * t;
    }
  }
}
