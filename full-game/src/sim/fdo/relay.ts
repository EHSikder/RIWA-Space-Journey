/**
 * RELAY-1's way to its station after release from the crew ship.
 *
 *  - L2 halo (Queqiao-1 style, 13 000 km amplitude, ≈ 14.8-day period), converged in the real ephemeris
 *    over two revolutions. From a high release orbit (the NRHO, apolune 70 000 km) the transfer is direct:
 *    a departure burn and a halo-insertion burn, from a sweep of full-gravity Lambert shots. From a low
 *    one (LLO, the 12-hour ELFO) the release plane rarely contains the way out to L2, and turning it at
 *    2 km/s is ruinous: a tangential kick first raises the apolune to a staging orbit, and the plane
 *    change rides on the slow transfer burn near that apolune.
 *  - ELFO (Queqiao-2 style, 200 × 16 000 km, 24 h) in the release orbit's plane: a burn at perilune sets
 *    the apolune, a burn at that apolune sets the perilune.
 */
import { MU_MOON, R_MOON } from '../core/constants';
import { cross, dot, norm, normalize, sub, vec3 } from '../core/vec3';
import type { GravityModel } from '../orbit/gravity';
import type { MoonModel } from '../orbit/moon';
import { multipleShoot, seedFromCr3bp, type Trajectory } from '../orbit/multishoot';
import { haloL2, type PeriodicOrbit } from '../orbit/periodic';
import { encounter } from './flyby';
import { coastSafe, lambertFull, type LambertSolution } from './lambert';
import { refStateAt } from './nrho';
import { applyImpulse, coast, impulseFromVector, impulseMagnitude, type Impulse } from './targeting';

const L = 384_400_000;
const DAY = 86_400;
let haloCache: { az: number; o: PeriodicOrbit } | null = null;

/** The CR3BP L2 halo with the given amplitude (m), computed once per amplitude. */
export function haloCr3bp(azM = 13_000_000): PeriodicOrbit {
  if (!haloCache || haloCache.az !== azM) haloCache = { az: azM, o: haloL2(azM / L) };
  return haloCache.o;
}

/** The halo in the real ephemeris, two revolutions from t0. */
export function haloReference(t0: number, model: GravityModel, azM = 13_000_000, perRev = 16): Trajectory {
  const seed = seedFromCr3bp(haloCr3bp(azM), 2, perRev, t0, model.moon as MoonModel);
  return multipleShoot(seed, model, 1, 25);
}

export interface RelayTransfer {
  /** In time order; the last one puts the relay on station. */
  burns: Impulse[];
  totalDv: number;
  /** Arrival time on station. */
  tArrive: number;
}

/** Perilune time and radius, apolune radius of a lunar orbit over its first revolution (sampled). */
export function apsides(s: Float64Array, t: number, periodS: number, model: GravityModel): { tPeri: number; rPeri: number; rApo: number } {
  const moon = model.moon!;
  const dt = periodS / 180;
  let cur: Float64Array = Float64Array.from(s);
  let tPeri = t, rPeri = Infinity, rApo = 0;
  for (let k = 0; k <= 190; k++) {
    const tk = t + k * dt;
    const m = moon.position(tk);
    const r = Math.hypot(cur[0] - m.x, cur[1] - m.y, cur[2] - m.z);
    if (r < rPeri) { rPeri = r; tPeri = tk; }
    rApo = Math.max(rApo, r);
    cur = coast(cur, tk, tk + dt, model);
  }
  return { tPeri, rPeri, rApo };
}

/**
 * Direct transfer from (t, s) to the halo reference, cheapest total Δv. Each candidate (departure time,
 * arrival time) is a full-gravity Lambert shot run backward from the halo — the slow end, where it is
 * well-conditioned — to where the relay is at departure; the departure burn is the velocity difference
 * there, the arrival burn the impulse at the halo. A sweep over departure times (by default one
 * revolution of the release orbit from t) and transfer times, each cell warm-started from its neighbour,
 * then a pattern search around the best cell.
 */
export function targetHaloTransfer(
  s: Float64Array, t: number, model: GravityModel, ref: Trajectory,
  opts: { periodS: number; depFrom?: number; depSpan?: number; depSamples?: number; minDays?: number; maxDays?: number; arrStepDays?: number },
): RelayTransfer {
  const minDays = opts.minDays ?? 3, maxDays = opts.maxDays ?? 10;
  const nDep = opts.depSamples ?? 8;
  const arrStep = (opts.arrStepDays ?? 1) * DAY;
  const depFrom = Math.max(t, opts.depFrom ?? t);
  const depStep = (opts.depSpan ?? opts.periodS) / nDep;
  const tRefEnd = ref.times[ref.times.length - 1] - 3600;
  const refCache = new Map<number, Float64Array>();
  const refAt = (tt: number) => {
    let r = refCache.get(tt);
    if (!r) refCache.set(tt, (r = refStateAt(ref, tt, model)));
    return r;
  };
  const depCache = new Map<number, Float64Array>();
  const depState = (td: number) => {
    let d = depCache.get(td);
    if (!d) depCache.set(td, (d = coast(s, t, td, model)));
    return d;
  };
  interface Cell { td: number; ta: number; sol: LambertSolution; dv1: number; dv2: number; total: number }
  const solveCell = (td: number, ta: number, u0: number[], jac?: Float64Array): Cell | null => {
    const rel = depState(td);
    const sol = lambertFull(refAt(ta), ta, td, rel, model, u0, { jac, tol: 300 });
    if (!sol || !sol.ok) return null;
    const dv2 = Math.hypot(sol.u[0], sol.u[1], sol.u[2]);
    const dv1 = Math.hypot(sol.arrive[3] - rel[3], sol.arrive[4] - rel[4], sol.arrive[5] - rel[5]);
    return { td, ta, sol, dv1, dv2, total: dv1 + dv2 };
  };
  // a first guess with no neighbour: the arrival impulse (local frame) whose backward path comes closest
  const coarseGuess = (td: number, ta: number): number[] => {
    const rel = depState(td);
    const h = refAt(ta);
    let best = [0, 0, 50];
    let bestMiss = Infinity;
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const c of [-1, 0, 1]) {
      if (!a && !b && !c) continue;
      const k = 1 / Math.hypot(a, b, c);
      for (const m of [30, 100, 250]) {
        const u = [a * k * m, b * k * m, c * k * m];
        const at = coastSafe(applyImpulse(h, { t: ta, prograde: u[0], normal: u[1], radial: u[2], body: 'moon' }, model), ta, td, model);
        if (!at) continue;
        const miss = Math.hypot(at[0] - rel[0], at[1] - rel[1], at[2] - rel[2]);
        if (miss < bestMiss) { bestMiss = miss; best = u; }
      }
    }
    return best;
  };
  const debug = (globalThis as { __fdoDebug?: boolean }).__fdoDebug;
  let best: Cell | null = null;
  let prevRow: (Cell | null)[] = [];
  for (let i = 0; i < nDep; i++) {
    const td = depFrom + i * depStep;
    const row: (Cell | null)[] = [];
    let j = 0;
    for (let ta = td + minDays * DAY; ta <= Math.min(td + maxDays * DAY, tRefEnd); ta += arrStep, j++) {
      const seed = row[j - 1] ?? prevRow[j];
      let c = seed ? solveCell(td, ta, seed.sol.u, seed.sol.jac) : null;
      if (!c) c = solveCell(td, ta, coarseGuess(td, ta));
      row.push(c);
      if (c && (!best || c.total < best.total)) best = c;
    }
    prevRow = row;
    if (debug) console.log(`  dep +${((td - t) / 3600).toFixed(1)}h`, row.map((c) => (c ? `${c.total.toFixed(0)}(${c.dv1.toFixed(0)}/${c.dv2.toFixed(0)})` : 'x')).join(' '));
  }
  if (!best) throw new Error('halo transfer: no departure reaches the halo');
  // pattern search on (departure, arrival) around the best cell
  let sd = depStep / 2, sa = arrStep / 2;
  for (let level = 0; level < 4; level++) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const [dd, da] of [[sd, 0], [-sd, 0], [0, sa], [0, -sa]]) {
        const td = best.td + dd, ta = best.ta + da;
        if (td < t || ta - td < minDays * DAY * 0.8 || ta > tRefEnd) continue;
        const c = solveCell(td, ta, best.sol.u, best.sol.jac);
        if (c && c.total < best.total - 0.05) { best = c; improved = true; }
      }
    }
    sd /= 2;
    sa /= 2;
  }
  // polish the chosen shot to metres, then the forward-time burns: depart with the arc's velocity,
  // and cancel the arrival impulse at the halo
  const rel = depState(best.td);
  const fine = lambertFull(refAt(best.ta), best.ta, best.td, rel, model, best.sol.u, { jac: best.sol.jac, tol: 5, maxIter: 30 });
  if (fine && fine.miss < best.sol.miss) best = { ...best, sol: fine };
  const arc = best.sol.arrive;
  const departure = impulseFromVector(best.td, rel, vec3(arc[3] - rel[3], arc[4] - rel[4], arc[5] - rel[5]), model);
  const h = refAt(best.ta);
  const arcAtHalo = applyImpulse(h, best.sol.burn, model);
  const arrival = impulseFromVector(best.ta, arcAtHalo, vec3(h[3] - arcAtHalo[3], h[4] - arcAtHalo[4], h[5] - arcAtHalo[5]), model);
  return { burns: [departure, arrival], totalDv: impulseMagnitude(departure) + impulseMagnitude(arrival), tArrive: best.ta };
}

/**
 * From a low release orbit: a tangential kick raises the apolune to `apoAlt` (staging orbit), then the
 * direct transfer departs near that apolune — slow, where turning the plane is cheap. On a circular
 * orbit the kick can go anywhere, so several points round it are tried (each sends the apolune a
 * different way); on an eccentric one it goes at perilune.
 */
export function targetHaloViaStaging(
  s: Float64Array, t: number, model: GravityModel, ref: Trajectory,
  opts: { periodS: number; apoAlt?: number; candidates?: number },
): RelayTransfer {
  const moon = model.moon!;
  const ra = R_MOON + (opts.apoAlt ?? 40_000_000);
  const ap = apsides(s, t, opts.periodS, model);
  const circular = ap.rApo - ap.rPeri < 0.05 * ap.rPeri;
  const n = circular ? opts.candidates ?? 4 : 1;
  const debug = (globalThis as { __fdoDebug?: boolean }).__fdoDebug;
  let best: RelayTransfer | null = null;
  for (let k = 0; k < n; k++) {
    const td = ap.tPeri + (k * opts.periodS) / n;
    const sd = coast(s, t, td, model);
    const m = moon.position(td), mv = moon.velocity(td);
    const r = Math.hypot(sd[0] - m.x, sd[1] - m.y, sd[2] - m.z);
    const v = Math.hypot(sd[3] - mv.x, sd[4] - mv.y, sd[5] - mv.z);
    const a = (r + ra) / 2;
    const kick: Impulse = { t: td, prograde: Math.sqrt(MU_MOON * (2 / r - 1 / a)) - v, normal: 0, radial: 0, body: 'moon' };
    const staged = applyImpulse(sd, kick, model);
    const ts = 2 * Math.PI * Math.sqrt((a * a * a) / MU_MOON);
    const tApo = td + ts / 2;
    let tr: RelayTransfer;
    try {
      tr = targetHaloTransfer(staged, td, model, ref, { periodS: ts, depFrom: tApo - 1.5 * DAY, depSpan: 3 * DAY, depSamples: 4, minDays: 2, maxDays: 8, arrStepDays: 1.5 });
    } catch {
      continue;
    }
    const total = impulseMagnitude(kick) + tr.totalDv;
    if (debug) console.log(`  staging kick at +${((td - t) / 3600).toFixed(1)} h: ${impulseMagnitude(kick).toFixed(0)} + ${tr.totalDv.toFixed(0)} = ${total.toFixed(0)} m/s`);
    if (!best || total < best.totalDv) best = { burns: [kick, ...tr.burns], totalDv: total, tArrive: tr.tArrive };
  }
  if (!best) throw new Error('halo transfer: no staging orbit reaches the halo');
  return best;
}

/** The relay's halo transfer from wherever the crew ship released it: direct from high orbits, staged from low ones. */
export function planRelayToHalo(s: Float64Array, t: number, model: GravityModel, ref: Trajectory, periodS: number): RelayTransfer {
  const ap = apsides(s, t, periodS, model);
  return ap.rApo > 4e7
    ? targetHaloTransfer(s, t, model, ref, { periodS, maxDays: 12 })
    : targetHaloViaStaging(s, t, model, ref, { periodS });
}

/** RELAY-1's ELFO: 200 × 16 000 km (24 h), in the plane of the orbit it is released from. */
export const RELAY_ELFO = { periluneAlt: 200_000, apoluneAlt: 16_000_000 };

/**
 * ELFO from the release orbit: at the next perilune, set the apolune; at that apolune, set the perilune.
 * Two-body impulses about the Moon (the relay's engine trims the rest).
 */
export function elfoRelayPlan(s: Float64Array, t: number, model: GravityModel): RelayTransfer {
  const enc = encounter(s, t, model, 15);
  const p = enc.perilune;
  if (!p) throw new Error('ELFO plan: no perilune ahead');
  const ra = R_MOON + RELAY_ELFO.apoluneAlt;
  const a1 = (p.rp + ra) / 2;
  const v1 = Math.sqrt(MU_MOON * (2 / p.rp - 1 / a1));
  const dep: Impulse = { t: p.t, prograde: v1 - p.vp, normal: 0, radial: 0, body: 'moon' };
  const tApo = p.t + Math.PI * Math.sqrt((a1 * a1 * a1) / MU_MOON);
  const rpGoal = R_MOON + RELAY_ELFO.periluneAlt;
  const vApoNow = Math.sqrt(MU_MOON * (2 / ra - 1 / a1));
  const a2 = (rpGoal + ra) / 2;
  const vApoGoal = Math.sqrt(MU_MOON * (2 / ra - 1 / a2));
  const arrival: Impulse = { t: tApo, prograde: vApoGoal - vApoNow, normal: 0, radial: 0, body: 'moon' };
  return { burns: [dep, arrival], totalDv: Math.abs(dep.prograde) + Math.abs(arrival.prograde), tArrive: tApo };
}

/** Selenocentric orbital elements for status displays: periapsis/apoapsis altitude (m), inclination to the lunar equator. */
export function lunarOrbitOf(s: Float64Array, t: number, moon: MoonModel): { peri: number; apo: number; inc: number; period: number } {
  const m = moon.position(t), mv = moon.velocity(t);
  const r = sub(vec3(s[0], s[1], s[2]), m), v = sub(vec3(s[3], s[4], s[5]), mv);
  const rr = norm(r), vv = norm(v);
  const a = 1 / (2 / rr - (vv * vv) / MU_MOON);
  const h = cross(r, v);
  const e = Math.sqrt(Math.max(0, 1 - dot(h, h) / (MU_MOON * a)));
  const inc = Math.acos(dot(normalize(h), moon.bodyAxes(t).z));
  return { peri: a * (1 - e) - R_MOON, apo: a > 0 ? a * (1 + e) - R_MOON : Infinity, inc, period: a > 0 ? 2 * Math.PI * Math.sqrt((a * a * a) / MU_MOON) : Infinity };
}
