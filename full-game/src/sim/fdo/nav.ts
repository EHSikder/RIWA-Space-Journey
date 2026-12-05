/**
 * Navigation: what the flight computer believes versus where the spacecraft really is.
 *
 * The error e = estimate − truth (6 components) and its covariance P ride along the true trajectory
 * through its state-transition matrix, with unmodelled accelerations (vents, radiation pressure, attitude
 * firings) as process noise. DSN passes (two-way range and Doppler) and optical navigation (sightings of
 * the Moon or the Earth) shrink them; burns add the accelerometers' scale and alignment errors. The
 * planners target from the estimate while the spacecraft flies the truth — so a course correction
 * removes most of a miss, not all of it, exactly as in flight.
 */
import { OMEGA_EARTH } from '../core/constants';
import type { Rng } from '../core/rng';
import { cross, norm, sub, vec3, type Vec3 } from '../core/vec3';
import { gauss } from './burns';

export interface Nav {
  /** Estimate minus truth: position (m), velocity (m/s). */
  e: Float64Array;
  /** 6×6 covariance, row-major. */
  P: Float64Array;
}

export const NAV = {
  /** Two-way range and Doppler noise (1σ) on DSN tracking. */
  rangeSigma: 3,
  dopplerSigma: 1e-4,
  /** Unmodelled acceleration spectral density (m²/s³): ~1e-9 m/s² random walk over a day. */
  accelPsd: 1e-17,
  /** Optical navigation: 1σ angular error of a limb/centroid fix (rad, ~20″ for a good camera). */
  opticalSigma: 1e-4,
  /** Accelerometer errors on a burn (1σ): scale (fraction of Δv) and alignment (rad). */
  imuScale: 3e-4,
  imuAlign: 3e-4,
};

const idx = (r: number, c: number) => r * 6 + c;

/** A fresh state knowledge with 1σ position/velocity errors, the error drawn to match. */
export function navInit(posSigma: number, velSigma: number, rng: Rng): Nav {
  const P = new Float64Array(36);
  const e = new Float64Array(6);
  for (let i = 0; i < 6; i++) {
    const s = i < 3 ? posSigma : velSigma;
    P[idx(i, i)] = s * s;
    e[i] = s * gauss(rng);
  }
  return { e, P };
}

/** RSS 1σ position (m) and velocity (m/s) uncertainty. */
export function navSigma(nav: Nav): { pos: number; vel: number } {
  const P = nav.P;
  return { pos: Math.sqrt(P[0] + P[7] + P[14]), vel: Math.sqrt(P[21] + P[28] + P[35]) };
}

/** Coast: e ← Φ e, P ← Φ P Φᵀ + Q(dt), with Φ the true trajectory's 6×6 state-transition matrix. */
export function navCoast(nav: Nav, phi: ArrayLike<number>, dt: number, rng: Rng): Nav {
  const e = new Float64Array(6);
  for (let r = 0; r < 6; r++) {
    let s = 0;
    for (let c = 0; c < 6; c++) s += phi[idx(r, c)] * nav.e[c];
    e[r] = s;
  }
  const T = new Float64Array(36);
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 6; c++) {
      let s = 0;
      for (let k = 0; k < 6; k++) s += phi[idx(r, k)] * nav.P[idx(k, c)];
      T[idx(r, c)] = s;
    }
  const P = new Float64Array(36);
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 6; c++) {
      let s = 0;
      for (let k = 0; k < 6; k++) s += T[idx(r, k)] * phi[idx(c, k)];
      P[idx(r, c)] = s;
    }
  // white unmodelled acceleration, per axis: [[dt³/3, dt²/2], [dt²/2, dt]]·q — and the error draws it too
  const q = NAV.accelPsd;
  for (let i = 0; i < 3; i++) {
    P[idx(i, i)] += (q * dt ** 3) / 3;
    P[idx(i, i + 3)] += (q * dt ** 2) / 2;
    P[idx(i + 3, i)] += (q * dt ** 2) / 2;
    P[idx(i + 3, i + 3)] += q * dt;
    const w = Math.sqrt(q * dt) * gauss(rng);
    e[i + 3] += w;
    e[i] += (w * dt) / 2;
  }
  return { e, P };
}

/**
 * One scalar measurement with sensitivity h (∂z/∂state) and noise σ (Joseph-form Kalman update). The
 * innovation is simulated from the true error: z − h(x̂) = −h·e + ν.
 */
function update(nav: Nav, h: number[], sigma: number, rng: Rng): Nav {
  const P = nav.P;
  const Ph = new Float64Array(6);
  for (let r = 0; r < 6; r++) {
    let s = 0;
    for (let c = 0; c < 6; c++) s += P[idx(r, c)] * h[c];
    Ph[r] = s;
  }
  let S = sigma * sigma;
  for (let r = 0; r < 6; r++) S += h[r] * Ph[r];
  const K = Ph.map((v) => v / S);
  let he = 0;
  for (let r = 0; r < 6; r++) he += h[r] * nav.e[r];
  const innov = -he + sigma * gauss(rng);
  const e = nav.e.map((v, r) => v + K[r] * innov);
  // P ← (I − K hᵀ) P (I − K hᵀ)ᵀ + K σ² Kᵀ
  const A = new Float64Array(36);
  for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) A[idx(r, c)] = (r === c ? 1 : 0) - K[r] * h[c];
  const AP = new Float64Array(36);
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 6; c++) {
      let s = 0;
      for (let k = 0; k < 6; k++) s += A[idx(r, k)] * P[idx(k, c)];
      AP[idx(r, c)] = s;
    }
  const Pn = new Float64Array(36);
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 6; c++) {
      let s = sigma * sigma * K[r] * K[c];
      for (let k = 0; k < 6; k++) s += AP[idx(r, k)] * A[idx(c, k)];
      Pn[idx(r, c)] = s;
    }
  return { e, P: Pn };
}

/** A DSN two-way range and Doppler point from a station at rs (inertial, on the turning Earth). */
export function navDsn(nav: Nav, truth: ArrayLike<number>, rs: Vec3, rng: Rng): Nav {
  const vs = cross(vec3(0, 0, OMEGA_EARTH), rs);
  const rel = sub(vec3(truth[0], truth[1], truth[2]), rs);
  const vrel = sub(vec3(truth[3], truth[4], truth[5]), vs);
  const rho = norm(rel);
  const u = vec3(rel.x / rho, rel.y / rho, rel.z / rho);
  const rhoDot = u.x * vrel.x + u.y * vrel.y + u.z * vrel.z;
  let n = update(nav, [u.x, u.y, u.z, 0, 0, 0], NAV.rangeSigma, rng);
  const g = vec3((vrel.x - u.x * rhoDot) / rho, (vrel.y - u.y * rhoDot) / rho, (vrel.z - u.z * rhoDot) / rho);
  n = update(n, [g.x, g.y, g.z, u.x, u.y, u.z], NAV.dopplerSigma, rng);
  return n;
}

/**
 * An optical fix on a body's centre at c: the measured direction pins the two position components
 * across the line of sight, each to (distance × angular error).
 */
export function navOptical(nav: Nav, truth: ArrayLike<number>, c: Vec3, rng: Rng): Nav {
  const d = sub(c, vec3(truth[0], truth[1], truth[2]));
  const L = norm(d);
  const u = vec3(d.x / L, d.y / L, d.z / L);
  // two unit vectors across the line of sight
  const a0 = Math.abs(u.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0);
  const p1 = cross(u, a0);
  const l1 = norm(p1);
  const e1 = vec3(p1.x / l1, p1.y / l1, p1.z / l1);
  const e2 = cross(u, e1);
  // the angle off e_k changes by −(δr·e_k)/L for a position change δr
  let n = update(nav, [-e1.x / L, -e1.y / L, -e1.z / L, 0, 0, 0], NAV.opticalSigma, rng);
  n = update(n, [-e2.x / L, -e2.y / L, -e2.z / L, 0, 0, 0], NAV.opticalSigma, rng);
  return n;
}

/** A burn of inertial Δv: the accelerometers mis-measure it by their scale and alignment errors. */
export function navBurn(nav: Nav, dv: Vec3, rng: Rng): Nav {
  const m = norm(dv);
  if (m === 0) return nav;
  const u = vec3(dv.x / m, dv.y / m, dv.z / m);
  const a0 = Math.abs(u.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0);
  const p1 = cross(u, a0);
  const l1 = norm(p1);
  const e1 = vec3(p1.x / l1, p1.y / l1, p1.z / l1);
  const e2 = cross(u, e1);
  const ss = m * NAV.imuScale, sa = m * NAV.imuAlign;
  const k0 = ss * gauss(rng), k1 = sa * gauss(rng), k2 = sa * gauss(rng);
  const e = Float64Array.from(nav.e);
  e[3] += u.x * k0 + e1.x * k1 + e2.x * k2;
  e[4] += u.y * k0 + e1.y * k1 + e2.y * k2;
  e[5] += u.z * k0 + e1.z * k1 + e2.z * k2;
  const P = Float64Array.from(nav.P);
  const dirs: [Vec3, number][] = [[u, ss], [e1, sa], [e2, sa]];
  for (const [w, s] of dirs) {
    const wv = [w.x, w.y, w.z];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) P[idx(r + 3, c + 3)] += s * s * wv[r] * wv[c];
  }
  return { e, P };
}

/** The flight computer's state: truth plus the navigation error. */
export function estimateOf(truth: ArrayLike<number>, nav: Nav): Float64Array {
  return Float64Array.from({ length: 6 }, (_, i) => truth[i] + nav.e[i]);
}
