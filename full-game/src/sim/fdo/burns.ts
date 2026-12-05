/**
 * Flying a burn: the engine's real thrust and specific impulse, the mass going down as propellant flows,
 * steering that holds the Δv direction fixed in the local orbital frame (so a long retrograde burn at the
 * Moon follows the turning velocity), and cutoff when the accelerometers have counted the planned Δv.
 * Gravity acts throughout, so long burns lose some of their effect and Houston trims afterward.
 *
 * Execution errors are seeded: thrust magnitude, a pointing error, and the cutoff (shutdown transient).
 */
import { G0 } from '../core/constants';
import { rk4Step } from '../core/integrators';
import { solve } from '../core/linalg';
import type { Rng } from '../core/rng';
import { add, cross, norm, normalize, scale, sub, vec3, type Vec3 } from '../core/vec3';
import { gravityAcceleration, type GravityModel } from '../orbit/gravity';
import { lvlh, type Impulse } from './targeting';

export interface Engine {
  /** Vacuum thrust (N) and specific impulse (s). */
  thrust: number;
  isp: number;
  name?: string;
}

export interface Dispersion {
  /** 1σ thrust magnitude error (fraction), pointing error (rad), cutoff error (m/s). */
  thrust: number;
  pointing: number;
  cutoff: number;
}

export const NO_DISPERSION: Dispersion = { thrust: 0, pointing: 0, cutoff: 0 };

/** Seeded standard normal. */
export function gauss(rng: Rng): number {
  const u = Math.max(1e-12, rng.next());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng.next());
}

/** Burn duration for a Δv from mass m0 (rocket equation). */
export function burnDuration(dv: number, m0: number, e: Engine): number {
  const ve = e.isp * G0;
  const mdot = e.thrust / ve;
  return (m0 * (1 - Math.exp(-dv / ve))) / mdot;
}

/** Propellant for a Δv from mass m0. */
export const propellantFor = (dv: number, m0: number, isp: number) => m0 * (1 - Math.exp(-dv / (isp * G0)));

export interface BurnResult {
  /** State and mass at cutoff. */
  s: Float64Array;
  mass: number;
  /** Cutoff time, burn duration, the Δv the accelerometers counted, propellant used. */
  t: number;
  duration: number;
  dv: number;
  propellant: number;
  /** Ran out of propellant before reaching the Δv. */
  depleted: boolean;
  /** The applied errors, for the debrief. */
  errors: { thrust: number; pointing: number; cutoff: number };
}

/**
 * Execute an impulse as a finite burn centred on its time. `propellantKg` is what is left in the tanks.
 * The impulse's components define the thrust direction in the LVLH frame of `burn.body`.
 */
export function executeBurn(s0: Float64Array, mass0: number, burn: Impulse, engine: Engine, model: GravityModel, propellantKg: number, disp: Dispersion = NO_DISPERSION, rng?: Rng): BurnResult {
  const dvGoal = Math.hypot(burn.prograde, burn.normal, burn.radial);
  const ve = engine.isp * G0;
  const thrustErr = rng ? 1 + disp.thrust * gauss(rng) : 1;
  const cutErr = rng ? disp.cutoff * gauss(rng) : 0;
  const pointErr = rng ? Math.abs(disp.pointing * gauss(rng)) : 0;
  const pointAz = rng ? 2 * Math.PI * rng.next() : 0;
  const F = engine.thrust * thrustErr;
  const mdot = engine.thrust / ve;
  const duration = burnDuration(dvGoal, mass0, engine);
  const tig = burn.t - duration / 2;
  // the state at ignition: back off from the impulse time along the coast
  const s = Float64Array.from(s0);
  let t = tig;
  let m = mass0;
  let counted = 0;
  const target = dvGoal + cutErr;
  const acc = new Float64Array(3);
  const dir = (tt: number, y: Float64Array): Vec3 => {
    let r = vec3(y[0], y[1], y[2]);
    let v = vec3(y[3], y[4], y[5]);
    if (burn.body === 'moon') {
      const mp = model.moon!.position(tt), mv = model.moon!.velocity(tt);
      r = sub(r, mp);
      v = sub(v, mv);
    }
    const f = lvlh(r, v);
    let d = normalize(add(add(scale(f.p, burn.prograde), scale(f.n, burn.normal)), scale(f.r, burn.radial)));
    if (pointErr > 0) {
      // tilt by the pointing error toward a seeded side
      const side = normalize(cross(d, Math.abs(d.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0)));
      const up = cross(d, side);
      const off = add(scale(side, Math.cos(pointAz)), scale(up, Math.sin(pointAz)));
      d = normalize(add(scale(d, Math.cos(pointErr)), scale(off, Math.sin(pointErr))));
    }
    return d;
  };
  const deriv = (tt: number, y: Float64Array, dy: Float64Array) => {
    gravityAcceleration(tt, y[0], y[1], y[2], model, acc);
    const d = dir(tt, y);
    const a = F / y[6];
    dy[0] = y[3]; dy[1] = y[4]; dy[2] = y[5];
    dy[3] = acc[0] + a * d.x;
    dy[4] = acc[1] + a * d.y;
    dy[5] = acc[2] + a * d.z;
    dy[6] = -mdot * thrustErr;
  };
  const y = new Float64Array(7);
  y.set(s);
  y[6] = m;
  const out = new Float64Array(7);
  const minMass = mass0 - propellantKg;
  let depleted = false;
  const h0 = Math.min(1, Math.max(0.05, duration / 200));
  for (let guard = 0; guard < 2_000_000 && counted < target; guard++) {
    // last step lands on the cutoff (thrust acceleration is nearly constant over a step)
    const aNow = F / y[6];
    let h = h0;
    if (counted + aNow * h > target) h = (target - counted) / aNow;
    if (y[6] - mdot * thrustErr * h < minMass) {
      h = (y[6] - minMass) / (mdot * thrustErr);
      depleted = true;
    }
    if (h <= 0) break;
    rk4Step(deriv, t, y, h, out);
    counted += ve * Math.log(y[6] / out[6]) * (F / (engine.thrust * thrustErr));
    y.set(out);
    t += h;
    if (depleted) break;
  }
  m = y[6];
  return {
    s: y.slice(0, 6), mass: m, t, duration: t - tig, dv: counted, propellant: mass0 - m, depleted,
    errors: { thrust: thrustErr - 1, pointing: pointErr, cutoff: cutErr },
  };
}

/**
 * Finite-burn targeting, as Houston does for a burn data sheet: the impulsive plan is a first guess; the
 * Δv, the ignition time and the pitch and yaw of the thrust (tilted toward radial and toward the orbit
 * normal, held in the local frame) are adjusted until the burn as flown — gravity acting throughout —
 * meets the goals. A long insertion burn
 * needs the pitch: the spacecraft sinks while it brakes, and without it the orbit comes out eccentric.
 * Damped Gauss–Newton (Levenberg–Marquardt) on scaled unknowns, finite differences on the simulated burn.
 * `stateAt(t)` gives the coasting state at any time before the burn; `goal(s, t)` returns residuals
 * (scaled near 1) that should reach zero. Returns the adjusted impulse (its time is the burn mid-point).
 */
export function targetFiniteBurn(
  stateAt: (t: number) => Float64Array, mass0: number, burn: Impulse, engine: Engine, model: GravityModel, propellantKg: number,
  goal: (s: Float64Array, t: number) => number[],
): { burn: Impulse; result: BurnResult; residual: number } {
  const mag0 = Math.hypot(burn.prograde, burn.normal, burn.radial);
  const dir = [burn.prograde / mag0, burn.normal / mag0, burn.radial / mag0];
  // unknowns, scaled to comparable effect: Δv (1 m/s), mid-point shift (30 s), pitch and yaw (0.01 rad)
  const S = [1, 30, 0.01, 0.01];
  const N = 4;
  const fly = (z: number[]) => {
    const mag = mag0 + S[0] * z[0], pitch = S[2] * z[2], yaw = S[3] * z[3];
    const d = [dir[0], dir[1] + yaw, dir[2] + pitch];
    const l = Math.hypot(d[0], d[1], d[2]);
    const b: Impulse = { ...burn, t: burn.t + S[1] * z[1], prograde: (d[0] / l) * mag, normal: (d[1] / l) * mag, radial: (d[2] / l) * mag };
    const dur = burnDuration(mag, mass0, engine);
    const r = executeBurn(stateAt(b.t - dur / 2), mass0, b, engine, model, propellantKg);
    return { b, r, F: goal(r.s, r.t) };
  };
  const nrm = (F: number[]) => Math.hypot(...F);
  let z = [0, 0, 0, 0];
  let cur = fly(z);
  let mu = 1e-3;
  for (let it = 0; it < 25 && nrm(cur.F) > 1e-3; it++) {
    const m = cur.F.length;
    const J: number[][] = Array.from({ length: m }, () => new Array(N).fill(0));
    for (let c = 0; c < N; c++) {
      const zp = [...z];
      zp[c] += 0.5;
      const e = fly(zp);
      for (let r = 0; r < m; r++) J[r][c] = (e.F[r] - cur.F[r]) / 0.5;
    }
    // (JᵀJ + μI) d = −JᵀF
    let accepted = false;
    for (let tries = 0; tries < 10 && !accepted; tries++) {
      const A = new Float64Array(N * N), g = new Float64Array(N);
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          let sum = 0;
          for (let r = 0; r < m; r++) sum += J[r][i] * J[r][j];
          A[i * N + j] = sum + (i === j ? mu : 0);
        }
        let sg = 0;
        for (let r = 0; r < m; r++) sg -= J[r][i] * cur.F[r];
        g[i] = sg;
      }
      let d: Float64Array;
      try {
        d = solve(A, g, N);
      } catch {
        mu *= 10;
        continue;
      }
      const zn = z.map((v, i) => v + d[i]);
      const next = fly(zn);
      if (nrm(next.F) < nrm(cur.F)) {
        z = zn;
        cur = next;
        mu = Math.max(1e-6, mu / 3);
        accepted = true;
      } else mu *= 10;
    }
    if (!accepted) break;
  }
  return { burn: cur.b, result: cur.r, residual: nrm(cur.F) };
}

/** Δv (m/s) actually achieved by a burn, measured as the change in velocity vector (includes gravity). */
export function velocityChange(a: Float64Array, b: Float64Array): number {
  return norm(vec3(b[3] - a[3], b[4] - a[4], b[5] - a[5]));
}
