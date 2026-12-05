/**
 * Periodic orbits of the Earth–Moon circular restricted three-body problem (CR3BP), nondimensional:
 * length = Earth–Moon distance, time = 1/n, barycentric rotating frame (x: Earth→Moon, z: orbit normal).
 * Symmetric differential correction with the state-transition matrix, and continuation along a family.
 * These are the seeds the full-ephemeris orbits are corrected from (see multishoot.ts).
 */
import { MU_RATIO_EARTH_MOON } from '../core/constants';
import { Dopri5, rk4Step, type Derivative } from '../core/integrators';

/** CR3BP equations of motion, optionally with the 6×6 STM appended (y = [x y z vx vy vz Φ(36)]). */
export function cr3bpDerivative(mu = MU_RATIO_EARTH_MOON, withStm = false): Derivative {
  return (_t, s, d) => {
    const x = s[0], y = s[1], z = s[2], vx = s[3], vy = s[4];
    const dx1 = x + mu, dx2 = x - 1 + mu;
    const r1s = dx1 * dx1 + y * y + z * z, r2s = dx2 * dx2 + y * y + z * z;
    const r1 = Math.sqrt(r1s), r2 = Math.sqrt(r2s);
    const r13 = r1s * r1, r23 = r2s * r2;
    const k1 = (1 - mu) / r13, k2 = mu / r23;
    d[0] = s[3]; d[1] = s[4]; d[2] = s[5];
    d[3] = 2 * vy + x - k1 * dx1 - k2 * dx2;
    d[4] = -2 * vx + y - k1 * y - k2 * y;
    d[5] = -k1 * z - k2 * z;
    if (!withStm) return;
    const r15 = r13 * r1s, r25 = r23 * r2s;
    const a = (3 * (1 - mu)) / r15, b = (3 * mu) / r25;
    const Uxx = 1 - k1 - k2 + a * dx1 * dx1 + b * dx2 * dx2;
    const Uyy = 1 - k1 - k2 + a * y * y + b * y * y;
    const Uzz = -k1 - k2 + a * z * z + b * z * z;
    const Uxy = a * dx1 * y + b * dx2 * y;
    const Uxz = a * dx1 * z + b * dx2 * z;
    const Uyz = a * y * z + b * y * z;
    for (let c = 0; c < 6; c++) {
      const p = (r: number) => s[6 + r * 6 + c];
      d[6 + c] = p(3);
      d[12 + c] = p(4);
      d[18 + c] = p(5);
      d[24 + c] = Uxx * p(0) + Uxy * p(1) + Uxz * p(2) + 2 * p(4);
      d[30 + c] = Uxy * p(0) + Uyy * p(1) + Uyz * p(2) - 2 * p(3);
      d[36 + c] = Uxz * p(0) + Uyz * p(1) + Uzz * p(2);
    }
  };
}

const OPTS = { rtol: 1e-12, atol: 1e-13, hMax: 0.05, hInit: 1e-3 };

/** Integrates a state (with STM) until y next changes sign after τ > minTau, refined to ~1e-13. */
export function toCrossing(s0: Float64Array, mu = MU_RATIO_EARTH_MOON, minTau = 0.2): { tau: number; s: Float64Array } {
  const f = cr3bpDerivative(mu, true);
  const s = new Float64Array(42);
  s.set(s0.subarray(0, 6));
  for (let i = 0; i < 6; i++) s[6 + i * 6 + i] = 1;
  const integ = new Dopri5(42, f, OPTS);
  let prevT = 0;
  let prev = Float64Array.from(s);
  let hit = false;
  integ.integrate(0, s, 20, (t, y) => {
    if (t > minTau && prev[1] !== 0 && Math.sign(y[1]) !== Math.sign(prev[1])) {
      hit = true;
      return true;
    }
    prevT = t;
    prev = Float64Array.from(y);
    return false;
  });
  if (!hit) throw new Error('no xz-plane crossing');
  let dt = -prev[1] / prev[4];
  const out = new Float64Array(42);
  const tmp = new Float64Array(42);
  const dd = new Float64Array(42);
  for (let it = 0; it < 8; it++) {
    out.set(prev);
    const nSub = 24;
    const h = dt / nSub;
    for (let k = 0; k < nSub; k++) {
      rk4Step(f, prevT + k * h, out, h, tmp);
      out.set(tmp);
    }
    f(0, out, dd);
    const corr = out[1] / dd[1];
    dt -= corr;
    if (Math.abs(corr) < 1e-14) break;
  }
  return { tau: prevT + dt, s: out };
}

export interface PeriodicOrbit {
  /** State at the xz-plane crossing (rotating frame, nondimensional). */
  s0: Float64Array;
  period: number;
  mu: number;
}

type Free = 'x' | 'z' | 'vy';

/**
 * Differential correction of an orbit symmetric about the xz plane: start perpendicular to it
 * (y = vx = vz = 0) and adjust two of x0, z0, vy0 (the third held) until the next crossing is
 * perpendicular too.
 */
export function correctSymmetric(guess: { x: number; z: number; vy: number }, free: [Free, Free], mu = MU_RATIO_EARTH_MOON): PeriodicOrbit {
  const idx = { x: 0, z: 2, vy: 4 } as const;
  const s0 = Float64Array.of(guess.x, 0, guess.z, 0, guess.vy, 0);
  const f = cr3bpDerivative(mu, false);
  const acc = new Float64Array(6);
  for (let it = 0; it < 50; it++) {
    const { tau, s } = toCrossing(s0, mu);
    const vxf = s[3], vzf = s[5];
    if (Math.abs(vxf) < 1e-11 && Math.abs(vzf) < 1e-11) return { s0, period: 2 * tau, mu };
    f(0, s, acc);
    const ax = acc[3], az = acc[5], vy = s[4];
    const P = (r: number, c: number) => s[6 + r * 6 + c];
    const i = idx[free[0]], j = idx[free[1]];
    const a11 = P(3, i) - (ax / vy) * P(1, i), a12 = P(3, j) - (ax / vy) * P(1, j);
    const a21 = P(5, i) - (az / vy) * P(1, i), a22 = P(5, j) - (az / vy) * P(1, j);
    const det = a11 * a22 - a12 * a21;
    const di = (-vxf * a22 + vzf * a12) / det;
    const dj = (-a11 * vzf + a21 * vxf) / det;
    const k = Math.min(1, 0.02 / Math.max(Math.abs(di), Math.abs(dj), 1e-16));
    s0[i] += di * k;
    s0[j] += dj * k;
  }
  throw new Error('periodic orbit did not converge');
}

/** The orbit sampled at n + 1 equal steps of nondimensional time over one period. */
export function sampleOrbit(o: PeriodicOrbit, n: number): { tau: number; s: Float64Array }[] {
  const f = cr3bpDerivative(o.mu, false);
  const s = Float64Array.from(o.s0);
  const integ = new Dopri5(6, f, OPTS);
  const out: { tau: number; s: Float64Array }[] = [{ tau: 0, s: Float64Array.from(s) }];
  let t = 0;
  for (let k = 1; k <= n; k++) {
    const t1 = (k * o.period) / n;
    integ.integrate(t, s, t1);
    t = t1;
    out.push({ tau: t1, s: Float64Array.from(s) });
  }
  return out;
}

/** Earth–Moon CR3BP time unit in days (1/n with n² = G(M⊕+M☾)/384 400 km³). */
export const TIME_UNIT_DAYS = 4.342479;
export const SYNODIC_MONTH_DAYS = 29.530589;

/**
 * The 9:2 synodic-resonant southern L2 near-rectilinear halo orbit (the one Gateway flies): nine
 * revolutions every two synodic months, ≈ 6.56 days. Converged from the published apolune state, then
 * continued in z0 (secant) to the resonant period.
 */
export function nrho92(mu = MU_RATIO_EARTH_MOON): PeriodicOrbit {
  const target = (2 * SYNODIC_MONTH_DAYS) / 9 / TIME_UNIT_DAYS;
  let a = correctSymmetric({ x: 1.0221, z: -0.1821, vy: -0.1033 }, ['x', 'vy'], mu);
  let b = correctSymmetric({ x: a.s0[0], z: a.s0[2] * 1.005, vy: a.s0[4] }, ['x', 'vy'], mu);
  for (let it = 0; it < 25 && Math.abs(b.period - target) > 1e-10; it++) {
    const za = a.s0[2], zb = b.s0[2];
    const zn = zb + ((target - b.period) * (zb - za)) / (b.period - a.period);
    a = b;
    b = correctSymmetric({ x: b.s0[0], z: zn, vy: b.s0[4] }, ['x', 'vy'], mu);
  }
  return b;
}

/** Largest |z| along an orbit (out-of-plane amplitude), nondimensional. */
export function orbitAz(o: PeriodicOrbit): number {
  return Math.max(...sampleOrbit(o, 200).map((p) => Math.abs(p.s[2])));
}

/** Closest approach to the Moon along an orbit (nondimensional). */
export function orbitPerilune(o: PeriodicOrbit): number {
  return Math.min(...sampleOrbit(o, 400).map((p) => Math.hypot(p.s[0] - 1 + o.mu, p.s[1], p.s[2])));
}

/**
 * A southern L2 halo with the given out-of-plane amplitude (nondimensional), by continuation from the
 * NRHO toward the small halos (x0 at the far crossing grows as the halo shrinks), then a secant on x0.
 * Queqiao's halo is about 13 000 km (0.034).
 */
export function haloL2(targetAz: number, mu = MU_RATIO_EARTH_MOON): PeriodicOrbit {
  let o = nrho92(mu);
  let az = orbitAz(o);
  let step = 0.004;
  let prev = o;
  let prevAz = az;
  for (let guard = 0; guard < 400 && az > targetAz; guard++) {
    const g = { x: o.s0[0] + step, z: o.s0[2], vy: o.s0[4] };
    let n: PeriodicOrbit | null = null;
    try {
      n = correctSymmetric(g, ['z', 'vy'], mu);
    } catch {
      n = null;
    }
    // a jump to another family shows as a big change in z0: take a smaller step
    if (!n || Math.abs(n.s0[2] - o.s0[2]) > 0.03) {
      step /= 2;
      if (step < 1e-6) throw new Error('halo continuation stalled');
      continue;
    }
    prev = o;
    prevAz = az;
    o = n;
    az = orbitAz(o);
  }
  // secant on x0 between the last two members to land on the amplitude
  let a = prev, b = o, fa = prevAz - targetAz, fb = az - targetAz;
  for (let it = 0; it < 20 && Math.abs(fb) > 1e-7; it++) {
    const x = b.s0[0] - (fb * (b.s0[0] - a.s0[0])) / (fb - fa);
    const n = correctSymmetric({ x, z: b.s0[2], vy: b.s0[4] }, ['z', 'vy'], mu);
    a = b; fa = fb;
    b = n; fb = orbitAz(n) - targetAz;
  }
  return b;
}
