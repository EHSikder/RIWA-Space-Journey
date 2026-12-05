import { J2_EARTH, MU_EARTH, MU_MOON, MU_SUN, R_EARTH } from '../core/constants';
import type { Derivative } from '../core/integrators';
import type { Vec3 } from '../core/vec3';
import type { MoonModel } from './moon';

export interface GravityModel {
  /** Include Earth's oblateness (J2). Off only for validation against the pure CR3BP. */
  j2: boolean;
  /** Include the Moon's gravity (direct + indirect term). */
  moon: MoonModel | null;
  /** The Sun as a third body (geocentric position at t), for the full-ephemeris model. */
  sun?: ((t: number) => Vec3) | null;
  /** The Moon's own oblateness and ellipticity (J2, C22 in its body frame): what perturbs low lunar orbits. */
  moonHarmonics?: boolean;
}

/** Lunar gravity field, degree-2 (unnormalised; GRAIL-era values), reference radius. */
export const MOON_J2 = 2.0330e-4;
export const MOON_C22 = 2.2304e-5;
export const MOON_REF_RADIUS = 1_738_000;

/** Body axes are cached per minute: the Moon turns 0.009° in that time. */
function axesCache(moon: MoonModel) {
  let key = NaN;
  let axes = moon.bodyAxes(0);
  return (t: number) => {
    const k = Math.floor(t / 60);
    if (k !== key) {
      key = k;
      axes = moon.bodyAxes(k * 60);
    }
    return axes;
  };
}
const caches = new WeakMap<MoonModel, ReturnType<typeof axesCache>>();
function axesOf(moon: MoonModel) {
  let c = caches.get(moon);
  if (!c) {
    c = axesCache(moon);
    caches.set(moon, c);
  }
  return c;
}

/**
 * Gravitational acceleration in the Earth-centred inertial frame (m/s²), written into out[0..2].
 *
 * Earth point mass + J2, plus the Moon as a third body. The "indirect" term −μ☾·r☾/|r☾|³ accounts for
 * Earth itself accelerating toward the Moon; with the circular Moon model this is exactly the CR3BP.
 */
export function gravityAcceleration(
  t: number, x: number, y: number, z: number, model: GravityModel, out: Float64Array,
): void {
  const r2 = x * x + y * y + z * z;
  const r = Math.sqrt(r2);
  const r3 = r2 * r;
  let ax = (-MU_EARTH * x) / r3;
  let ay = (-MU_EARTH * y) / r3;
  let az = (-MU_EARTH * z) / r3;

  if (model.j2) {
    const k = (1.5 * J2_EARTH * MU_EARTH * R_EARTH * R_EARTH) / (r2 * r3);
    const zz = (5 * z * z) / r2;
    ax -= k * x * (1 - zz);
    ay -= k * y * (1 - zz);
    az -= k * z * (3 - zz);
  }

  if (model.moon) {
    const m = model.moon.position(t);
    const dx = x - m.x, dy = y - m.y, dz = z - m.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const d = Math.sqrt(d2);
    const d3 = d2 * d;
    const m2 = m.x * m.x + m.y * m.y + m.z * m.z;
    const m3 = m2 * Math.sqrt(m2);
    ax -= MU_MOON * (dx / d3 + m.x / m3);
    ay -= MU_MOON * (dy / d3 + m.y / m3);
    az -= MU_MOON * (dz / d3 + m.z / m3);
    // J2 and C22 matter within a few lunar radii; beyond that they are lost in the noise
    if (model.moonHarmonics && d < 2e7) {
      const A = axesOf(model.moon)(t);
      const bx = dx * A.x.x + dy * A.x.y + dz * A.x.z;
      const by = dx * A.y.x + dy * A.y.y + dz * A.y.z;
      const bz = dx * A.z.x + dy * A.z.y + dz * A.z.z;
      const R2 = MOON_REF_RADIUS * MOON_REF_RADIUS;
      const d5 = d2 * d3;
      const k2 = (1.5 * MOON_J2 * MU_MOON * R2) / d5;
      const zz = (5 * bz * bz) / d2;
      let fx = -k2 * bx * (1 - zz), fy = -k2 * by * (1 - zz), fz = -k2 * bz * (3 - zz);
      const k22 = 3 * MU_MOON * R2 * MOON_C22;
      const q = bx * bx - by * by;
      const d7 = d5 * d2;
      fx += k22 * ((2 * bx) / d5 - (5 * bx * q) / d7);
      fy += k22 * ((-2 * by) / d5 - (5 * by * q) / d7);
      fz += k22 * ((-5 * bz * q) / d7);
      ax += fx * A.x.x + fy * A.y.x + fz * A.z.x;
      ay += fx * A.x.y + fy * A.y.y + fz * A.z.y;
      az += fx * A.x.z + fy * A.y.z + fz * A.z.z;
    }
  }

  if (model.sun) {
    const sp = model.sun(t);
    const dx = x - sp.x, dy = y - sp.y, dz = z - sp.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const d3 = d2 * Math.sqrt(d2);
    const s2 = sp.x * sp.x + sp.y * sp.y + sp.z * sp.z;
    const s3 = s2 * Math.sqrt(s2);
    ax -= MU_SUN * (dx / d3 + sp.x / s3);
    ay -= MU_SUN * (dy / d3 + sp.y / s3);
    az -= MU_SUN * (dz / d3 + sp.z / s3);
  }

  out[0] = ax;
  out[1] = ay;
  out[2] = az;
}

/** State derivative for a coasting spacecraft, state = [x, y, z, vx, vy, vz]. */
export function coastDerivative(model: GravityModel): Derivative {
  const acc = new Float64Array(3);
  return (t, s, ds) => {
    gravityAcceleration(t, s[0], s[1], s[2], model, acc);
    ds[0] = s[3];
    ds[1] = s[4];
    ds[2] = s[5];
    ds[3] = acc[0];
    ds[4] = acc[1];
    ds[5] = acc[2];
  };
}

/**
 * State and state-transition matrix together, y = [r, v, Φ (6×6, row-major)]: the variational equations
 * dΦ/dt = A Φ with A = [[0, I], [G, 0]], G the gravity gradient of the point masses (Earth, Moon, Sun).
 * The harmonics are left out of G: they change how fast Newton converges, not where it converges to.
 */
export function stmDerivative(model: GravityModel): Derivative {
  const acc = new Float64Array(3);
  const G = new Float64Array(9);
  const addPoint = (mu: number, dx: number, dy: number, dz: number) => {
    const d2 = dx * dx + dy * dy + dz * dz;
    const d = Math.sqrt(d2);
    const d3 = d2 * d, d5 = d3 * d2;
    const v = [dx, dy, dz];
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) G[i * 3 + j] += mu * ((3 * v[i] * v[j]) / d5 - (i === j ? 1 / d3 : 0));
  };
  return (t, y, dy) => {
    gravityAcceleration(t, y[0], y[1], y[2], model, acc);
    dy[0] = y[3]; dy[1] = y[4]; dy[2] = y[5];
    dy[3] = acc[0]; dy[4] = acc[1]; dy[5] = acc[2];
    G.fill(0);
    addPoint(MU_EARTH, y[0], y[1], y[2]);
    if (model.moon) {
      const m = model.moon.position(t);
      addPoint(MU_MOON, y[0] - m.x, y[1] - m.y, y[2] - m.z);
    }
    if (model.sun) {
      const s = model.sun(t);
      addPoint(MU_SUN, y[0] - s.x, y[1] - s.y, y[2] - s.z);
    }
    // Φ' = A Φ: rows 0–2 are Φ's rows 3–5; rows 3–5 are G × Φ's rows 0–2
    for (let c = 0; c < 6; c++) {
      for (let r = 0; r < 3; r++) dy[6 + r * 6 + c] = y[6 + (r + 3) * 6 + c];
      for (let r = 0; r < 3; r++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum += G[r * 3 + k] * y[6 + k * 6 + c];
        dy[6 + (r + 3) * 6 + c] = sum;
      }
    }
  };
}
