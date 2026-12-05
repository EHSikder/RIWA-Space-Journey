/**
 * Thermal control in flight, as three lumped nodes:
 *  - the **cabin** (air, interior and crew-area equipment), warmed by the crew and their equipment, cooled
 *    through the cabin heat exchanger whose flow a valve sets to hold 22 °C;
 *  - the **coolant loop** with its radiators, taking the cabin's heat and the cold-plate equipment's,
 *    rejecting it to space; a radiator bypass holds the loop at 5 °C when it is cold, and in a hot
 *    environment (low over the sunlit Moon) the loop rises and the cabin follows;
 *  - the **propellant bay**, under insulation, kept above freezing by the heaters the player sized.
 * Coefficients are the design budget's (emissivity, absorptivity, radiator area, heater power).
 */
import { R_EARTH, R_MOON, SOLAR_FLUX_1AU, STEFAN_BOLTZMANN } from '../core/constants';
import { CONSUMABLES, COATINGS, RADIATOR_KG_PER_M2 } from '../design/catalog';
import type { Design } from '../design/design';

export const THERMAL_LIMITS = {
  cabinSetK: 295,
  loopSetK: 278,
  tankHeaterOnK: 288,
  /** Caution / warning bands. */
  cabinLowK: 291,
  cabinHighK: 300,
  cabinWarnK: 305,
  loopHighK: 290,
  tankLowK: 278,
  tankWarnK: 275,
};

export interface ThermalSpec {
  radiatorM2: number;
  emissivity: number;
  absorptivity: number;
  heaterW: number;
  cabinC: number;
  loopC: number;
  tankC: number;
}

export function thermalSpec(d: Design): ThermalSpec {
  const c = COATINGS[d.coating];
  return {
    radiatorM2: d.radiatorAreaM2,
    emissivity: c.emissivity,
    absorptivity: c.absorptivity,
    heaterW: d.heaterW,
    cabinC: 6e5,
    loopC: 3e5 + d.radiatorAreaM2 * RADIATOR_KG_PER_M2 * 900,
    tankC: d.propellantKg * 1500 + 5e5,
  };
}

export interface ThermalState {
  cabinK: number;
  loopK: number;
  tankK: number;
}

export const THERMAL_START: ThermalState = { cabinK: 295, loopK: 278, tankK: 293 };

export interface ThermalEnv {
  sunlight: number;
  au: number;
  /** Infrared plus albedo from the Earth and the Moon falling on the radiators (W/m²). */
  planetWm2: number;
}

export interface ThermalLoads {
  /** Heat released inside the cabin: crew metabolism and crew-area equipment (W). */
  cabinW: number;
  /** Heat on the cold plates (avionics, life-support and comms electronics, pumps) (W). */
  coldPlateW: number;
  /** Heaters may draw (not shed by the power bus). */
  heatersAvailable: boolean;
  /** Failure effects: pump flow factor (0 = loop stopped), radiator effectiveness factor. */
  pumpFactor?: number;
  radiatorFactor?: number;
}

export interface ThermalOut {
  state: ThermalState;
  /** Fraction of the heater power drawn this step. */
  heaterDuty: number;
  /** Fraction of the radiators in use (1 = bypass closed). */
  radiatorUse: number;
  rejectedW: number;
}

/** Radiators see a planet over about a quarter of their view at the surface (mostly edge-on). */
const RADIATOR_VIEW = 0.25;
/** Radiators catch sunlight at a shallow angle (fraction of the projected flux). */
const RADIATOR_SUN = 0.05;

/**
 * Heat from the Earth and the Moon on the radiators (W/m², before emissivity/absorptivity): planetary
 * infrared and reflected sunlight, falling off as (R/r)². The lunar surface under the spacecraft runs
 * from ~390 K at the subsolar point to ~100 K at night.
 */
export function planetFlux(rEarth: number, rMoon: number, moonSubsolarCos: number, earthSunlit: number, sunlight: number): number {
  const fE = RADIATOR_VIEW * Math.min(1, (R_EARTH / rEarth) ** 2);
  const fM = RADIATOR_VIEW * Math.min(1, (R_MOON / rMoon) ** 2);
  const tMoon = Math.max(100, 390 * Math.max(0, moonSubsolarCos) ** 0.25);
  const earthIr = 237, earthAlbedo = 0.3, moonAlbedo = 0.12;
  return (
    fE * (earthIr + earthAlbedo * SOLAR_FLUX_1AU * earthSunlit * sunlight) +
    fM * (STEFAN_BOLTZMANN * tMoon ** 4 + moonAlbedo * SOLAR_FLUX_1AU * Math.max(0, moonSubsolarCos) * sunlight)
  );
}

/** One thermal step of dt seconds (keep dt ≤ 60 s; the caller substeps). */
export function thermalStep(spec: ThermalSpec, st: ThermalState, env: ThermalEnv, loads: ThermalLoads, dt: number): ThermalOut {
  const L = THERMAL_LIMITS;
  const pump = loads.pumpFactor ?? 1;
  // cabin heat exchanger: the valve opens until the cabin sits at its setpoint, within the flow the pumps give
  const gMax = 300 * pump + 15, gMin = 30 * pump + 15;
  const gap = L.cabinSetK - st.loopK;
  // steady-state flow for the setpoint, trimmed in proportion to how far the cabin is off it
  const need = gap > 0.5 ? (loads.cabinW / gap) * (1 + 0.5 * (st.cabinK - L.cabinSetK)) : gMax;
  const g = Math.max(gMin, Math.min(gMax, need));
  const qHx = g * (st.cabinK - st.loopK);
  // radiators: emission at the loop temperature against what they absorb; the bypass holds the setpoint
  const A = spec.radiatorM2 * (loads.radiatorFactor ?? 1);
  const absorbed = spec.absorptivity * SOLAR_FLUX_1AU * RADIATOR_SUN * env.sunlight / (env.au * env.au) + spec.emissivity * env.planetWm2;
  const emitPerM2 = spec.emissivity * STEFAN_BOLTZMANN * st.loopK ** 4;
  const fullW = A * (emitPerM2 - absorbed);
  const heatIn = qHx + loads.coldPlateW;
  // bypass: in the cold, only as much radiator as keeps the loop at its setpoint (never below 5% open)
  let use = 1;
  if (st.loopK < L.loopSetK && fullW > 0) use = Math.max(0.05, Math.min(1, heatIn / fullW));
  const rejected = use * fullW;
  // propellant bay under insulation: a small leak to space, a little sunlight, the thermostatic heaters
  const tankLeak = 0.03 * STEFAN_BOLTZMANN * 40 * (st.tankK ** 4 - 3 ** 4) - 0.01 * SOLAR_FLUX_1AU * env.sunlight * 8;
  const heaterOn = loads.heatersAvailable && st.tankK < L.tankHeaterOnK;
  const heaterW = heaterOn ? spec.heaterW : 0;
  const cabinK = st.cabinK + ((loads.cabinW - qHx) * dt) / spec.cabinC;
  const loopK = st.loopK + ((heatIn - rejected) * dt) / spec.loopC;
  const tankK = st.tankK + ((heaterW - tankLeak) * dt) / spec.tankC;
  return { state: { cabinK, loopK, tankK }, heaterDuty: heaterOn ? 1 : 0, radiatorUse: use, rejectedW: rejected };
}

/** Crew metabolic heat by activity (W per person): asleep, at rest, working, exercising. */
export const METABOLIC_W = { sleep: 0.7 * CONSUMABLES.metabolicW, rest: CONSUMABLES.metabolicW, work: 1.2 * CONSUMABLES.metabolicW, exercise: 3 * CONSUMABLES.metabolicW };
