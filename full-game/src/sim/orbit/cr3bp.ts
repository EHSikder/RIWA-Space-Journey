import { MU_EARTH, MU_MOON } from '../core/constants';
import { cross, dot, norm, normalize, scale, sub, type Vec3 } from '../core/vec3';
import type { MoonModel } from './moon';

/**
 * Jacobi constant of the Earth–Moon CR3BP (dimensional, m²/s²) for a geocentric inertial state.
 *   C = n²(x² + y²) + 2μ⊕/r₁ + 2μ☾/r₂ − |v_rot|²
 * with (x, y) in the barycentric rotating frame. It is conserved exactly by CR3BP dynamics, so it is the
 * standard check that an integrator and gravity model are correct for three-body trajectories.
 */
export function jacobiConstant(t: number, r: Vec3, v: Vec3, moon: MoonModel): number {
  const rm = moon.position(t);
  const vm = moon.velocity(t);
  const k = MU_MOON / (MU_EARTH + MU_MOON);
  const bary = scale(rm, k);
  const baryVel = scale(vm, k);
  const n = moon.meanMotion;
  const omega = scale(moon.orbitNormal, n);

  const rb = sub(r, bary);
  const vb = sub(v, baryVel);
  const vRot = sub(vb, cross(omega, rb));

  const xHat = normalize(rm);
  const yHat = cross(moon.orbitNormal, xHat);
  const x = dot(rb, xHat);
  const y = dot(rb, yHat);

  const r1 = norm(r);
  const r2 = norm(sub(r, rm));
  const vr2 = dot(vRot, vRot);
  return n * n * (x * x + y * y) + (2 * MU_EARTH) / r1 + (2 * MU_MOON) / r2 - vr2;
}

/** Convert a geocentric inertial state to the barycentric rotating frame (x: Earth→Moon, z: orbit normal). */
export function toRotatingFrame(t: number, r: Vec3, v: Vec3, moon: MoonModel): { r: Vec3; v: Vec3 } {
  const rm = moon.position(t);
  const vm = moon.velocity(t);
  const k = MU_MOON / (MU_EARTH + MU_MOON);
  const rb = sub(r, scale(rm, k));
  const vb = sub(v, scale(vm, k));
  const omega = scale(moon.orbitNormal, moon.meanMotion);
  const xHat = normalize(rm);
  const zHat = moon.orbitNormal;
  const yHat = cross(zHat, xHat);
  const vRel = sub(vb, cross(omega, rb));
  const proj = (a: Vec3) => ({ x: dot(a, xHat), y: dot(a, yHat), z: dot(a, zHat) });
  return { r: proj(rb), v: proj(vRel) };
}
