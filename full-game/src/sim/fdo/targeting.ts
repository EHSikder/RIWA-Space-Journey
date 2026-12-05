/**
 * Houston's Flight Dynamics Officer: targeting translunar injection, midcourse corrections and lunar
 * orbit insertion in the full-ephemeris model.
 *
 * The method is the classic one: an analytic first guess (a Hohmann-like transfer timed so the apogee
 * falls where the Moon will be), a coarse search, then Newton's method on the burn (time of ignition and
 * Δv components) with a finite-difference Jacobian, solving for the perilune conditions at the Moon:
 * radius, inclination to the lunar equator, latitude, the Earth perigee of a free return, or a position
 * at a time (the NRHO insertion point). Minimum-norm steps when there are more unknowns than goals.
 */
import { MU_EARTH, MU_MOON, R_EARTH, R_MOON } from '../core/constants';
import { Dopri5 } from '../core/integrators';
import { minNormStep } from '../core/linalg';
import { add, cross, dot, norm, normalize, scale, sub, vec3, type Vec3 } from '../core/vec3';
import { coastDerivative, type GravityModel } from '../orbit/gravity';
import { visViva } from '../orbit/kepler';
import { bPlane, encounter, impactParameter, type Encounter, type Perilune } from './flyby';

const DAY = 86_400;
const OPTS = { rtol: 1e-10, atol: Float64Array.of(1e-2, 1e-2, 1e-2, 1e-5, 1e-5, 1e-5), hMax: 600, hInit: 10 };

/** What the trajectory must do at the Moon. */
export type LunarTarget =
  | {
    kind: 'perilune';
    /** Perilune radius from the Moon's centre (m). */
    rp: number;
    /** Inclination to the lunar equator (rad) and latitude of the perilune point (rad), when constrained. */
    inc?: number;
    lat?: number;
    /** Free return: the Earth perigee altitude after the flyby (m). */
    returnPerigeeAlt?: number;
    /** Time of perilune (s), when the transfer time is constrained. */
    t?: number;
    /** Aim by B-plane angle (rad, from T toward R) instead of inclination. */
    theta?: number;
    /** Arrive at this perilune position relative to the Moon (inertial axes), time free. */
    rVec?: Vec3;
  }
  | { kind: 'point'; t: number; r: Vec3 };

/** A burn as Houston uplinks it: time of ignition of the equivalent impulse and Δv in a local frame. */
export interface Impulse {
  t: number;
  /** Δv components (m/s): along velocity, along the orbit normal (r × v), radial-out — relative to `body`. */
  prograde: number;
  normal: number;
  radial: number;
  body: 'earth' | 'moon';
}

export const impulseMagnitude = (b: Impulse) => Math.hypot(b.prograde, b.normal, b.radial);

/** LVLH basis (prograde, normal, radial) of a state relative to a body. */
export function lvlh(r: Vec3, v: Vec3): { p: Vec3; n: Vec3; r: Vec3 } {
  const p = normalize(v);
  const n = normalize(cross(r, v));
  return { p, n, r: cross(p, n) };
}

/** The inertial Δv of an impulse applied to a geocentric state at its time. */
export function impulseVector(b: Impulse, s: Float64Array, model: GravityModel): Vec3 {
  let r = vec3(s[0], s[1], s[2]);
  let v = vec3(s[3], s[4], s[5]);
  if (b.body === 'moon') {
    const m = model.moon!.position(b.t), mv = model.moon!.velocity(b.t);
    r = sub(r, m);
    v = sub(v, mv);
  }
  const f = lvlh(r, v);
  return add(add(scale(f.p, b.prograde), scale(f.n, b.normal)), scale(f.r, b.radial));
}

/** The impulse (local components about `body`) that changes state s at t by the inertial Δv `dv`. */
export function impulseFromVector(t: number, s: Float64Array, dv: Vec3, model: GravityModel, body: 'earth' | 'moon' = 'moon'): Impulse {
  let r = vec3(s[0], s[1], s[2]);
  let v = vec3(s[3], s[4], s[5]);
  if (body === 'moon') {
    r = sub(r, model.moon!.position(t));
    v = sub(v, model.moon!.velocity(t));
  }
  const f = lvlh(r, v);
  return { t, prograde: dot(dv, f.p), normal: dot(dv, f.n), radial: dot(dv, f.r), body };
}

/** Coast a state from t0 to t1 (forward only). */
export function coast(s0: Float64Array, t0: number, t1: number, model: GravityModel): Float64Array {
  const s = Float64Array.from(s0);
  if (t1 > t0) new Dopri5(6, coastDerivative(model), OPTS).integrate(t0, s, t1);
  return s;
}

export function applyImpulse(s: Float64Array, b: Impulse, model: GravityModel): Float64Array {
  const dv = impulseVector(b, s, model);
  const out = Float64Array.from(s);
  out[3] += dv.x; out[4] += dv.y; out[5] += dv.z;
  return out;
}

export interface TargetResult {
  burn: Impulse;
  enc: Encounter;
  /** Largest scaled miss after convergence (1 = 100 km or 1°). */
  miss: number;
  ok: boolean;
  iterations: number;
}

/** Scaled residuals of an encounter against a target (km/100, degrees, km/50). */
export function residuals(enc: Encounter, target: LunarTarget, sAtT?: Float64Array, moon?: GravityModel['moon']): number[] | null {
  if (target.kind === 'point') {
    if (!sAtT) return null;
    return [(sAtT[0] - target.r.x) / 1e5, (sAtT[1] - target.r.y) / 1e5, (sAtT[2] - target.r.z) / 1e5];
  }
  const p = enc.perilune;
  if (!p) return null;
  const out: number[] = [];
  if (target.rVec && moon) {
    const m = moon.position(p.t);
    return [(p.s[0] - m.x - target.rVec.x) / 1e5, (p.s[1] - m.y - target.rVec.y) / 1e5, (p.s[2] - m.z - target.rVec.z) / 1e5];
  }
  const bp = (target.inc !== undefined || target.theta !== undefined) && moon ? bPlane(p, moon) : null;
  if (bp && target.theta !== undefined) {
    const bStar = impactParameter(target.rp, bp.vinf);
    out.push((bp.BT - bStar * Math.cos(target.theta)) / 1e5, (bp.BR - bStar * Math.sin(target.theta)) / 1e5);
  } else if (bp && target.inc !== undefined) {
    // radius and inclination as an aim point in the B-plane: cos i = cos θ · cos δ
    const bStar = impactParameter(target.rp, bp.vinf);
    const c = Math.max(-1, Math.min(1, Math.cos(target.inc) / Math.cos(bp.dec)));
    const th0 = Math.acos(c);
    const thNow = Math.atan2(bp.BR, bp.BT);
    // the branch (±θ) nearer where the trajectory already aims
    const cand = [th0, -th0];
    const th = cand.reduce((a, x) => (Math.abs(Math.atan2(Math.sin(x - thNow), Math.cos(x - thNow))) < Math.abs(Math.atan2(Math.sin(a - thNow), Math.cos(a - thNow))) ? x : a));
    // sign convention of θ relative to inclination: pick the branch whose inclination matches
    out.push((bp.BT - bStar * Math.cos(th)) / 1e5, (bp.BR - bStar * Math.sin(th)) / 1e5);
  } else {
    out.push((p.rp - target.rp) / 1e5);
  }
  if (target.lat !== undefined) out.push(((p.lat - target.lat) * 180) / Math.PI);
  if (target.t !== undefined) out.push((p.t - target.t) / 3600);
  if (target.returnPerigeeAlt !== undefined) {
    if (enc.returnPerigeeAlt === undefined) return null;
    out.push((enc.returnPerigeeAlt - target.returnPerigeeAlt) / 5e4);
  }
  return out;
}

/**
 * Newton's method on the unknown burn parameters u (mapped to an impulse by `burnOf`), evaluating the
 * trajectory with `evaluate`. Forward-difference Jacobian, minimum-norm steps, backtracking.
 */
function newton(u0: number[], weights: number[], evalU: (u: number[]) => { F: number[] | null; enc: Encounter; burn: Impulse }, steps: number[], maxIter = 25) {
  let u = [...u0];
  let cur = evalU(u);
  if (!cur.F) throw new Error('targeting: no lunar encounter from the first guess');
  const nrm = (F: number[]) => Math.max(...F.map(Math.abs));
  let it = 0;
  for (; it < maxIter; it++) {
    const F = cur.F!;
    if ((globalThis as { __fdoDebug?: boolean }).__fdoDebug) console.log('newton', it, F.map((x) => x.toFixed(3)).join(' '));
    if (nrm(F) < 1e-3) break;
    const m = F.length, n = u.length;
    const J = new Float64Array(m * n);
    let lost = false;
    for (let k = 0; k < n && !lost; k++) {
      // forward difference, or backward if the forward step loses the encounter
      let h = steps[k];
      const up = [...u];
      up[k] += h;
      let e = evalU(up);
      if (!e.F) {
        h = -h;
        up[k] = u[k] + h;
        e = evalU(up);
      }
      if (!e.F) { lost = true; break; }
      for (let i = 0; i < m; i++) J[i * n + k] = (e.F[i] - F[i]) / h;
    }
    if (lost) break;
    const d = minNormStep(J, Float64Array.from(F), m, n, Float64Array.from(weights));
    let lam = 1;
    let next = cur;
    let un = u;
    for (let ls = 0; ls < 8; ls++) {
      un = u.map((x, k) => x + lam * d[k]);
      next = evalU(un);
      if (next.F && nrm(next.F) < nrm(F)) break;
      lam /= 2;
    }
    if (!next.F || nrm(next.F) >= nrm(F)) break;
    u = un;
    cur = next;
  }
  return { u, cur, it, miss: cur.F ? nrm(cur.F) : Infinity };
}

/**
 * Translunar injection from a parking orbit. Unknowns: ignition time and the three Δv components (Earth
 * LVLH). The first guess times the burn so the spacecraft departs opposite where the Moon will be at
 * arrival, with the vis-viva Δv for an apogee at the Moon's distance; a coarse search over time and Δv
 * then finds the encounter that Newton polishes.
 */
export function targetTli(s0: Float64Array, t0: number, model: GravityModel, target: LunarTarget, opts: { earliest?: number; transferDays?: number; windowRevs?: number; holdPrograde?: number; guess?: number[] } = {}): TargetResult {
  const moon = model.moon!;
  const earliest = opts.earliest ?? t0 + 600;
  const tof = (opts.transferDays ?? (target.kind === 'point' ? (target.t - earliest) / DAY : 3.3)) * DAY;
  // the parking orbit, sampled densely for the departure search
  const period = 2 * Math.PI * Math.sqrt(norm(vec3(s0[0], s0[1], s0[2])) ** 3 / MU_EARTH);
  const revs = opts.windowRevs ?? 2;
  const samples: { t: number; s: Float64Array }[] = [];
  {
    const s = coast(s0, t0, earliest, model);
    let t = earliest;
    samples.push({ t, s: Float64Array.from(s) });
    const integ = new Dopri5(6, coastDerivative(model), OPTS);
    const dt = 30;
    for (let k = 0; k < (revs * period) / dt; k++) {
      integ.integrate(t, s, t + dt);
      t += dt;
      samples.push({ t, s: Float64Array.from(s) });
    }
  }
  const stateAt = (tig: number) => {
    const i = Math.max(0, Math.min(samples.length - 1, Math.floor((tig - samples[0].t) / 30)));
    return coast(samples[i].s, samples[i].t, tig, model);
  };
  // departure where the orbit is most nearly opposite the Moon at arrival
  let best = samples[0];
  let bestCos = Infinity;
  for (const sm of samples) {
    const arrival = target.kind === 'point' ? target.t : sm.t + tof;
    const u = normalize(moon.position(arrival));
    const c = dot(normalize(vec3(sm.s[0], sm.s[1], sm.s[2])), u);
    if (c < bestCos) { bestCos = c; best = sm; }
  }
  const evalU = (u: number[]) => {
    const tig = u[0];
    const s = stateAt(tig);
    const burn: Impulse = { t: tig, prograde: u[1], normal: u[2], radial: u[3], body: 'earth' };
    const after = applyImpulse(s, burn, model);
    if (target.kind === 'point') {
      const at = coast(after, tig, target.t, model);
      const enc: Encounter = { perilune: null, closest: Math.hypot(at[0] - target.r.x, at[1] - target.r.y, at[2] - target.r.z), impact: null };
      return { F: residuals(enc, target, at), enc, burn };
    }
    const enc = encounter(after, tig, model, 7, target.returnPerigeeAlt !== undefined);
    return { F: residuals(enc, target, undefined, model.moon), enc, burn };
  };
  // coarse search: ignition time and prograde Δv
  const rDep = norm(vec3(best.s[0], best.s[1], best.s[2]));
  const vDep = norm(vec3(best.s[3], best.s[4], best.s[5]));
  const ra = norm(moon.position(target.kind === 'point' ? target.t : best.t + tof));
  const dv0 = visViva(MU_EARTH, rDep, (rDep + ra) / 2) - vDep;
  let guess = [best.t, dv0, 0, 0];
  let gScore = Infinity;
  // the coarse search scores every goal (in the residuals' units, 1 = 100 km, 1°, 1 h), not just the radius
  const score = (u: number[]) => {
    const e = evalU(u);
    if (target.kind === 'point') return e.enc.closest;
    if (e.enc.impact === 'earth') return Infinity;
    if (!e.F) return 1e4 + e.enc.closest / 1e5;
    return Math.hypot(...e.F.slice(0, target.returnPerigeeAlt !== undefined ? -1 : undefined));
  };
  for (const dt of [-600, -300, 0, 300, 600]) {
    for (const ddv of [-30, -15, 0, 15, 30, 60]) {
      const u = [best.t + dt, dv0 + ddv, 0, 0];
      if (u[0] < earliest) continue;
      const sc = score(u);
      if (sc < gScore) { gScore = sc; guess = u; }
    }
  }
  // pattern search (time, prograde, normal) to get inside Newton's basin
  let st = [120, 4, 4];
  for (let it = 0; it < 60 && (st[0] > 2 || st[1] > 0.05); it++) {
    let improved = false;
    for (const [a, b, c] of [[st[0], 0, 0], [-st[0], 0, 0], [0, st[1], 0], [0, -st[1], 0], [0, 0, st[2]], [0, 0, -st[2]]]) {
      const u = [guess[0] + a, guess[1] + b, guess[2] + c, 0];
      if (u[0] < earliest) continue;
      const sc = score(u);
      if (sc < gScore) { gScore = sc; guess = u; improved = true; }
    }
    if (!improved) st = [st[0] / 2, st[1] / 2, st[2] / 2];
  }
  if (opts.guess) guess = [...opts.guess];
  if (opts.holdPrograde !== undefined) {
    // energy held: solve the aim with ignition time and the other two components
    const hp = opts.holdPrograde;
    const ev3 = (u: number[]) => evalU([u[0], hp, u[1], u[2]]);
    const r = newton([guess[0], guess[2], guess[3]], [1 / 100, 1, 1], ev3, [5, 0.05, 0.05]);
    return { burn: r.cur.burn, enc: r.cur.enc, miss: r.miss, ok: r.miss < 0.05, iterations: r.it };
  }
  const r = newton(guess, [1 / 100, 1, 1, 1], evalU, [5, 0.05, 0.05, 0.05], 40);
  return { burn: r.cur.burn, enc: r.cur.enc, miss: r.miss, ok: r.miss < 0.05, iterations: r.it };
}

/** A midcourse correction at time tc: Δv (Earth LVLH) to put the trajectory back on its target. */
export function targetMcc(s0: Float64Array, t0: number, tc: number, model: GravityModel, target: LunarTarget): TargetResult {
  const s = coast(s0, t0, tc, model);
  const evalU = (u: number[]) => {
    const burn: Impulse = { t: tc, prograde: u[0], normal: u[1], radial: u[2], body: 'earth' };
    const after = applyImpulse(s, burn, model);
    if (target.kind === 'point') {
      const at = coast(after, tc, target.t, model);
      const enc: Encounter = { perilune: null, closest: 0, impact: null };
      return { F: residuals(enc, target, at), enc, burn };
    }
    const enc = encounter(after, tc, model, 7, target.returnPerigeeAlt !== undefined);
    return { F: residuals(enc, target, undefined, model.moon), enc, burn };
  };
  // far off course (no encounter as it stands): first find small burns that bring the Moon back in reach
  let u0 = [0, 0, 0];
  if (!evalU(u0).F) {
    let best = Infinity;
    for (const mag of [2, 5, 10, 20, 40, 80])
      for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const c of [-1, 0, 1]) {
        if (!a && !b && !c) continue;
        const k = mag / Math.hypot(a, b, c);
        const e = evalU([a * k, b * k, c * k]);
        const score = e.F ? Math.hypot(...e.F) : 1e3 + e.enc.closest / 1e6;
        if (score < best) { best = score; u0 = [a * k, b * k, c * k]; }
      }
  }
  const r = newton(u0, [1, 1, 1], evalU, [0.02, 0.02, 0.02]);
  return { burn: r.cur.burn, enc: r.cur.enc, miss: r.miss, ok: r.miss < 0.05, iterations: r.it };
}

// ------------------------------------------------------------------ lunar orbit insertion
export type InsertionKind = 'llo' | 'elfo' | 'nrho';

/** Semi-major axis of a lunar orbit with the given period. */
export const lunarSma = (periodS: number) => Math.cbrt((MU_MOON * periodS * periodS) / (4 * Math.PI * Math.PI));

/**
 * The insertion impulse at perilune: circularize for LLO, set the apolune for a 12-hour ELFO
 * (retrograde, along the velocity), or match the NRHO's velocity at the arrival point.
 */
export function insertionImpulse(p: Perilune, kind: InsertionKind, model: GravityModel, nrhoVelocity?: Vec3): { burn: Impulse; dv: number } {
  if (kind === 'nrho') {
    if (!nrhoVelocity) throw new Error('NRHO insertion needs the reference velocity');
    const dv = sub(nrhoVelocity, vec3(p.s[3], p.s[4], p.s[5]));
    const m = model.moon!.position(p.t), mv = model.moon!.velocity(p.t);
    const f = lvlh(sub(vec3(p.s[0], p.s[1], p.s[2]), m), sub(vec3(p.s[3], p.s[4], p.s[5]), mv));
    const burn: Impulse = { t: p.t, prograde: dot(dv, f.p), normal: dot(dv, f.n), radial: dot(dv, f.r), body: 'moon' };
    return { burn, dv: norm(dv) };
  }
  const a = kind === 'llo' ? p.rp : lunarSma(12 * 3600);
  const vTarget = Math.sqrt(MU_MOON * (2 / p.rp - 1 / a));
  const dvp = vTarget - p.vp;
  return { burn: { t: p.t, prograde: dvp, normal: 0, radial: 0, body: 'moon' }, dv: Math.abs(dvp) };
}

/** Perilune altitude goal for each orbit, and the inclinations the crew orbits use for the far-side site. */
export const ARRIVAL = {
  llo: { periluneAlt: 100_000, inc: Math.PI / 2 },
  // frozen-orbit inclination; where the perilune falls follows from the flyby aim (one aim angle sets both
  // the plane and the perilune point), so the latitude is not a goal here
  elfo: { periluneAlt: 300_000, inc: (57.7 * Math.PI) / 180 },
} as const;

export const lunarRadius = (alt: number) => R_MOON + alt;
export { R_EARTH };

/**
 * A free-return translunar injection: the flyby bends the trajectory back to an Earth perigee in the
 * atmosphere with no further burn — the way home if the engine fails. Aim the flyby round the far side
 * (retrograde, B-plane angle near 180°) and find the perilune distance at which the Moon turns the
 * trajectory exactly back into the entry corridor: bracket the distance, then secant. Typically a few
 * thousand kilometres; a midcourse correction later lowers the perilune for orbit insertion, giving up
 * the free return.
 */
export function targetFreeReturn(s0: Float64Array, t0: number, model: GravityModel, returnPerigeeAlt: number, opts: { earliest?: number } = {}): TargetResult {
  const earliest = opts.earliest ?? t0 + 600;
  const alts = [500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7000, 9000, 12000].map((k) => k * 1000);
  let fallback: TargetResult | null = null;
  for (const thDeg of [180, 170, 190, 160, 200]) {
    const theta = (thDeg * Math.PI) / 180;
    let last: number[] | undefined;
    const solve = (alt: number) => {
      try {
        const r = targetTli(s0, t0, model, { kind: 'perilune', rp: R_MOON + alt, theta }, { earliest, guess: last });
        if (!r.ok) return null;
        last = [r.burn.t, r.burn.prograde, r.burn.normal, r.burn.radial];
        const enc = encounter(applyImpulse(coast(s0, t0, r.burn.t, model), r.burn, model), r.burn.t, model, 9, true);
        return { alt, r, enc, f: (enc.returnPerigeeAlt ?? Infinity) - returnPerigeeAlt };
      } catch {
        return null;
      }
    };
    let prev: NonNullable<ReturnType<typeof solve>> | null = null;
    let bracket: [NonNullable<ReturnType<typeof solve>>, NonNullable<ReturnType<typeof solve>>] | null = null;
    for (const alt of alts) {
      const x = solve(alt);
      if (!x || !Number.isFinite(x.f)) continue;
      if (!fallback) fallback = x.r;
      if (prev && Math.sign(x.f) !== Math.sign(prev.f)) {
        bracket = [prev, x];
        break;
      }
      prev = x;
    }
    if (!bracket) continue;
    let [a, b] = bracket;
    let best = Math.abs(a.f) < Math.abs(b.f) ? a : b;
    for (let it = 0; it < 20 && Math.abs(best.f) > 3_000; it++) {
      const alt = b.alt - (b.f * (b.alt - a.alt)) / (b.f - a.f);
      last = [best.r.burn.t, best.r.burn.prograde, best.r.burn.normal, best.r.burn.radial];
      const x = solve(alt);
      if (!x) break;
      best = x;
      if (Math.sign(x.f) === Math.sign(b.f)) b = x;
      else { a = b; b = x; }
    }
    return { burn: best.r.burn, enc: best.enc, miss: Math.abs(best.f) / 5e4, ok: Math.abs(best.f) < 10_000, iterations: best.r.iterations };
  }
  return { ...(fallback ?? targetTli(s0, t0, model, { kind: 'perilune', rp: R_MOON + 3e6 }, { earliest })), ok: false, miss: Infinity };
}
