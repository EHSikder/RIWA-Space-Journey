/**
 * Gateway's orbit in the real Earth–Moon–Sun system, and how to get into it.
 *
 * The reference is converged in windows of three revolutions centred on the perilune that matters
 * (multiple shooting is reliable over a few revolutions; the ends of a window absorb the corrections).
 * Arrival: the translunar trajectory is aimed at the NRHO's perilune position, its arrival time left free;
 * the window is then slid to that time (the NRHO turns with the Earth–Moon line, slowly) and the aim
 * redone until the times agree. The insertion burn at perilune matches the NRHO's velocity.
 */
import { MU_MOON, R_MOON } from '../core/constants';
import { minNormStep } from '../core/linalg';
import { vec3 } from '../core/vec3';
import type { GravityModel } from '../orbit/gravity';
import type { MoonModel } from '../orbit/moon';
import { multipleShoot, seedFromCr3bp, TIME_UNIT_S, type Trajectory } from '../orbit/multishoot';
import { nrho92, type PeriodicOrbit } from '../orbit/periodic';
import { encounter, type Perilune } from './flyby';
import { coastSafe, lambertFull } from './lambert';
import { applyImpulse, coast, impulseFromVector, impulseMagnitude, targetTli, type Impulse, type TargetResult } from './targeting';

let cached: PeriodicOrbit | null = null;
/** The CR3BP 9:2 NRHO (computed once). */
export function nrhoCr3bp(): PeriodicOrbit {
  if (!cached) cached = nrho92();
  return cached;
}

export interface NrhoWindow {
  traj: Trajectory;
  /** The middle perilune: time and geocentric state. */
  perilune: Perilune;
  /** Period (s) of the textbook orbit, for scheduling. */
  period: number;
}

/** A three-revolution reference window whose middle perilune falls at tPeri. */
export function nrhoWindow(tPeri: number, model: GravityModel, perRev = 16): NrhoWindow {
  const o = nrhoCr3bp();
  const moon = model.moon as MoonModel;
  const period = o.period * TIME_UNIT_S;
  // the CR3BP state is specified at apolune: the middle perilune is 1.5 revolutions after the start
  const seed = seedFromCr3bp(o, 3, perRev, tPeri - 1.5 * period, moon);
  const traj = multipleShoot(seed, model, 1, 20);
  // locate the middle perilune precisely, starting a patch before it
  const k = perRev + perRev / 2 - 1;
  const enc = encounter(traj.states[k], traj.times[k], model, 1);
  if (!enc.perilune) throw new Error('NRHO window: no perilune found');
  return { traj, perilune: enc.perilune, period };
}

/** A window starting at t0 (covering three revolutions after it), for meeting the NRHO somewhere in it. */
export function nrhoWindowFrom(t0: number, model: GravityModel, perRev = 16): Trajectory {
  const o = nrhoCr3bp();
  const seed = seedFromCr3bp(o, 3, perRev, t0, model.moon as MoonModel);
  return multipleShoot(seed, model, 1, 40);
}

/** The reference state at time t, propagated from the nearest earlier patch point. */
export function refStateAt(ref: Trajectory, t: number, model: GravityModel): Float64Array {
  let i = 0;
  while (i < ref.times.length - 2 && ref.times[i + 1] <= t) i++;
  return coast(ref.states[i], ref.times[i], t, model);
}

export interface NrhoArrival {
  /** Translunar injection to the flyby, the outbound powered flyby at perilune, NRHO insertion. */
  tli: TargetResult;
  opf: Impulse;
  nri: Impulse;
  /** Where the spacecraft joins the reference. */
  ref: Trajectory;
  totalDv: number;
  ok: boolean;
}

/**
 * Artemis-style arrival: translunar injection to a low lunar flyby, an outbound powered flyby (OPF) burn
 * at perilune that sends the spacecraft out toward the NRHO, and the NRHO insertion (NRI) burn where the
 * paths meet. With no station to meet, the NRHO's phase is free: its apolune is first put where the
 * braked transfer peaks. For each flyby aim (B-plane angle) a free-time Newton finds a first arc that
 * reaches the NRHO without touching the Moon; the meeting time is then swept and refined (fixed-time
 * full-gravity Lambert shots, warm-started) for the least OPF + NRI. For the cheapest aim, the NRHO's
 * phase is then nudged both ways and the meeting re-solved.
 */
export function targetNrhoArrival(s0: Float64Array, t0: number, model: GravityModel, opts: { earliest?: number; flybyAlt?: number; aims?: number } = {}): NrhoArrival {
  const rpFly = R_MOON + (opts.flybyAlt ?? 100_000);
  const nAims = opts.aims ?? 12;
  const debug = (globalThis as { __fdoDebug?: boolean }).__fdoDebug;
  const periodN = nrhoCr3bp().period * TIME_UNIT_S;
  const RA = 7.2e7;
  const transferOut = (p: Perilune) => {
    const a = (p.rp + RA) / 2;
    return { vEll: Math.sqrt(MU_MOON * (2 / p.rp - 1 / a)), tOut: p.t + Math.PI * Math.sqrt((a * a * a) / MU_MOON) };
  };
  type Leg = { opf: Impulse; nri: Impulse; total: number; ta: number };
  /** The cheapest OPF + NRI from flyby perilune p to the reference R; null if no arc reaches it. */
  const solveLegs = (p: Perilune, R: Trajectory): Leg | null => {
    const { vEll, tOut } = transferOut(p);
    const tLo = Math.max(p.t + 1 * 86_400, R.times[0] + 3600), tHi = Math.min(p.t + 9 * 86_400, R.times[R.times.length - 1] - 3600);
    const cost = (ta: number, u0: number[], jac?: Float64Array) => {
      const r = refStateAt(R, ta, model);
      const sol = lambertFull(p.s, p.t, ta, r, model, u0, { jac, tol: 300 });
      if (!sol || !sol.ok || Math.hypot(sol.u[0], sol.u[1], sol.u[2]) > 1500) return null;
      const nri = Math.hypot(r[3] - sol.arrive[3], r[4] - sol.arrive[4], r[5] - sol.arrive[5]);
      return { ta, sol, r, total: Math.hypot(sol.u[0], sol.u[1], sol.u[2]) + nri };
    };
    type C = NonNullable<ReturnType<typeof cost>>;
    // a first arc: brake onto the ellipse out to the NRHO's apolune distance, then Newton on the burn
    // and the meeting time together (minimum-norm); paths through the Moon are not solutions
    const evalU = (u: number[]) => {
      const t2 = Math.max(tLo, Math.min(tHi, u[3]));
      const at = coastSafe(applyImpulse(p.s, { t: p.t, prograde: u[0], normal: u[1], radial: u[2], body: 'moon' }, model), p.t, t2, model);
      if (!at) return [1e4, 1e4, 1e4];
      const r = refStateAt(R, t2, model);
      return [(at[0] - r[0]) / 1e5, (at[1] - r[1]) / 1e5, (at[2] - r[2]) / 1e5];
    };
    const nrm = (F: number[]) => Math.max(...F.map(Math.abs));
    // seed: brake onto the ellipse out to the NRHO's apolune distance, meeting at its apolune
    const seeds: number[][] = [[vEll - p.vp, 0, 0, Math.min(tHi, Math.max(tLo, tOut))]];
    // from each seed: Newton on the burn and the meeting time together (minimum-norm), then sweep the
    // meeting time both ways (warm-started fixed-time shots) and refine
    let bestHere: C | null = null;
    for (const seed of seeds) {
      let u = [...seed];
      let F = evalU(u);
      for (let it = 0; it < 30 && nrm(F) > 1e-3; it++) {
        const steps = [0.05, 0.05, 0.05, 30];
        const J = new Float64Array(12);
        for (let c = 0; c < 4; c++) {
          const up = [...u];
          up[c] += steps[c];
          const e = evalU(up);
          for (let r = 0; r < 3; r++) J[r * 4 + c] = (e[r] - F[r]) / steps[c];
        }
        const d = minNormStep(J, Float64Array.from(F), 3, 4, Float64Array.of(1, 1, 1, 1 / 3600));
        let lam = 1;
        let un = u, Fn = F;
        for (let ls = 0; ls < 8; ls++) {
          un = u.map((x, i) => x + lam * d[i]);
          Fn = evalU(un);
          if (nrm(Fn) < nrm(F)) break;
          lam /= 2;
        }
        if (nrm(Fn) >= nrm(F)) break;
        u = un;
        F = Fn;
      }
      if (nrm(F) > 0.01) continue;
      const start = cost(Math.max(tLo, Math.min(tHi, u[3])), u.slice(0, 3));
      if (!start) continue;
      let b: C = start;
      for (const dir of [1, -1]) {
        let prev: C = start;
        for (let ta = start.ta + dir * 12 * 3600; ta >= tLo && ta <= tHi; ta += dir * 12 * 3600) {
          const c = cost(ta, prev.sol.u, prev.sol.jac);
          if (!c) break;
          if (c.total < b.total) b = c;
          prev = c;
        }
      }
      for (let step = 6 * 3600; step >= 600; step /= 2) {
        for (const dt of [step, -step]) {
          const ta = b.ta + dt;
          if (ta < tLo || ta > tHi) continue;
          const c = cost(ta, b.sol.u, b.sol.jac);
          if (c && c.total < b.total) b = c;
        }
      }
      if (!bestHere || b.total < bestHere.total) bestHere = b;
    }
    if (!bestHere) return null;
    // polish the chosen shot to metres: the NRHO amplifies an insertion-point error every revolution
    const fine = lambertFull(p.s, p.t, bestHere.ta, bestHere.r, model, bestHere.sol.u, { jac: bestHere.sol.jac, tol: 5, maxIter: 30 });
    const sol = fine && fine.miss < bestHere.sol.miss ? fine : bestHere.sol;
    const at = sol.arrive, r = bestHere.r;
    const nri = impulseFromVector(bestHere.ta, at, vec3(r[3] - at[3], r[4] - at[4], r[5] - at[5]), model);
    return { opf: sol.burn, nri, total: impulseMagnitude(sol.burn) + impulseMagnitude(nri), ta: bestHere.ta };
  };

  let best: (NrhoArrival & { p: Perilune }) | null = null;
  let ref: Trajectory | null = null;
  let refPhaseT = 0;
  let guess: number[] | undefined;
  for (let k = 0; k < nAims; k++) {
    const theta = (k / nAims) * 2 * Math.PI;
    let tli: TargetResult;
    try {
      tli = targetTli(s0, t0, model, { kind: 'perilune', rp: rpFly, theta }, { earliest: opts.earliest, guess });
    } catch {
      continue;
    }
    if (!tli.ok || !tli.enc.perilune) continue;
    guess = [tli.burn.t, tli.burn.prograde, tli.burn.normal, tli.burn.radial];
    const p = tli.enc.perilune;
    if (!ref) {
      refPhaseT = transferOut(p).tOut;
      ref = nrhoWindowFrom(refPhaseT - periodN, model);
    }
    const leg = solveLegs(p, ref);
    if (debug) console.log(`  aim ${((theta * 180) / Math.PI).toFixed(0)}°: ${leg ? `OPF ${impulseMagnitude(leg.opf).toFixed(0)} + NRI ${impulseMagnitude(leg.nri).toFixed(0)} = ${leg.total.toFixed(0)} m/s, meet +${((leg.ta - p.t) / 86_400).toFixed(2)} d` : 'no arc'}`);
    if (leg && (!best || leg.total < best.totalDv)) best = { tli, opf: leg.opf, nri: leg.nri, ref, totalDv: leg.total, ok: true, p };
  }
  if (!best) throw new Error('NRHO arrival: no flyby aim reaches the NRHO');
  // nudge the NRHO's phase (where its apolune falls) for the cheapest aim
  for (const shift of [-1.5, -0.75, 0.75, 1.5]) {
    const R = nrhoWindowFrom(refPhaseT + shift * 86_400 - periodN, model);
    const leg = solveLegs(best.p, R);
    if (debug) console.log(`  NRHO phase ${shift > 0 ? '+' : ''}${shift} d: ${leg ? `${leg.total.toFixed(0)} m/s` : 'no arc'}`);
    if (leg && leg.total < best.totalDv) best = { ...best, opf: leg.opf, nri: leg.nri, ref: R, totalDv: leg.total };
  }
  const { p: _p, ...out } = best;
  void _p;
  return out;
}
