/**
 * Three-body orbits in the real Earth–Moon–Sun system.
 *
 * A CR3BP periodic orbit is laid out over several revolutions from an epoch, mapped from the rotating
 * frame into the inertial frame through the instantaneous Earth–Moon geometry (the eccentric, inclined
 * real Moon), and cut into patch points. Multiple shooting then moves the patch points until the
 * segments join up in the full force model (Earth J2, Moon, Sun): the result is a continuous ballistic
 * orbit of the real system that stays close to the textbook one.
 */
import { MU_RATIO_EARTH_MOON } from '../core/constants';
import { Dopri5 } from '../core/integrators';
import { minNormStep } from '../core/linalg';
import { cross, dot, norm, normalize, type Vec3 } from '../core/vec3';
import { coastDerivative, stmDerivative, type GravityModel } from './gravity';
import type { MoonModel } from './moon';
import { sampleOrbit, TIME_UNIT_DAYS, type PeriodicOrbit } from './periodic';

const DAY = 86_400;
export const TIME_UNIT_S = TIME_UNIT_DAYS * DAY;

/** The instantaneous Earth–Moon rotating frame at t. */
function frameAt(moon: MoonModel, t: number) {
  const rm = moon.position(t);
  const vm = moon.velocity(t);
  const l = norm(rm);
  const h = cross(rm, vm);
  const x = normalize(rm);
  const z = normalize(h);
  const y = cross(z, x);
  const w = norm(h) / (l * l);
  const ldot = dot(rm, vm) / l;
  return { l, ldot, w, x, y, z };
}

/** Rotating-frame CR3BP state (nondimensional) → geocentric inertial state (m, m/s) at t. */
export function rotatingToInertial(s: ArrayLike<number>, t: number, moon: MoonModel, mu = MU_RATIO_EARTH_MOON): Float64Array {
  const F = frameAt(moon, t);
  const px = s[0] + mu, py = s[1], pz = s[2];
  // position about the Earth in the rotating basis, scaled by the actual Earth–Moon distance
  const rho: Vec3 = { x: F.l * px, y: F.l * py, z: F.l * pz };
  const vRotScale = F.l * F.w;
  const vr = { x: F.ldot * px + vRotScale * s[3], y: F.ldot * py + vRotScale * s[4], z: F.ldot * pz + vRotScale * s[5] };
  // ω × ρ with ω = w ẑ (in the rotating basis)
  const wx = -F.w * rho.y, wy = F.w * rho.x;
  const out = new Float64Array(6);
  const bx = (a: number, b: number, c: number, i: 'x' | 'y' | 'z') => a * F.x[i] + b * F.y[i] + c * F.z[i];
  out[0] = bx(rho.x, rho.y, rho.z, 'x');
  out[1] = bx(rho.x, rho.y, rho.z, 'y');
  out[2] = bx(rho.x, rho.y, rho.z, 'z');
  out[3] = bx(vr.x + wx, vr.y + wy, vr.z, 'x');
  out[4] = bx(vr.x + wx, vr.y + wy, vr.z, 'y');
  out[5] = bx(vr.x + wx, vr.y + wy, vr.z, 'z');
  return out;
}

/** Geocentric inertial state → rotating-frame CR3BP state (nondimensional) at t. */
export function inertialToRotating(s: ArrayLike<number>, t: number, moon: MoonModel, mu = MU_RATIO_EARTH_MOON): Float64Array {
  const F = frameAt(moon, t);
  const r: Vec3 = { x: s[0], y: s[1], z: s[2] };
  const v: Vec3 = { x: s[3], y: s[4], z: s[5] };
  const rx = dot(r, F.x), ry = dot(r, F.y), rz = dot(r, F.z);
  const vx = dot(v, F.x), vy = dot(v, F.y), vz = dot(v, F.z);
  const px = rx / F.l, py = ry / F.l, pz = rz / F.l;
  const vRotScale = F.l * F.w;
  return Float64Array.of(
    px - mu, py, pz,
    (vx + F.w * ry - F.ldot * px) / vRotScale,
    (vy - F.w * rx - F.ldot * py) / vRotScale,
    (vz - F.ldot * pz) / vRotScale,
  );
}

export interface Trajectory {
  times: number[];
  states: Float64Array[];
}

/**
 * Patch points for `revs` revolutions of a CR3BP orbit, `perRev` per revolution, the orbit's phase
 * `phase` (0…1, 0 = the specified crossing) placed at epoch t0.
 */
export function seedFromCr3bp(o: PeriodicOrbit, revs: number, perRev: number, t0: number, moon: MoonModel, phase = 0): Trajectory {
  const n = revs * perRev;
  const samples = sampleOrbit(o, perRev);
  const shift = Math.round(phase * perRev);
  const times: number[] = [];
  const states: Float64Array[] = [];
  const dtau = o.period / perRev;
  for (let k = 0; k <= n; k++) {
    const s = samples[(k + shift) % perRev].s;
    const t = t0 + k * dtau * TIME_UNIT_S;
    times.push(t);
    states.push(rotatingToInertial(s, t, moon, o.mu));
  }
  return { times, states };
}

const STM_OPTS = { rtol: 1e-11, atol: Float64Array.from({ length: 42 }, (_, i) => (i < 3 ? 1e-3 : i < 6 ? 1e-6 : 1e-9)), hMax: 3600, hInit: 60 };

/** Propagates a state with its STM from t0 to t1 in the full model. */
export function propagateStm(s0: Float64Array, t0: number, t1: number, model: GravityModel): { s: Float64Array; phi: Float64Array } {
  const y = new Float64Array(42);
  y.set(s0.subarray(0, 6));
  for (let i = 0; i < 6; i++) y[6 + i * 6 + i] = 1;
  new Dopri5(42, stmDerivative(model), STM_OPTS).integrate(t0, y, t1);
  return { s: y.slice(0, 6), phi: y.slice(6) };
}

/** Propagates a state (no STM) from t0 to t1 in the full model. */
export function propagate(s0: Float64Array, t0: number, t1: number, model: GravityModel, rtol = 1e-11): Float64Array {
  const y = Float64Array.from(s0.subarray(0, 6));
  if (t1 > t0) new Dopri5(6, coastDerivative(model), { rtol, atol: Float64Array.of(1e-3, 1e-3, 1e-3, 1e-6, 1e-6, 1e-6), hMax: 3600, hInit: 60 }).integrate(t0, y, t1);
  return y;
}

/** Position and velocity defect weights: 1 m/s of velocity counts like 100 km of position. */
const W_POS = 1e-5;
const W_VEL = 1;

/**
 * Multiple shooting with fixed patch-point times: adjust all patch states (minimum-norm Newton) until
 * every segment ends where the next begins. Returns the continuous trajectory and the largest
 * remaining position defect (m).
 */
export function multipleShoot(traj: Trajectory, model: GravityModel, tolM = 1, maxIter = 15): Trajectory & { defect: number; iterations: number } {
  const N = traj.times.length - 1;
  const X = traj.states.map((s) => Float64Array.from(s));
  const m = 6 * N, n = 6 * (N + 1);
  const w = new Float64Array(n);
  for (let k = 0; k < n; k++) w[k] = k % 6 < 3 ? W_POS : W_VEL;
  // line-search merit: RMS of all defects, 1 m/s of velocity counting as 1 km (cheap: no STM)
  const meritOf = (Y: Float64Array[]) => {
    let m2 = 0;
    for (let i = 0; i < N; i++) {
      const e = propagate(Y[i], traj.times[i], traj.times[i + 1], model);
      for (let r = 0; r < 6; r++) m2 += ((e[r] - Y[i + 1][r]) * (r < 3 ? 1 : 1000)) ** 2;
    }
    return Math.sqrt(m2);
  };
  let defect = Infinity;
  let it = 0;
  for (; it < maxIter; it++) {
    const F = new Float64Array(m);
    const J = new Float64Array(m * n);
    defect = 0;
    let merit2 = 0;
    for (let i = 0; i < N; i++) {
      const { s, phi } = propagateStm(X[i], traj.times[i], traj.times[i + 1], model);
      for (let r = 0; r < 6; r++) {
        F[i * 6 + r] = s[r] - X[i + 1][r];
        merit2 += (F[i * 6 + r] * (r < 3 ? 1 : 1000)) ** 2;
        for (let c = 0; c < 6; c++) J[(i * 6 + r) * n + i * 6 + c] = phi[r * 6 + c];
        J[(i * 6 + r) * n + (i + 1) * 6 + r] = -1;
      }
      defect = Math.max(defect, Math.hypot(F[i * 6], F[i * 6 + 1], F[i * 6 + 2]));
    }
    if (defect < tolM) break;
    const merit = Math.sqrt(merit2);
    const d = minNormStep(J, F, m, n, w);
    // damped Newton: halve the step until the merit drops (take the smallest step if none does)
    let lam = 1;
    for (let ls = 0; ls < 8; ls++) {
      const Y = X.map((x, i) => x.map((v, r) => v + lam * d[i * 6 + r]));
      if (meritOf(Y) < merit || ls === 7) {
        for (let i = 0; i <= N; i++) X[i].set(Y[i]);
        break;
      }
      lam /= 2;
    }
  }
  return { times: traj.times, states: X, defect, iterations: it };
}
