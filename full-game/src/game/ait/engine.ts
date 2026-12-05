import type { Design } from '../../sim/design/design';
import { computeBudgets } from '../../sim/design/budgets';
import type { GroupKey } from '../draft';
import { cmGeom, smGeom } from './geometry';
import { calExpired, SPEC, TOOL_BY_ID, VAPOR_LIMIT, type ToolId } from './tools';
import type { ItemDef, ModuleId, Mount, Plan, Point, Step, Vec3 } from './types';

/**
 * Pure rules of the build floor. The store (src/game/store.ts) holds an `Ait` and calls these to change it;
 * the world only reads. Everything that decides a defect is here so it can be tested.
 */

export type ItemStatus = 'fab' | 'stores' | 'carried' | 'crane' | 'installed';

export interface PtVal {
  /** torque/fitting/rf: N·m applied; mate/tim/tape/clamp/strap/prep: completion 0–1; lockwire: twists; bond: mΩ; leak: scc/s. */
  v: number;
  tool?: ToolId;
  /** Order in which the point was done within its step. */
  seq: number;
  ok?: boolean;
}

export interface Rework {
  id: string;
  /** Step index whose points are redone. */
  step: number;
  points: string[];
  reason: string;
  defect?: string;
}

export interface ItemState {
  status: ItemStatus;
  /** Program clock (h) when the part reaches the high bay. */
  readyAt: number;
  specKey: string;
  sn: number;
  mount: string | null;
  step: number;
  /** Point results, key `${step}:${pointId}`. */
  vals: Record<string, PtVal>;
  rework: Rework[];
  tech: string | null;
  /** Alignment error (deg) left by the last tracker session. */
  alignErr?: number;
  qaCount?: number;
}

export type DefectKind =
  | 'loose' | 'yield' | 'preload' | 'demate' | 'rfLoose' | 'tim' | 'seam' | 'clamp' | 'lockwire' | 'strap' | 'esd' | 'fod' | 'impact';

export interface Defect {
  id: string;
  item: string;
  sn: number;
  kind: DefectKind;
  point?: string;
  step?: number;
  sev: number;
  found: boolean;
  fixed: boolean;
  by: 'player' | 'tech';
  at: number;
}

export interface Fod {
  id: string;
  module: ModuleId;
  zone: string;
  pos: Vec3;
  kind: 'washer' | 'nut' | 'tie' | 'tape';
  trapped: boolean;
  seen: boolean;
}

export type CmLocation = 'stand' | 'raised' | 'stack';

export interface Ait {
  seed: number;
  /** Program clock: working hours since the campaign started (two shifts = 16 h per day). */
  clock: number;
  items: Record<string, ItemState>;
  tools: Partial<Record<ToolId, 'belt'>>;
  belt: ToolId[];
  active: number;
  wrench: Partial<Record<ToolId, number>>;
  /** Stand the wrist strap is plugged into. */
  esd: ModuleId | null;
  defects: Defect[];
  fod: Fod[];
  cm: CmLocation;
  activeWo: string | null;
  seq: number;
  ncr: string[];
  /** Receiving pallet holding each crane part (world layout ids). */
  pallets: Record<string, string>;
  /** Mirrors of the test campaign the rules need: every test passed, stack on its stand. */
  tested?: boolean;
  stackHome?: boolean;
  /** Mirror of where the integrated spacecraft is (launch-site location or a test-campaign site). */
  at?: string;
}

export const HOURS_PER_DAY = 16;

export const newAit = (seed: number): Ait => ({
  seed, clock: 0, items: {}, tools: {}, belt: [], active: 0, wrench: {}, esd: null, defects: [], fod: [], cm: 'stand',
  activeWo: null, seq: 1, ncr: [], pallets: {},
});

// ------------------------------------------------------------------ deterministic randomness
/** Hash of the game seed and a key → [0, 1). Same choices give the same outcome on reload. */
export function rand(seed: number, key: string): number {
  let h = 2166136261 ^ seed;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

// ------------------------------------------------------------------ queries
export const stepOf = (d: ItemDef, s: ItemState): Step | null => d.steps[s.step] ?? null;
export const stepDone = (s: ItemState, d: ItemDef) => s.step >= d.steps.length;
export const isComplete = (d: ItemDef, s: ItemState | undefined) => !!s && s.step >= d.steps.length && s.rework.length === 0;
export const placeIndex = (d: ItemDef) => d.steps.findIndex((x) => x.kind === 'place');
export const isPlaced = (d: ItemDef, s: ItemState | undefined) => !!s && (d.carry === 'none' || (s.status === 'installed' && (placeIndex(d) < 0 || s.step > placeIndex(d))));

export function requiresMet(plan: Plan, ait: Ait, id: string): boolean {
  return plan.byId[id].requires.every((r) => isComplete(plan.byId[r], ait.items[r]));
}

/** A zone (service-module bay, cabin) is closed once its closeout panel / hatch is on. */
export function zoneClosed(plan: Plan, ait: Ait, zone: string | undefined): boolean {
  if (!zone) return false;
  if (zone === 'cabin') {
    const co = plan.byId['cm.co'];
    const st = ait.items['cm.co'];
    if (!co || !st) return false;
    const hatch = co.steps.findIndex((s) => s.kind === 'hatch');
    return st.step > hatch;
  }
  const panel = plan.byId[`sm.panel.${zone}`];
  return !!panel && isPlaced(panel, ait.items[panel.id]);
}

export function mountOf(d: ItemDef, s: ItemState | undefined): Mount | null {
  if (d.mounts.length === 1) return d.mounts[0];
  return d.mounts.find((m) => m.id === s?.mount) ?? null;
}

/** Mounts this item can still go to: not taken by another item, zone still open. */
export function freeMounts(plan: Plan, ait: Ait, id: string): Mount[] {
  const d = plan.byId[id];
  const st = ait.items[id];
  if (st?.mount && d.mounts.length > 1) return d.mounts.filter((m) => m.id === st.mount);
  const taken = new Set<string>();
  for (const other of plan.items) {
    if (other.id === id || other.module !== d.module) continue;
    const os = ait.items[other.id];
    if (os?.mount) taken.add(os.mount);
  }
  return d.mounts.filter((m) => !taken.has(m.id) && !(d.kind !== 'shearPanel' && zoneClosed(plan, ait, m.zone)));
}

/** Equipment that still needs a bay slot. */
const needsBaySlot = (plan: Plan, ait: Ait) =>
  plan.items.filter((x) => x.module === 'sm' && x.mounts.length > 1 && x.mounts.every((m) => m.zone?.startsWith('b')) && !isPlaced(x, ait.items[x.id]) && !x.optional);

/** Why a work order cannot start yet (null = it can). */
export function blockReason(plan: Plan, ait: Ait, id: string): string | null {
  const d = plan.byId[id];
  const missing = d.requires.filter((r) => !isComplete(plan.byId[r], ait.items[r]));
  if (d.site && !missing.length && !(ait.at ?? '').startsWith(d.site)) return `Ship the spacecraft to the ${SITE_LABEL[d.site]} first`;
  if ((d.kind === 'las' || d.kind === 'final') && !missing.length && ait.tested === false) return 'Needs the test campaign: every test passed (test conductor console)';
  if ((d.kind === 'las' || d.kind === 'final') && !missing.length && ait.stackHome === false) return 'Bring the stack back to its stand first';
  if (missing.length) return `Needs: ${missing.slice(0, 3).map((r) => plan.byId[r].name).join(', ')}${missing.length > 3 ? ` +${missing.length - 3} more` : ''}`;
  if (d.kind === 'closeout' && d.module === 'sm') {
    const zone = d.mounts[0].zone!;
    const pending = needsBaySlot(plan, ait);
    const free = new Set<string>();
    for (const x of pending) for (const m of freeMounts(plan, ait, x.id)) if (m.zone !== zone) free.add(m.id);
    if (pending.length > free.size) return `${pending.length} unit${pending.length > 1 ? 's' : ''} still need bay slots: install them before closing this bay`;
  }
  if (d.mounts.length > 1 && freeMounts(plan, ait, id).length === 0) return 'No free mount left: every option is taken or closed out';
  return null;
}

const SITE_LABEL: Record<string, string> = { mppf: 'Multi-Payload Processing Facility', vab: 'Vehicle Assembly Building', hif: 'Falcon Heavy hangar', vif: 'Vertical Integration Facility' };

export type WoState = 'none' | 'fab' | 'blocked' | 'ready' | 'inwork' | 'qa' | 'done';

export function woState(plan: Plan, ait: Ait, id: string): WoState {
  const d = plan.byId[id];
  const s = ait.items[id];
  if (!d || !s) return 'none';
  if (s.status === 'fab') return 'fab';
  if (isComplete(d, s)) return 'done';
  const started = s.step > 0 || s.status === 'carried' || s.status === 'crane' || (d.carry !== 'none' && s.status === 'installed') || s.rework.length > 0;
  if (!started && blockReason(plan, ait, id)) return 'blocked';
  if (s.rework.length === 0 && stepOf(d, s)?.kind === 'qa') return 'qa';
  return started ? 'inwork' : 'ready';
}

/** What the player has to do next on an item: a rework task first, else the current step. */
export interface Task {
  step: Step;
  stepIndex: number;
  points: Point[];
  rework: Rework | null;
}

export function currentTask(d: ItemDef, s: ItemState): Task | null {
  if (s.rework.length) {
    const rw = s.rework[0];
    const step = d.steps[rw.step];
    return { step, stepIndex: rw.step, points: (step.points ?? []).filter((p) => rw.points.includes(p.id)), rework: rw };
  }
  const step = stepOf(d, s);
  if (!step) return null;
  return { step, stepIndex: s.step, points: step.points ?? [], rework: null };
}

/** Points of the current task still to do, in the order guided mode enforces. */
export function pendingPoints(d: ItemDef, s: ItemState, ait: Ait): Point[] {
  const t = currentTask(d, s);
  if (!t) return [];
  const done = (p: Point) => {
    const v = s.vals[`${t.stepIndex}:${p.id}`];
    if (!v) return false;
    if (t.rework) return (v.seq ?? 0) > reworkSeqFloor(s, t.rework);
    if (t.step.kind === 'leak' || t.step.kind === 'bond' || t.step.kind === 'vapor') return v.ok === true;
    return true;
  };
  let pts = t.points.filter((p) => !done(p));
  if (t.step.kind === 'inspect') {
    // an inspected zone still holding loose FOD keeps the step open
    if (pts.length === 0 && seenFod(ait, d).length) return [];
  }
  if (t.step.order && !t.rework) {
    const byOrder = t.step.order.map((i) => t.points[i]).filter(Boolean);
    pts = byOrder.filter((p) => pts.includes(p));
  }
  return pts;
}

/** Rework entries record the sequence counter at creation in their id: `rw<seq>-…`. */
const reworkSeqFloor = (_s: ItemState, rw: Rework) => Number(rw.id.match(/^rw(\d+)/)?.[1] ?? 0);

export const seenFod = (ait: Ait, d: ItemDef) =>
  ait.fod.filter((f) => f.seen && !f.trapped && (d.kind === 'final' ? true : f.module === d.module && f.zone === (d.mounts[0].zone ?? '')));

// ------------------------------------------------------------------ plan ↔ state
const leadHours = (d: ItemDef) => d.leadDays * HOURS_PER_DAY;

/**
 * Brings the item states in line with the plan of released subsystems: new parts go into fabrication;
 * parts whose design changed (stale spec) are scrapped and re-made unless installed; parts the design no
 * longer has disappear. Closeouts and mates (no hardware) exist as soon as anything is released.
 */
export function syncAit(ait: Ait, plan: Plan, released: Record<GroupKey, boolean>): Ait {
  const items: Record<string, ItemState> = {};
  let changed = false;
  for (const d of plan.items) {
    const s = ait.items[d.id];
    const pseudo = d.carry === 'none';
    if (pseudo) {
      items[d.id] = s ?? { status: 'installed', readyAt: 0, specKey: d.specKey, sn: 1, mount: d.mounts[0].id, step: 0, vals: {}, rework: [], tech: null };
      if (!s) changed = true;
      continue;
    }
    if (!released[d.group]) {
      if (s && s.status === 'installed') items[d.id] = s;
      else if (s) changed = true;
      continue;
    }
    if (!s) {
      items[d.id] = { status: 'fab', readyAt: ait.clock + leadHours(d), specKey: d.specKey, sn: 1, mount: d.mounts.length === 1 ? d.mounts[0].id : null, step: 0, vals: {}, rework: [], tech: null };
      changed = true;
    } else if (s.specKey !== d.specKey && s.status !== 'installed') {
      items[d.id] = { status: 'fab', readyAt: ait.clock + leadHours(d), specKey: d.specKey, sn: s.sn + 1, mount: d.mounts.length === 1 ? d.mounts[0].id : null, step: 0, vals: {}, rework: [], tech: null };
      changed = true;
    } else items[d.id] = s;
  }
  if (Object.keys(ait.items).some((k) => !items[k])) changed = true;
  return changed ? { ...ait, items } : ait;
}

/** Deliveries that have arrived by the current clock. */
export function deliver(ait: Ait): { ait: Ait; arrived: string[] } {
  const arrived: string[] = [];
  const items = { ...ait.items };
  for (const [id, s] of Object.entries(items))
    if (s.status === 'fab' && ait.clock >= s.readyAt) {
      items[id] = { ...s, status: 'stores' };
      arrived.push(id);
    }
  return arrived.length ? { ait: { ...ait, items }, arrived } : { ait, arrived };
}

// ------------------------------------------------------------------ recording work
export interface Effect {
  toast?: string;
  sound?: 'click' | 'clink' | 'stamp' | 'fail' | 'ok' | 'snap';
  /** A step finished (for quests/sound). */
  stepDone?: boolean;
}

export type Mode = 'guided' | 'expert';

const upd = (ait: Ait, id: string, s: ItemState): Ait => ({ ...ait, items: { ...ait.items, [id]: s } });

function addDefect(ait: Ait, def: Omit<Defect, 'id' | 'found' | 'fixed' | 'at'> & { found?: boolean }): Ait {
  const id = `D${String(ait.defects.length + 1).padStart(4, '0')}`;
  return { ...ait, defects: [...ait.defects, { ...def, id, found: !!def.found, fixed: false, at: ait.clock }] };
}

/** Chooses the mount for a multi-mount item (first mount-specific action decides it). */
export function chooseMount(ait: Ait, plan: Plan, id: string, mount: string): Ait {
  const s = ait.items[id];
  if (!s || s.mount === mount) return ait;
  if (!freeMounts(plan, ait, id).some((m) => m.id === mount)) return ait;
  return upd(ait, id, { ...s, mount });
}

/**
 * Records one point of work. `v` is the raw outcome of the skill action (applied torque, completion…).
 * Returns the new state and what the player should hear/see.
 */
export function recordPoint(ait: Ait, plan: Plan, id: string, pointId: string, v: number, opts: { mode: Mode; tool?: ToolId; by?: 'player' | 'tech' }): { ait: Ait; fx: Effect[] } {
  const d = plan.byId[id];
  let s = ait.items[id];
  const task = currentTask(d, s);
  if (!task) return { ait, fx: [] };
  const point = task.points.find((p) => p.id === pointId);
  if (!point) return { ait, fx: [] };
  const fx: Effect[] = [];
  const key = `${task.stepIndex}:${pointId}`;
  const seq = ait.seq;
  ait = { ...ait, seq: seq + 1 };
  const kind = task.step.kind;
  const by = opts.by ?? 'player';
  let val: PtVal = { v, tool: opts.tool, seq };

  if (kind === 'lockwire' && v > SPEC.twists[1] + 1) {
    return { ait, fx: [{ toast: `Over-twisted: the wire snapped at ${pointId}. Cut it out and redo.`, sound: 'snap' }] };
  }
  if (kind === 'leak') {
    const fitStep = d.steps.findIndex((x) => x.kind === 'fitting');
    const fit = s.vals[`${fitStep}:${pointId}`];
    const leaky = fittingLeaks(ait.seed, id, s.sn, pointId, fit, d.steps[fitStep]?.spec ?? 1);
    const reading = leaky ? 10 ** (-5.5 + rand(ait.seed, `lr${id}${pointId}${seq}`) * 1.3) : 10 ** (-9 + rand(ait.seed, `lr${id}${pointId}${seq}`) * 1.6);
    val = { v: reading, seq, ok: reading <= SPEC.leakMax };
    if (!val.ok) {
      s = { ...s, vals: { ...s.vals, [key]: val }, rework: [...s.rework, { id: `rw${seq}-leak-${pointId}`, step: fitStep, points: [pointId], reason: `Leak ${reading.toExponential(1)} scc/s at ${pointId}: re-torque the B-nut (new seal)` }] };
      fx.push({ toast: `${pointId}: ${reading.toExponential(1)} scc/s — FAIL (limit 1×10⁻⁶). Re-torque the fitting.`, sound: 'fail' });
      return { ait: upd(ait, id, s), fx };
    }
    fx.push({ toast: `${pointId}: ${reading.toExponential(1)} scc/s — pass`, sound: 'ok' });
  }
  if (kind === 'vapor') {
    // hypergol vapor at a servicing joint: a quick-disconnect not locked, a B-nut off torque, a cap off torque
    const disc = d.steps.findIndex((x) => x.kind === 'disconnect');
    const final = disc >= 0 && task.stepIndex > disc;
    const limit = task.step.spec ?? VAPOR_LIMIT.fuel;
    let leaky: boolean;
    let fixStep: number;
    if (final) {
      fixStep = d.steps.findIndex((x, i) => i > disc && x.kind === 'torque');
      const cap = s.vals[`${fixStep}:${pointId}`];
      const ratio = cap ? cap.v / (d.steps[fixStep].spec ?? 1) : 0;
      leaky = rand(ait.seed, `vf${id}${pointId}${seq}`) < (ratio < 0.85 ? 0.7 : ratio > 1.2 ? 0.35 : 0.02);
    } else if (pointId === 'HOSE') {
      fixStep = d.steps.findIndex((x) => x.kind === 'fitting');
      leaky = fittingLeaks(ait.seed, id, s.sn, pointId, s.vals[`${fixStep}:${pointId}`], d.steps[fixStep]?.spec ?? 1);
    } else {
      fixStep = d.steps.findIndex((x) => x.kind === 'qd');
      const qd = s.vals[`${fixStep}:${pointId}`];
      leaky = rand(ait.seed, `vq${id}${pointId}${seq}`) < (!qd || qd.v < 0.999 ? 0.9 : 0.02);
    }
    const r = rand(ait.seed, `vr${id}${pointId}${seq}`);
    const reading = leaky ? limit * (2 + r * 30) : limit * (0.02 + r * 0.25);
    val = { v: reading, seq, ok: reading < limit };
    const fmt = (x: number) => (x < 0.1 ? x.toFixed(3) : x.toFixed(2));
    if (!val.ok) {
      const fix = final ? 're-torque the flight cap (new seal)' : pointId === 'HOSE' ? 're-torque the hose B-nut' : 're-seat the quick-disconnect';
      s = { ...s, vals: { ...s.vals, [key]: val }, rework: [...s.rework, { id: `rw${seq}-vap-${pointId}`, step: fixStep, points: [pointId], reason: `Vapor ${fmt(reading)} ppm at ${pointId}: ${fix}` }] };
      fx.push({ toast: `${pointId}: ${fmt(reading)} ppm — ALARM (limit ${limit} ppm). Back off, ventilate, ${fix}.`, sound: 'fail' });
      return { ait: upd(ait, id, s), fx };
    }
    fx.push({ toast: `${pointId}: ${fmt(reading)} ppm — below the ${limit} ppm limit`, sound: 'ok' });
  }
  if (kind === 'bond') {
    const prepStep = d.steps.findIndex((x) => x.kind === 'prep');
    const prep = s.vals[`${prepStep}:${pointId}`];
    const good = (prep?.v ?? 0) >= 0.95 || rand(ait.seed, `bd${id}${pointId}${seq}`) < 0.3;
    const reading = good ? 0.3 + rand(ait.seed, `br${id}${pointId}${seq}`) * 1.4 : 3.5 + rand(ait.seed, `br${id}${pointId}${seq}`) * 16;
    val = { v: reading, seq, ok: reading <= SPEC.bondMaxMohm };
    if (!val.ok) {
      s = { ...s, vals: { ...s.vals, [key]: val }, rework: [...s.rework, { id: `rw${seq}-bond-${pointId}`, step: prepStep, points: [pointId], reason: `Bond ${reading.toFixed(1)} mΩ at ${pointId}: re-prep the surface to bare metal` }] };
      fx.push({ toast: `${pointId}: ${reading.toFixed(1)} mΩ — FAIL (limit ${SPEC.bondMaxMohm} mΩ). Re-prep the bonding surface.`, sound: 'fail' });
      return { ait: upd(ait, id, s), fx };
    }
    fx.push({ toast: `${pointId}: ${reading.toFixed(2)} mΩ — pass`, sound: 'ok' });
  }

  s = { ...s, vals: { ...s.vals, [key]: val } };
  ait = upd(ait, id, s);

  // FOD: a dropped washer or nut, or tie clippings from a clamp
  const mount = mountOf(d, s);
  const zone = mount?.zone;
  if (zone && d.carry !== 'none' && (kind === 'torque' || kind === 'fitting' || kind === 'clamp')) {
    const p = kind === 'clamp' ? 0.12 : opts.mode === 'expert' ? 0.009 : 0.005;
    if (rand(ait.seed, `fod${id}${pointId}${seq}`) < p) {
      const closed = d.kind === 'shearPanel';
      const r = rand(ait.seed, `fodp${id}${seq}`);
      const pos: Vec3 = mount!.pos.map((x, i) => x + (i === 1 ? -0.1 - r * 0.3 : (r - 0.5) * 0.4)) as Vec3;
      const fkind: Fod['kind'] = kind === 'clamp' ? 'tie' : r < 0.5 ? 'washer' : 'nut';
      ait = { ...ait, fod: [...ait.fod, { id: `F${ait.fod.length + 1}-${seq}`, module: d.module, zone, pos, kind: fkind, trapped: closed, seen: false }] };
      fx.push({ sound: 'clink', toast: opts.mode === 'guided' ? (kind === 'clamp' ? 'Tie clippings dropped into the bay. The closeout inspection will find them.' : closed ? 'Something fell behind the panel!' : 'A washer dropped into the bay. Find it before closeout.') : undefined });
    }
  }
  if (kind === 'inspect') {
    const fod = ait.fod.map((f) => (!f.trapped && (d.kind === 'final' || (f.module === d.module && f.zone === (d.mounts[0].zone ?? ''))) ? { ...f, seen: true } : f));
    ait = { ...ait, fod };
  }
  if (kind === 'torque' || kind === 'fitting' || kind === 'rf') fx.push({ sound: 'click' });

  const before = ait.items[id].step + ait.items[id].rework.length * 1000;
  ait = settle(ait, plan, id, opts.mode, by);
  const after = ait.items[id].step + ait.items[id].rework.length * 1000;
  if (after !== before) fx.push({ stepDone: true });
  return { ait, fx };
}

/** Finishes the current task if all its points are done (and no seen FOD is left in an inspected zone). */
export function settle(ait: Ait, plan: Plan, id: string, mode: Mode, by: 'player' | 'tech' = 'player'): Ait {
  const d = plan.byId[id];
  const s = ait.items[id];
  const task = s && currentTask(d, s);
  if (!task || task.points.length === 0) return ait;
  if (pendingPoints(d, s, ait).length) return ait;
  if (task.step.kind === 'inspect' && seenFod(ait, d).length) return ait;
  return task.rework ? finishRework(ait, plan, id, task, by) : finishStep(ait, plan, id, task, mode, by);
}

/** Moves past steps whose points were all already done (e.g. after going back to re-align). */
function skipDone(d: ItemDef, s: ItemState): ItemState {
  let step = s.step;
  for (;;) {
    const st = d.steps[step];
    if (!st || !st.points?.length || st.kind === 'inspect') break;
    const all = st.points.every((p) => {
      const v = s.vals[`${step}:${p.id}`];
      return v && (st.kind === 'leak' || st.kind === 'bond' || st.kind === 'vapor' ? v.ok === true : true);
    });
    if (!all) break;
    step++;
  }
  return step === s.step ? s : { ...s, step };
}

/** A B-nut leaks when under-torqued (flare not sealed) or over-torqued (flare crushed). */
function fittingLeaks(seed: number, id: string, sn: number, pointId: string, fit: PtVal | undefined, spec: number): boolean {
  if (!fit) return true;
  const ratio = fit.v / spec;
  const p = ratio < 0.9 ? 0.8 : ratio > 1.15 ? 0.6 : 0.03;
  return rand(seed, `leak${id}${sn}${pointId}${fit.seq}`) < p;
}

/** Evaluates a finished step for latent defects and advances. */
function finishStep(ait: Ait, plan: Plan, id: string, task: Task, mode: Mode, by: 'player' | 'tech'): Ait {
  const d = plan.byId[id];
  let s = ait.items[id];
  ait = judgeStep(ait, d, s, task, mode, by);
  s = ait.items[id];
  s = skipDone(d, { ...s, step: s.step + 1 });
  return upd(ait, id, s);
}

function finishRework(ait: Ait, plan: Plan, id: string, task: Task, by: 'player' | 'tech'): Ait {
  const d = plan.byId[id];
  let s = ait.items[id];
  const rw = task.rework!;
  ait = judgeStep(ait, d, s, task, 'guided', by);
  // a fixed defect is closed if the redone points are now good
  const defects = ait.defects.map((x) => (x.item === id && x.found && !x.fixed && x.step === rw.step && rw.points.includes(x.point ?? '') ? { ...x, fixed: true } : x));
  ait = { ...ait, defects };
  s = ait.items[id];
  const rework = s.rework.slice(1);
  // rework after buy-off sends the item back to QA
  const qa = d.steps.findIndex((x) => x.kind === 'qa');
  const step = rework.length === 0 && s.step >= d.steps.length && qa >= 0 ? qa : s.step;
  return upd(ait, id, { ...s, rework, step });
}

/** Turns the recorded values of a step into latent defects. */
function judgeStep(ait: Ait, d: ItemDef, s: ItemState, task: Task, mode: Mode, by: 'player' | 'tech'): Ait {
  const step = task.step;
  const kind = step.kind;
  const val = (p: Point) => s.vals[`${task.stepIndex}:${p.id}`];
  const base = { item: d.id, sn: s.sn, step: task.stepIndex, by };
  for (const p of task.points) {
    const v = val(p);
    if (!v) continue;
    if (kind === 'torque') {
      const ratio = v.v / (step.spec ?? 1);
      if (ratio < SPEC.torqueLoose) ait = addDefect(ait, { ...base, kind: 'loose', point: p.id, sev: Math.min(1, 1 - ratio) });
      else if (ratio > SPEC.torqueYield) ait = addDefect(ait, { ...base, kind: 'yield', point: p.id, sev: Math.min(1, ratio - 1) });
    } else if (kind === 'mate' && v.v < 0.999) ait = addDefect(ait, { ...base, kind: 'demate', point: p.id, sev: 1 - v.v });
    else if (kind === 'rf' && v.v < 0.999) ait = addDefect(ait, { ...base, kind: 'rfLoose', point: p.id, sev: 1 - v.v });
    else if (kind === 'tim' && v.v < 0.8) ait = addDefect(ait, { ...base, kind: 'tim', point: p.id, sev: 1 - v.v });
    else if (kind === 'tape' && v.v < 0.999) ait = addDefect(ait, { ...base, kind: 'seam', point: p.id, sev: 1 - v.v });
    else if (kind === 'clamp' && v.v < 0.999) ait = addDefect(ait, { ...base, kind: 'clamp', point: p.id, sev: 1 - v.v });
    else if (kind === 'strap' && v.v < 0.999) ait = addDefect(ait, { ...base, kind: 'strap', point: p.id, sev: 0.3 });
    else if (kind === 'lockwire' && v.v < SPEC.twists[0]) ait = addDefect(ait, { ...base, kind: 'lockwire', point: p.id, sev: (SPEC.twists[0] - v.v) / SPEC.twists[0] });
  }
  // torque sequence: bolts pulled down out of pattern seat unevenly
  if (kind === 'torque' && step.order && !task.rework && mode === 'expert' && task.points.length > 3) {
    const done = step.order.map((i) => task.points[i]).map((p) => val(p)?.seq ?? 0);
    const sorted = [...done].sort((a, b) => a - b);
    const inversions = done.filter((x, i) => x !== sorted[i]).length;
    if (inversions > task.points.length / 2) ait = addDefect(ait, { ...base, kind: 'preload', sev: 0.25 });
  }
  return ait;
}

/** ESD exposure while handling an unprotected sensitive unit. */
export function esdExposure(ait: Ait, d: ItemDef, s: ItemState, by: 'player' | 'tech' = 'player'): { ait: Ait; hit: boolean } {
  if (!d.esd || ait.esd === d.module || by === 'tech') return { ait, hit: false };
  if (ait.defects.some((x) => x.item === d.id && x.kind === 'esd' && x.sn === s.sn)) return { ait, hit: false };
  const hit = rand(ait.seed, `esd${d.id}${s.sn}${ait.seq}`) < 0.3;
  return { ait: hit ? addDefect(ait, { item: d.id, sn: s.sn, kind: 'esd', sev: 0.5 + rand(ait.seed, `esds${d.id}`) * 0.5, by }) : { ...ait, seq: ait.seq + 1 }, hit };
}

/** Completes a step that has no points (place, align, crane, hatch, rbf). */
export function completeStep(ait: Ait, plan: Plan, id: string, extra: Partial<ItemState> = {}): Ait {
  const s = ait.items[id];
  if (!s || s.rework.length) return ait;
  return upd(ait, id, skipDone(plan.byId[id], { ...s, ...extra, step: s.step + 1 }));
}

/** Removes a found FOD item. */
export const removeFod = (ait: Ait, fodId: string): Ait => ({ ...ait, fod: ait.fod.filter((f) => f.id !== fodId) });

// ------------------------------------------------------------------ QA buy-off
export interface QaResult {
  ait: Ait;
  accepted: boolean;
  findings: string[];
}

/** The inspector's buy-off: visual check of connectors, a torque audit, calibration of the tools used, alignment report. */
export function qaBuyOff(ait: Ait, plan: Plan, id: string, toolsOut: ToolId[]): QaResult {
  const d = plan.byId[id];
  let s = ait.items[id];
  const findings: string[] = [];
  const rework: Rework[] = [];
  const n = (s.qaCount ?? 0) + 1;
  const r = (k: string) => rand(ait.seed, `qa${id}${s.sn}${n}${k}`);
  const seq = ait.seq;
  d.steps.forEach((step, i) => {
    const vals = (step.points ?? []).map((p) => ({ p, v: s.vals[`${i}:${p.id}`] })).filter((x) => x.v);
    if (step.kind === 'mate' || step.kind === 'rf') {
      const bad = vals.filter((x) => x.v!.v < 0.999 && r(`m${i}${x.p.id}`) < (step.kind === 'mate' ? 0.55 : 0.35));
      if (bad.length) {
        findings.push(step.kind === 'mate' ? `${bad.map((x) => x.p.id).join(', ')}: red band visible — not fully mated` : `${bad.map((x) => x.p.id).join(', ')}: SMA not torqued to the break-over`);
        rework.push({ id: `rw${seq}-qa-${i}`, step: i, points: bad.map((x) => x.p.id), reason: findings[findings.length - 1] });
      }
    }
    if (step.kind === 'torque' && vals.length) {
      // torque audit: two fasteners checked at 90% of spec — a loose one turns
      const sample = vals.filter((_x, k) => r(`t${i}${k}`) < Math.min(1, 2 / vals.length));
      const loose = sample.filter((x) => x.v!.v / (step.spec ?? 1) < SPEC.torqueTol[0]);
      if (loose.length) {
        findings.push(`Torque audit: ${loose.map((x) => x.p.id).join(', ')} turned below ${SPEC.torqueTol[0] * 100}% of ${step.spec} N·m`);
        rework.push({ id: `rw${seq}-ta-${i}`, step: i, points: loose.map((x) => x.p.id), reason: 'Re-torque after the audit' });
      }
      // calibration traceability
      const expired = vals.filter((x) => x.v!.tool && calExpired(TOOL_BY_ID[x.v!.tool]));
      if (expired.length && r(`cal${i}`) < 0.7) {
        const t = TOOL_BY_ID[expired[0].v!.tool!];
        findings.push(`${t.sn} is past its calibration date (${t.calDue}): every fastener torqued with it is suspect`);
        rework.push({ id: `rw${seq}-cal-${i}`, step: i, points: expired.map((x) => x.p.id), reason: `Re-torque with a calibrated wrench (${t.sn} impounded)` });
        if (!ait.ncr.includes(t.id)) ait = { ...ait, ncr: [...ait.ncr, t.id] };
      }
    }
    if (step.kind === 'align' && (s.alignErr ?? 1) > (step.spec ?? 0.05)) {
      findings.push(`Alignment report ${(s.alignErr ?? 1).toFixed(3)}° exceeds ${step.spec}°`);
      rework.push({ id: `rw${seq}-al-${i}`, step: i, points: [], reason: 'Re-shim and re-measure' });
    }
  });
  if (d.kind === 'closeout' || d.kind === 'final') {
    if (toolsOut.length && d.kind === 'final') findings.push(`Tool control: ${toolsOut.length} tool${toolsOut.length > 1 ? 's' : ''} still checked out — return them to the crib`);
  }
  ait = { ...ait, seq: seq + 1 };
  // found defects become known
  const keys = new Set(rework.flatMap((rw) => rw.points.map((p) => `${rw.step}:${p}`)));
  ait = { ...ait, defects: ait.defects.map((x) => (x.item === id && x.sn === s.sn && !x.fixed && keys.has(`${x.step}:${x.point}`) ? { ...x, found: true } : x)) };
  const accepted = findings.length === 0;
  s = ait.items[id];
  if (accepted) s = { ...s, step: s.step + 1, qaCount: n };
  else {
    // alignment rework has no points: send the step pointer back to the align step instead
    const align = rework.find((x) => x.points.length === 0);
    const pointRework = rework.filter((x) => x.points.length > 0);
    s = { ...s, rework: [...s.rework, ...pointRework], qaCount: n, ...(align ? { step: align.step } : {}) };
    if (align) s = { ...s, alignErr: undefined };
  }
  return { ait: upd(ait, id, s), accepted, findings };
}

// ------------------------------------------------------------------ as-built engineering
export interface MassProps {
  massKg: number;
  /** Centre of mass in the service-module frame (m). */
  cg: Vec3;
  lateralMm: number;
  /** Allowed lateral offset for a 0.5° gimbal trim at this CG height (mm). */
  limitMm: number;
}

/** Item centre of mass in its own frame (approximate, by kind). */
function itemCg(d: ItemDef): Vec3 {
  const x = d.dims as Record<string, number>;
  switch (d.kind) {
    case 'box': case 'battery': case 'regPanel': return [x.depth / 2, x.h / 2, 0];
    case 'tank': return [0, (x.cyl ?? 0) / 2 + x.r, 0];
    case 'copv': return [0, x.r + 0.05, 0];
    case 'engine': return [0, -x.len * 0.35, 0];
    case 'wing': return [0.15, x.len / 6 + 0.3, 0];
    case 'hga': return [0.6, 0, 0];
    case 'deployer': return [0.25, 0.4, 0];
    case 'relaySat': return [0.4 + (x.bus as number) / 2, 0.4, 0];
    case 'longeron': return [0, x.len / 2, 0];
    case 'vessel': return [0, x.H * 0.38, 0];
    case 'las': return [0, x.H + 3, 0];
    default: return [0.1, 0.2, 0];
  }
}

export function toModule(m: Mount, p: Vec3): Vec3 {
  const c = Math.cos(m.rotY), s = Math.sin(m.rotY);
  // three.js rotation about +y: x' = x c + z s, z' = −x s + z c
  return [m.pos[0] + p[0] * c + p[2] * s, m.pos[1] + p[1], m.pos[2] - p[0] * s + p[2] * c];
}

/**
 * Mass properties of the as-built stack in flight configuration: installed hardware where it actually sits,
 * plus everything not yet installed at its nominal mount, plus propellant, consumables and crew on the axis.
 */
export function massProps(plan: Plan, ait: Ait, design: Design): MassProps {
  const g = smGeom(design);
  const c = cmGeom(design);
  const r = computeBudgets(design);
  const cmY = g.L + g.adapterH + c.shieldT;
  let m = 0;
  const acc = [0, 0, 0];
  const addMass = (kg: number, p: Vec3) => {
    m += kg;
    acc[0] += kg * p[0]; acc[1] += kg * p[1]; acc[2] += kg * p[2];
  };
  for (const d of plan.items) {
    if (d.carry === 'none' || d.massKg <= 0) continue;
    const s = ait.items[d.id];
    if (d.optional && !(s && isPlaced(d, s))) continue;
    let mount = mountOf(d, s);
    if (!mount) mount = d.mounts[0];
    let p = toModule(mount, itemCg(d));
    if (d.kind === 'relaySat') {
      const dep = plan.byId['sm.depl'];
      const dm = mountOf(dep, ait.items['sm.depl']) ?? dep.mounts[0];
      p = toModule(dm, [0.45 + Number((d.dims as Record<string, number>).bus) / 2, 0.4, 0]);
    }
    if (d.module === 'cm') p = [p[0], p[1] + cmY, p[2]];
    addMass(d.massKg, p);
  }
  // propellant in the opposite-pair tanks, crew and consumables on the axis
  addMass(design.propellantKg, [0, g.tankBase + Math.max(...g.tanks.map((t) => t.height)) / 2, 0]);
  addMass(r.mass.items.find((x) => x.name.startsWith('Crew ('))?.kg ?? 0, [0, cmY + 0.9, 0]);
  const cg: Vec3 = [acc[0] / m, acc[1] / m, acc[2] / m];
  const lateralMm = Math.hypot(cg[0], cg[2]) * 1000;
  const lever = Math.max(1, cg[1] - g.aftH);
  return { massKg: m, cg, lateralMm, limitMm: Math.tan((0.5 * Math.PI) / 180) * lever * 1000 };
}

export interface BayHeat {
  bay: string;
  label: string;
  loadW: number;
  limitW: number;
}

/** Heat each equipment bay must reject through its panel's cold plates vs what the radiator share allows. */
export function bayHeat(plan: Plan, ait: Ait, design: Design): BayHeat[] {
  const g = smGeom(design);
  const r = computeBudgets(design);
  const limit = (r.thermal.capacityW * 0.25 * 0.15);
  return g.bays.map((b) => {
    let load = 0;
    for (const d of plan.items) {
      if (d.module !== 'sm' || d.heatW <= 0) continue;
      const s = ait.items[d.id];
      const mt = mountOf(d, s);
      if (mt?.zone === b.id) load += d.heatW;
    }
    return { bay: b.id, label: b.label, loadW: load, limitW: limit };
  });
}

/** RF cable loss from the amplifier's bay to the antenna side (dB). */
export function rfCableLossDb(plan: Plan, ait: Ait): number | null {
  const amp = plan.byId['sm.sspa'], hga = plan.byId['sm.hga'];
  if (!amp || !hga) return null;
  const am = mountOf(amp, ait.items[amp.id]), hm = mountOf(hga, ait.items[hga.id]);
  if (!am || !hm) return null;
  const a1 = Number(am.zone?.slice(1) ?? 0);
  const a2 = ((((-hm.rotY * 180) / Math.PI) % 360) + 360) % 360;
  const sep = Math.min(Math.abs(a1 - a2), 360 - Math.abs(a1 - a2));
  return sep === 0 ? 0.3 : sep === 90 ? 0.8 : 1.5;
}

/** Angle between the two star trackers' boresights (deg); 90° is ideal. */
export function trackerSeparationDeg(plan: Plan, ait: Ait): number | null {
  const a = plan.byId['sm.st1'], b = plan.byId['sm.st2'];
  if (!a || !b) return null;
  const ma = mountOf(a, ait.items[a.id]), mb = mountOf(b, ait.items[b.id]);
  if (!ma || !mb) return null;
  const d = Math.abs(ma.rotY - mb.rotY) * (180 / Math.PI);
  return Math.min(d % 360, 360 - (d % 360));
}

/** Everything the flight-readiness review needs from the floor. */
export function asBuiltFindings(plan: Plan, ait: Ait, design: Design): { ok: boolean; text: string }[] {
  const mp = massProps(plan, ait, design);
  const heat = bayHeat(plan, ait, design);
  const st = trackerSeparationDeg(plan, ait);
  const out = [
    { ok: mp.lateralMm <= mp.limitMm, text: `Lateral centre of mass ${mp.lateralMm.toFixed(0)} mm (gimbal-trim limit ${mp.limitMm.toFixed(0)} mm)` },
    ...heat.map((h) => ({ ok: h.loadW <= h.limitW, text: `${h.label}: ${h.loadW.toFixed(0)} W dissipated (cold-plate limit ${h.limitW.toFixed(0)} W)` })),
  ];
  if (st !== null) out.push({ ok: st >= 60, text: `Star trackers ${st.toFixed(0)}° apart (≥ 60° for cross-axis accuracy)` });
  return out;
}

/** Items the flight needs that are not complete yet. */
export function openItems(plan: Plan, ait: Ait): ItemDef[] {
  return plan.items.filter((d) => !d.optional && !d.site && !isComplete(d, ait.items[d.id]));
}

/** Launch-site orders not yet bought off. */
export const openSiteItems = (plan: Plan, ait: Ait): ItemDef[] => plan.items.filter((d) => d.site && !isComplete(d, ait.items[d.id]));

// ------------------------------------------------------------------ technicians
/** Standard labour for a work order (h). */
export const woHours = (d: ItemDef) => d.steps.reduce((s, x) => s + x.hours, 0);

/**
 * A technician works a whole order: good hands, but people slip now and then (≈1–2% per action). They
 * ground themselves, use calibrated tools and call QA like anyone else. Hardware must already be issued.
 */
export function autoBuild(ait: Ait, plan: Plan, id: string): Ait {
  const d = plan.byId[id];
  const r = (k: string) => rand(ait.seed, `tech${id}${ait.items[id].sn}${k}${ait.seq}`);
  for (let guard = 0; guard < 400; guard++) {
    const s = ait.items[id];
    if (isComplete(d, s)) return ait;
    const t = currentTask(d, s)!;
    const k = t.step.kind;
    if (k === 'place') {
      const m = s.mount ?? freeMounts(plan, ait, id)[0]?.id;
      if (!m) return ait;
      ait = completeStep(upd(ait, id, { ...s, mount: m, status: 'installed' }), plan, id);
    } else if (k === 'align') ait = completeStep(ait, plan, id, { alignErr: 0.015 + r('al') * 0.02 });
    else if (k === 'qa') ait = qaBuyOff(ait, plan, id, []).ait;
    else if (k === 'crane' || k === 'hatch' || k === 'rbf') return ait;
    else {
      if (!s.mount && d.mounts.length > 1) {
        const m = freeMounts(plan, ait, id)[0]?.id;
        if (!m) return ait;
        ait = upd(ait, id, { ...s, mount: m });
      }
      const pts = pendingPoints(d, ait.items[id], ait);
      if (!pts.length) {
        const fod = ait.fod.find((f) => f.seen && !f.trapped);
        if (fod) { ait = removeFod(ait, fod.id); ait = settle(ait, plan, id, 'guided', 'tech'); continue; }
        return ait;
      }
      const p = pts[0];
      const slip = r(p.id) < 0.015;
      const spec = t.step.spec ?? 1;
      const v = k === 'torque' || k === 'fitting' ? spec * (1 + (r(`${p.id}n`) - 0.5) * 0.12) * (slip ? 0.75 : 1)
        : k === 'rf' ? (slip ? 0.8 : spec)
          : k === 'lockwire' ? 8 + r(`${p.id}w`) * 2
            : slip ? 0.85 : 1;
      ait = recordPoint(ait, plan, id, p.id, v, { mode: 'guided', by: 'tech', tool: k === 'torque' ? 'tw-m' : undefined }).ait;
    }
  }
  return ait;
}

/**
 * Re-mates a connector that was left partly engaged (seen by its red band) before the order is bought off.
 * Fixes the latent defect when it is now fully home.
 */
export function remate(ait: Ait, id: string, step: number, pointId: string, v: number): Ait {
  const s = ait.items[id];
  const key = `${step}:${pointId}`;
  if (!s?.vals[key]) return ait;
  const items = { ...ait.items, [id]: { ...s, vals: { ...s.vals, [key]: { ...s.vals[key], v: Math.max(v, s.vals[key].v) } } } };
  const defects = v >= 0.999
    ? ait.defects.map((x) => (x.item === id && x.step === step && x.point === pointId && (x.kind === 'demate' || x.kind === 'rfLoose') && !x.fixed ? { ...x, fixed: true } : x))
    : ait.defects;
  return { ...ait, items, defects };
}

/** Remove-before-flight tags on installed hardware: nozzle covers, lens caps, the engine throat plug. */
export function rbfTags(plan: Plan, ait: Ait): { id: string; item: string; p: Vec3 }[] {
  const out: { id: string; item: string; p: Vec3 }[] = [];
  for (const d of plan.items) {
    if (!isPlaced(d, ait.items[d.id])) continue;
    const local: Vec3 | null =
      d.kind === 'thrusterPod' ? [0.3, 0, 0] : d.kind === 'cmThruster' ? [0.16, 0, 0] : d.kind === 'auxPair' ? [0.2, -0.05, 0]
        : d.kind === 'tracker' ? [0.25, 0.15, 0] : d.kind === 'engine' ? [0, -(d.dims as Record<string, number>).len + 0.1, 0] : null;
    if (local) out.push({ id: `RBF-${d.id}`, item: d.id, p: local });
  }
  return out;
}

/** The first order in build sequence that can move (skipping ones technicians hold). */
export function nextOrder(plan: Plan, ait: Ait, busy: Set<string> = new Set()): string | null {
  for (const d of plan.items) {
    if (d.optional || busy.has(d.id)) continue;
    const st = woState(plan, ait, d.id);
    if (st === 'ready' || st === 'inwork' || st === 'qa') return d.id;
  }
  return null;
}
