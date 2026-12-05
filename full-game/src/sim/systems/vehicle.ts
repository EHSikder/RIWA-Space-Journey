/**
 * All the ship's systems stepped together. The flight scene supplies where the ship is (geocentric
 * position, the Sun, the Moon, the DSN range), what the crew is doing and what the ship is doing (arrays
 * locked for a burn, the antenna able to point, the crew in the shelter); the active failures' effects
 * bend the physics; the telemetry and the caution-and-warning list come out. Steps are cut to ≤ 60 s so
 * time warp stays stable.
 */
import { AU } from '../core/constants';
import { computeBudgets } from '../design/budgets';
import { SHELTERS } from '../design/catalog';
import type { Design } from '../design/design';
import type { Vec3 } from '../core/vec3';
import { sunlight } from '../fdo/geometry';
import { linkNow, linkSpec, type LinkSpec, type LinkState } from './comms';
import { cwUpdate, type Annunciation, type Telemetry } from './cw';
import { cabinAir, canistersFor, eclssSpec, eclssStart, eclssStep, type Activity, type CabinAir, type EclssSpec, type EclssState } from './eclss';
import { NO_EFFECTS, type Effects } from './failures';
import { powerSpec, powerStep, type PowerSpec, type PowerState } from './power';
import { doseRate, type SolarEvent } from './radiation';
import { METABOLIC_W, planetFlux, THERMAL_START, thermalSpec, thermalStep, type ThermalSpec, type ThermalState } from './thermal';

type V = Vec3;

export interface SystemsSpec {
  power: PowerSpec;
  thermal: ThermalSpec;
  eclss: EclssSpec;
  link: LinkSpec;
  shelterFactor: number;
  strings: number;
  /** Tank quantities at launch, for the gauges' fractions. */
  loaded: { o2Kg: number; n2Kg: number; waterKg: number };
}

export function systemsSpec(d: Design, loaded: { o2Kg: number; n2Kg: number; waterKg: number }): SystemsSpec {
  return {
    power: powerSpec(d),
    thermal: thermalSpec(d),
    eclss: eclssSpec(d),
    link: linkSpec(d),
    shelterFactor: SHELTERS[d.shelter].speFactor,
    strings: d.redundancy,
    loaded,
  };
}

export interface SystemsState {
  t: number;
  power: PowerState;
  thermal: ThermalState;
  eclss: EclssState;
  heaterDuty: number;
  /** Crew dose so far (mSv). */
  doseMSv: number;
  lastKpa: number;
  dpdtKpaH: number;
  alarms: Annunciation[];
}

export function systemsStart(spec: SystemsSpec, d: Design, t: number): SystemsState {
  const eclss = eclssStart(spec.eclss, spec.loaded, d.co2Removal === 'lioh' ? canistersFor(computeBudgets(d).timeline.suppliedDays) : 0);
  return {
    t,
    power: { socWh: spec.power.batteryWh, shed: [] },
    thermal: { ...THERMAL_START },
    eclss,
    heaterDuty: 0,
    doseMSv: 0,
    lastKpa: cabinAir(spec.eclss, eclss, THERMAL_START.cabinK).totalKpa,
    dpdtKpaH: 0,
    alarms: [],
  };
}

export interface SystemsEnv {
  /** Geocentric positions (m). */
  p: V;
  sun: V;
  moon: V;
  /** Range to the DSN station in view, null if none. */
  stationRange: number | null;
  activities: Activity[];
  arraysLocked: boolean;
  hgaCanPoint: boolean;
  sheltered: boolean;
  events: SolarEvent[];
}

export interface SystemsOut {
  state: SystemsState;
  telemetry: Telemetry;
  air: CabinAir;
  link: LinkState;
  genW: number;
  loadW: number;
  /** Annunciations that came on during the step. */
  fired: Annunciation[];
}

const sub = (a: V, b: V) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const len = (a: V) => Math.hypot(a.x, a.y, a.z);
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Advance every system by dt seconds (environment held over the step). */
export function systemsStep(spec: SystemsSpec, st0: SystemsState, env: SystemsEnv, eff: Effects = NO_EFFECTS, dt: number): SystemsOut {
  let st = st0;
  const lit = sunlight(env.p, env.sun, env.moon);
  const toSun = sub(env.sun, env.p);
  const au = len(toSun) / AU;
  const rM = sub(env.p, env.moon), sM = sub(env.sun, env.moon);
  const moonSubsolarCos = dot(rM, sM) / (len(rM) * len(sM));
  const earthSunlit = Math.max(0, dot(env.p, env.sun) / (len(env.p) * len(env.sun)));
  const planetWm2 = planetFlux(len(env.p), len(rM), moonSubsolarCos, earthSunlit, lit);
  const link = linkNow(spec.link, env.stationRange, env.hgaCanPoint && eff.hgaOk, !st.power.shed.includes('comms'), eff.txLossDb);
  const metabolic = env.activities.reduce((s, a) => s + METABOLIC_W[a === 'sleep' ? 'sleep' : a === 'exercise' ? 'exercise' : a === 'work' ? 'work' : 'rest'], 0);
  let air = cabinAir(spec.eclss, st.eclss, st.thermal.cabinK);
  let genW = 0, loadW = 0;
  const kpa0 = st.lastKpa;
  let remaining = dt;
  while (remaining > 0) {
    const h = Math.min(60, remaining);
    remaining -= h;
    const p = powerStep(spec.power, st.power, {
      sunlight: lit, au, arraysLocked: env.arraysLocked,
      duty: { heaters: st.heaterDuty, comms: link.blackout ? 0.5 : 1 },
      arrayFactor: eff.arrayFactor, batteryFactor: eff.batteryFactor,
    }, h);
    const d = p.draws;
    const th = thermalStep(spec.thermal, st.thermal, { sunlight: lit, au, planetWm2 }, {
      cabinW: metabolic + d.crew + 0.25 * d.avionics,
      coldPlateW: 0.75 * d.avionics + d.gnc + d.eclss + d.pumps + d.comms,
      heatersAvailable: !p.state.shed.includes('heaters'),
      pumpFactor: eff.pumpFactor, radiatorFactor: eff.radiatorFactor,
    }, h);
    const ec = eclssStep(spec.eclss, st.eclss, {
      cabinK: th.state.cabinK, activities: env.activities, scrubberOn: !p.state.shed.includes('eclss'),
      extraLeakKgDay: eff.extraLeakKgDay, o2TankLeakKgDay: eff.o2TankLeakKgDay, scrubberFactor: eff.scrubberFactor,
    }, h);
    const rate = doseRate({ p: env.p, dMoon: len(rM), t: st.t, events: env.events, sheltered: env.sheltered, shelterFactor: spec.shelterFactor });
    st = { ...st, t: st.t + h, power: p.state, thermal: th.state, eclss: ec.state, heaterDuty: th.heaterDuty, doseMSv: st.doseMSv + (rate * h) / 3600 };
    air = ec.air;
    genW = p.genW;
    loadW = p.loadW;
  }
  const dpdt = dt > 0 ? ((air.totalKpa - kpa0) / dt) * 3600 : st.dpdtKpaH;
  // smooth the pressure trend over about an hour, as the gauge would
  const k = Math.min(1, dt / 3600);
  st = { ...st, lastKpa: air.totalKpa, dpdtKpaH: st0.dpdtKpaH + (dpdt - st0.dpdtKpaH) * k };
  const capWh = spec.power.batteryWh * eff.batteryFactor;
  const telemetry: Telemetry = {
    t: st.t,
    soc: capWh > 0 ? st.power.socWh / capWh : 0,
    busV: 26 + 6 * (capWh > 0 ? st.power.socWh / capWh : 0),
    cabinK: st.thermal.cabinK,
    loopK: st.thermal.loopK,
    tankK: st.thermal.tankK,
    co2Kpa: air.co2Kpa,
    o2Kpa: air.o2Kpa,
    totalKpa: air.totalKpa,
    dpdtKpaH: st.dpdtKpaH,
    o2TankFrac: spec.loaded.o2Kg > 0 ? st.eclss.o2TankKg / spec.loaded.o2Kg : 0,
    n2TankFrac: spec.loaded.n2Kg > 0 ? st.eclss.n2TankKg / spec.loaded.n2Kg : 0,
    waterFrac: spec.loaded.waterKg > 0 ? st.eclss.waterKg / spec.loaded.waterKg : 0,
    doseRateMSvH: doseRate({ p: env.p, dMoon: len(rM), t: st.t, events: env.events, sheltered: env.sheltered, shelterFactor: spec.shelterFactor }),
    stringsUp: Math.max(0, spec.strings - eff.stringsDown),
    strings: spec.strings,
    blackout: link.blackout,
    shed: st.power.shed,
  };
  const cw = cwUpdate(st.alarms, telemetry);
  st = { ...st, alarms: cw.list };
  return { state: st, telemetry, air, link, genW, loadW, fired: cw.fired };
}
