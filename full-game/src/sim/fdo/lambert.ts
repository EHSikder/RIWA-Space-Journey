/**
 * Two-point boundary-value problems in the full force model — Lambert's problem with real gravity:
 * which impulse at t1 takes the spacecraft through position r2 at t2. t2 may be earlier than t1: the
 * shot then runs backward in time, which is how transfers that end on a slow orbit (a halo) and start on
 * a fast one (a low orbit) are solved well-conditioned — from the slow end.
 *
 * Newton on the impulse (LVLH components about the chosen body): the Jacobian by finite differences once,
 * Broyden updates after that (refreshed if a step fails), steps capped and halved until the miss drops.
 * Passing a neighbouring solution and its Jacobian makes a sweep over departure/arrival times cheap.
 */
import { R_EARTH, R_MOON } from '../core/constants';
import { Dopri5 } from '../core/integrators';
import { solve } from '../core/linalg';
import { coastDerivative, type GravityModel } from '../orbit/gravity';
import { applyImpulse, type Impulse } from './targeting';

/** Residual unit: 100 km. */
const SCALE = 1e5;
/** Largest Newton step (m/s): the long coasts near the Moon are strongly nonlinear. */
const MAX_STEP = 250;
// the solvers propagate with this throughout; it agrees with targeting.coast to metres
const OPTS = { rtol: 1e-10, atol: Float64Array.of(1e-2, 1e-2, 1e-2, 1e-5, 1e-5, 1e-5), hMax: 1200, hInit: 30 };

/**
 * Coasts from t0 to t1 in either direction; null if the path hits the Moon or the Earth on the way
 * (so a bad guess costs a short failed propagation, not a crawl into a singularity).
 */
export function coastSafe(s0: Float64Array, t0: number, t1: number, model: GravityModel): Float64Array | null {
  const s = Float64Array.from(s0);
  if (t1 === t0) return s;
  const f = coastDerivative(model);
  const back = t1 < t0;
  const g = back
    ? (tau: number, y: Float64Array, d: Float64Array) => {
        f(-tau, y, d);
        for (let i = 0; i < 6; i++) d[i] = -d[i];
      }
    : f;
  let hit = false;
  const moon = model.moon;
  const onStep = (tau: number, y: Float64Array) => {
    const t = back ? -tau : tau;
    if (y[0] * y[0] + y[1] * y[1] + y[2] * y[2] < R_EARTH * R_EARTH) hit = true;
    else if (moon) {
      const m = moon.position(t);
      const dx = y[0] - m.x, dy = y[1] - m.y, dz = y[2] - m.z;
      if (dx * dx + dy * dy + dz * dz < R_MOON * R_MOON) hit = true;
    }
    return hit;
  };
  try {
    new Dopri5(6, g, OPTS).integrate(back ? -t0 : t0, s, back ? -t1 : t1, onStep);
  } catch {
    return null;
  }
  return hit ? null : s;
}

/** Forward samples every dt from t0 (t0 itself included) up to t1; null if the path hits a body. */
export function sampleSafe(s0: Float64Array, t0: number, t1: number, dt: number, model: GravityModel): Float64Array[] | null {
  const f = coastDerivative(model);
  const moon = model.moon;
  let hit = false;
  const onStep = (t: number, y: Float64Array) => {
    if (y[0] * y[0] + y[1] * y[1] + y[2] * y[2] < R_EARTH * R_EARTH) hit = true;
    else if (moon) {
      const m = moon.position(t);
      const dx = y[0] - m.x, dy = y[1] - m.y, dz = y[2] - m.z;
      if (dx * dx + dy * dy + dz * dz < R_MOON * R_MOON) hit = true;
    }
    return hit;
  };
  const integ = new Dopri5(6, f, OPTS);
  const s = Float64Array.from(s0);
  const out = [Float64Array.from(s)];
  try {
    for (let t = t0; t + dt <= t1 + 1e-6; t += dt) {
      integ.integrate(t, s, t + dt, onStep);
      if (hit) return null;
      out.push(Float64Array.from(s));
    }
  } catch {
    return null;
  }
  return out;
}

export interface LambertSolution {
  /** Impulse at t1 (prograde, normal, radial; m/s). */
  u: number[];
  burn: Impulse;
  /** State at t2 (after coasting from the impulse). */
  arrive: Float64Array;
  /** Position miss at t2 (m). */
  miss: number;
  jac: Float64Array;
  ok: boolean;
}

export function lambertFull(
  s: Float64Array, t1: number, t2: number, r2: ArrayLike<number>, model: GravityModel, u0: number[],
  opts: { body?: 'earth' | 'moon'; jac?: Float64Array; tol?: number; maxIter?: number } = {},
): LambertSolution | null {
  const body = opts.body ?? 'moon';
  const tol = opts.tol ?? 100;
  const FAIL = [1e4, 1e4, 1e4];
  type Eval = { burn: Impulse; at: Float64Array | null; f: number[] };
  const evalU = (u: number[]): Eval => {
    const burn: Impulse = { t: t1, prograde: u[0], normal: u[1], radial: u[2], body };
    const at = coastSafe(applyImpulse(s, burn, model), t1, t2, model);
    if (!at) return { burn, at: null, f: FAIL };
    return { burn, at, f: [(at[0] - r2[0]) / SCALE, (at[1] - r2[1]) / SCALE, (at[2] - r2[2]) / SCALE] };
  };
  const nrm = (f: number[]) => Math.hypot(f[0], f[1], f[2]);
  let u = [...u0];
  let cur = evalU(u);
  if (!cur.at) return null;
  const fdJac = () => {
    const J = new Float64Array(9);
    for (let c = 0; c < 3; c++) {
      let h = 0.02;
      let e = evalU(u.map((x, k) => (k === c ? x + h : x)));
      if (!e.at) {
        h = -h;
        e = evalU(u.map((x, k) => (k === c ? x + h : x)));
      }
      for (let r = 0; r < 3; r++) J[r * 3 + c] = (e.f[r] - cur.f[r]) / h;
    }
    return J;
  };
  let J = opts.jac ? Float64Array.from(opts.jac) : fdJac();
  let fresh = !opts.jac;
  for (let it = 0; it < (opts.maxIter ?? 15) && nrm(cur.f) * SCALE > tol; it++) {
    let d: Float64Array;
    try {
      d = solve(J, Float64Array.from(cur.f, (x) => -x), 3);
    } catch {
      if (fresh) break;
      J = fdJac();
      fresh = true;
      continue;
    }
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len > MAX_STEP) for (let k = 0; k < 3; k++) d[k] *= MAX_STEP / len;
    let lam = 1;
    let next: Eval = cur;
    let un = u;
    for (let ls = 0; ls < 8; ls++) {
      un = u.map((x, k) => x + lam * d[k]);
      next = evalU(un);
      if (next.at && nrm(next.f) < nrm(cur.f)) break;
      lam /= 2;
    }
    if (!next.at || nrm(next.f) >= nrm(cur.f)) {
      if (fresh) break;
      J = fdJac();
      fresh = true;
      continue;
    }
    // Broyden: J += (Δf − J·δ) δᵀ / (δ·δ)
    const dl = [lam * d[0], lam * d[1], lam * d[2]];
    const dd = dl[0] * dl[0] + dl[1] * dl[1] + dl[2] * dl[2];
    for (let r = 0; r < 3; r++) {
      const jd = J[r * 3] * dl[0] + J[r * 3 + 1] * dl[1] + J[r * 3 + 2] * dl[2];
      const k = (next.f[r] - cur.f[r] - jd) / dd;
      for (let c = 0; c < 3; c++) J[r * 3 + c] += k * dl[c];
    }
    fresh = false;
    u = un;
    cur = next;
  }
  const miss = nrm(cur.f) * SCALE;
  return { u, burn: cur.burn, arrive: cur.at!, miss, jac: J, ok: miss <= tol * 3 };
}
