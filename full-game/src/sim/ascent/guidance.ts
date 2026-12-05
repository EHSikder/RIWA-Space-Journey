/**
 * Closed-loop ascent guidance: linear-tangent steering solved by a predictor–corrector.
 *
 * The optimal thrust direction for a vacuum ascent satisfies tan θ = A + B·t (θ: pitch above the local
 * horizontal) — the same law Saturn's IGM and the Shuttle/SLS Powered Explicit Guidance are built on.
 * Instead of PEG's analytic approximation, this solver integrates the remaining burn (every stage still to
 * fire, staging coasts, the g-limit throttle) and corrects A and B with Newton's method until the cutoff
 * state hits the target radius and radial velocity at the target speed. It runs once a second.
 */
import { MU_EARTH, R_EARTH } from '../core/constants';
import { atmosphere } from './atmosphere';
import { vcross, vdot, vlen, vnorm, type V3 } from './frames';

const G0 = 9.806_65;

/** One burn segment of the remaining ascent, as the guidance computer sees it. */
export interface BurnSegment {
  /** Maximum vacuum thrust (N) of the engines that will be running. */
  thrustVac: number;
  /** Sea-level thrust deficit per pascal (exit area, m²). */
  exitArea: number;
  isp: number;
  /** Propellant available (kg). */
  propKg: number;
  /** Lowest throttle fraction. */
  throttleMin: number;
  /** Mass dropped when this segment ends (dry stage, adapters). */
  dropKg: number;
  /** Coast after the segment (separation and ignition delays), s. */
  coastS: number;
  /** Fixed-thrust segment with time-varying thrust (solid motors) — modelled as average thrust. */
  solid?: boolean;
}

export interface GuidanceTarget {
  /** Cutoff radius (m). */
  r: number;
  /** Cutoff radial velocity (m/s). */
  vr: number;
  /** Cutoff speed (m/s). */
  v: number;
  /** Plane normal (unit, inertial). */
  n: V3;
}

/** Cutoff conditions that put the vehicle into a perigee × apogee orbit at the given cutoff altitude. */
export function targetFor(cutoffKm: number, perigeeKm: number, apogeeKm: number, n: V3): GuidanceTarget {
  const r = R_EARTH + cutoffKm * 1000;
  let rp = R_EARTH + perigeeKm * 1000;
  let ra = R_EARTH + apogeeKm * 1000;
  if (ra < rp) [ra, rp] = [rp, ra];
  // The cutoff point must lie on the orbit.
  const rc = Math.min(Math.max(r, rp), ra);
  const a = (ra + rp) / 2;
  const v = Math.sqrt(MU_EARTH * (2 / rc - 1 / a));
  const h = Math.sqrt(MU_EARTH * a * (1 - ((ra - rp) / (ra + rp)) ** 2));
  const vh = h / rc;
  const vr = Math.sqrt(Math.max(0, v * v - vh * vh));
  return { r: rc, vr, v, n };
}

export interface PredictResult {
  ok: boolean;
  r: number;
  vr: number;
  /** Time to cutoff (s). */
  tgo: number;
  /** Speed reached when propellant ran out (if it did). */
  vMax: number;
}

/**
 * Integrates the remaining ascent in the target plane with steering tan θ = A + B·τ and returns the
 * state when the speed reaches the target (or the propellant runs out).
 */
export function predict(
  r0: V3, v0: V3, mass0: number, segments: BurnSegment[], target: GuidanceTarget, A: number, B: number,
  gLimit: number, dt = 2,
): PredictResult {
  let rx = r0[0], ry = r0[1], rz = r0[2];
  let vx = v0[0], vy = v0[1], vz = v0[2];
  let m = mass0;
  let tau = 0;
  const n = target.n;
  const v2target = target.v * target.v;
  let prevV2 = vx * vx + vy * vy + vz * vz;
  let prevR = Math.hypot(rx, ry, rz);
  let prevVr = (rx * vx + ry * vy + rz * vz) / prevR;
  for (const seg of segments) {
    let prop = seg.propKg;
    while (prop > 0.01) {
      const rr = Math.hypot(rx, ry, rz);
      const ux = rx / rr, uy = ry / rr, uz = rz / rr;
      // downrange horizontal = n × up
      const hx = n[1] * uz - n[2] * uy, hy = n[2] * ux - n[0] * uz, hz = n[0] * uy - n[1] * ux;
      const th = Math.atan(A + B * tau);
      const c = Math.cos(th), s = Math.sin(th);
      const p = rr - R_EARTH < 120_000 ? atmosphere(rr - R_EARTH).pressure : 0;
      let thrust = Math.max(0, seg.thrustVac - p * seg.exitArea);
      if (!seg.solid && gLimit > 0) thrust = Math.min(thrust, Math.max(seg.thrustVac * seg.throttleMin, gLimit * G0 * m));
      const mdot = thrust / (seg.isp * G0);
      const step = Math.min(dt, prop / Math.max(mdot, 1e-6));
      const at = thrust / m;
      const g = -MU_EARTH / (rr * rr);
      const ax = at * (c * hx + s * ux) + g * ux;
      const ay = at * (c * hy + s * uy) + g * uy;
      const az = at * (c * hz + s * uz) + g * uz;
      vx += ax * step; vy += ay * step; vz += az * step;
      rx += vx * step; ry += vy * step; rz += vz * step;
      m -= mdot * step;
      prop -= mdot * step;
      tau += step;
      const v2 = vx * vx + vy * vy + vz * vz;
      const r = Math.hypot(rx, ry, rz);
      const vr = (rx * vx + ry * vy + rz * vz) / r;
      if (v2 >= v2target) {
        // interpolate back to the exact crossing
        const f = (v2target - prevV2) / Math.max(1e-9, v2 - prevV2);
        return { ok: true, r: prevR + f * (r - prevR), vr: prevVr + f * (vr - prevVr), tgo: tau - (1 - f) * step, vMax: Math.sqrt(v2) };
      }
      prevV2 = v2;
      prevR = r;
      prevVr = vr;
    }
    m -= seg.dropKg;
    // staging coast
    for (let t = 0; t < seg.coastS; t += dt) {
      const rr = Math.hypot(rx, ry, rz);
      const g = -MU_EARTH / (rr * rr * rr);
      const k = Math.min(dt, seg.coastS - t);
      vx += g * rx * k; vy += g * ry * k; vz += g * rz * k;
      rx += vx * k; ry += vy * k; rz += vz * k;
      tau += k;
    }
  }
  const r = Math.hypot(rx, ry, rz);
  return { ok: false, r, vr: (rx * vx + ry * vy + rz * vz) / r, tgo: tau, vMax: Math.hypot(vx, vy, vz) };
}

export interface SteeringSolution {
  A: number;
  B: number;
  tgo: number;
  converged: boolean;
  /** Propellant cannot reach the target speed. */
  short: boolean;
  /** Speed shortfall when short (m/s). */
  shortfall: number;
}

/** Newton iteration on (A, B). Start from the previous solution shifted to "now". */
export function solveSteering(
  r: V3, v: V3, mass: number, segments: BurnSegment[], target: GuidanceTarget, guess: { A: number; B: number },
  gLimit: number,
): SteeringSolution {
  let A = guess.A;
  let B = guess.B;
  let last: PredictResult | null = null;
  let short = false;
  for (let iter = 0; iter < 6; iter++) {
    const p = predict(r, v, mass, segments, target, A, B, gLimit);
    last = p;
    // Not enough propellant to reach the target speed: steer so burnout happens at the target
    // altitude and climb rate instead (the most energy the vehicle can carry there).
    short = !p.ok;
    const f1 = (p.r - target.r) / 1000;
    const f2 = (p.vr - target.vr) / 10;
    if (Math.abs(f1) < 0.2 && Math.abs(f2) < 0.2) {
      return { A, B, tgo: p.tgo, converged: !short, short, shortfall: short ? target.v - p.vMax : 0 };
    }
    const dA = 0.01;
    const dB = 2e-5;
    const pa = predict(r, v, mass, segments, target, A + dA, B, gLimit);
    const pb = predict(r, v, mass, segments, target, A, B + dB, gLimit);
    if (pa.ok !== p.ok || pb.ok !== p.ok) break;
    const j11 = ((pa.r - p.r) / 1000) / dA, j12 = ((pb.r - p.r) / 1000) / dB;
    const j21 = ((pa.vr - p.vr) / 10) / dA, j22 = ((pb.vr - p.vr) / 10) / dB;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) < 1e-12) break;
    let stepA = (j22 * f1 - j12 * f2) / det;
    let stepB = (-j21 * f1 + j11 * f2) / det;
    // damp large corrections
    const big = Math.max(Math.abs(stepA) / 0.5, Math.abs(stepB) / 0.005, 1);
    stepA /= big;
    stepB /= big;
    A -= stepA;
    B -= stepB;
    A = Math.max(-1.5, Math.min(3, A));
  }
  const p = last;
  return { A, B, tgo: p ? p.tgo : 0, converged: false, short, shortfall: short && p ? target.v - p.vMax : 0 };
}

/** Initial guess: pitch a little above the current flight path, flattening to the target by cutoff. */
export function initialGuess(r: V3, v: V3, tgoGuess: number): { A: number; B: number } {
  const up = vnorm(r);
  const vr = vdot(v, up);
  const vh = Math.sqrt(Math.max(1, vlen(v) ** 2 - vr * vr));
  const gamma = Math.atan2(vr, vh);
  const A = Math.tan(Math.min(1.1, gamma + 0.15));
  return { A, B: -A / Math.max(60, tgoGuess) };
}

/** Thrust direction for steering law values at τ = 0, in the plane with normal n, plus out-of-plane correction. */
export function steeringDirection(r: V3, v: V3, n: V3, A: number, tgo: number, accel: number): V3 {
  const up = vnorm(r);
  const h = vcross(n, up);
  const th = Math.atan(A);
  const c = Math.cos(th);
  const s = Math.sin(th);
  // null the out-of-plane velocity over the remaining burn
  const vn = vdot(v, n);
  const sinB = Math.max(-0.12, Math.min(0.12, -vn / (Math.max(30, tgo) * Math.max(accel, 1))));
  const cosB = Math.sqrt(1 - sinB * sinB);
  return vnorm([
    cosB * (c * h[0] + s * up[0]) + sinB * n[0],
    cosB * (c * h[1] + s * up[1]) + sinB * n[1],
    cosB * (c * h[2] + s * up[2]) + sinB * n[2],
  ]);
}
