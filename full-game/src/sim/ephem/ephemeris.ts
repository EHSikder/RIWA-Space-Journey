/**
 * The mission ephemeris: the real Moon (ELP/Meeus) and Sun (VSOP87) for the propagator, which asks for
 * them thousands of times per trajectory. Positions are computed at nodes (Moon hourly, Sun daily) with
 * velocities by central differences, cached, and interpolated by cubic Hermite polynomials: the
 * interpolation error is centimetres, far below the series' own ~10 km.
 *
 * The Moon's orientation follows the IAU 2009 rotation model (Archinal et al. 2011, mean Earth/polar axis
 * frame) precessed from J2000 to the equator of date (Meeus 21.3): its pole, prime meridian and the
 * optical librations come out right, so the far-side site and the LRO maps sit where they really are.
 *
 * Implements MoonModel so everything built on the Step-1 circular Moon runs on the real one.
 */
import { DAY, DEG } from '../core/constants';
import { centuriesTT } from '../core/time';
import { cross, dot, norm, normalize, scale, sub, vec3, type Vec3 } from '../core/vec3';
import type { MoonModel } from '../orbit/moon';
import { moonPositionElp } from './moonElp';
import { sunPositionVsop } from './sunVsop';

interface Node {
  p: Vec3;
  v: Vec3;
}

/** Cubic Hermite interpolation between two nodes h seconds apart, at fraction u. */
function hermite(a: Node, b: Node, h: number, u: number): { p: Vec3; v: Vec3 } {
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  const d00 = (6 * u2 - 6 * u) / h, d10 = 3 * u2 - 4 * u + 1, d01 = (-6 * u2 + 6 * u) / h, d11 = 3 * u2 - 2 * u;
  const p = vec3(
    h00 * a.p.x + h10 * h * a.v.x + h01 * b.p.x + h11 * h * b.v.x,
    h00 * a.p.y + h10 * h * a.v.y + h01 * b.p.y + h11 * h * b.v.y,
    h00 * a.p.z + h10 * h * a.v.z + h01 * b.p.z + h11 * h * b.v.z,
  );
  const v = vec3(
    d00 * a.p.x + d10 * a.v.x + d01 * b.p.x + d11 * b.v.x,
    d00 * a.p.y + d10 * a.v.y + d01 * b.p.y + d11 * b.v.y,
    d00 * a.p.z + d10 * a.v.z + d01 * b.p.z + d11 * b.v.z,
  );
  return { p, v };
}

class Table {
  private nodes = new Map<number, Node>();
  constructor(private readonly f: (t: number) => Vec3, private readonly h: number) {}
  private node(i: number): Node {
    let n = this.nodes.get(i);
    if (!n) {
      const t = i * this.h;
      const dt = 30;
      const a = this.f(t - dt), b = this.f(t + dt);
      n = { p: this.f(t), v: scale(sub(b, a), 1 / (2 * dt)) };
      this.nodes.set(i, n);
    }
    return n;
  }
  at(t: number): { p: Vec3; v: Vec3 } {
    const i = Math.floor(t / this.h);
    return hermite(this.node(i), this.node(i + 1), this.h, t / this.h - i);
  }
}

/** Precession of a J2000 vector to the mean equator and equinox of date (Meeus 21.3). */
export function precessFromJ2000(v: Vec3, t: number): Vec3 {
  const T = centuriesTT(t);
  const as = (x: number) => (x / 3600) * DEG;
  const zeta = as(2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T);
  const z = as(2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T);
  const theta = as(2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T);
  // about z by ζ, about y by −θ, about z by z
  const c1 = Math.cos(zeta), s1 = Math.sin(zeta);
  const x1 = c1 * v.x - s1 * v.y, y1 = s1 * v.x + c1 * v.y, z1 = v.z;
  const ct = Math.cos(theta), st = Math.sin(theta);
  const x2 = ct * x1 - st * z1, z2 = st * x1 + ct * z1;
  const c3 = Math.cos(z), s3 = Math.sin(z);
  return vec3(c3 * x2 - s3 * y1, s3 * x2 + c3 * y1, z2);
}

/** IAU 2009 Moon orientation: pole (α0, δ0) in J2000 and prime meridian angle W (rad). */
export function moonIauOrientation(t: number): { ra: number; dec: number; W: number } {
  const d = t / DAY;
  const T = centuriesTT(t);
  const E = (a: number, b: number) => (a + b * d) * DEG;
  const E1 = E(125.045, -0.0529921), E2 = E(250.089, -0.1059842), E3 = E(260.008, 13.0120009), E4 = E(176.625, 13.3407154);
  const E5 = E(357.529, 0.9856003), E6 = E(311.589, 26.4057084), E7 = E(134.963, 13.064993), E8 = E(276.617, 0.3287146);
  const E9 = E(34.226, 1.7484877), E10 = E(15.134, -0.1589763), E11 = E(119.743, 0.0036096), E12 = E(239.961, 0.1643573);
  const E13 = E(25.053, 12.9590088);
  const s = Math.sin, c = Math.cos;
  const ra = 269.9949 + 0.0031 * T - 3.8787 * s(E1) - 0.1204 * s(E2) + 0.07 * s(E3) - 0.0172 * s(E4) + 0.0072 * s(E6) - 0.0052 * s(E10) + 0.0043 * s(E13);
  const dec = 66.5392 + 0.013 * T + 1.5419 * c(E1) + 0.0239 * c(E2) - 0.0278 * c(E3) + 0.0068 * c(E4) - 0.0029 * c(E6) + 0.0009 * c(E7) + 0.0008 * c(E10) - 0.0009 * c(E13);
  const W = 38.3213 + 13.17635815 * d - 1.4e-12 * d * d + 3.561 * s(E1) + 0.1208 * s(E2) - 0.0642 * s(E3) + 0.0158 * s(E4) + 0.0252 * s(E5)
    - 0.0066 * s(E6) - 0.0047 * s(E7) - 0.0046 * s(E8) + 0.0028 * s(E9) + 0.0052 * s(E10) + 0.004 * s(E11) + 0.0019 * s(E12) - 0.0044 * s(E13);
  return { ra: ra * DEG, dec: dec * DEG, W: W * DEG };
}

/** Moon body axes (x: prime meridian on the equator, z: north pole) in the frame of date. */
export function moonBodyAxes(t: number): { x: Vec3; y: Vec3; z: Vec3 } {
  const { ra, dec, W } = moonIauOrientation(t);
  const p = vec3(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec));
  // ascending node of the lunar equator on the J2000 equator, then W along the lunar equator
  const n = normalize(cross(vec3(0, 0, 1), p));
  const q = cross(p, n);
  const xJ = vec3(Math.cos(W) * n.x + Math.sin(W) * q.x, Math.cos(W) * n.y + Math.sin(W) * q.y, Math.cos(W) * n.z + Math.sin(W) * q.z);
  const z = normalize(precessFromJ2000(p, t));
  const x = normalize(precessFromJ2000(xJ, t));
  return { x, y: cross(z, x), z };
}

export class Ephemeris implements MoonModel {
  readonly epoch: number;
  readonly radius: number;
  readonly meanMotion = (2 * Math.PI) / (27.321661 * DAY);
  readonly period = 27.321661 * DAY;
  readonly orbitNormal: Vec3;
  readonly spinAxis: Vec3;
  private readonly moon = new Table(moonPositionElp, 3600);
  private readonly sunT = new Table(sunPositionVsop, DAY);

  constructor(epoch: number) {
    this.epoch = epoch;
    const m = this.moon.at(epoch);
    this.radius = norm(m.p);
    this.orbitNormal = normalize(cross(m.p, m.v));
    this.spinAxis = moonBodyAxes(epoch).z;
  }

  position(t: number): Vec3 {
    return this.moon.at(t).p;
  }
  velocity(t: number): Vec3 {
    return this.moon.at(t).v;
  }
  state(t: number): { p: Vec3; v: Vec3 } {
    return this.moon.at(t);
  }
  sun(t: number): Vec3 {
    return this.sunT.at(t).p;
  }
  bodyAxes(t: number): { x: Vec3; y: Vec3; z: Vec3 } {
    return moonBodyAxes(t);
  }
  /** Instantaneous orbit normal of the Moon (changes slowly with the Sun's perturbations). */
  normalAt(t: number): Vec3 {
    const m = this.moon.at(t);
    return normalize(cross(m.p, m.v));
  }
}

/** Selenographic latitude/longitude (rad) of a geocentric point, and its altitude (m) above the mean radius. */
export function selenographic(e: Ephemeris, t: number, r: Vec3, radius = 1_737_400): { lat: number; lon: number; alt: number } {
  const rel = sub(r, e.position(t));
  const ax = e.bodyAxes(t);
  const x = dot(rel, ax.x), y = dot(rel, ax.y), z = dot(rel, ax.z);
  const d = Math.hypot(x, y, z);
  return { lat: Math.asin(z / d), lon: Math.atan2(y, x), alt: d - radius };
}
