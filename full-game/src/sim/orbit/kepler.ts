import { cross, dot, norm, scale, sub, vec3, type Vec3 } from '../core/vec3';

/** Two-body relations. See docs/01 section 2.1. */

export const circularSpeed = (mu: number, r: number): number => Math.sqrt(mu / r);
export const escapeSpeed = (mu: number, r: number): number => Math.sqrt((2 * mu) / r);
export const visViva = (mu: number, r: number, a: number): number => Math.sqrt(mu * (2 / r - 1 / a));
export const orbitalPeriod = (mu: number, a: number): number => 2 * Math.PI * Math.sqrt((a * a * a) / mu);
export const hyperbolicPeriapsisSpeed = (mu: number, vInf: number, rp: number): number =>
  Math.sqrt(vInf * vInf + (2 * mu) / rp);

export interface HohmannTransfer {
  dv1: number;
  dv2: number;
  timeOfFlight: number;
}

export function hohmann(mu: number, r1: number, r2: number): HohmannTransfer {
  const a = (r1 + r2) / 2;
  return {
    dv1: visViva(mu, r1, a) - circularSpeed(mu, r1),
    dv2: circularSpeed(mu, r2) - visViva(mu, r2, a),
    timeOfFlight: orbitalPeriod(mu, a) / 2,
  };
}

export interface OrbitalElements {
  /** Semi-major axis (m); negative for hyperbolic orbits. */
  a: number;
  e: number;
  /** Inclination, RAAN, argument of periapsis, true anomaly (rad). */
  i: number;
  raan: number;
  argp: number;
  nu: number;
  /** Periapsis / apoapsis radius (m); apoapsis is Infinity when unbound. */
  rp: number;
  ra: number;
  /** Specific orbital energy (J/kg). */
  energy: number;
}

const TWO_PI = 2 * Math.PI;
const wrap = (x: number) => ((x % TWO_PI) + TWO_PI) % TWO_PI;

export function stateToElements(mu: number, r: Vec3, v: Vec3): OrbitalElements {
  const rMag = norm(r);
  const vMag = norm(v);
  const h = cross(r, v);
  const hMag = norm(h);
  const nodeVec = vec3(-h.y, h.x, 0);
  const nMag = norm(nodeVec);
  const eVec = scale(sub(scale(r, vMag * vMag - mu / rMag), scale(v, dot(r, v))), 1 / mu);
  const e = norm(eVec);
  const energy = (vMag * vMag) / 2 - mu / rMag;
  const a = -mu / (2 * energy);
  const i = Math.acos(Math.min(1, Math.max(-1, h.z / hMag)));
  let raan = nMag > 1e-12 ? Math.acos(Math.min(1, Math.max(-1, nodeVec.x / nMag))) : 0;
  if (nodeVec.y < 0) raan = TWO_PI - raan;
  let argp = 0;
  if (nMag > 1e-12 && e > 1e-12) {
    argp = Math.acos(Math.min(1, Math.max(-1, dot(nodeVec, eVec) / (nMag * e))));
    if (eVec.z < 0) argp = TWO_PI - argp;
  }
  let nu: number;
  if (e > 1e-12) {
    nu = Math.acos(Math.min(1, Math.max(-1, dot(eVec, r) / (e * rMag))));
    if (dot(r, v) < 0) nu = TWO_PI - nu;
  } else {
    // circular: measure from the ascending node
    nu = nMag > 1e-12 ? Math.acos(Math.min(1, Math.max(-1, dot(nodeVec, r) / (nMag * rMag)))) : 0;
    if (r.z < 0) nu = TWO_PI - nu;
  }
  const p = (hMag * hMag) / mu;
  return {
    a, e, i, raan: wrap(raan), argp: wrap(argp), nu: wrap(nu),
    rp: p / (1 + e),
    ra: e < 1 ? p / (1 - e) : Infinity,
    energy,
  };
}

export function elementsToState(
  mu: number,
  el: { a: number; e: number; i: number; raan: number; argp: number; nu: number },
): { r: Vec3; v: Vec3 } {
  const p = el.a * (1 - el.e * el.e);
  const cnu = Math.cos(el.nu);
  const snu = Math.sin(el.nu);
  const rPf = p / (1 + el.e * cnu);
  const vk = Math.sqrt(mu / p);
  // perifocal → inertial: R3(-raan) R1(-i) R3(-argp)
  const cO = Math.cos(el.raan), sO = Math.sin(el.raan);
  const ci = Math.cos(el.i), si = Math.sin(el.i);
  const cw = Math.cos(el.argp), sw = Math.sin(el.argp);
  const m11 = cO * cw - sO * sw * ci, m12 = -cO * sw - sO * cw * ci;
  const m21 = sO * cw + cO * sw * ci, m22 = -sO * sw + cO * cw * ci;
  const m31 = sw * si, m32 = cw * si;
  const px = rPf * cnu, py = rPf * snu;
  const vx = -vk * snu, vy = vk * (el.e + cnu);
  return {
    r: vec3(m11 * px + m12 * py, m21 * px + m22 * py, m31 * px + m32 * py),
    v: vec3(m11 * vx + m12 * vy, m21 * vx + m22 * vy, m31 * vx + m32 * vy),
  };
}
