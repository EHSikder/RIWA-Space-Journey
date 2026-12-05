/**
 * The radiation the crew takes inside the crew module:
 *  - the **Van Allen belts**, an inner proton belt peaking near L ≈ 1.5 and an outer electron belt near
 *    L ≈ 4.5 (L = r / (R⊕ cos² λ_m)), scaled so a fast translunar crossing costs about the design
 *    budget's 2 mSv;
 *  - **galactic cosmic rays**, the design budget's 1 mSv/day beyond the magnetosphere, less inside it
 *    and less close to the Moon, whose bulk blocks part of the sky;
 *  - **solar particle events**, seeded: a flare's X-rays warn the ground, protons arrive tens of minutes
 *    later, rise over hours and decay over a day or two. The storm shelter cuts the dose by its factor —
 *    if the crew is in it.
 */
import { R_EARTH, R_MOON } from '../core/constants';
import type { Rng } from '../core/rng';
import { MISSION, RADIATION } from '../design/mission';
import { gauss } from '../fdo/burns';

/** Geomagnetic dipole axis (unit vector, inertial frame; tilt and drift neglected for dose). */
const DIPOLE = { x: 0, y: 0, z: 1 };
/** Peak belt dose rates inside the crew module (mSv/h), calibrated to ≈ 2 mSv per fast crossing. */
const INNER_PEAK = 2.0, OUTER_PEAK = 1.0;

/** Belt and cosmic-ray dose rate (mSv/h) at geocentric position p, distance from the Moon dMoon. */
export function backgroundDoseRate(p: { x: number; y: number; z: number }, dMoon: number): number {
  const r = Math.hypot(p.x, p.y, p.z);
  const sinLat = (p.x * DIPOLE.x + p.y * DIPOLE.y + p.z * DIPOLE.z) / r;
  const cos2 = Math.max(1e-3, 1 - sinLat * sinLat);
  const L = r / R_EARTH / cos2;
  const belts = INNER_PEAK * Math.exp(-(((L - 1.5) / 0.35) ** 2)) + OUTER_PEAK * Math.exp(-(((L - 4.5) / 1.3) ** 2));
  // cosmic rays: the magnetosphere shields low orbits; the Moon blocks a fraction of the sky nearby
  const magShield = r < 3 * R_EARTH ? 0.4 : r < 10 * R_EARTH ? 0.4 + (0.6 * (r / R_EARTH - 3)) / 7 : 1;
  const moonBlock = dMoon < 20 * R_MOON ? 0.5 * (1 - Math.sqrt(Math.max(0, 1 - (R_MOON / dMoon) ** 2))) : 0;
  const gcr = (RADIATION.gcrMSvPerDay / 24) * magShield * (1 - moonBlock);
  // belt particles only inside the field lines that close (L < ~8), and above the atmosphere that
  // absorbs them: none in a low parking orbit (~0.02 mSv/h there), full from ~1 600 km up
  const above = Math.min(1, Math.max(0, (r / R_EARTH - 1.1) / 0.15));
  return (L < 8 ? belts * above : 0) + gcr;
}

export interface SolarEvent {
  /** Flare (X-ray) time: the ground sees it now. */
  tFlare: number;
  /** Protons arrive, then rise to the peak. */
  tOnset: number;
  tPeak: number;
  /** Decay time constant (s). */
  decay: number;
  /** Unsheltered dose of the whole event (mSv). */
  doseMSv: number;
}

/** Seeded solar particle events over [t0, t1): Poisson arrivals at the design budget's rate, lognormal sizes. */
export function solarEvents(t0: number, t1: number, rng: Rng): SolarEvent[] {
  const rate = RADIATION.speRatePerYear / (365.25 * 86_400);
  const out: SolarEvent[] = [];
  let t = t0;
  for (;;) {
    t += -Math.log(Math.max(1e-12, rng.next())) / rate;
    if (t >= t1) break;
    const lead = (20 + 40 * rng.next()) * 60;
    const rise = (2 + 6 * rng.next()) * 3600;
    // most events are small; the budget's 250 mSv is a large one
    const doseMSv = RADIATION.speDoseMSv * Math.min(2, Math.exp(gauss(rng) * 0.9 - 1.6));
    out.push({ tFlare: t, tOnset: t + lead, tPeak: t + lead + rise, decay: (12 + 24 * rng.next()) * 3600, doseMSv });
  }
  return out;
}

/** An event's unsheltered dose rate (mSv/h) at t: linear rise to the peak, exponential decay after. */
export function eventDoseRate(e: SolarEvent, t: number): number {
  if (t < e.tOnset) return 0;
  // the peak rate that integrates to the event dose over the rise (½·rise) and the decay (τ)
  const rise = e.tPeak - e.tOnset;
  const peak = e.doseMSv / ((0.5 * rise + e.decay) / 3600);
  return t < e.tPeak ? (peak * (t - e.tOnset)) / rise : peak * Math.exp(-(t - e.tPeak) / e.decay);
}

/** Shielding factor of the crew module walls alone vs. a solar event from beyond the magnetosphere. */
export const magnetosphereFactor = (r: number) => (r < 6 * R_EARTH ? 0.05 : 1);

export interface DoseInput {
  p: { x: number; y: number; z: number };
  dMoon: number;
  t: number;
  events: SolarEvent[];
  /** Crew in the storm shelter, and the shelter's factor from the design. */
  sheltered: boolean;
  shelterFactor: number;
}

/** Dose rate inside the crew module (mSv/h) at a moment. */
export function doseRate(inp: DoseInput): number {
  const r = Math.hypot(inp.p.x, inp.p.y, inp.p.z);
  let spe = 0;
  for (const e of inp.events) spe += eventDoseRate(e, inp.t);
  spe *= magnetosphereFactor(r) * (inp.sheltered ? inp.shelterFactor : 1);
  return backgroundDoseRate(inp.p, inp.dMoon) + spe;
}

export const DOSE_LIMIT_MSV = MISSION.doseLimitMSv;
