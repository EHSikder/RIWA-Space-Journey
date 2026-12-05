/**
 * The launch countdown, from call to stations about two days out to the hand-off to the flight software.
 *
 * The T-minus clock runs only while the count is counting. Built-in holds are planned so that T-0 falls
 * at the opening of the launch window; unplanned holds (a late crew, a mistake in a check, weather) eat
 * into the margin, which the final, flexible hold at T-10 minutes absorbs. When the window closes, the
 * attempt is scrubbed and the count recycles a day (two if the rocket was already fueled).
 *
 * The crew's part of the day are "gates": jobs the player does, each open from a T-minus time (once the
 * one before it is done) and due by another. A gate not done by its due time holds the count.
 *
 * Pure state and functions: the store and the launch scene step it and react to its events.
 */
import type { LaunchVehicleId } from '../../sim/design/catalog';
import { forecast, violations, weatherAt, type RuleId, type Violation, type Weather } from './weather';

const H = 3600;
const M = 60;

export type Who = 'NTD' | 'LD' | 'LWO' | 'FD' | 'PAO' | 'CREW' | 'CLOSEOUT' | 'CAPCOM' | 'ALS';
export const WHO_NAME: Record<Who, string> = {
  NTD: 'Test Director',
  LD: 'Launch Director',
  LWO: 'Launch Weather Officer',
  FD: 'Flight Dynamics',
  PAO: 'Launch commentator',
  CREW: 'Crew',
  CLOSEOUT: 'Closeout crew',
  CAPCOM: 'Houston CAPCOM',
  ALS: 'Launch sequencer',
};

export type GateId = 'fd' | 'rest' | 'brief' | 'suit' | 'walkout' | 'ingress' | 'comm' | 'suitleak' | 'cabinleak' | 'switches' | 'aborts' | 'poll' | 'visors';
/** Where a gate is done. */
export type Place = 'lcc' | 'quarters' | 'briefing' | 'suitroom' | 'exit' | 'pad' | 'cabin';

export interface GateDef {
  id: GateId;
  label: string;
  /** Opens at this T (s, negative) once `after` is done; due by `due`. */
  open: number;
  due: number;
  place: Place;
  after?: GateId;
}

export const GATES: GateDef[] = [
  { id: 'fd', label: 'Flight Dynamics: design and sign the day-of-launch trajectory', open: -30 * H, due: -20 * H, place: 'lcc' },
  { id: 'rest', label: 'Crew rest: go to bed in the crew quarters', open: -20 * H, due: -11 * H, place: 'quarters', after: 'fd' },
  { id: 'brief', label: 'Crew weather and mission briefing', open: -7.75 * H, due: -6.5 * H, place: 'briefing', after: 'rest' },
  { id: 'suit', label: 'Suit up and leak-check the suit', open: -5.75 * H, due: -4.4 * H, place: 'suitroom', after: 'brief' },
  { id: 'walkout', label: 'Walk out to the Astrovan', open: -4.6 * H, due: -4.1 * H, place: 'exit', after: 'suit' },
  { id: 'ingress', label: 'Ingress: up the tower, across the crew access arm, into your seat', open: -3.9 * H, due: -3 * H, place: 'pad', after: 'walkout' },
  { id: 'comm', label: 'Comm check with launch control', open: -3.6 * H, due: -2.85 * H, place: 'cabin', after: 'ingress' },
  { id: 'suitleak', label: 'Suit leak check in the seat', open: -3.5 * H, due: -2.7 * H, place: 'cabin', after: 'comm' },
  { id: 'cabinleak', label: 'Cabin leak check after hatch closure', open: -2.6 * H, due: -2 * H, place: 'cabin', after: 'suitleak' },
  { id: 'switches', label: 'Pre-launch switch configuration', open: -1.85 * H, due: -1.2 * H, place: 'cabin', after: 'cabinleak' },
  { id: 'aborts', label: 'Abort-mode review', open: -1.2 * H, due: -45 * M, place: 'cabin', after: 'switches' },
  // the poll happens in the T-10 hold; it is due when the hold would end
  { id: 'poll', label: 'Final GO/NO-GO poll', open: -10 * M, due: -10 * M, place: 'cabin', after: 'aborts' },
  { id: 'visors', label: 'Close and lock your visors', open: -4 * M, due: -2 * M, place: 'cabin', after: 'poll' },
];
export const GATE_BY_ID = Object.fromEntries(GATES.map((g) => [g.id, g])) as Record<GateId, GateDef>;

export interface BuiltIn {
  id: string;
  t: number;
  minutes: number;
  text: string;
  /** The final hold: released when the window opens and everyone is GO. */
  flex?: boolean;
}

export const BUILT_INS: BuiltIn[] = [
  { id: 'h27', t: -27 * H, minutes: 240, text: 'L-1 day checks and the team rest period' },
  { id: 'h8', t: -(8 * H + 10 * M), minutes: 80, text: 'tanking briefing and the GO/NO-GO for tanking' },
  { id: 'h40', t: -40 * M, minutes: 30, text: 'final weather brief; the closeout crew leaves the pad' },
  { id: 'h10', t: -10 * M, minutes: 15, text: 'the final GO/NO-GO poll', flex: true },
];

/** Special effects of a milestone. */
export type MilestoneKey = 'tank' | 'forecast' | 'balloon' | 'wake' | 'hatch' | 'caa' | 'internal' | 'go';

export interface Milestone {
  t: number;
  who: Who;
  text: string;
  /** Spoken on the loop (the rest only scrolls by in the log). */
  say?: boolean;
  key?: MilestoneKey;
}

/** Where the count hands over to the launch scene's final seconds. */
export const HANDOFF_T = -40;
export const CALL_TO_STATIONS = -(46 * H + 50 * M);
export const WINDOW_H = 2;

function tankingFor(lv: LaunchVehicleId): Milestone[] {
  if (lv === 'falcon_heavy') {
    // load and go: the crew boards before the kerosene and the subcooled oxygen go in
    return [
      { t: -45 * M, who: 'NTD', text: 'Propellant load: go for RP-1 and first-stage LOX loading on all three cores.', say: true, key: 'tank' },
      { t: -16 * M, who: 'NTD', text: 'Second-stage LOX loading under way.', say: true },
      { t: -7 * M, who: 'NTD', text: 'Engine chill on all twenty-seven Merlins.' },
    ];
  }
  if (lv === 'vulcan_vc6') {
    return [
      { t: -(6 * H + 30 * M), who: 'NTD', text: 'Tanking: Vulcan booster liquid natural gas and LOX loading begins.', say: true, key: 'tank' },
      { t: -5.5 * H, who: 'NTD', text: 'Centaur liquid hydrogen loading.' },
      { t: -5 * H, who: 'NTD', text: 'Centaur LOX loading.' },
      { t: -3.5 * H, who: 'NTD', text: 'All stages in topping and replenish.' },
    ];
  }
  return [
    { t: -(6 * H + 40 * M), who: 'NTD', text: 'Tanking: core stage liquid hydrogen chill-down begins.', say: true, key: 'tank' },
    { t: -6 * H, who: 'NTD', text: 'Core stage LOX slow fill.' },
    { t: -5.25 * H, who: 'NTD', text: 'Core stage liquid hydrogen fast fill.' },
    { t: -4.5 * H, who: 'NTD', text: 'Upper stage liquid hydrogen loading.' },
    { t: -4 * H, who: 'NTD', text: 'Core stage LOX fast fill.' },
    { t: -3.4 * H, who: 'NTD', text: 'Upper stage LOX loading.' },
    { t: -2.9 * H, who: 'NTD', text: 'All stages in topping and replenish.', say: true },
  ];
}

const msCache = new Map<string, Milestone[]>();
export function milestones(lv: LaunchVehicleId, callsign: string): Milestone[] {
  const key = `${lv}:${callsign}`;
  const hit = msCache.get(key);
  if (hit) return hit;
  const list: Milestone[] = [
    { t: CALL_TO_STATIONS, who: 'NTD', text: 'Call to stations. The launch team is on console for the countdown.', say: true },
    { t: -45 * H, who: 'NTD', text: `${callsign} powered up for launch; flight batteries charging.` },
    { t: -40 * H, who: 'NTD', text: 'Launch vehicle power-up and flight software load.' },
    { t: -33 * H, who: 'NTD', text: 'Final pad systems and ground umbilical checks.' },
    { t: -24 * H, who: 'LWO', text: 'L-1 forecast', key: 'forecast', say: true },
    { t: -18 * H, who: 'NTD', text: 'Pad closeouts complete; non-essential personnel clear the pad.' },
    { t: -12 * H, who: 'NTD', text: 'Recovery forces deploying to the ascent abort zone.' },
    { t: -10.5 * H, who: 'NTD', text: 'Launch team configuring for tanking.' },
    { t: -9 * H, who: 'CAPCOM', text: 'Good morning, crew. Wake-up call: today is launch day.', key: 'wake', say: true },
    { t: -7.5 * H, who: 'LWO', text: 'Launch-morning forecast', key: 'forecast' },
    { t: -4.75 * H, who: 'FD', text: 'Late balloon released: re-running the trajectory against the new winds.', key: 'balloon', say: true },
    { t: -2.7 * H, who: 'CLOSEOUT', text: 'Crew hatch closed and latched.', key: 'hatch', say: true },
    { t: -1.75 * H, who: 'CLOSEOUT', text: 'Launch abort system hatch closed.' },
    { t: -1.35 * H, who: 'NTD', text: 'The closeout crew is clear of the pad.', say: true },
    { t: -1 * H, who: 'NTD', text: 'Crew access arm retracted.', key: 'caa', say: true },
    { t: -9 * M, who: 'NTD', text: 'Resume the count. Go for terminal count.', say: true },
    { t: -8 * M, who: 'NTD', text: `${callsign} final flight configuration.` },
    { t: -6 * M, who: 'NTD', text: 'Launch vehicle tanks pressurizing for flight.', say: true },
    { t: -4 * M, who: 'NTD', text: `${callsign} on internal power.`, key: 'internal', say: true },
    { t: -3.5 * M, who: 'NTD', text: 'Crew, close and lock your visors.', say: true },
    { t: -2 * M, who: 'NTD', text: `${callsign} set for flight; abort system armed.`, say: true },
    { t: -1 * M, who: 'NTD', text: 'Sound suppression water system armed.' },
    { t: HANDOFF_T, who: 'LD', text: 'Hand-off to the automated launch sequencer.', key: 'go', say: true },
    ...tankingFor(lv),
  ];
  list.sort((a, b) => a.t - b.t);
  msCache.set(key, list);
  return list;
}

export interface CountLog {
  utc: number;
  t: number;
  who: Who;
  text: string;
  say?: boolean;
}

export type HoldKind = 'builtin' | 'gate' | 'issue' | 'weather';

export interface Hold {
  kind: HoldKind;
  reason: string;
  /** Built-in hold id or gate id. */
  id?: string;
  /** Calendar time it ends by itself (issues, non-flexible built-in holds). */
  until: number | null;
}

/** A problem from the crew's checks that needs time to work. */
export interface Issue {
  text: string;
  until: number;
}

export interface FdResult {
  kickDeg: number;
  gammaDeg: number;
  maxQ: number;
  peakQAlpha: number;
  qAlphaLimit: number;
  /** Structural margin: 1 − peak q·α / limit. */
  margin: number;
  go: boolean;
}

export type CountPhase = 'count' | 'handoff' | 'scrubbed';

export interface CountState {
  vehicle: LaunchVehicleId;
  callsign: string;
  seed: number;
  month: number;
  attempt: number;
  /** T-minus clock (s, negative). */
  t: number;
  /** Calendar time now (UTC ms). */
  utc: number;
  windowOpen: number;
  windowClose: number;
  hold: Hold | null;
  /** Built-in holds already done this attempt, and each one's planned release (UTC ms). */
  holdsDone: string[];
  release: Record<string, number>;
  gates: Partial<Record<GateId, number>>;
  issues: Issue[];
  /** The trajectory Flight Dynamics signed, and the late-balloon re-run on launch morning. */
  fd: FdResult | null;
  late: FdResult | null;
  /** The late balloon is up and waiting for its re-run. */
  balloonDue: boolean;
  /** Index of the next milestone. */
  next: number;
  tanked: boolean;
  hatch: boolean;
  caaRetracted: boolean;
  log: CountLog[];
  scrubs: { attempt: number; reason: string; utc: number }[];
  costM: number;
  phase: CountPhase;
}

/** Scrub cost (M$): propellant boiled off or drained, the team and range on another day. */
const SCRUB_COST: Record<LaunchVehicleId, { dry: number; wet: number }> = {
  sls_b1: { dry: 0.8, wet: 3 },
  sls_b1b: { dry: 0.8, wet: 3.2 },
  falcon_heavy: { dry: 0.3, wet: 0.6 },
  vulcan_vc6: { dry: 0.3, wet: 0.9 },
};

/** Planned release of each built-in hold so that T-0 falls at `t0Utc`, counting backwards. */
function planHolds(fromT: number, t0Utc: number): { release: Record<string, number>; startUtc: number } {
  const release: Record<string, number> = {};
  let t = 0;
  let utc = t0Utc;
  for (const b of [...BUILT_INS].reverse()) {
    if (b.t < fromT) break;
    // counting from the hold's T to the next point costs (next − b.t) seconds of calendar time
    utc -= (t - b.t) * 1000;
    t = b.t;
    release[b.id] = utc;
    utc -= b.minutes * 60_000;
  }
  utc -= (t - fromT) * 1000;
  return { release, startUtc: utc };
}

/** A count starting at `fromT` for a window opening at `windowOpen` (UTC ms). */
export function newCount(o: { vehicle: LaunchVehicleId; callsign: string; seed: number; month: number; windowOpen: number; attempt?: number; fromT?: number; costM?: number; scrubs?: CountState['scrubs'] }): CountState {
  const fromT = o.fromT ?? CALL_TO_STATIONS;
  const { release, startUtc } = planHolds(fromT, o.windowOpen);
  const list = milestones(o.vehicle, o.callsign);
  return {
    vehicle: o.vehicle, callsign: o.callsign, seed: o.seed, month: o.month, attempt: o.attempt ?? 1,
    t: fromT, utc: startUtc, windowOpen: o.windowOpen, windowClose: o.windowOpen + WINDOW_H * 3_600_000,
    hold: null, holdsDone: BUILT_INS.filter((b) => b.t < fromT).map((b) => b.id), release,
    gates: {}, issues: [], fd: null, late: null, balloonDue: false,
    next: list.findIndex((m) => m.t >= fromT),
    tanked: false, hatch: false, caaRetracted: false, log: [], scrubs: o.scrubs ?? [], costM: o.costM ?? 0, phase: 'count',
  };
}

export const gateDone = (s: CountState, g: GateId) => s.gates[g] !== undefined;

/** A gate the crew can do now. */
export function gateOpen(s: CountState, g: GateId): boolean {
  if (s.phase !== 'count' || gateDone(s, g)) return false;
  const d = GATE_BY_ID[g];
  if (d.after && !gateDone(s, d.after)) return false;
  if (g === 'poll') return s.hold?.id === 'h10' || s.hold?.kind === 'weather';
  return s.t >= d.open;
}

export const openGates = (s: CountState): GateDef[] => GATES.filter((g) => gateOpen(s, g.id));

export function weatherNow(s: CountState): Weather {
  return weatherAt(s.seed, s.attempt, s.month, s.utc);
}

/** The upper-level winds call: the late balloon's re-run when there is one, else the signed trajectory. */
export const upperWindsGo = (s: CountState) => (s.late ?? s.fd)?.go ?? true;

export function lccNow(s: CountState): Violation[] {
  return violations(weatherNow(s), upperWindsGo(s));
}

const say = (s: CountState, who: Who, text: string, speak = false) => {
  s.log.push({ utc: s.utc, t: s.t, who, text, say: speak });
};

function forecastText(s: CountState): string {
  const f = forecast(s.seed, s.attempt, s.month, s.windowOpen, s.windowClose, s.utc);
  const names: Record<RuleId, string> = {
    cumulus: 'cumulus clouds', anvil: 'anvil clouds', lightning: 'lightning', fieldMill: 'the field mills', thickCloud: 'a thick cloud layer',
    groundWinds: 'gusty ground winds', temperature: 'cold temperatures', seaState: 'the sea state in the abort zone', upperWinds: 'upper-level winds',
  };
  const concerns = f.concerns.map((c) => names[c]);
  return `${f.goPct}% chance of favorable weather for the window${concerns.length ? `. Concerns: ${concerns.join(', ')}` : ''}.`;
}

/** Every reason the count cannot leave the final hold right now. */
export function blockers(s: CountState): string[] {
  const out: string[] = [];
  const active = s.issues.filter((i) => i.until > s.utc);
  for (const i of active) out.push(i.text);
  if (!gateDone(s, 'poll')) out.push('final poll not complete');
  for (const v of lccNow(s)) out.push(`weather: ${v.text}`);
  return out;
}

/** End of the count: scrub this attempt. */
function scrub(s: CountState, reason: string) {
  s.phase = 'scrubbed';
  s.hold = { kind: 'weather', reason: `SCRUB: ${reason}`, until: null };
  s.scrubs = [...s.scrubs, { attempt: s.attempt, reason, utc: s.utc }];
  const c = SCRUB_COST[s.vehicle];
  s.costM += s.tanked ? c.wet : c.dry;
  say(s, 'LD', `We are scrubbing today's attempt: ${reason}. We will recycle ${s.tanked ? '48' : '24'} hours.`, true);
}

/** The next attempt after a scrub: 24 hours later, or 48 if the rocket had been fueled (detank, re-service). */
export function recycle(s: CountState): CountState {
  const days = s.tanked ? 2 : 1;
  // a lunar window comes back about 50 minutes later each day
  const open = s.windowOpen + days * 86_400_000 + days * 50 * 60_000;
  const next = newCount({
    vehicle: s.vehicle, callsign: s.callsign, seed: s.seed, month: s.month, windowOpen: open, attempt: s.attempt + days,
    fromT: s.tanked ? CALL_TO_STATIONS : -24 * H, costM: s.costM, scrubs: s.scrubs,
  });
  next.utc = Math.max(next.utc, s.utc);
  return next;
}

export interface StepResult {
  s: CountState;
  /** Log lines produced by this step (for the voice loop). */
  fresh: CountLog[];
}

/**
 * Advances the count by `dtMs` of calendar time. Returns a new state (the input is not modified) and
 * the log lines it produced.
 */
export function stepCount(prev: CountState, dtMs: number): StepResult {
  const s: CountState = { ...prev, log: [...prev.log], gates: { ...prev.gates }, issues: [...prev.issues], holdsDone: [...prev.holdsDone] };
  const logStart = s.log.length;
  if (s.phase !== 'count') return { s, fresh: [] };
  const list = milestones(s.vehicle, s.callsign);
  let left = dtMs / 1000;
  let guard = 0;
  while (left > 1e-6 && s.phase === 'count' && guard++ < 10_000) {
    // ----------------------------------------------------------------- holding
    if (s.hold) {
      const h = s.hold;
      const step = Math.min(left, 30);
      s.utc += step * 1000;
      left -= step;
      s.issues = s.issues.filter((i) => i.until > s.utc);
      // nothing can launch after the window closes, even with the count resumed right now
      if (s.utc - s.t * 1000 > s.windowClose) {
        scrub(s, 'the launch window closed');
        break;
      }
      let release = false;
      if (h.kind === 'issue') release = !s.issues.length;
      else if (h.kind === 'gate') release = gateDone(s, h.id as GateId) && !s.issues.length;
      else if (h.kind === 'builtin' && h.id !== 'h10') release = s.utc >= (h.until ?? 0);
      else {
        // the final hold (or a recycle to it): the window must be open and everyone GO
        release = s.utc >= s.windowOpen - 10 * 60_000 && blockers(s).length === 0;
      }
      if (release) {
        if (h.kind === 'builtin') say(s, 'NTD', `Coming out of the hold: ${BUILT_INS.find((b) => b.id === h.id)?.text ?? 'resume the count'}.`, h.id === 'h10');
        else say(s, 'NTD', `Resume the count at T-${clock(-s.t)}.`, true);
        if (h.id === 'h8') say(s, 'LD', 'Launch team, you are GO for tanking.', true);
        s.hold = null;
      }
      continue;
    }
    // ----------------------------------------------------------------- counting
    const bi = BUILT_INS.find((b) => !s.holdsDone.includes(b.id) && b.t > s.t - 1e-6);
    const m = list[s.next];
    const dues = GATES.filter((g) => !gateDone(s, g.id) && g.id !== 'poll' && g.due > s.t - 1e-6).map((g) => g.due);
    const boundary = Math.min(bi ? bi.t : 0, m ? m.t : 0, ...dues, HANDOFF_T);
    const adv = Math.min(left, boundary - s.t);
    s.t += adv;
    s.utc += adv * 1000;
    left -= adv;
    // milestones at this T
    while (list[s.next] && list[s.next].t <= s.t + 1e-6) {
      const ms = list[s.next++];
      fire(s, ms);
    }
    if (s.phase !== 'count') break;
    // weather in the terminal count: any violation recycles to T-10 minutes
    if (s.t > -10 * M + 1e-6 && s.t < HANDOFF_T - 1e-6) {
      const v = lccNow(s);
      if (v.length) {
        say(s, 'LWO', `Hold, hold, hold. ${v[0].text}: we are NO-GO.`, true);
        s.t = -10 * M;
        s.next = list.findIndex((x) => x.t > s.t);
        s.hold = { kind: 'weather', reason: `Recycled to T-10: ${v.map((x) => x.text).join(', ')}`, until: null };
        continue;
      }
    }
    // a gate due now and not done holds the count
    const late = GATES.find((g) => g.id !== 'poll' && !gateDone(s, g.id) && Math.abs(g.due - s.t) < 1e-6);
    if (late) {
      s.hold = { kind: 'gate', id: late.id, reason: `Holding for the crew: ${late.label.toLowerCase()}`, until: null };
      say(s, 'NTD', `Hold the count at T-${clock(-s.t)}: waiting on the crew (${late.label.toLowerCase()}).`, true);
      continue;
    }
    // a built-in hold at this T
    if (bi && Math.abs(bi.t - s.t) < 1e-6) {
      s.holdsDone.push(bi.id);
      const planned = s.release[bi.id] ?? s.utc;
      s.hold = { kind: 'builtin', id: bi.id, reason: `Built-in hold at T-${clock(-bi.t)}: ${bi.text}`, until: bi.flex ? null : Math.max(s.utc, planned) };
      say(s, 'NTD', `We are in the planned hold at T-${clock(-bi.t)}: ${bi.text}.`, bi.flex);
      if (bi.id === 'h10') say(s, 'LD', 'Stand by for the final GO/NO-GO poll.', true);
      if (bi.id === 'h8') {
        const f = forecast(s.seed, s.attempt, s.month, s.windowOpen, s.windowClose, s.utc);
        if (f.goPct < 20) {
          scrub(s, `weather: only ${f.goPct}% chance of acceptable conditions, no tanking`);
          break;
        }
      }
      continue;
    }
    if (s.t >= HANDOFF_T - 1e-6) {
      s.phase = 'handoff';
      break;
    }
  }
  return { s, fresh: s.log.slice(logStart) };
}

function fire(s: CountState, m: Milestone) {
  switch (m.key) {
    case 'tank':
      s.tanked = true;
      break;
    case 'forecast':
      say(s, 'LWO', `${m.text}: ${forecastText(s)}`, m.say);
      return;
    case 'balloon':
      s.balloonDue = true;
      break;
    case 'hatch':
      s.hatch = true;
      break;
    case 'caa':
      s.caaRetracted = true;
      break;
    default:
      break;
  }
  say(s, m.who, m.text, m.say);
}

/** The crew finished a gate; each mistake costs an unplanned hold while the team works it. */
export function completeGate(prev: CountState, g: GateId, mistakes: { text: string; minutes: number }[] = []): CountState {
  const s: CountState = { ...prev, gates: { ...prev.gates, [g]: prev.utc }, issues: [...prev.issues], log: [...prev.log] };
  for (const m of mistakes) {
    s.issues.push({ text: m.text, until: s.utc + m.minutes * 60_000 });
    say(s, 'NTD', `${m.text}. We'll work it: about ${m.minutes} minutes.`, true);
  }
  if (mistakes.length && !s.hold && s.phase === 'count') s.hold = { kind: 'issue', reason: mistakes.map((m) => m.text).join('; '), until: null };
  return s;
}

/** The trajectory signed at the Flight Dynamics desk. */
export function signFd(prev: CountState, r: FdResult): CountState {
  const s = completeGate({ ...prev, fd: r }, 'fd');
  say(s, 'FD', `Day-of-launch trajectory signed: pitch-over ${r.kickDeg.toFixed(1)}°, q-alpha margin ${(r.margin * 100).toFixed(0)}%. ${r.go ? 'Flight Dynamics is GO.' : 'Upper-level winds are NO-GO as of now.'}`, true);
  return s;
}

/** Flight Dynamics' answer from the late balloon. */
export function setLate(prev: CountState, r: FdResult): CountState {
  const s: CountState = { ...prev, late: r, balloonDue: false, log: [...prev.log] };
  say(s, 'FD', r.go
    ? `Late balloon re-run: loads within limits, ${(r.margin * 100).toFixed(0)}% margin. Flight Dynamics is GO.`
    : `Late balloon re-run: q-alpha ${(-r.margin * 100).toFixed(0)}% over the limit. Upper-level winds are NO-GO.`, true);
  return s;
}

/** "4:05:00" for 14 700 s. */
export function clock(sec: number): string {
  const x = Math.max(0, Math.round(sec));
  const h = Math.floor(x / 3600);
  const m = Math.floor((x % 3600) / 60);
  const s = x % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** How fast the count runs against real time: live while the crew has something to do, time-lapsed otherwise. */
export function pace(s: CountState, where: 'world' | 'scene'): number {
  if (s.phase !== 'count') return 1;
  if (!s.hold && s.t > -10 * M) return 1;
  if (openGates(s).length) return 1;
  if (s.hold && (s.hold.kind === 'gate' || s.hold.kind === 'issue')) return where === 'scene' ? 10 : 1;
  if (s.hold?.id === 'h10' || s.hold?.kind === 'weather') return 10;
  return where === 'world' ? 900 : 60;
}
