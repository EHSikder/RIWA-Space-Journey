/**
 * Small float64 helpers for the ascent simulation: 3-vectors as tuples, quaternions, geodetic frames.
 * The ascent's inertial frame ("ECI₀") is Earth-fixed axes frozen at liftoff; the Earth turns about +z.
 */
import { EARTH_FLATTENING, MU_EARTH, OMEGA_EARTH, R_EARTH } from '../core/constants';

export type V3 = [number, number, number];
/** Quaternion [w, x, y, z]; rotates body vectors into the inertial frame. */
export type Q = [number, number, number, number];

export const v3 = (x = 0, y = 0, z = 0): V3 => [x, y, z];
export const vadd = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const vsub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vscale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const vdot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vcross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const vlen = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const vnorm = (a: V3): V3 => {
  const n = vlen(a);
  return n > 0 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0];
};
export const vaddScaled = (a: V3, b: V3, s: number): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

export const qmul = (a: Q, b: Q): Q => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
export const qconj = (q: Q): Q => [q[0], -q[1], -q[2], -q[3]];
export const qnormalize = (q: Q): Q => {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
};

/** Rotate a body vector into the inertial frame. */
export function qrot(q: Q, v: V3): V3 {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
/** Rotate an inertial vector into the body frame. */
export const qrotInv = (q: Q, v: V3): V3 => qrot(qconj(q), v);

/** Quaternion whose body x, y, z axes map to the given orthonormal inertial axes. */
export function qFromAxes(X: V3, Y: V3, Z: V3): Q {
  const m00 = X[0], m10 = X[1], m20 = X[2];
  const m01 = Y[0], m11 = Y[1], m21 = Y[2];
  const m02 = Z[0], m12 = Z[1], m22 = Z[2];
  const tr = m00 + m11 + m22;
  let q: Q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [0.25 * s, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [(m21 - m12) / s, 0.25 * s, (m01 + m10) / s, (m02 + m20) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m02 - m20) / s, (m01 + m10) / s, 0.25 * s, (m12 + m21) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, 0.25 * s];
  }
  return qnormalize(q);
}

/** Rotation vector (axis × angle, body frame) that turns attitude q into target t. */
export function attitudeError(q: Q, t: Q): V3 {
  let e = qmul(qconj(q), t);
  if (e[0] < 0) e = [-e[0], -e[1], -e[2], -e[3]];
  const s = Math.hypot(e[1], e[2], e[3]);
  if (s < 1e-12) return [0, 0, 0];
  const angle = 2 * Math.atan2(s, e[0]);
  return [(e[1] / s) * angle, (e[2] / s) * angle, (e[3] / s) * angle];
}

// ------------------------------------------------------------------ geodesy
const E2 = EARTH_FLATTENING * (2 - EARTH_FLATTENING);
const DEG = Math.PI / 180;

/** WGS-84 geodetic → Earth-fixed position (m). */
export function geodeticToEcef(latDeg: number, lonDeg: number, h: number): V3 {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  const s = Math.sin(lat);
  const N = R_EARTH / Math.sqrt(1 - E2 * s * s);
  return [(N + h) * Math.cos(lat) * Math.cos(lon), (N + h) * Math.cos(lat) * Math.sin(lon), (N * (1 - E2) + h) * s];
}

/** Earth-fixed → geodetic latitude/longitude (deg) and height (m), Bowring's method (mm accuracy). */
export function ecefToGeodetic(p: V3): { latDeg: number; lonDeg: number; h: number } {
  const [x, y, z] = p;
  const a = R_EARTH;
  const b = a * (1 - EARTH_FLATTENING);
  const ep2 = (a * a - b * b) / (b * b);
  const rho = Math.hypot(x, y);
  const th = Math.atan2(a * z, b * rho);
  const lat = Math.atan2(z + ep2 * b * Math.sin(th) ** 3, rho - E2 * a * Math.cos(th) ** 3);
  const s = Math.sin(lat);
  const N = a / Math.sqrt(1 - E2 * s * s);
  const h = Math.abs(Math.cos(lat)) > 1e-9 ? rho / Math.cos(lat) - N : Math.abs(z) - b;
  return { latDeg: lat / DEG, lonDeg: Math.atan2(y, x) / DEG, h };
}

/** Local east, north, up unit vectors (Earth-fixed) at a geodetic point. */
export function enuAxes(latDeg: number, lonDeg: number): { east: V3; north: V3; up: V3 } {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  return {
    east: [-Math.sin(lon), Math.cos(lon), 0],
    north: [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)],
    up: [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)],
  };
}

/** ECI₀ → Earth-fixed at time t after liftoff (the Earth has turned by ω·t). */
export function eciToEcef(p: V3, t: number): V3 {
  const a = -OMEGA_EARTH * t;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]];
}
export function ecefToEci(p: V3, t: number): V3 {
  const a = OMEGA_EARTH * t;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]];
}

/** Height above the WGS-84 ellipsoid (fast approximation, < 30 m error, used every step). */
export function altitudeOf(r: V3): number {
  const rr = vlen(r);
  const sinLat = r[2] / rr;
  const Rloc = R_EARTH * (1 - EARTH_FLATTENING * sinLat * sinLat);
  return rr - Rloc;
}

export interface Orbit {
  /** km */
  perigeeKm: number;
  apogeeKm: number;
  inclinationDeg: number;
  /** s; Infinity when unbound */
  periodS: number;
  /** Seconds until the next apogee (NaN when unbound). */
  toApogeeS: number;
  energy: number;
}

/** Osculating two-body orbit from an inertial state (altitudes over the equatorial radius). */
export function orbitOf(r: V3, v: V3): Orbit {
  const rr = vlen(r);
  const vv = vlen(v);
  const h = vcross(r, v);
  const hh = vlen(h);
  const energy = (vv * vv) / 2 - MU_EARTH / rr;
  const a = -MU_EARTH / (2 * energy);
  const evec = vsub(vscale(vcross(v, h), 1 / MU_EARTH), vscale(r, 1 / rr));
  const e = vlen(evec);
  const rp = a * (1 - e);
  const ra = energy < 0 ? a * (1 + e) : Infinity;
  const inc = Math.acos(Math.max(-1, Math.min(1, h[2] / hh))) / DEG;
  let toApogee = NaN;
  let period = Infinity;
  if (energy < 0 && e > 1e-9) {
    period = 2 * Math.PI * Math.sqrt(a ** 3 / MU_EARTH);
    const cosNu = Math.max(-1, Math.min(1, vdot(evec, r) / (e * rr)));
    let nu = Math.acos(cosNu);
    if (vdot(r, v) < 0) nu = 2 * Math.PI - nu;
    const E = 2 * Math.atan(Math.sqrt((1 - e) / (1 + e)) * Math.tan(nu / 2));
    const M = E - e * Math.sin(E);
    const n = (2 * Math.PI) / period;
    toApogee = (((Math.PI - M) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / n;
  }
  return { perigeeKm: (rp - R_EARTH) / 1000, apogeeKm: (ra - R_EARTH) / 1000, inclinationDeg: inc, periodS: period, toApogeeS: toApogee, energy };
}
