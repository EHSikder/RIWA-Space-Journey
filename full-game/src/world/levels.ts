import { NODES, segmentClear, zoneAt } from './layout';
import { surfaceY, type NavNode, type Surface } from './build/stands';

/**
 * Walking on more than one level: the floor, stand platforms, stair flights, the crew cabin floor.
 * A person can step up or down STEP at a time (stairs are ramps), never walks off an edge (railings),
 * and cannot pass under anything lower than HEAD.
 */
export const STEP = 0.45;
export const HEAD = 1.85;

export interface RoundSolid {
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
}

interface World {
  surfaces: Surface[];
  obstacles: Surface[];
  solids: RoundSolid[];
  nav: NavNode[];
  links: [NavNode, NavNode][];
}

let world: World = { surfaces: [], obstacles: [], solids: [], nav: [], links: [] };
let graph: { nodes: NavNode[]; edges: number[][] } | null = null;
let key = '';

/** Replaces the dynamic part of the world (stands, platforms, spacecraft) when the build changes. */
export function setLevels(next: World, version: string) {
  if (version === key) return;
  key = version;
  world = next;
  graph = null;
}

export const currentSolids = () => world.solids;
export const currentSurfaces = () => world.surfaces;

/** Height the player stands on at (x, z), coming from height y; null = edge / nothing to stand on. */
export function supportAt(x: number, z: number, y: number): number | null {
  let best: number | null = null;
  if (zoneAt(x, z) && Math.abs(y) <= STEP) best = 0;
  for (const s of world.surfaces) {
    const h = surfaceY(s, x, z);
    if (h === null || h > y + STEP || h < y - STEP) continue;
    if (best === null || h > best) best = h;
  }
  return best;
}

/** True when something low hangs over (x, z) for a person standing at y. */
export function overhead(x: number, z: number, y: number): boolean {
  for (const list of [world.surfaces, world.obstacles])
    for (const s of list) {
      const h = surfaceY(s, x, z);
      if (h !== null && h > y + STEP && h < y + HEAD) return true;
    }
  return false;
}

/** Tries to move to (nx, nz); slides along edges by trying each axis alone. */
export function stepTo(x: number, z: number, y: number, nx: number, nz: number): [number, number, number] {
  for (const [tx, tz] of [[nx, nz], [nx, z], [x, nz]] as [number, number][]) {
    const h = supportAt(tx, tz, y);
    if (h !== null && !overhead(tx, tz, h) && !inSolid(tx, tz, h)) return [tx, tz, h];
  }
  const h = supportAt(x, z, y);
  return [x, z, h ?? y];
}

function inSolid(x: number, z: number, y: number, r = 0.3): boolean {
  for (const c of world.solids) if (y + 1.8 > c.y0 && y < c.y1 && Math.hypot(x - c.x, z - c.z) < c.r + r) return true;
  return false;
}

/** Pushes the player out of round solids at their level (tanks, engine, spacecraft walls). */
export function pushOutSolids(x: number, z: number, y: number, r = 0.32): [number, number] {
  for (const c of world.solids) {
    if (!(y + 1.8 > c.y0 && y < c.y1)) continue;
    const dx = x - c.x, dz = z - c.z;
    const d = Math.hypot(dx, dz);
    const min = c.r + r;
    if (d < min && d > 1e-6) {
      x = c.x + (dx / d) * min;
      z = c.z + (dz / d) * min;
    }
  }
  return [x, z];
}

// ------------------------------------------------------------------ navigation across levels
/** Clear walk at constant height y from a to b (supports everywhere, nothing overhead, no walls). */
function walkable(a: NavNode, b: NavNode): boolean {
  if (Math.abs(a.y - b.y) > 1e-6) return false;
  const y = a.y;
  if (y < 0.01 && !segmentClear(a.x, a.z, b.x, b.z, 0.3)) return false;
  const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.35));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    const h = supportAt(x, z, y);
    if (h === null || Math.abs(h - y) > 0.05 || overhead(x, z, y) || inSolid(x, z, y, 0.25)) return false;
  }
  return true;
}

function buildGraph() {
  const nodes: NavNode[] = [...NODES.map(([x, z]) => ({ x, z, y: 0 })), ...world.nav];
  const edges: number[][] = nodes.map(() => []);
  const join = (i: number, j: number) => {
    if (!edges[i].includes(j)) edges[i].push(j);
    if (!edges[j].includes(i)) edges[j].push(i);
  };
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      if (Math.abs(a.y - b.y) > 1e-6 || Math.hypot(a.x - b.x, a.z - b.z) > (a.y < 0.01 ? 24 : 7)) continue;
      if (walkable(a, b)) join(i, j);
    }
  const idx = (n: NavNode) => nodes.findIndex((m) => m === n || (Math.abs(m.x - n.x) < 1e-6 && Math.abs(m.z - n.z) < 1e-6 && Math.abs(m.y - n.y) < 1e-6));
  for (const [a, b] of world.links) {
    const i = idx(a), j = idx(b);
    if (i >= 0 && j >= 0) join(i, j);
  }
  graph = { nodes, edges };
}

/** Shortest walk from a to b through floors, stairs and platforms. */
export function findPath3(a: NavNode, b: NavNode): NavNode[] {
  if (walkable(a, b)) return [a, b];
  if (!graph) buildGraph();
  const { nodes, edges } = graph!;
  const near = (p: NavNode) =>
    nodes.map((_n, i) => i).filter((i) => Math.abs(nodes[i].y - p.y) < 0.05 && Math.hypot(nodes[i].x - p.x, nodes[i].z - p.z) < 26 && walkable(p, { ...nodes[i], y: p.y }));
  const starts = near(a);
  const goals = new Set(near(b));
  if (!starts.length || !goals.size) return [a, b];
  const dist = new Map<number, number>();
  const prev = new Map<number, number>();
  const open = new Set<number>();
  const d3 = (p: NavNode, q: NavNode) => Math.hypot(p.x - q.x, p.z - q.z, (p.y - q.y) * 1.5);
  for (const s of starts) { dist.set(s, d3(nodes[s], a)); open.add(s); }
  let best = -1, bestCost = Infinity;
  while (open.size) {
    let u = -1, du = Infinity;
    for (const i of open) if ((dist.get(i) ?? Infinity) < du) { du = dist.get(i)!; u = i; }
    open.delete(u);
    if (goals.has(u)) {
      const total = du + d3(nodes[u], b);
      if (total < bestCost) { bestCost = total; best = u; }
    }
    if (du > bestCost) break;
    for (const v of edges[u]) {
      const nd = du + d3(nodes[u], nodes[v]);
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); open.add(v); }
    }
  }
  if (best < 0) return [a, b];
  const chain: NavNode[] = [];
  for (let n: number | undefined = best; n !== undefined; n = prev.get(n)) chain.unshift(nodes[n]);
  return [a, ...chain, b];
}

/**
 * Where to stand to work on a point at (x, y, z): the level and spot from which it is in reach,
 * closest to the point. Levels are the floor plus every walkable surface.
 */
export function workSpot(x: number, y: number, z: number, reach = 2.1): NavNode | null {
  const candidates: NavNode[] = [];
  const consider = (px: number, pz: number, h: number) => {
    const s = supportAt(px, pz, h);
    if (s === null || Math.abs(s - h) > 0.05 || overhead(px, pz, h) || inSolid(px, pz, h)) return;
    candidates.push({ x: px, z: pz, y: h });
  };
  const levels = new Set<number>([0]);
  for (const s of world.surfaces) if (s.kind !== 'ramp') levels.add(s.y);
  for (const h of levels) {
    for (let ring = 0.6; ring <= 3.6; ring += 0.5)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        consider(x + Math.cos(a) * ring, z + Math.sin(a) * ring, h);
      }
  }
  let best: NavNode | null = null, bestD = Infinity;
  for (const c of candidates) {
    const d = Math.hypot(c.x - x, c.z - z, c.y + 1.35 - y);
    if (d <= reach && d < bestD) { best = c; bestD = d; }
  }
  return best;
}
