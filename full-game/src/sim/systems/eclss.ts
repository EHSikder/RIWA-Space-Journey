/**
 * Life support in flight: the cabin atmosphere as gas masses in the free volume (ideal gas at the cabin
 * temperature), the crew breathing it by activity, the pressure-control assembly topping up oxygen and
 * nitrogen from the tanks loaded at the pad, cabin leakage, and CO₂ removal by the design's choice:
 *  - **amine swing-bed** (Orion CAMRAS): continuous, power-hungry, vents a little water each cycle;
 *  - **LiOH canisters** (Apollo): two beds in parallel that load up and must be changed by the crew —
 *    a late change and the CO₂ climbs, as Apollo 13 found.
 * Rates are the design budget's planning values (O₂ 0.84, CO₂ 1.0, water 3.0 kg per crew-day).
 */
import { CAPSULES, CO2_REMOVAL, CONSUMABLES } from '../design/catalog';
import type { Design } from '../design/design';

const R_O2 = 259.8, R_N2 = 296.8, R_CO2 = 188.9; // J/(kg·K)

export const ECLSS_LIMITS = {
  /** CO₂ partial pressure (kPa): caution 4 mmHg, warning 7.6 mmHg. */
  co2CautionKpa: 0.53,
  co2WarnKpa: 1.0,
  o2LowKpa: 19.5,
  o2WarnKpa: 16,
  o2HighKpa: 25,
  pLowKpa: 95,
  pWarnKpa: 85,
  /** Pressure control: O₂ is added below this partial pressure, N₂ below this total. */
  o2SetKpa: 20.7,
  pSetKpa: 99,
};

/** Metabolic rate by activity, relative to the daily planning average. */
export const ACTIVITY_RATE = { sleep: 0.7, rest: 0.9, work: 1.1, exercise: 2.5 } as const;
export type Activity = keyof typeof ACTIVITY_RATE;

export interface EclssSpec {
  /** Free pressurized volume (m³). */
  volumeM3: number;
  co2: Design['co2Removal'];
  crew: number;
  /** Amine: removal coefficient (kg/day per kPa) and bed capacity (kg/day). */
  amineK: number;
  amineCapKgDay: number;
  /** LiOH: CO₂ each canister holds when spent (kg). */
  canisterKg: number;
  waterLossKgCrewDay: number;
}

export function eclssSpec(d: Design): EclssSpec {
  const nominal = d.crewSize * CONSUMABLES.co2Kg;
  return {
    volumeM3: CAPSULES[d.capsule].habitableM3 * 2.2,
    co2: d.co2Removal,
    crew: d.crewSize,
    // a working bed holds ~0.3 kPa (2.3 mmHg) at the nominal production
    amineK: nominal / 0.3,
    amineCapKgDay: nominal * 2,
    // two beds sharing the load, a change every 12 hours, so each canister serves a day taking half the
    // CO₂: at the design budget's 75% utilisation it holds 0.5 / 0.75 of a day's production
    canisterKg: (nominal * 0.5) / 0.75,
    waterLossKgCrewDay: CO2_REMOVAL[d.co2Removal].waterLossKgPerCrewDay,
  };
}

export interface EclssState {
  o2Kg: number;
  n2Kg: number;
  co2Kg: number;
  /** Tanks. */
  o2TankKg: number;
  n2TankKg: number;
  waterKg: number;
  /** LiOH: CO₂ absorbed by each of the two canisters in the beds (kg), and spares aboard. */
  canisters: [number, number];
  spareCanisters: number;
}

/** Cabin at 101.3 kPa with O₂ at the regulator setpoint, at 295 K, with the tanks as loaded. */
export function eclssStart(spec: EclssSpec, loaded: { o2Kg: number; n2Kg: number; waterKg: number }, spareCanisters: number): EclssState {
  const T = 295, V = spec.volumeM3;
  return {
    o2Kg: (ECLSS_LIMITS.o2SetKpa * 1e3 * V) / (R_O2 * T),
    n2Kg: ((101.2 - ECLSS_LIMITS.o2SetKpa) * 1e3 * V) / (R_N2 * T),
    co2Kg: (0.1e3 * V) / (R_CO2 * T),
    o2TankKg: loaded.o2Kg,
    n2TankKg: loaded.n2Kg,
    waterKg: loaded.waterKg,
    canisters: [0, 0],
    spareCanisters,
  };
}

export interface CabinAir {
  o2Kpa: number;
  n2Kpa: number;
  co2Kpa: number;
  totalKpa: number;
}

export function cabinAir(spec: EclssSpec, s: EclssState, cabinK: number): CabinAir {
  const k = cabinK / spec.volumeM3 / 1000;
  const o2Kpa = s.o2Kg * R_O2 * k, n2Kpa = s.n2Kg * R_N2 * k, co2Kpa = s.co2Kg * R_CO2 * k;
  return { o2Kpa, n2Kpa, co2Kpa, totalKpa: o2Kpa + n2Kpa + co2Kpa };
}

export interface EclssInput {
  cabinK: number;
  /** Each crew member's activity now. */
  activities: Activity[];
  /** Scrubber powered (not shed, not failed). */
  scrubberOn: boolean;
  /** Failure effects: extra cabin leak (kg/day), O₂ tank leak (kg/day), scrubber efficiency factor. */
  extraLeakKgDay?: number;
  o2TankLeakKgDay?: number;
  scrubberFactor?: number;
}

export interface EclssOut {
  state: EclssState;
  air: CabinAir;
  /** CO₂ removed this step (kg/day rate). */
  removalKgDay: number;
}

/** One life-support step of dt seconds. */
export function eclssStep(spec: EclssSpec, s: EclssState, inp: EclssInput, dt: number): EclssOut {
  const L = ECLSS_LIMITS;
  const day = dt / 86_400;
  const st: EclssState = { ...s, canisters: [...s.canisters] as [number, number] };
  const rate = inp.activities.reduce((sum, a) => sum + ACTIVITY_RATE[a], 0);
  st.o2Kg -= CONSUMABLES.oxygenKg * rate * day;
  st.co2Kg += CONSUMABLES.co2Kg * rate * day;
  st.waterKg -= (CONSUMABLES.waterKg * spec.crew + (spec.co2 === 'amine' && inp.scrubberOn ? spec.waterLossKgCrewDay * spec.crew : 0)) * day;
  // leakage in proportion to cabin pressure, shared by the gases
  let air = cabinAir(spec, st, inp.cabinK);
  const leak = (CONSUMABLES.cabinLeakKgPerDay * (air.totalKpa / 101.3) + (inp.extraLeakKgDay ?? 0)) * day;
  const total = st.o2Kg + st.n2Kg + st.co2Kg;
  if (total > 0) {
    st.o2Kg -= (leak * st.o2Kg) / total;
    st.n2Kg -= (leak * st.n2Kg) / total;
    st.co2Kg -= (leak * st.co2Kg) / total;
  }
  // CO₂ removal
  let removal = 0;
  const f = inp.scrubberOn ? inp.scrubberFactor ?? 1 : 0;
  if (spec.co2 === 'amine') {
    removal = Math.min(spec.amineCapKgDay, spec.amineK * air.co2Kpa) * f;
  } else {
    // each canister's uptake falls off as it loads; a spent one takes nothing
    for (let i = 0; i < 2; i++) {
      const load = st.canisters[i] / spec.canisterKg;
      const r = (spec.amineK / 2) * air.co2Kpa * Math.max(0, 1 - load * load) * f;
      removal += r;
      st.canisters[i] = Math.min(spec.canisterKg, st.canisters[i] + r * day);
    }
  }
  st.co2Kg = Math.max(0, st.co2Kg - removal * day);
  // pressure control from the tanks (flow-limited); a tank leak bleeds the O₂ supply
  air = cabinAir(spec, st, inp.cabinK);
  const kO2 = inp.cabinK / spec.volumeM3 / 1000 * R_O2;
  const kN2 = inp.cabinK / spec.volumeM3 / 1000 * R_N2;
  if (air.o2Kpa < L.o2SetKpa && st.o2TankKg > 0) {
    const add = Math.min(st.o2TankKg, (L.o2SetKpa - air.o2Kpa) / kO2, 0.5 * (dt / 3600));
    st.o2Kg += add;
    st.o2TankKg -= add;
  }
  air = cabinAir(spec, st, inp.cabinK);
  if (air.totalKpa < L.pSetKpa && st.n2TankKg > 0) {
    const add = Math.min(st.n2TankKg, (L.pSetKpa - air.totalKpa) / kN2, 0.5 * (dt / 3600));
    st.n2Kg += add;
    st.n2TankKg -= add;
  }
  st.o2TankKg = Math.max(0, st.o2TankKg - (inp.o2TankLeakKgDay ?? 0) * day);
  st.waterKg = Math.max(0, st.waterKg);
  return { state: st, air: cabinAir(spec, st, inp.cabinK), removalKgDay: removal };
}

/** The crew swaps the more loaded LiOH canister for a fresh one (if any are left). */
export function changeCanister(s: EclssState): EclssState {
  if (s.spareCanisters <= 0) return s;
  const i = s.canisters[0] >= s.canisters[1] ? 0 : 1;
  const canisters = [...s.canisters] as [number, number];
  canisters[i] = 0;
  return { ...s, canisters, spareCanisters: s.spareCanisters - 1 };
}

/** Spare LiOH canisters for a mission: one change every 12 hours over the supplied days, plus two. */
export const canistersFor = (suppliedDays: number) => Math.ceil(suppliedDays * 2) + 2;
