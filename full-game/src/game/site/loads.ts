/**
 * What gets loaded into the spacecraft at the launch site, and what it means for the flight.
 *
 * Hypergols (fuel and oxidizer) are loaded by hand in SCAPE suits; helium, ammonia, water, oxygen/nitrogen
 * and the crew module's hydrazine from the servicing console. Every value carries into the flight: the
 * propellant masses and their ratio set the usable propellant (Δv), helium sets the pressurant margin,
 * the rest the life-support and thermal margins.
 */
import { computeBudgets } from '../../sim/design/budgets';
import { ENGINES } from '../../sim/design/catalog';
import type { Design } from '../../sim/design/design';
import type { ConsoleOp } from '../ait/types';

export interface Loads {
  fuelKg?: number;
  oxKg?: number;
  /** Helium bottle pressure once it has cooled back to ambient (MPa) and the peak temperature during the fill. */
  heMpa?: number;
  hePeakC?: number;
  nh3Kg?: number;
  waterKg?: number;
  o2Kg?: number;
  n2Kg?: number;
  n2h4Kg?: number;
}

export interface LoadTargets {
  fuelName: string;
  oxName: string;
  /** Oxidizer-to-fuel mass ratio. */
  ratio: number;
  fuelKg: number;
  oxKg: number;
  /** True when the hypergols are only the reaction-control propellant (cryogenic main engine). */
  rcsOnly: boolean;
  heMpa: number;
  heMeopMpa: number;
  nh3Kg: number;
  waterKg: number;
  o2Kg: number;
  n2Kg: number;
  n2h4Kg: number;
}

/** Hypergolic reaction-control propellant carried when the main engine burns LOX/LH2 (estimate). */
const CRYO_RCS_PROP_KG = 300;

export function loadTargets(d: Design): LoadTargets {
  const engine = ENGINES[d.mainEngine];
  const b = computeBudgets(d);
  const crew = d.crewSize;
  const days = b.timeline.suppliedDays;
  const apollo = d.mainEngine === 'aj10_137';
  // ESA ESM: MMH / MON-3 at a 1.65 mixture ratio; Apollo SPS: Aerozine 50 / N₂O₄ at 1.6
  const ratio = apollo ? 1.6 : 1.65;
  const rcsOnly = engine.propellant === 'cryogenic';
  const total = rcsOnly ? CRYO_RCS_PROP_KG : d.propellantKg;
  return {
    fuelName: apollo ? 'Aerozine 50' : 'MMH',
    oxName: apollo ? 'N₂O₄' : 'MON-3',
    ratio,
    fuelKg: total / (1 + ratio),
    oxKg: (total * ratio) / (1 + ratio),
    rcsOnly,
    // 400 bar bottles, filled to 35 MPa at 20 °C so a hot day stays under the maximum expected operating pressure
    heMpa: 35,
    heMeopMpa: 40,
    nh3Kg: 30,
    waterKg: crew * days * 3.0,
    o2Kg: crew * days * 0.84 * 1.25,
    n2Kg: 25,
    n2h4Kg: 160,
  };
}

/** Tolerance on every mass load, as a fraction: inside `good` is nominal, inside `ok` is a waiver. */
export const LOAD_TOL = { good: 0.005, ok: 0.02 };

/**
 * Usable propellant from what was actually loaded: the engine burns fuel and oxidizer at its mixture
 * ratio, so whichever runs out first strands the rest of the other.
 */
export function usablePropellant(t: LoadTargets, l: Loads): { usableKg: number; strandedKg: number; ratio: number } {
  const fuel = l.fuelKg ?? 0;
  const ox = l.oxKg ?? 0;
  const usable = Math.min(fuel * (1 + t.ratio), ox * (1 + 1 / t.ratio));
  return { usableKg: usable, strandedKg: fuel + ox - usable, ratio: fuel > 0 ? ox / fuel : 0 };
}

export interface LoadCheck {
  key: ConsoleOp | 'fuel' | 'ox';
  label: string;
  value: string;
  status: 'good' | 'waiver' | 'bad' | 'missing';
}

const massCheck = (key: LoadCheck['key'], label: string, v: number | undefined, target: number): LoadCheck => {
  if (v === undefined) return { key, label, value: '—', status: 'missing' };
  const err = (v - target) / target;
  const status = Math.abs(err) <= LOAD_TOL.good ? 'good' : Math.abs(err) <= LOAD_TOL.ok ? 'waiver' : 'bad';
  return { key, label, value: `${v.toFixed(v < 100 ? 1 : 0)} kg (${err >= 0 ? '+' : ''}${(err * 100).toFixed(1)}%)`, status };
};

/** The load table the launch readiness review reads. */
export function loadChecks(t: LoadTargets, l: Loads): LoadCheck[] {
  const he: LoadCheck = l.heMpa === undefined
    ? { key: 'he', label: 'Helium pressurant', value: '—', status: 'missing' }
    : {
      key: 'he', label: 'Helium pressurant', value: `${l.heMpa.toFixed(1)} MPa settled · peak ${(l.hePeakC ?? 20).toFixed(0)} °C`,
      status: l.heMpa > t.heMeopMpa || (l.hePeakC ?? 0) > 65 ? 'bad' : Math.abs(l.heMpa - t.heMpa) <= 0.5 ? 'good' : Math.abs(l.heMpa - t.heMpa) <= 1.5 ? 'waiver' : 'bad',
    };
  return [
    massCheck('fuel', `${t.fuelName}${t.rcsOnly ? ' (RCS)' : ''}`, l.fuelKg, t.fuelKg),
    massCheck('ox', `${t.oxName}${t.rcsOnly ? ' (RCS)' : ''}`, l.oxKg, t.oxKg),
    he,
    massCheck('nh3', 'Ammonia (boiler)', l.nh3Kg, t.nh3Kg),
    massCheck('water', 'Potable water', l.waterKg, t.waterKg),
    massCheck('o2n2', 'Oxygen', l.o2Kg, t.o2Kg),
    massCheck('n2h4', 'Hydrazine (crew-module RCS)', l.n2h4Kg, t.n2h4Kg),
  ];
}

// ------------------------------------------------------------------ helium fill physics
/**
 * Filling a composite bottle compresses the gas already in it: the faster the flow, the hotter it gets
 * (the liner limit is 65 °C). When it cools back to ambient the pressure drops in proportion to the
 * absolute temperature, so a fast, hot fill settles short and needs a top-off.
 */
export interface HeFill {
  /** Pressure now (MPa) and gas temperature (°C). */
  p: number;
  T: number;
  peak: number;
}

export const HE_AMBIENT_C = 20;

/** Advance a helium fill by dt seconds (game time) at fill rate (MPa per minute). */
export function stepHe(s: HeFill, rateMpaMin: number, dtS: number): HeFill {
  const dp = (rateMpaMin / 60) * dtS;
  const p = Math.max(0, s.p + dp);
  // heating from compression grows with fill rate; the bottle sheds heat to the room
  const heat = Math.max(0, dp) * (2.2 + 0.035 * s.p);
  const cool = (s.T - HE_AMBIENT_C) * (1 - Math.exp(-dtS / 900));
  const T = s.T + heat - cool;
  return { p, T, peak: Math.max(s.peak, T) };
}

/** Pressure the bottle settles at once the gas is back at ambient temperature. */
export const settledPressure = (s: HeFill) => (s.p * (HE_AMBIENT_C + 273.15)) / (s.T + 273.15);
