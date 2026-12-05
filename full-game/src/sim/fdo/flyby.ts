/**
 * What a translunar trajectory does at the Moon: propagate to the closest approach and read the perilune
 * (radius, inclination to the lunar equator, latitude), then, for a free return, on to the Earth perigee.
 * The targeting solvers drive these numbers to their goals.
 */
import { MU_MOON, R_EARTH } from '../core/constants';
import { Dopri5, rk4Step } from '../core/integrators';
import { add, cross, dot, norm, normalize, scale, sub, vec3, type Vec3 } from '../core/vec3';
import { coastDerivative, type GravityModel } from '../orbit/gravity';
import type { MoonModel } from '../orbit/moon';

const OPTS = { rtol: 1e-10, atol: Float64Array.of(1e-2, 1e-2, 1e-2, 1e-5, 1e-5, 1e-5), hMax: 1800, hInit: 30 };

export interface Perilune {
  t: number;
  /** Geocentric inertial state at perilune. */
  s: Float64Array;
  /** Distance from the Moon's centre (m). */
  rp: number;
  /** Inclination to the lunar equator (rad, 0…π) and selenographic latitude of the perilune point (rad). */
  inc: number;
  lat: number;
  /** Moon-relative speed at perilune (m/s). */
  vp: number;
}

export interface Encounter {
  perilune: Perilune | null;
  /** Closest approach even when it never gets near (for the coarse search). */
  closest: number;
  /** Earth perigee altitude after the flyby (free return), if propagated. */
  returnPerigeeAlt?: number;
  returnTime?: number;
  impact: 'earth' | 'moon' | null;
}

const rel = (s: Float64Array, m: Vec3, mv: Vec3) => ({ r: vec3(s[0] - m.x, s[1] - m.y, s[2] - m.z), v: vec3(s[3] - mv.x, s[4] - mv.y, s[5] - mv.z) });

/** Refine the time of closest approach to the Moon by Newton on r·v = 0, stepping with RK4 from a state. */
function refinePerilune(f: ReturnType<typeof coastDerivative>, t0: number, s0: Float64Array, moon: MoonModel): { t: number; s: Float64Array } {
  let dt = 0;
  const s = new Float64Array(6);
  const tmp = new Float64Array(6);
  const ds = new Float64Array(6);
  for (let it = 0; it < 8; it++) {
    s.set(s0);
    const n = 16;
    const h = dt / n;
    for (let k = 0; k < n; k++) {
      rk4Step(f, t0 + k * h, s, h, tmp);
      s.set(tmp);
    }
    const t = t0 + dt;
    const m = moon.position(t), mv = moon.velocity(t);
    const { r, v } = rel(s, m, mv);
    f(t, s, ds);
    const a = vec3(ds[3], ds[4], ds[5]);
    // d/dt (r·v) = v·v + r·(a − a_moon); a_moon ≈ the Moon's acceleration toward the Earth
    const mr = norm(m);
    const am = vec3((-3.986e14 * m.x) / mr ** 3, (-3.986e14 * m.y) / mr ** 3, (-3.986e14 * m.z) / mr ** 3);
    const g = dot(r, v);
    const gd = dot(v, v) + dot(r, sub(a, am));
    const step = -g / gd;
    dt += step;
    if (Math.abs(step) < 1e-4) break;
  }
  const out = new Float64Array(6);
  out.set(s0);
  const n = 16;
  const h = dt / n;
  for (let k = 0; k < n; k++) {
    rk4Step(f, t0 + k * h, out, h, tmp);
    out.set(tmp);
  }
  return { t: t0 + dt, s: out };
}

export function periluneOf(t: number, s: Float64Array, moon: MoonModel): Perilune {
  const m = moon.position(t), mv = moon.velocity(t);
  const { r, v } = rel(s, m, mv);
  const ax = moon.bodyAxes(t);
  const h = cross(r, v);
  const rp = norm(r);
  return {
    t, s: Float64Array.from(s), rp,
    inc: Math.acos(Math.max(-1, Math.min(1, dot(h, ax.z) / norm(h)))),
    lat: Math.asin(Math.max(-1, Math.min(1, dot(r, ax.z) / rp))),
    vp: norm(v),
  };
}

/**
 * The perilune of the two-body hyperbola through a Moon-relative state: where and when a trajectory
 * that dives too deep to follow numerically "would" pass closest (its virtual perilune), so a course
 * correction can still be aimed from it. Null for a bound (elliptic) state.
 */
function conicPerilune(t: number, s: Float64Array, moon: MoonModel): { t: number; s: Float64Array } | null {
  const m = moon.position(t), mv = moon.velocity(t);
  const { r, v } = rel(s, m, mv);
  const rr = norm(r), vv = norm(v);
  const energy = (vv * vv) / 2 - MU_MOON / rr;
  if (energy <= 0) return null;
  const a = -MU_MOON / (2 * energy);
  const h = cross(r, v);
  const evec = sub(scale(cross(v, h), 1 / MU_MOON), scale(r, 1 / rr));
  const e = norm(evec);
  if (e <= 1) return null;
  const rp = a * (1 - e);
  const ehat = normalize(evec);
  const what = normalize(cross(h, ehat));
  const vp = Math.sqrt(MU_MOON * (2 / rp - 1 / a));
  // hyperbolic anomaly now (negative while approaching) and the time left to perilune
  const coshF = (1 - rr / a) / e;
  const F = Math.acosh(Math.max(1, coshF)) * (dot(r, v) < 0 ? -1 : 1);
  const M = e * Math.sinh(F) - F;
  const tp = t - M / Math.sqrt(MU_MOON / (-a) ** 3);
  const mp = moon.position(tp), mvp = moon.velocity(tp);
  return { t: tp, s: Float64Array.of(mp.x + ehat.x * rp, mp.y + ehat.y * rp, mp.z + ehat.z * rp, mvp.x + what.x * vp, mvp.y + what.y * vp, mvp.z + what.z * vp) };
}

/**
 * Propagate from (t0, s0) to the first perilune within `maxDays` (or impact), then optionally on to the
 * Earth perigee for a free return. A path that dives toward the Moon's centre reports the virtual
 * perilune of its incoming conic.
 */
export function encounter(s0: Float64Array, t0: number, model: GravityModel, maxDays = 8, freeReturn = false): Encounter {
  const moon = model.moon!;
  const f = coastDerivative(model);
  const s = Float64Array.from(s0);
  const integ = new Dopri5(6, f, OPTS);
  let closest = Infinity;
  let prevD = Infinity;
  let prevS = Float64Array.from(s);
  let prevT = t0;
  let found: { t: number; s: Float64Array } | null = null;
  let impact: Encounter['impact'] = null;
  let entry: { t: number; s: Float64Array } | null = null;
  integ.integrate(t0, s, t0 + maxDays * 86_400, (t, y) => {
    const m = moon.position(t);
    const d = Math.hypot(y[0] - m.x, y[1] - m.y, y[2] - m.z);
    closest = Math.min(closest, d);
    if (!entry && d < 2e7) entry = { t, s: Float64Array.from(y) };
    // below the surface: flag the impact but carry on (point-mass gravity) to the virtual perilune, so a
    // course correction can still be aimed from a trajectory that would hit; too deep to follow, the
    // incoming conic's perilune stands in
    if (d < 1_737_400) impact = 'moon';
    if (d < 400_000) {
      const e = entry as { t: number; s: Float64Array } | null;
      found = e ? conicPerilune(e.t, e.s, moon) : null;
      return true;
    }
    if (Math.hypot(y[0], y[1], y[2]) < R_EARTH) { impact = 'earth'; return true; }
    if (d > prevD && prevD < 6.6e7) {
      found = refinePerilune(f, prevT, prevS, moon);
      return true;
    }
    prevD = d;
    prevS = Float64Array.from(y);
    prevT = t;
    return false;
  });
  const p = found as { t: number; s: Float64Array } | null;
  const perilune = p ? periluneOf(p.t, p.s, moon) : null;
  const out: Encounter = { perilune, closest, impact };
  if (!freeReturn || !perilune || impact) return out;
  // free return: on to the Earth perigee
  const s2 = Float64Array.from(perilune.s);
  let prevR = Infinity;
  let rMin = Infinity;
  let tMin = perilune.t;
  new Dopri5(6, f, OPTS).integrate(perilune.t, s2, perilune.t + 8 * 86_400, (t, y) => {
    const r = Math.hypot(y[0], y[1], y[2]);
    if (r < rMin) { rMin = r; tMin = t; }
    if (r > prevR && r < 1e8) return true;
    if (r < R_EARTH) return true;
    prevR = r;
    return false;
  });
  out.returnPerigeeAlt = rMin - R_EARTH;
  out.returnTime = tMin;
  return out;
}

export interface BPlane {
  /** Incoming asymptote direction, the B-plane axes (T in the lunar equator), the impact vector components (m). */
  S: Vec3;
  T: Vec3;
  R: Vec3;
  BT: number;
  BR: number;
  b: number;
  vinf: number;
  /** Declination of the asymptote from the lunar equator (rad). */
  dec: number;
}

/**
 * The B-plane of the lunar approach, from the perilune state (two-body about the Moon near perilune):
 * the plane through the Moon perpendicular to the incoming asymptote, with T along the lunar equator.
 * The impact vector B responds nearly linearly to the aim of the translunar burn, which is why targeting
 * is done on its components rather than on perilune radius and inclination directly.
 */
export function bPlane(p: Perilune, moon: MoonModel): BPlane | null {
  const m = moon.position(p.t), mv = moon.velocity(p.t);
  const r = vec3(p.s[0] - m.x, p.s[1] - m.y, p.s[2] - m.z);
  const v = vec3(p.s[3] - mv.x, p.s[4] - mv.y, p.s[5] - mv.z);
  const rr = norm(r);
  const E = dot(v, v) / 2 - MU_MOON / rr;
  if (E <= 0) return null;
  const vinf = Math.sqrt(2 * E);
  const hv = cross(r, v);
  const h = norm(hv);
  const hHat = scale(hv, 1 / h);
  const e = Math.sqrt(1 + (2 * E * h * h) / (MU_MOON * MU_MOON));
  const pHat = normalize(r);
  const qHat = cross(hHat, pHat);
  const S = normalize(add(scale(pHat, 1 / e), scale(qHat, Math.sqrt(1 - 1 / (e * e)))));
  const N = moon.bodyAxes(p.t).z;
  const T = normalize(cross(S, N));
  const R = cross(S, T);
  const b = h / vinf;
  const Bv = scale(cross(S, hHat), b);
  return { S, T, R, BT: dot(Bv, T), BR: dot(Bv, R), b, vinf, dec: Math.asin(Math.max(-1, Math.min(1, dot(S, N)))) };
}

/** Impact parameter for a perilune radius at the approach speed. */
export const impactParameter = (rp: number, vinf: number) => rp * Math.sqrt(1 + (2 * MU_MOON) / (rp * vinf * vinf));
