/**
 * The flight from the parking orbit to the Moon, as one running simulation: the ship's true state in the
 * full ephemeris (Earth J2, Moon, Sun), its mass and propellant, every system (power, thermal, life
 * support, radiation, link), the crew's flight plan, the seeded failures and solar events, and what the
 * flight computer believes (navigation). The scene calls `advance` each frame with warped time; burns
 * and mission events are executed by the mission flow (4D) through `burn` and `logEvent`.
 */
import { Dopri5 } from '../sim/core/integrators';
import { createRng, type Rng } from '../sim/core/rng';
import { vec3, type Vec3 } from '../sim/core/vec3';
import { computeBudgets } from '../sim/design/budgets';
import { ENGINES } from '../sim/design/catalog';
import type { Design } from '../sim/design/design';
import { Ephemeris } from '../sim/ephem/ephemeris';
import { executeBurn, type BurnResult, type Dispersion, type Engine } from '../sim/fdo/burns';
import { dsnBest, type StationView } from '../sim/fdo/geometry';
import { navBurn, navDsn, navInit, navSigma, type Nav } from '../sim/fdo/nav';
import { impulseVector, type Impulse } from '../sim/fdo/targeting';
import { coastDerivative, type GravityModel } from '../sim/orbit/gravity';
import { activityAt, buildTimeline, type MissionEvent, type TimelineItem } from '../sim/systems/crew';
import type { Annunciation } from '../sim/systems/cw';
import { effectsAt, failureSchedule, type EscapedDefect, type Failure } from '../sim/systems/failures';
import { solarEvents, type SolarEvent } from '../sim/systems/radiation';
import { systemsSpec, systemsStart, systemsStep, type SystemsOut, type SystemsSpec, type SystemsState } from '../sim/systems/vehicle';
import { stationInertial } from '../sim/fdo/geometry';

export type AttitudeMode = 'sun' | 'prograde' | 'retrograde' | 'earth' | 'moon' | 'burn';

export interface LogLine {
  t: number;
  who: 'CAPCOM' | 'CREW' | 'FD' | 'SYS';
  text: string;
  level: 'info' | 'caution' | 'warning';
}

export interface BurnPad {
  title: string;
  /** Impulse time (burn mid-point) and ignition. */
  impulse: Impulse;
  tig: number;
  durationS: number;
  propellantKg: number;
  /** Targeted result, for the crew to check (e.g. "perilune 100 km, 90.0°"). */
  result: string;
}

export interface RelayStatus {
  status: 'stowed' | 'released' | 'transfer' | 'onStation' | 'failed';
  massKg: number;
  propellantKg: number;
  note: string;
}

export interface FlightInit {
  design: Design;
  /** Sim time (TT s from J2000) and geocentric inertial state at the start (parking orbit). */
  t: number;
  s: Float64Array;
  /** Mass of the whole stack and the service module's propellant. */
  massKg: number;
  propellantKg: number;
  loaded: { o2Kg: number; n2Kg: number; waterKg: number };
  seed: number;
  defects: EscapedDefect[];
  /** Planned mission events (burns, release) for the crew's flight plan. */
  events: MissionEvent[];
  /** Expected times of the service module's main-engine starts (for the engine-start failures). */
  engineStarts?: number[];
  /** The launch vehicle's upper stage, still attached in the parking orbit (its mass is in massKg). */
  upper?: UpperStage | null;
  /** How long the plan runs (s). */
  durationS: number;
}

export interface UpperStage {
  name: string;
  engine: Engine;
  dryKg: number;
  propKg: number;
}

const COAST_OPTS = { rtol: 1e-10, atol: Float64Array.of(1e-2, 1e-2, 1e-2, 1e-5, 1e-5, 1e-5), hMax: 600, hInit: 10 };
/** Systems are stepped at most this often (s of sim time) — cheap enough for any warp. */
const SYS_STEP = 60;

export class FlightSim {
  readonly design: Design;
  readonly ephem: Ephemeris;
  readonly model: GravityModel;
  readonly sysSpec: SystemsSpec;
  readonly engine: Engine;
  readonly t0: number;
  t: number;
  s: Float64Array;
  massKg: number;
  propellantKg: number;
  attitude: AttitudeMode = 'sun';
  /** Burn direction (inertial unit vector) while in burn attitude. */
  burnDir: Vec3 | null = null;
  sheltered = false;
  /** Houston's burn data sheet for the next burn (set by the mission flow). */
  pad: BurnPad | null = null;
  /** RELAY-1 as the cockpit sees it. */
  relay: RelayStatus = { status: 'stowed', massKg: 0, propellantKg: 0, note: 'On the deployer, powered from the ship' };
  sys: SystemsState;
  last: SystemsOut | null = null;
  station: StationView | null = null;
  timeline: TimelineItem[];
  events: MissionEvent[];
  failures: Failure[];
  fixed = new Set<string>();
  solar: SolarEvent[];
  nav: Nav;
  log: LogLine[] = [];
  /** Upper stage while attached (TLI is its burn). */
  upper: UpperStage | null;
  readonly durationS: number;
  readonly rng: Rng;
  private integ: Dopri5;
  private sysClock = 0;
  private navClock = 0;

  constructor(init: FlightInit) {
    this.design = init.design;
    this.t0 = init.t;
    this.t = init.t;
    this.s = Float64Array.from(init.s);
    this.massKg = init.massKg;
    this.propellantKg = init.propellantKg;
    this.ephem = new Ephemeris(init.t);
    this.model = { j2: true, moon: this.ephem, sun: (tt: number) => this.ephem.sun(tt), moonHarmonics: false };
    this.sysSpec = systemsSpec(init.design, init.loaded);
    this.sys = systemsStart(this.sysSpec, init.design, init.t);
    const e = ENGINES[init.design.mainEngine];
    this.engine = { thrust: e.thrustN, isp: e.isp, name: e.name };
    this.rng = createRng(init.seed);
    this.upper = init.upper ?? null;
    this.durationS = init.durationS;
    this.events = [...init.events];
    this.timeline = buildTimeline(this.events, init.design.crewSize, init.t, init.t + init.durationS, { lioh: init.design.co2Removal === 'lioh', awakeSinceH: 8 });
    this.failures = failureSchedule(init.design, init.defects, init.t, init.t + init.durationS, init.engineStarts ?? this.events.filter((x) => x.kind === 'burn').map((x) => x.t), this.rng);
    this.solar = solarEvents(init.t, init.t + init.durationS, this.rng);
    this.nav = navInit(200, 0.2, this.rng);
    this.integ = new Dopri5(6, coastDerivative(this.model), COAST_OPTS);
  }

  /** Geocentric position (m). */
  get position(): Vec3 {
    return vec3(this.s[0], this.s[1], this.s[2]);
  }

  /** Mission elapsed time since the start of this chapter (s). */
  get met(): number {
    return this.t - this.t0;
  }

  /** Coast and run the systems for dt seconds of sim time. */
  advance(dt: number): void {
    if (dt <= 0) return;
    const t1 = this.t + dt;
    this.integ.integrate(this.t, this.s, t1);
    this.t = t1;
    this.sysClock += dt;
    this.navClock += dt;
    if (this.sysClock >= SYS_STEP || dt >= SYS_STEP) {
      this.stepSystems(this.sysClock);
      this.sysClock = 0;
    }
  }

  private stepSystems(dt: number): void {
    const p = this.position, moon = this.ephem.position(this.t), sun = this.ephem.sun(this.t);
    this.station = dsnBest(p, this.t, moon);
    const crew = this.design.crewSize;
    const activities = Array.from({ length: crew }, (_, i) => activityAt(this.timeline, i, this.t));
    const eff = effectsAt(this.failures, this.t, this.fixed);
    const out = systemsStep(this.sysSpec, this.sys, {
      p, sun, moon, stationRange: this.station?.range ?? null, activities,
      arraysLocked: this.attitude === 'burn', hgaCanPoint: this.attitude !== 'burn', sheltered: this.sheltered, events: this.solar,
    }, eff, dt);
    this.sys = out.state;
    this.last = out;
    this.propellantKg = Math.max(0, this.propellantKg - (eff.rcsLeakKgDay * dt) / 86_400);
    for (const a of out.fired) this.annunciate(a);
    // two-way tracking every ten minutes while a station has the ship
    if (this.station && this.navClock >= 600) {
      this.navClock = 0;
      this.nav = navDsn(this.nav, this.s, stationInertial(this.station.station, this.t).r, this.rng);
    }
  }

  private annunciate(a: Annunciation): void {
    this.logEvent('SYS', `${a.level === 'warning' ? 'WARNING' : 'CAUTION'}: ${a.text}`, a.level);
  }

  logEvent(who: LogLine['who'], text: string, level: LogLine['level'] = 'info'): void {
    this.log.push({ t: this.t, who, text, level });
    if (this.log.length > 300) this.log.splice(0, this.log.length - 300);
  }

  /**
   * Execute a burn as a finite burn centred on the impulse time, on the main engine by default, the
   * upper stage's engine and propellant for TLI (`tank: 'upper'`), or another engine (the auxiliary
   * thrusters) on the service module's propellant. The ship must be coasted to ignition first; the state
   * jumps to cutoff and the accelerometers' errors go into the navigation.
   */
  burn(b: Impulse, disp: Dispersion, opts: { engine?: Engine; tank?: 'sm' | 'upper' } = {}): BurnResult {
    const tank = opts.tank ?? 'sm';
    const engine = opts.engine ?? (tank === 'upper' && this.upper ? this.upper.engine : this.engine);
    const available = tank === 'upper' && this.upper ? this.upper.propKg : this.propellantKg;
    const dv = Math.hypot(b.prograde, b.normal, b.radial);
    const before = this.s;
    const r = executeBurn(this.s, this.massKg, b, engine, this.model, available, disp, this.rng);
    this.s = r.s;
    this.t = r.t;
    this.massKg = r.mass;
    if (tank === 'upper' && this.upper) this.upper.propKg -= r.propellant;
    else this.propellantKg -= r.propellant;
    if (dv > 0) this.nav = navBurn(this.nav, impulseVector({ ...b, prograde: (b.prograde * r.dv) / dv, normal: (b.normal * r.dv) / dv, radial: (b.radial * r.dv) / dv }, before, this.model), this.rng);
    this.resetIntegrator();
    return r;
  }

  /** Coast to exactly t (forward), for a burn's ignition. */
  coastTo(t: number): void {
    if (t > this.t) this.advance(t - this.t);
  }

  resetIntegrator(): void {
    this.integ = new Dopri5(6, coastDerivative(this.model), COAST_OPTS);
  }

  /** New mission events: the crew's flight plan is rebuilt around them. */
  setEvents(events: MissionEvent[]): void {
    this.events = [...events].sort((a, b) => a.t - b.t);
    this.timeline = buildTimeline(this.events, this.design.crewSize, this.t0, this.t0 + this.durationS, { lioh: this.design.co2Removal === 'lioh', awakeSinceH: 8 });
  }

  /** Release a mass (RELAY-1, the upper stage). */
  shed(kg: number): void {
    this.massKg -= kg;
  }

  navSigma() {
    return navSigma(this.nav);
  }

  /** Planned ΔV still in the tanks (rocket equation on the main engine). */
  dvRemaining(): number {
    const dry = this.massKg - this.propellantKg;
    return dry > 0 ? this.engine.isp * 9.80665 * Math.log(this.massKg / dry) : 0;
  }

  /** The design budget's outbound days (for sizing the plan). */
  static outboundDays(d: Design): number {
    return computeBudgets(d).timeline.outboundDays;
  }
}
