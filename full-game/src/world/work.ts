import * as THREE from 'three';
import { create } from 'zustand';
import { currentTask, freeMounts, isComplete, isPlaced, pendingPoints, rbfTags, woState } from '../game/ait/engine';
import { calExpired, CRIB_TOOLS as TOOLS, TOOL_BY_ID, toolKindsFor, wrenchFits, type ToolDef, type ToolId } from '../game/ait/tools';
import type { ItemDef, Mount, Plan, StepKind, Vec3 } from '../game/ait/types';
import { fillDraft } from '../game/draft';
import { sfx } from '../game/sfx';
import { planOf, useGame } from '../game/store';
import type { Design } from '../sim/design/design';
import { attachRigging, canAttach, crane } from './build/CraneRig';
import { cmOrigin, itemFrame, smOrigin, worldPoint } from './build/poses';
import { toolSlot } from './build/Tools3D';
import { TOOL_BOARD } from './layout';
import { input, player } from './playerState';

/**
 * Hands-on work: what the crosshair is on, and the hold-to-do actions (pull a click wrench, turn a
 * connector coupling, sniff a joint for helium, seat a part on its guide pins). Runs every frame.
 */

/** How far a technician can work from (chest to point, m). */
export const REACH = 2.1;

export type AimKind = 'point' | 'remate' | 'mount' | 'tool' | 'fod' | 'rbf' | 'rig';

export interface Aim {
  kind: AimKind;
  item?: string;
  point?: string;
  step?: number;
  mount?: Mount;
  tool?: ToolId;
  fod?: string;
  tag?: string;
  pos: Vec3;
  label: string;
  /** Which button does it: E (interact) or hold the left mouse button (use tool). */
  button: 'E' | 'LMB';
  enabled: boolean;
  reason?: string;
}

export interface Action {
  kind: StepKind | 'remate';
  item: string;
  point: string;
  step: number;
  /** torque (N·m) / progress (0–1) / twists. */
  value: number;
  spec: number;
  setting: number;
  clicked: boolean;
  tool: ToolId | null;
  t: number;
}

export interface Fit {
  item: string;
  mount: Mount;
  dx: number;
  rot: number;
}

export const work = {
  aim: null as Aim | null,
  action: null as Action | null,
  fit: null as Fit | null,
  /** Markers for the guide/marker layer: pending points of the active order (world), next one first. */
  markers: [] as { pos: Vec3; next: boolean; kind: StepKind }[],
  lastAutoSet: '',
};

/** HUD mirror of the live work state (updated a few times a second). */
export const useWorkHud = create<{ aim: Aim | null; action: Action | null; fit: Fit | null; set: (p: Partial<{ aim: Aim | null; action: Action | null; fit: Fit | null }>) => void }>((set) => ({
  aim: null,
  action: null,
  fit: null,
  set: (p) => set(p),
}));

const ray = new THREE.Ray();
const tmp = new THREE.Vector3();

/** Hold durations (s) for the simple hand actions. */
const HOLD: Partial<Record<StepKind, number>> = { tim: 1.0, prep: 1.0, tape: 0.6, clamp: 0.4, strap: 0.5, inspect: 0.6, bond: 0.8, leak: 1.2, hatch: 1.0, decap: 1.2, vapor: 1.0, disconnect: 1.2 };

const activeTool = (): ToolDef | null => {
  const a = useGame.getState().ait;
  const id = a.belt[a.active];
  return id ? TOOL_BY_ID[id] : null;
};

function toolProblem(kind: StepKind, spec?: number): string | null {
  const kinds = toolKindsFor(kind);
  if (!kinds) return null;
  const t = activeTool();
  const want = kinds[0];
  const names: Record<string, string> = {
    wrench: 'a torque wrench', crowfoot: 'the crowfoot tube-fitting wrench', sma: 'the SMA 0.9 N·m wrench', pen: 'the torque-stripe pen', lockwire: 'lockwire pliers',
    tape: 'MLI tape', tim: 'thermal interface pads', prep: 'the bond prep kit', meter: 'the milliohm meter', sniffer: 'the helium sniffer', light: 'the flashlight', camera: 'the closeout camera',
    vapor: 'the vapor detector (dress-out room rack)',
  };
  if (!t || !kinds.includes(t.kind)) return `Needs ${names[want]}${spec && want === 'wrench' ? ` that reaches ${spec} N·m` : ''} — tool crib, or 1–6 to switch`;
  if ((t.kind === 'wrench' || t.kind === 'crowfoot') && spec && !wrenchFits(t, spec)) return `${t.short} cannot be set to ${spec} N·m — use another wrench`;
  return null;
}

/** World points (and their item frames) of an item's current task, filtered to what can be done now. */
function taskTargets(plan: Plan, design: Design, d: ItemDef, mode: 'guided' | 'expert') {
  const g = useGame.getState();
  const s = g.ait.items[d.id];
  if (!s) return [];
  const t = currentTask(d, s);
  if (!t || !t.points.length) return [];
  let pts = pendingPoints(d, s, g.ait);
  if (mode === 'guided' && t.step.order && !t.rework) pts = pts.slice(0, 1);
  const out: { pos: Vec3; point: string; step: number; kind: StepKind; mount: Mount; next: boolean }[] = [];
  // before a multi-mount part is placed, its prep/TIM points exist at every free mount
  // before the mount is chosen, show the work points of the two candidate mounts nearest to you
  const mounts = s.mount || d.mounts.length === 1 ? [null] : freeMounts(plan, g.ait, d.id)
    .map((m) => ({ m, f: itemFrame(plan, g.ait, design, d, m) }))
    .filter((x) => x.f)
    .sort((a, b) => dist2(a.f!, b.f!))
    .slice(0, 2)
    .map((x) => x.m);
  for (const m of mounts) {
    const frame = itemFrame(plan, g.ait, design, d, m);
    if (!frame) continue;
    pts.forEach((p, i) => out.push({ pos: worldPoint(frame.origin, frame.mount, p.p), point: p.id, step: t.stepIndex, kind: t.step.kind, mount: frame.mount, next: i === 0 }));
  }
  return out;
}

const dist2 = (a: { origin: Vec3; mount: Mount }, b: { origin: Vec3; mount: Mount }) => {
  const d = (f: { origin: Vec3; mount: Mount }) => Math.hypot(f.origin[0] + f.mount.pos[0] - player.x, f.origin[1] + f.mount.pos[1] - player.y - 1.3, f.origin[2] + f.mount.pos[2] - player.z);
  return d(a) - d(b);
};

/** Ray–sphere hit distance, or null. */
function hit(pos: Vec3, r: number): number | null {
  tmp.set(pos[0], pos[1], pos[2]);
  const d = ray.distanceSqToPoint(tmp);
  if (d > r * r) return null;
  return ray.origin.distanceTo(tmp);
}

const chest = () => new THREE.Vector3(player.x, player.y + 1.35, player.z);
const inReach = (pos: Vec3, reach = REACH) => chest().distanceTo(new THREE.Vector3(...pos)) <= reach;

/** Finds what the crosshair is on. */
function findAim(camera: THREE.Camera): Aim | null {
  const g = useGame.getState();
  const plan = planOf(g.draft);
  const design = fillDraft(g.draft);
  camera.getWorldPosition(ray.origin);
  camera.getWorldDirection(ray.direction);
  const cands: (Aim & { d: number })[] = [];
  const push = (a: Aim, r: number, reach = REACH) => {
    const d = hit(a.pos, r);
    if (d === null || !inReach(a.pos, reach)) return;
    cands.push({ ...a, d });
  };
  const handsFull = !!g.carried;
  work.markers = [];

  // the active order's points (only while the stack is home on its stand)
  const active = g.ait.activeWo ? plan.byId[g.ait.activeWo] : null;
  const away = g.campaign.stackAt !== 'stand' || !!g.stackMove;
  const onStack = active && (active.module === 'sm' || g.ait.cm === 'stack');
  // launch-site orders are worked where the spacecraft is; build orders only on the stand
  const hidden = active?.site ? !g.campaign.stackAt.startsWith(active.site) || !!g.site.lvJob : away && onStack;
  if (active && !handsFull && !hidden) {
    for (const t of taskTargets(plan, design, active, g.mode)) {
      work.markers.push({ pos: t.pos, next: t.next, kind: t.kind });
      const step = active.steps[t.step];
      const problem = t.kind === 'hatch' ? null : toolProblem(t.kind, step.spec);
      const verb: Partial<Record<StepKind, string>> = {
        torque: `Torque ${t.point} · ${step.size} · ${step.spec} N·m`, fitting: `Torque B-nut ${t.point} · ${step.size} · ${step.spec} N·m`, rf: `Torque SMA ${t.point} · 0.9 N·m`,
        mate: `Mate connector ${t.point}`, stripe: `Torque stripe ${t.point}`, tim: 'Apply thermal pad', prep: `Prep bond surface ${t.point}`, bond: `Measure bond ${t.point}`,
        leak: `Sniff joint ${t.point} for helium`, tape: `Tape seam ${t.point}`, clamp: `Close clamp ${t.point}`, lockwire: `Safety-wire ${t.point}`, strap: `Tighten strap ${t.point}`,
        inspect: 'Inspect with the flashlight', photo: 'Take the closeout photo', hatch: 'Close and latch the hatch',
        decap: 'Remove the flight cap', qd: 'Connect the quick-disconnect', vapor: `Sniff ${t.point} for vapor`, disconnect: 'Disconnect the quick-disconnect',
      };
      push({ kind: 'point', item: active.id, point: t.point, step: t.step, mount: t.mount, pos: t.pos, label: verb[t.kind] ?? t.kind, button: 'LMB', enabled: !problem, reason: problem ?? undefined }, 0.09);
    }
  }
  // connectors left with their red band showing, on orders not yet bought off
  if (!handsFull)
    for (const d of plan.items) {
      const s = g.ait.items[d.id];
      if (!s || isComplete(d, s) || !isPlaced(d, s)) continue;
      d.steps.forEach((step, si) => {
        if (step.kind !== 'mate' || si >= s.step) return;
        for (const p of step.points ?? []) {
          const v = s.vals[`${si}:${p.id}`];
          if (!v || v.v >= 0.999) continue;
          const f = itemFrame(plan, g.ait, design, d);
          if (!f) continue;
          push({ kind: 'remate', item: d.id, point: p.id, step: si, pos: worldPoint(f.origin, f.mount, p.p), label: `Finish mating ${p.id} (red band showing)`, button: 'LMB', enabled: true }, 0.09);
        }
      });
    }
  // seating a carried part
  if (g.carried) {
    const d = plan.byId[g.carried];
    const s = g.ait.items[g.carried];
    const t = currentTask(d, s);
    for (const m of freeMounts(plan, g.ait, d.id)) {
      const f = itemFrame(plan, g.ait, design, d, m);
      if (!f) continue;
      const c = worldPoint(f.origin, f.mount, [0.15, 0.2, 0]);
      const ready = t?.step.kind === 'place';
      push({ kind: 'mount', item: d.id, mount: m, pos: c, label: `Offer up ${d.name} · ${m.label}`, button: 'E', enabled: ready, reason: ready ? undefined : `Finish first: ${t?.step.text ?? ''}` }, 0.45, 2.6);
    }
  }
  // the tool crib
  if (player.z < TOOL_BOARD.z + 4 && player.x < TOOL_BOARD.x1 + 2)
    for (const t of TOOLS) {
      const [x, y] = toolSlot(t.id, TOOL_BOARD);
      const out = g.ait.tools[t.id] === 'belt';
      push({
        kind: 'tool', tool: t.id, pos: [x, y, TOOL_BOARD.z + 0.07], button: 'E',
        label: out ? `Return ${t.short} to its outline` : `Check out ${t.name}${calExpired(t) ? ' — CAL DUE ' + t.calDue : ''}`,
        enabled: !handsFull, reason: 'Hands full',
      }, 0.16, 2.6);
    }
  // loose FOD that has been found (or is plainly visible on a platform)
  for (const f of g.ait.fod) {
    if (f.trapped) continue;
    const o = f.module === 'sm' ? smOrigin() : cmOrigin(g.ait, design);
    const pos: Vec3 = [o[0] + f.pos[0], o[1] + f.pos[1], o[2] + f.pos[2]];
    push({ kind: 'fod', fod: f.id, pos, label: `Pick up the loose ${f.kind === 'tie' ? 'tie clipping' : f.kind}`, button: 'E', enabled: !handsFull, reason: 'Hands full' }, 0.1);
  }
  // remove-before-flight streamers during the final walk-down
  const fin = plan.byId['final.co'];
  const fs = g.ait.items['final.co'];
  if (fin && fs && currentTask(fin, fs)?.step.kind === 'rbf') {
    const tags = rbfTags(plan, g.ait);
    for (const tag of tags) {
      if (fs.vals[`rbf:${tag.id}`]) continue;
      const d = plan.byId[tag.item];
      const f = itemFrame(plan, g.ait, design, d);
      if (!f) continue;
      const pos = worldPoint(f.origin, f.mount, tag.p);
      work.markers.push({ pos, next: true, kind: 'rbf' });
      push({ kind: 'rbf', tag: tag.id, pos, label: `Pull REMOVE BEFORE FLIGHT tag (${d.name})`, button: 'E', enabled: !handsFull, reason: 'Hands full' }, 0.14, 2.4);
    }
  }
  // crane pendant: latch onto the waiting load
  if (crane.manual && canAttach() && crane.pick) cands.push({ kind: 'rig', pos: crane.pick, label: 'Attach the rigging to the hook', button: 'E', enabled: true, d: 0 });
  if (!cands.length) return null;
  cands.sort((a, b) => a.d - b.d);
  const { d: _d, ...best } = cands[0];
  void _d;
  return best;
}

// ------------------------------------------------------------------ hold actions
function startAction(a: Aim) {
  const g = useGame.getState();
  if (!a.item || !a.point || a.step === undefined) return;
  const plan = planOf(g.draft);
  const d = plan.byId[a.item];
  const step = d.steps[a.step];
  const kind = a.kind === 'remate' ? 'remate' : step.kind;
  const tool = activeTool();
  let setting = step.spec ?? 1;
  if (kind === 'torque' || kind === 'fitting') {
    const id = tool!.id;
    const cur = g.ait.wrench[id];
    if (g.mode === 'guided' && cur !== step.spec) {
      g.setWrench(id, step.spec!);
      if (work.lastAutoSet !== `${id}${step.spec}`) {
        g.toast(`Guided: ${tool!.short} set to ${step.spec} N·m.`);
        work.lastAutoSet = `${id}${step.spec}`;
      }
    }
    setting = useGame.getState().ait.wrench[id] ?? tool!.range![0];
  }
  if (kind === 'photo') {
    sfx('beep');
    g.work(a.item, a.point, 1);
    return;
  }
  work.action = { kind, item: a.item, point: a.point, step: a.step, value: 0, spec: step.spec ?? 1, setting, clicked: false, tool: tool?.id ?? null, t: 0 };
}

function updateAction(dt: number) {
  const a = work.action;
  if (!a) return;
  a.t += dt;
  const holding = input.lmb;
  switch (a.kind) {
    case 'torque': case 'fitting': case 'rf': {
      // pull steadily; the click-type wrench breaks over at its setting — stop pulling right then
      // after the click a person stops within ~0.2 s: the over-pull adds about 5% then, 12% after half a second
      const rate = a.spec * 1.15;
      const over = a.clicked ? 0.22 : 1;
      if (holding) a.value += rate * over * dt;
      if (!a.clicked && a.value >= a.setting) {
        a.clicked = true;
        sfx('click');
        if (a.kind === 'rf') a.value = a.setting; // break-over wrench: cannot over-torque
      }
      if (a.kind === 'rf' && a.clicked) a.value = a.setting;
      break;
    }
    case 'mate': case 'remate': case 'qd': {
      // the coupling ring turns freely, then stiffens over the last detents before the click
      const v = a.value;
      if (holding) a.value = Math.min(1, v + (v < 0.85 ? 1 / 0.95 : 0.25) * dt);
      if (!a.clicked && a.value >= 1) {
        a.clicked = true;
        sfx('click');
      }
      if (holding && Math.floor(v * 8) !== Math.floor(a.value * 8) && a.value < 1) sfx('ratchet');
      break;
    }
    case 'lockwire': {
      if (holding) a.value += 5 * dt;
      if (Math.floor(a.value) !== Math.floor(a.value - 5 * dt) && holding) sfx('beep');
      break;
    }
    default: {
      const T = HOLD[a.kind as StepKind] ?? 0.5;
      if (holding) a.value = Math.min(1, a.value + dt / T);
      if (a.value >= 1 && !a.clicked) {
        a.clicked = true;
        if (a.kind === 'tape') sfx('tape');
      }
    }
  }
  const g = useGame.getState();
  if (!holding || (a.clicked && ['tim', 'prep', 'tape', 'clamp', 'strap', 'inspect', 'bond', 'leak', 'hatch', 'decap', 'vapor', 'disconnect'].includes(a.kind))) {
    // released (or a timed action finished): record what was done
    work.action = null;
    const tool = a.tool ? TOOL_BY_ID[a.tool] : null;
    let v = a.value;
    if ((a.kind === 'torque' || a.kind === 'fitting') && tool) v *= tool.calError;
    if (a.kind === 'remate') {
      g.remate(a.item, a.step, a.point, v);
      return;
    }
    if (a.kind === 'hatch') {
      if (v >= 1) g.simpleStep(a.item);
      return;
    }
    const min = a.kind === 'mate' || a.kind === 'qd' ? 0.5 : a.kind === 'lockwire' ? 1 : a.kind === 'torque' || a.kind === 'fitting' || a.kind === 'rf' ? a.spec * 0.3 : a.kind === 'decap' || a.kind === 'disconnect' || a.kind === 'vapor' ? 0.999 : 0.3;
    if (v < min) return;
    g.work(a.item, a.point, v);
  }
}

// ------------------------------------------------------------------ seating parts (guide pins)
const PIN_TOL = 0.004;
const ROT_TOL = (0.4 * Math.PI) / 180;

function startFit(a: Aim) {
  const g = useGame.getState();
  if (!a.item || !a.mount) return;
  const r = (k: number) => (Math.sin(g.ait.seq * 12.9898 + k * 78.233) * 43758.5453) % 1;
  work.fit = { item: a.item, mount: a.mount, dx: (Math.abs(r(1)) - 0.5) * 0.08 + 0.02, rot: (Math.abs(r(2)) - 0.5) * 0.14 + 0.03 };
  sfx('pick');
}

function updateFit() {
  const f = work.fit;
  if (!f) return;
  const g = useGame.getState();
  f.dx += input.dx * 0.00012;
  f.rot += input.dy * 0.0002;
  input.dx = input.dy = 0;
  if (g.mode === 'guided') {
    // a hand on the part: it wants to slide onto the pins once close
    if (Math.abs(f.dx) < 0.02) f.dx *= 0.9;
    if (Math.abs(f.rot) < 0.035) f.rot *= 0.9;
  }
}

export const fitAligned = (f: Fit) => Math.abs(f.dx) < PIN_TOL && Math.abs(f.rot) < ROT_TOL;

/** E while fitting: push the part home if the pins line up. */
export function seatFit(): boolean {
  const f = work.fit;
  if (!f) return false;
  const g = useGame.getState();
  if (!fitAligned(f)) {
    g.toast(`The guide pins don't line up: ${(Math.abs(f.dx) * 1000).toFixed(0)} mm, ${((Math.abs(f.rot) * 180) / Math.PI).toFixed(1)}° off. Move the mouse to align.`);
    sfx('fail');
    return true;
  }
  work.fit = null;
  g.seat(f.item, f.mount.id);
  return true;
}

export const cancelFit = () => {
  work.fit = null;
};

/** E pressed on the current aim. Returns true if it was used. */
export function interactAim(): boolean {
  if (work.fit) return seatFit();
  const a = work.aim;
  if (!a || a.button !== 'E' || !a.enabled) return false;
  const g = useGame.getState();
  switch (a.kind) {
    case 'mount': startFit(a); return true;
    case 'tool':
      if (g.ait.tools[a.tool!] === 'belt') g.returnTool(a.tool!);
      else g.takeTool(a.tool!);
      return true;
    case 'fod': g.pickFod(a.fod!); return true;
    case 'rbf': g.removeRbf(a.tag!, rbfTags(planOf(g.draft), g.ait).length); return true;
    case 'rig': attachRigging(); return true;
    default: return false;
  }
}

let hudT = 0;
/** Called every frame by the player controller. */
export function updateWork(camera: THREE.Camera, dt: number, busy: boolean) {
  if (busy) {
    work.action = null;
    return;
  }
  if (work.fit) updateFit();
  else if (work.action) updateAction(dt);
  else {
    work.aim = findAim(camera);
    const a = work.aim;
    if (input.lmb && a && a.button === 'LMB' && a.enabled) startAction(a);
  }
  // wrench adjust (hold R, turn the wheel) — expert players set their own wrench
  if (input.keys.has('KeyR') && !crane.manual) {
    const t = activeTool();
    if (t?.range && t.kind !== 'sma' && input.wheel) {
      const g = useGame.getState();
      const cur = g.ait.wrench[t.id] ?? t.range[0];
      const step = t.range[1] <= 12 ? 0.1 : t.range[1] <= 60 ? 0.5 : t.range[1] <= 200 ? 1 : 5;
      const fine = input.keys.has('ShiftLeft') ? 10 : 1;
      g.setWrench(t.id, cur - Math.sign(input.wheel) * step * fine);
      input.wheel = 0;
      sfx('beep');
    }
  }
  hudT += dt;
  if (hudT > 0.08) {
    hudT = 0;
    useWorkHud.getState().set({ aim: work.aim, action: work.action ? { ...work.action } : null, fit: work.fit ? { ...work.fit } : null });
  }
}

/** Whether the guided objective for the active order needs the player somewhere specific. */
export function activeWoState(): string | null {
  const g = useGame.getState();
  if (!g.ait.activeWo) return null;
  return woState(planOf(g.draft), g.ait, g.ait.activeWo);
}
