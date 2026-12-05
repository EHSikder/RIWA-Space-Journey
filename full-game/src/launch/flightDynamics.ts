/**
 * The Flight Dynamics desk: the day-of-launch trajectory against the measured winds.
 *
 * Each launch day has a forecast wind profile (the evening-before balloon the desk designs against) and
 * the late balloon released on launch morning, which drifts part of the way toward a different profile.
 * The desk designs the pitch-over for the winds (`designPitchProgram`: the staging flight-path angle),
 * then flies a check case through max-Q and reads the peak q·α against the vehicle's structural limit.
 */
import { AscentSim, defaultPlan, designPitchProgram, type AscentPlan } from '../sim/ascent/flight';
import { windProfile, type WindLayer, type WindProfile } from '../sim/ascent/winds';
import type { FdResult } from '../game/launchday/countdown';
import { buildConfig, type LaunchSetup } from './launchState';
import { createRng } from '../sim/core/rng';

const DEG = Math.PI / 180;

function blendLayer(a: WindLayer, b: WindLayer, f: number): WindLayer {
  const toVec = (l: WindLayer) => [l.speed * Math.sin(l.fromDeg * DEG), l.speed * Math.cos(l.fromDeg * DEG)];
  const [ax, ay] = toVec(a);
  const [bx, by] = toVec(b);
  const x = ax + (bx - ax) * f;
  const y = ay + (by - ay) * f;
  return { hKm: a.hKm + (b.hKm - a.hKm) * f, speed: Math.hypot(x, y), fromDeg: ((Math.atan2(x, y) / DEG) + 360) % 360 };
}

/** Wind profiles for a launch attempt: the forecast the desk signs against, and the late balloon. */
export function dayWinds(seed: number, attempt: number, month: number, which: 'forecast' | 'late'): WindProfile {
  const base = windProfile((seed ^ 0x51ed_27f3) + attempt * 977, month);
  if (which === 'forecast') return base;
  const other = windProfile((seed ^ 0x2b8f_6d11) + attempt * 977, month);
  const f = 0.15 + createRng(seed + attempt * 31).next() * 0.5;
  const layers = base.layers.map((l, i) => blendLayer(l, other.layers[i], f));
  const jet = layers.reduce((m, l) => (l.speed > m.speed ? l : m), layers[0]);
  return { layers, shear: base.shear.map((s, i) => ({ ...s, amp: s.amp + (other.shear[i].amp - s.amp) * f })), jetSpeed: jet.speed, jetKm: jet.hKm, surface: layers[0].speed };
}

/** Fly the plan through max-Q and booster separation; peak q·α against the limit. */
export function loadCheck(setup: LaunchSetup, plan: AscentPlan, winds: WindProfile): { peak: number; limit: number; maxQ: number; ok: boolean } {
  const sim = new AscentSim({ ...buildConfig(setup, plan, winds), failures: [], defects: [], autoAbort: false });
  let peak = 0;
  let limit = 1;
  while (sim.phase === 'holddown' || (sim.phase === 'ascent' && sim.t < 170)) {
    sim.advance(0.25);
    const tl = sim.telemetry();
    peak = Math.max(peak, tl.qAlpha);
    limit = tl.qAlphaLimit;
  }
  return { peak, limit, maxQ: sim.telemetry().maxQ, ok: sim.phase !== 'lost' };
}

/**
 * The desk's work: design the pitch-over for these winds (unless `fixed` keeps the plan as signed, for
 * the late-balloon re-run) and check the loads. Returns the plan and the verdict.
 */
export function runFlightDynamics(setup: LaunchSetup, winds: WindProfile, base?: AscentPlan, fixed = false): { plan: AscentPlan; result: FdResult } {
  let plan = base ?? defaultPlan(setup.design.launchVehicle);
  let gammaDeg = NaN;
  if (!fixed) {
    const d = designPitchProgram(buildConfig(setup, plan, winds));
    plan = { ...plan, kickDeg: Math.round(d.kickDeg * 10) / 10 };
    gammaDeg = d.gammaDeg;
  }
  const c = loadCheck(setup, plan, winds);
  const margin = 1 - c.peak / c.limit;
  return {
    plan,
    result: { kickDeg: plan.kickDeg, gammaDeg, maxQ: c.maxQ, peakQAlpha: c.peak, qAlphaLimit: c.limit, margin, go: c.ok && margin >= 0 },
  };
}
