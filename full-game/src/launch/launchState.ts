/**
 * Launch-day state. The simulation object lives outside React (it is stepped every frame); the zustand
 * store holds what the HUD shows, refreshed ten times a second.
 */
import { create } from 'zustand';
import { ABORT_NAMES, type AbortMode } from '../sim/ascent/abort';
import {
  AscentSim, defaultPlan, designPitchProgram, FAILURE_NAMES, type AscentConfig, type AscentPlan, type AscentTelemetry, type DefectEvent,
  type FailureKind, type FailureSpec, type FlightEvent,
} from '../sim/ascent/flight';
import { spacecraftFromDesign } from '../sim/ascent/stack';
import { VEHICLES } from '../sim/ascent/vehicles';
import { windAt, windProfile, type WindProfile } from '../sim/ascent/winds';
import { createRng } from '../sim/core/rng';
import { LAUNCH_VEHICLES } from '../sim/design/catalog';
import type { Design } from '../sim/design/design';
import { setPad } from './frame';
import { newRollout, type RolloutState } from './rollout';

export type CameraMode = 'auto' | 'pad' | 'tower' | 'tracker' | 'chase' | 'onboard' | 'cockpit';
export const CAMERA_NAMES: Record<CameraMode, string> = {
  auto: 'Director',
  pad: 'Pad camera',
  tower: 'Tower camera',
  tracker: 'Long-range tracker',
  chase: 'Chase (drag to orbit)',
  onboard: 'Onboard: looking aft',
  cockpit: 'Cockpit',
};

export interface LaunchSetup {
  source: 'career' | 'simulator';
  mode: 'guided' | 'expert';
  design: Design;
  cgOffset: [number, number];
  seed: number;
  /** Calendar month of the launch (winds aloft season). */
  month: number;
  /** Launch time (UTC ms): sets the Sun. */
  utcMs: number;
  failures: FailureSpec[];
  defects: DefectEvent[];
  /** What was actually loaded at the launch site: usable propellant, and what the mixture ratio strands. */
  loaded?: { propKg: number; strandedKg: number };
  /** Career: the rollout's incidents and hours go back to the program. */
  onRolledOut?: (hours: number, incidents: string[]) => void;
  /** Career launch day: the trajectory Flight Dynamics signed and the winds it is flown through. */
  plan?: AscentPlan;
  winds?: WindProfile;
  /** The day is run by the career countdown (Astrovan, pad, cabin) instead of the briefing. */
  countdown?: boolean;
}

/**
 * rollout → (simulator: brief) → count → flight → done. Career launch day: ride (the Astrovan) → pad (walk
 * to the hatch) → cabin (the crew checklist while the count runs) → count (the last 40 s) → flight.
 */
export type LaunchStage = 'rollout' | 'brief' | 'ride' | 'pad' | 'cabin' | 'count' | 'flight' | 'done';

export interface Callout {
  t: number;
  who: string;
  text: string;
}

interface LaunchState {
  setup: LaunchSetup | null;
  stage: LaunchStage;
  plan: AscentPlan | null;
  winds: WindProfile | null;
  design: { kickDeg: number; gammaDeg: number; altitudeKm: number; maxQ: number } | null;
  busy: string | null;
  /** Countdown clock before the simulation starts (s, negative). */
  count: number;
  camera: CameraMode;
  warp: number;
  paused: boolean;
  tel: AscentTelemetry | null;
  events: FlightEvent[];
  callouts: Callout[];
  /** Bumped whenever `launch.sim` is replaced, so the scene re-mounts the vehicle. */
  simVersion: number;
  begin: (s: LaunchSetup, start?: 'rollout' | 'brief' | 'ride') => void;
  /** Career launch day: on to the next part of the day in the scene. */
  setStage: (stage: LaunchStage) => void;
  /** Rollout readouts for the HUD (refreshed with the telemetry). */
  roll: RolloutState | null;
  finishRollout: () => void;
  setPlan: (p: Partial<AscentPlan>) => void;
  redesign: () => void;
  startCount: () => void;
  setCamera: (c: CameraMode) => void;
  setWarp: (w: number) => void;
  togglePause: () => void;
  abort: (m?: AbortMode) => void;
  finish: () => void;
  reset: () => void;
}

/** The running simulation (not React state). */
export const launch: { sim: AscentSim | null; cfg: AscentConfig | null; startedAt: number; seen: number; roll: RolloutState | null } = { sim: null, cfg: null, startedAt: 0, seen: 0, roll: null };

const COUNT_START = -40;
/** The simulation starts here; earlier seconds are the terminal count. */
export const SIM_START = -8;

/** The spacecraft as it flies: the design, with the propellant actually loaded (stranded propellant is dead mass). */
export function setupSpacecraft(s: LaunchSetup) {
  const sc = spacecraftFromDesign(s.design, s.cgOffset);
  if (s.loaded) {
    sc.smPropKg = s.loaded.propKg;
    sc.smDryKg += s.loaded.strandedKg;
  }
  return sc;
}

export function buildConfig(s: LaunchSetup, plan: AscentPlan, winds: WindProfile): AscentConfig {
  const spacecraft = setupSpacecraft(s);
  return {
    vehicleId: s.design.launchVehicle,
    spacecraft,
    plan,
    winds,
    failures: s.failures,
    defects: s.defects,
    autoAbort: true,
    redundancy: s.design.redundancy,
  };
}

export const useLaunch = create<LaunchState>((set, get) => ({
  setup: null,
  stage: 'brief',
  plan: null,
  winds: null,
  design: null,
  busy: null,
  count: COUNT_START,
  camera: 'auto',
  warp: 1,
  paused: false,
  tel: null,
  events: [],
  callouts: [],
  simVersion: 0,
  roll: null,

  begin: (setup, start = 'brief') => {
    const vehicle = VEHICLES[setup.design.launchVehicle];
    setPad(vehicle.pad);
    const winds = setup.winds ?? windProfile(setup.seed, setup.month);
    const plan = setup.plan ?? defaultPlan(setup.design.launchVehicle);
    // a preview stack on the pad while the team plans the day
    launch.cfg = buildConfig(setup, plan, winds);
    launch.sim = new AscentSim(launch.cfg);
    launch.roll = start === 'rollout' ? newRollout(setup.design.launchVehicle) : null;
    set((s) => ({
      setup, stage: start, plan, winds, design: null, count: COUNT_START, camera: start === 'rollout' ? 'chase' : start === 'ride' ? 'chase' : 'pad', warp: start === 'rollout' ? 50 : 1,
      paused: false, tel: null, events: [], callouts: [], simVersion: s.simVersion + 1, roll: launch.roll,
    }));
    if (start === 'brief') get().redesign();
  },

  finishRollout: () => {
    const r = launch.roll;
    const setup = get().setup;
    if (r && setup?.onRolledOut) setup.onRolledOut(r.t / 3600, r.incidents);
    launch.roll = null;
    set({ stage: 'brief', roll: null, camera: 'pad', warp: 1 });
    // the career goes on to the countdown, where Flight Dynamics designs the trajectory
    if (setup?.source !== 'career') get().redesign();
  },

  setStage: (stage) => set({ stage, camera: stage === 'cabin' ? 'cockpit' : get().camera }),

  setPlan: (p) => {
    const plan = { ...get().plan!, ...p };
    set({ plan });
  },

  redesign: () => {
    const { setup, plan, winds } = get();
    if (!setup || !plan || !winds) return;
    set({ busy: 'Flight dynamics: designing the pitch program for today’s winds…' });
    // let the message paint before the 6-DOF trials run
    setTimeout(() => {
      const d = designPitchProgram(buildConfig(setup, plan, winds));
      set({ design: d, plan: { ...get().plan!, kickDeg: Math.round(d.kickDeg * 10) / 10 }, busy: null });
    }, 30);
  },

  startCount: () => {
    const { setup, plan, winds } = get();
    if (!setup || !plan || !winds) return;
    launch.cfg = buildConfig(setup, plan, winds);
    launch.sim = new AscentSim(launch.cfg);
    launch.seen = 0;
    set((s) => ({ stage: 'count', count: COUNT_START, camera: 'auto', events: [], simVersion: s.simVersion + 1, callouts: [{ t: COUNT_START, who: 'Launch director', text: `${vehicle(setup)} team, you are go for launch.` }] }));
  },

  setCamera: (camera) => set({ camera }),
  setWarp: (warp) => set({ warp, paused: false }),
  togglePause: () => set((s) => ({ paused: !s.paused })),

  abort: (m) => {
    const sim = launch.sim;
    if (!sim) return;
    const mode = sim.triggerAbort(m, 'Crew abort');
    if (mode) set({ camera: 'auto' });
  },

  finish: () => set({ stage: 'done' }),
  reset: () => {
    launch.sim = null;
    set((s) => ({ setup: null, stage: 'brief', tel: null, events: [], callouts: [], simVersion: s.simVersion + 1 }));
  },
}));

const vehicle = (s: LaunchSetup) => LAUNCH_VEHICLES[s.design.launchVehicle].name;

/** Seeded launch-vehicle failures from the vehicle's reliability (career flights). */
export function seedFailures(seed: number, design: Design): FailureSpec[] {
  const rng = createRng(seed ^ 0xa5c3_9e11);
  const lv = LAUNCH_VEHICLES[design.launchVehicle];
  if (rng.next() > 1 - lv.reliability) return [];
  const kinds: [FailureKind, number][] = [['engineOut', 0.35], ['underperform', 0.2], ['tvcHardover', 0.12], ['imuDrift', 0.1], ['boosterBreach', 0.08], ['sepFail', 0.07], ['upperIgnition', 0.08]];
  let x = rng.next();
  let kind: FailureKind = 'engineOut';
  for (const [k, w] of kinds) {
    if (x < w) { kind = k; break; }
    x -= w;
  }
  const t = kind === 'boosterBreach' || kind === 'sepFail' ? 20 + rng.next() * 100 : kind === 'upperIgnition' ? 0 : 30 + rng.next() * 420;
  return [{ kind, t, engine: Math.floor(rng.next() * 4), magnitude: kind === 'underperform' ? 0.04 + rng.next() * 0.06 : undefined }];
}

/** Launch-control voice loop lines for flight events. */
export function calloutFor(e: FlightEvent): Callout | null {
  const say = (who: string, text: string): Callout => ({ t: e.t, who, text });
  switch (e.kind) {
    case 'ignition':
      return e.t < 0 ? say('Launch control', 'Go for main engine start… we have main engine start.') : null;
    case 'liftoff':
      return say('Launch control', 'Three, two, one, booster ignition, and liftoff!');
    case 'tower':
      return say('Launch control', 'Clear of the tower. Roll and pitch maneuver under way.');
    case 'mach':
      return say('Flight', 'Vehicle is supersonic.');
    case 'maxq':
      return say('Flight', 'Max-Q: maximum dynamic pressure on the vehicle.');
    case 'sep':
      return say('Flight', `${e.text}. Good stage performance.`);
    case 'las':
      return say('Flight', 'Launch abort system jettison confirmed. Crew module windows clear.');
    case 'meco':
      return say('Flight', `${e.text}.`);
    case 'prm':
      return say('Flight', e.text);
    case 'orbit':
      return say('Flight', `${e.text}. Welcome to space.`);
    case 'abort':
      return say('Flight', e.text);
    case 'fail':
      return say('Booster', e.text);
    case 'defect':
      return say('EECOM', `${e.text}`);
    case 'lost':
      return say('Flight', e.text);
    default:
      return null;
  }
}

/** Launch-weather notes from the winds aloft (pad abort landing, upper-level winds). */
export function weatherNotes(w: WindProfile): { ok: boolean; text: string }[] {
  const [e0, n0] = windAt(w, 10);
  const surface = Math.hypot(e0, n0);
  // wind blowing toward the west (negative east component) pushes a pad-abort capsule back over land
  const onshore = -e0;
  const notes: { ok: boolean; text: string }[] = [];
  notes.push({ ok: surface < 17.5, text: `Surface wind ${surface.toFixed(1)} m/s (limit 17.5 m/s, 34 kn)` });
  notes.push({ ok: onshore < 6, text: onshore >= 6 ? `Onshore wind ${onshore.toFixed(1)} m/s: a pad abort could drift back over land` : 'Pad-abort landing area: offshore or light wind' });
  notes.push({ ok: w.jetSpeed < 60, text: `Jet stream ${w.jetSpeed.toFixed(0)} m/s at ${w.jetKm.toFixed(1)} km${w.jetSpeed > 45 ? ': high wind shear, expect loads near max-Q' : ''}` });
  return notes;
}

export { ABORT_NAMES, FAILURE_NAMES };
