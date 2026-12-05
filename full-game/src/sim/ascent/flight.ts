/**
 * Six-degree-of-freedom ascent simulation.
 *
 * Rigid body (with propellant slosh) over a rotating oblate Earth: J2 gravity, US Standard Atmosphere
 * 1976, Mach-dependent aerodynamics with the centre of pressure ahead of the centre of mass (an unstable
 * airframe, as real launch vehicles are), seeded winds aloft, every engine with its own thrust (back-pressure
 * losses), throttle and gimbal actuator, solid motors on their thrust traces, staging, the launch abort
 * system, and a flight computer: rate-command attitude control with thrust-vector allocation, an open-loop
 * pitch program through the atmosphere, then closed-loop linear-tangent guidance to cutoff.
 *
 * Integration: RK4 at 50 Hz while powered (flight software at the same rate), 2 Hz while coasting.
 */
import { MU_EARTH, OMEGA_EARTH, R_EARTH } from '../core/constants';
import { gravityAcceleration } from '../orbit/gravity';
import type { LaunchVehicleId } from '../design/catalog';
import { atmosphere } from './atmosphere';
import { ABORT_NAMES, AbortSim, atoDeltaV, spacecraftDeltaV, type AbortMode, type AbortVehicle } from './abort';
import {
  altitudeOf, attitudeError, ecefToEci, ecefToGeodetic, eciToEcef, enuAxes, geodeticToEcef, orbitOf, qconj, qFromAxes, qmul,
  qnormalize, qrot, qrotInv, vadd, vcross, vdot, vlen, vnorm, vscale, vsub, type Orbit, type Q, type V3,
} from './frames';
import { initialGuess, solveSteering, steeringDirection, targetFor, type BurnSegment, type GuidanceTarget } from './guidance';
import { buildStack, massProps, type MassPart, type MassProps, type SpacecraftConfig, type Stack } from './stack';
import { exitArea, lookup, PADS, solidThrustVac, VEHICLES, type EngineType, type InsertionTarget, type LaunchVehicleDef, type StageDef } from './vehicles';
import { windAt, type WindProfile } from './winds';

const G0 = 9.806_65;
const DEG = Math.PI / 180;
const DT_POWERED = 0.02;
const GUIDANCE_PERIOD = 1;
/** Height of the vehicle's base above the pad surface (launch mount / mobile launcher deck). */
export const BASE_HEIGHT = 16;
/** Mobile launcher tower height above the vehicle base. */
export const TOWER_HEIGHT = 120;

export type Phase = 'holddown' | 'ascent' | 'coast' | 'prm' | 'orbit' | 'abort' | 'lost';

export interface AscentPlan {
  /** Launch azimuth, degrees clockwise from north. */
  azimuthDeg: number;
  /** Pitch program: start of the pitch-over (s after liftoff), its tilt from vertical (deg) and duration (s). */
  kickStart: number;
  kickDeg: number;
  kickDuration: number;
  /** Throttle bucket for the liquid core through max-Q (fraction of maximum thrust). */
  bucket: { start: number; end: number; level: number } | null;
  /** Acceleration limit for the crew (g). */
  gLimit: number;
  insertion: InsertionTarget;
  /** Perigee after the perigee-raise burn (km). */
  parkingPerigeeKm: number;
  /** 0–1: how much of the measured wind the first-stage steering follows (load relief). */
  loadRelief: number;
}

export function defaultPlan(id: LaunchVehicleId): AscentPlan {
  const v = VEHICLES[id];
  const sls = id === 'sls_b1' || id === 'sls_b1b';
  return {
    azimuthDeg: 90,
    kickStart: sls ? 8 : 6,
    kickDeg: sls ? 10 : id === 'falcon_heavy' ? 12 : 8,
    kickDuration: 10,
    bucket: null,
    gLimit: 3.5,
    insertion: { ...v.insertion },
    parkingPerigeeKm: 185,
    loadRelief: 0.8,
  };
}

/** Flight-path angle the first-stage pitch program aims for at booster separation (deg). */
export const STAGING_GAMMA: Record<LaunchVehicleId, number> = { sls_b1: 20, sls_b1b: 21, falcon_heavy: 22, vulcan_vc6: 22 };

/**
 * Day-of-launch trajectory design: choose the pitch-over angle so that, flying through the measured winds,
 * the vehicle reaches booster separation at the planned flight-path angle (what a flight dynamics team
 * does with the morning's balloon soundings). Bisection on the kick; each trial flies the 6-DOF model
 * to staging.
 */
export function designPitchProgram(cfg: AscentConfig, targetGammaDeg = STAGING_GAMMA[cfg.vehicleId]): { kickDeg: number; gammaDeg: number; altitudeKm: number; maxQ: number } {
  let lo = 2;
  let hi = 25;
  let best = { kickDeg: cfg.plan.kickDeg, gammaDeg: NaN, altitudeKm: NaN, maxQ: NaN };
  for (let i = 0; i < 9; i++) {
    const kick = (lo + hi) / 2;
    const sim = new AscentSim({ ...cfg, plan: { ...cfg.plan, kickDeg: kick }, failures: [], defects: [], autoAbort: false });
    while (sim.phase === 'holddown' || (sim.phase === 'ascent' && sim.stages[0].attached && sim.t < 260)) sim.advance(0.5);
    const up = vnorm(sim.r);
    const gamma = (Math.asin(vdot(sim.v, up) / vlen(sim.v)) * 180) / Math.PI;
    best = { kickDeg: kick, gammaDeg: gamma, altitudeKm: sim.altitude / 1000, maxQ: sim.telemetry().maxQ };
    if (sim.phase !== 'ascent' || gamma < targetGammaDeg) hi = kick;
    else lo = kick;
  }
  return best;
}

export type FailureKind = 'engineOut' | 'boosterBreach' | 'tvcHardover' | 'sepFail' | 'underperform' | 'imuDrift' | 'upperIgnition';

export const FAILURE_NAMES: Record<FailureKind, string> = {
  engineOut: 'Core engine shutdown',
  boosterBreach: 'Booster case breach',
  tvcHardover: 'Gimbal actuator hard-over',
  sepFail: 'Booster separation failure',
  underperform: 'Core stage underperformance',
  imuDrift: 'Inertial measurement unit drift',
  upperIgnition: 'Upper stage fails to ignite',
};

export interface FailureSpec {
  kind: FailureKind;
  /** Mission elapsed time (s). */
  t: number;
  /** Engine index within the stage (engineOut, tvcHardover). */
  engine?: number;
  /** Thrust shortfall fraction (underperform) or drift rate deg/s (imuDrift). */
  magnitude?: number;
}

export type DefectTrigger = 'liftoff' | 'maxQ' | 'boosterSep' | 'lasJettison' | 'meco' | 'orbit';

/** A build defect that escaped the test campaign and shows itself during the ascent. */
export interface DefectEvent {
  trigger: DefectTrigger;
  system: string;
  text: string;
  /** What it means for the rest of the mission. */
  consequence: string;
}

export interface FlightEvent {
  t: number;
  kind: string;
  text: string;
  severity: 'info' | 'caution' | 'warning';
  cause?: string;
}

export interface AscentConfig {
  vehicleId: LaunchVehicleId;
  spacecraft: SpacecraftConfig;
  plan: AscentPlan;
  winds: WindProfile;
  failures: FailureSpec[];
  defects: DefectEvent[];
  /** Emergency detection system armed: catastrophic cues abort automatically. */
  autoAbort: boolean;
  /** Flight-computer strings (IMU voting needs ≥ 2). */
  redundancy: number;
}

interface StageRun {
  def: StageDef;
  index: number;
  prop: number[];
  attached: boolean;
  lit: boolean;
  litAt: number;
  shutdown: boolean;
  shutdownAt: number;
  sepAt: number;
  perf: number;
  throttle: number;
  stuckUnit: number;
}

export interface EngineRun {
  stage: number;
  unit: number;
  at: V3;
  type: EngineType;
  failed: boolean;
  stuck: boolean;
  /** Actual and commanded deflections (rad) toward body y and z. */
  gy: number;
  gz: number;
  cy: number;
  cz: number;
  /** Current thrust (N) and fraction of maximum vacuum thrust. */
  thrust: number;
  level: number;
}

export interface Debris {
  stage: number;
  unit: number;
  r: V3;
  v: V3;
  q: Q;
  w: V3;
  t0: number;
  kind: 'stage' | 'fairing' | 'las';
}

interface Slosh {
  part: MassPart;
  d: [number, number];
  dv: [number, number];
}

export interface AscentTelemetry {
  t: number;
  phase: Phase;
  altitude: number;
  downrange: number;
  speed: number;
  /** Speed relative to the rotating Earth (what the broadcast shows early in flight). */
  groundSpeed: number;
  airspeed: number;
  mach: number;
  q: number;
  g: number;
  alphaDeg: number;
  qAlpha: number;
  qAlphaLimit: number;
  throttle: number;
  pitchDeg: number;
  headingDeg: number;
  latDeg: number;
  lonDeg: number;
  mass: number;
  stages: { name: string; propPct: number; state: string }[];
  orbit: Orbit;
  guidance: { mode: string; converged: boolean; tgo: number; short: boolean; shortfall: number };
  abortModes: Record<AbortMode, boolean>;
  atoDv: number;
  scDv: number;
  maxQ: number;
  maxQAt: number;
  maxG: number;
  /** Flight director: where guidance wants the nose, relative to the current attitude (deg). */
  fd: { pitch: number; yaw: number };
  lasAttached: boolean;
  manual: boolean;
}

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Rotation about the inertial z axis by angle a, as a quaternion. */
const qz = (a: number): Q => [Math.cos(a / 2), 0, 0, Math.sin(a / 2)];

export class AscentSim {
  readonly cfg: AscentConfig;
  readonly vehicle: LaunchVehicleDef;
  readonly stack: Stack;
  t = -8;
  phase: Phase = 'holddown';
  /** Centre-of-mass position and velocity (ECI₀), attitude body→ECI₀, body rates. */
  r: V3 = [0, 0, 0];
  v: V3 = [0, 0, 0];
  q: Q = [1, 0, 0, 0];
  w: V3 = [0, 0, 0];
  stages: StageRun[];
  engines: EngineRun[];
  payload = { fairing: true, las: true, sm: true, cm: true };
  mp: MassProps;
  events: FlightEvent[] = [];
  debris: Debris[] = [];
  abort: AbortSim | null = null;
  abortMode: AbortMode | null = null;
  /** Mission elapsed time of the abort. */
  abortAt = 0;
  lostAt: number | null = null;
  lostReason = '';
  /** Crew fate when the vehicle is lost without (or too late for) an abort. */
  crewLost = false;
  manual = { active: false, rate: [0, 0, 0] as V3, throttle: null as number | null };
  readonly target: GuidanceTarget;
  readonly n: V3;
  readonly site: { ecef: V3; up: V3; east: V3; north: V3; latDeg: number; lonDeg: number };
  private q0: Q;
  private qTarget: Q;
  private qManual: Q | null = null;
  private steer = { A: 0, B: 0, at: 0, tgo: 0, converged: false, short: false, shortfall: 0, active: false };
  private nextGuidance = 0;
  private mpCounter = 0;
  private slosh: Slosh[] = [];
  private lastSensed: V3 = [0, 0, 0];
  private lastWdot: V3 = [0, 0, 0];
  private aeroMoment: V3 = [0, 0, 0];
  private air = { h: 0, rho: 1.2, p: 101_325, mach: 0, q: 0, alpha: 0, speed: 0, a: 340 };
  private maxQ = 0;
  private maxQAt = 0;
  private maxG = 0;
  private flags = new Set<string>();
  private pending: FailureSpec[];
  private imuDrift = 0;
  private imuDriftRate = 0;
  private qAlphaOver = 0;
  private towerClearAt = Infinity;
  private kickHold = false;
  private firedDefects = new Set<DefectTrigger>();

  constructor(cfg: AscentConfig) {
    this.cfg = cfg;
    this.vehicle = VEHICLES[cfg.vehicleId];
    this.stack = buildStack(cfg.vehicleId, cfg.spacecraft);
    this.pending = [...cfg.failures].sort((a, b) => a.t - b.t);
    if (cfg.spacecraft.lasKg <= 0) this.payload.las = false;

    const pad = PADS[this.vehicle.pad];
    const ax = enuAxes(pad.latDeg, pad.lonDeg);
    const ecef = geodeticToEcef(pad.latDeg, pad.lonDeg, pad.heightM + BASE_HEIGHT);
    this.site = { ecef, ...ax, latDeg: pad.latDeg, lonDeg: pad.lonDeg };
    const az = cfg.plan.azimuthDeg * DEG;
    const d = vadd(vscale(ax.north, Math.cos(az)), vscale(ax.east, Math.sin(az)));
    this.n = vnorm(vcross(ax.up, d));
    const ins = cfg.plan.insertion;
    this.target = targetFor(ins.cutoffKm, ins.perigeeKm, ins.apogeeKm, this.n);

    // On the pad: body x up, body z toward the south (the pad's fixed orientation).
    const Z = vscale(ax.north, -1);
    this.q0 = qFromAxes(ax.up, vcross(Z, ax.up), Z);
    this.qTarget = this.q0;

    this.stages = this.vehicle.stages.map((def, index) => ({
      def, index, prop: def.units.map(() => def.propKg), attached: true, lit: false, litAt: 0, shutdown: false,
      shutdownAt: 0, sepAt: Infinity, perf: 1, throttle: 1, stuckUnit: -1,
    }));
    this.engines = [];
    this.stages.forEach((s, si) => {
      s.def.units.forEach(([uy, uz], ui) => {
        for (const [ex, ey, ez] of s.def.engineAt) {
          this.engines.push({ stage: si, unit: ui, at: [ex, uy + ey, uz + ez], type: s.def.engine, failed: false, stuck: false, gy: 0, gz: 0, cy: 0, cz: 0, thrust: 0, level: 0 });
        }
      });
    });
    this.mp = this.computeMassProps();
    this.placeOnPad();
  }

  // ------------------------------------------------------------------ helpers
  private event(kind: string, text: string, severity: FlightEvent['severity'] = 'info', cause?: string) {
    this.events.push({ t: this.t, kind, text, severity, cause });
  }

  private once(flag: string): boolean {
    if (this.flags.has(flag)) return false;
    this.flags.add(flag);
    return true;
  }

  private partAttached = (p: MassPart): boolean => {
    if (p.stage >= 0) {
      const s = this.stages[p.stage];
      if (!s.attached && !(s.stuckUnit === p.unit)) return false;
      return true;
    }
    if (p.owner === 'fairing') return this.payload.fairing;
    if (p.owner === 'las') return this.payload.las;
    if (p.owner === 'sm') return this.payload.sm;
    if (p.owner === 'cm') return this.payload.cm;
    return true;
  };

  private computeMassProps(): MassProps {
    return massProps(this.stack.parts, this.partAttached, (p) => {
      const s = this.stages[p.stage];
      const share = p.tank!.share;
      return [s.prop[p.unit] * share, s.def.propKg * share];
    });
  }

  /** Recompute mass properties keeping the structure continuous (the CG moves within the body). */
  private refreshMass() {
    const old = this.mp.cg;
    this.mp = this.computeMassProps();
    const shift = qrot(this.q, vsub(this.mp.cg, old));
    this.r = vadd(this.r, shift);
    this.v = vadd(this.v, vcross(qrot(this.q, this.w), shift));
    this.refreshSlosh();
  }

  private placeOnPad() {
    const ecef = this.site.ecef;
    const t = Math.min(0, this.t);
    const origin = ecefToEci(ecef, t);
    this.q = qmul(qz(OMEGA_EARTH * t), this.q0);
    this.r = vadd(origin, qrot(this.q, this.mp.cg));
    this.v = vcross([0, 0, OMEGA_EARTH], this.r);
    this.w = qrotInv(this.q, [0, 0, OMEGA_EARTH]);
  }

  /** Position of the body origin (vehicle base), ECI₀. */
  originEci(): V3 {
    return vsub(this.r, qrot(this.q, this.mp.cg));
  }

  get altitude(): number {
    return altitudeOf(this.originEci());
  }

  private stageBy(role: 'booster' | 'core' | 'upper'): StageRun | undefined {
    return this.stages.find((s) => s.def.role === role);
  }

  /** The stage that ends the ascent: the core (SLS) or the upper stage (Falcon Heavy, Vulcan). */
  private finalAscentStage(): StageRun {
    return this.vehicle.upperInAscent ? this.stageBy('upper')! : this.stageBy('core')!;
  }

  // ------------------------------------------------------------------ public controls
  /** Expert hand controller: rates in −1…1 (roll, pitch, yaw); throttle 0…1 or null for automatic. */
  setManual(active: boolean, rate: V3 = [0, 0, 0], throttle: number | null = null) {
    if (active && !this.manual.active) this.qManual = this.q;
    if (!active) this.qManual = null;
    this.manual = { active, rate, throttle };
  }

  availableAborts(): Record<AbortMode, boolean> {
    const flying = this.phase === 'ascent' || this.phase === 'coast' || this.phase === 'prm' || this.phase === 'holddown';
    const lasOk = flying && this.payload.las && this.payload.cm && this.t > -6.5;
    const sc = this.abortVehicle();
    const scDv = spacecraftDeltaV(sc);
    const atoNeed = atoDeltaV(this.r, this.v);
    const afterLas = flying && !this.payload.las && this.payload.cm && this.altitude > 40_000;
    const o = orbitOf(this.r, this.v);
    return {
      las: lasOk,
      ato: afterLas && this.phase === 'ascent' && scDv > atoNeed,
      entry: afterLas && this.phase === 'ascent',
      smRaise: flying && (this.phase === 'coast' || this.phase === 'orbit') && o.perigeeKm < this.cfg.plan.parkingPerigeeKm - 20 && !this.payload.las,
    };
  }

  private abortVehicle(): AbortVehicle {
    const s = this.cfg.spacecraft;
    return { cmKg: s.cmKg, lasKg: s.lasKg, smDryKg: s.smDryKg, smPropKg: s.smPropKg, engineThrustN: s.engineThrustN, engineIsp: s.engineIsp, capsuleDiameter: s.capsuleDiameter };
  }

  /** Initiate an abort (best available mode when none is given). Returns the mode, or null if none is possible. */
  triggerAbort(mode?: AbortMode, reason = 'Crew abort'): AbortMode | null {
    if (this.abort) return null;
    const avail = this.availableAborts();
    const pick = mode && avail[mode] ? mode : (['las', 'ato', 'smRaise', 'entry'] as AbortMode[]).find((m) => avail[m]);
    if (!pick) return null;
    const cmAxis = qrot(this.q, [1, 0, 0]);
    const cmBody: V3 = [this.stack.cmX0 + 1, 0, 0];
    const cmPos = vadd(this.r, qrot(this.q, vsub(cmBody, this.mp.cg)));
    const cmVel = vadd(this.v, vcross(qrot(this.q, this.w), qrot(this.q, vsub(cmBody, this.mp.cg))));
    const up = vnorm(cmPos);
    // steer away from the stack's path: toward the downrange ocean, away from the tower
    const away = vnorm(vadd(vcross(this.n, up), vscale(up, 0.2)));
    this.abort = new AbortSim(pick, this.abortVehicle(), cmPos, cmVel, cmAxis, this.t, away, this.cfg.winds);
    this.abortMode = pick;
    this.abortAt = this.t;
    this.event('abort', `ABORT — ${ABORT_NAMES[pick]}. ${reason}`, 'warning');
    this.payload.cm = false;
    this.payload.las = false;
    if (pick !== 'las') this.payload.sm = false;
    if (pick === 'las' || pick === 'entry') this.payload.fairing = this.payload.fairing && pick !== 'las';
    // the launch vehicle is safed: engines off, range safety
    for (const s of this.stages) if (s.lit && !s.shutdown) this.shutdownStage(s, 'safed');
    this.phase = 'abort';
    this.refreshMass();
    return pick;
  }

  // ------------------------------------------------------------------ main loop
  /** Advance the simulation by `seconds` of mission time. */
  advance(seconds: number) {
    const end = this.t + seconds;
    let guard = 0;
    while (this.t < end - 1e-9 && guard++ < 1e6) {
      const powered = this.phase === 'holddown' || this.phase === 'ascent' || this.phase === 'prm' || this.stages.some((s) => s.lit && !s.shutdown);
      const dt = powered || this.t < 30 ? DT_POWERED : Math.min(0.5, end - this.t);
      this.step(Math.min(dt, end - this.t));
      if (this.phase === 'lost' && !this.abort) {
        this.t = end;
        break;
      }
    }
  }

  private step(dt: number) {
    if (this.phase === 'holddown') this.stepHolddown(dt);
    else if (this.phase === 'ascent' || this.phase === 'prm') this.stepPowered(dt);
    else if (this.phase === 'coast' || this.phase === 'orbit') this.stepCoast(dt);
    else if (this.phase === 'abort' || this.phase === 'lost') this.stepAfter(dt);
    this.stepDebris(dt);
    if (this.abort) this.abort.step(dt);
  }

  private stepHolddown(dt: number) {
    const core = this.stageBy('core')!;
    const liquidStart = core.def.kind === 'liquid' ? (this.vehicle.id.startsWith('sls') ? -6.36 : this.vehicle.id === 'falcon_heavy' ? -3 : -5) : 0;
    if (this.t >= liquidStart && !core.lit) {
      this.ignite(core);
      const booster = this.stageBy('booster')!;
      if (booster.def.kind === 'liquid') this.ignite(booster);
      this.event('ignition', `${core.def.engine.name} engine start`);
    }
    this.updateEngines(dt);
    this.consume(dt);
    this.t += dt;
    if (this.t >= 0) {
      const booster = this.stageBy('booster')!;
      if (booster.def.kind === 'solid' && !booster.lit) {
        this.ignite(booster);
        this.event('ignition', `${booster.def.name} ignition`);
      }
      this.updateEngines(0);
      const thrust = this.engines.reduce((a, e) => a + e.thrust, 0);
      if (thrust > this.mp.mass * G0 * 1.05 || this.t > 4) {
        if (thrust <= this.mp.mass * G0) {
          this.event('hold', 'Thrust below vehicle weight: hold-down not released', 'warning');
          this.lose('The vehicle could not lift its own weight', false);
          return;
        }
        this.phase = 'ascent';
        this.event('liftoff', 'Liftoff', 'info');
        this.fireDefects('liftoff');
        this.refreshMass();
      }
    }
    this.placeOnPad();
  }

  private ignite(s: StageRun) {
    s.lit = true;
    s.litAt = this.t;
  }

  private shutdownStage(s: StageRun, why: 'cutoff' | 'burnout' | 'safed') {
    if (s.shutdown) return;
    s.shutdown = true;
    s.shutdownAt = this.t;
    if (why !== 'safed' && s.def.role !== 'upper') s.sepAt = this.t + s.def.separationDelay;
  }

  /** Engine thrusts from throttle, back-pressure, solid traces, start-up ramps and failures. */
  private updateEngines(dt: number) {
    const p = this.air.p;
    for (const e of this.engines) {
      const s = this.stages[e.stage];
      const on = s.attached && s.lit && !s.shutdown && !e.failed && s.prop[e.unit] > 0;
      if (!on) {
        e.thrust = 0;
        e.level = 0;
        continue;
      }
      let vac: number;
      if (s.def.kind === 'solid') {
        vac = solidThrustVac(s.def, this.t - s.litAt) * s.perf;
      } else {
        const ramp = Math.min(1, (this.t - s.litAt) / 3);
        vac = e.type.thrustVacN * s.throttle * s.perf * ramp;
      }
      e.thrust = Math.max(0, vac - p * exitArea(e.type));
      e.level = vac / e.type.thrustVacN;
      // actuators: first-order lag, 10°/s rate limit
      if (dt > 0 && e.type.gimbalDeg > 0 && !e.stuck) {
        const k = 1 - Math.exp(-dt / 0.05);
        const rate = 10 * DEG * dt;
        e.gy += Math.max(-rate, Math.min(rate, (e.cy - e.gy) * k));
        e.gz += Math.max(-rate, Math.min(rate, (e.cz - e.gz) * k));
      }
    }
  }

  private consume(dt: number) {
    for (const e of this.engines) {
      if (e.level <= 0) continue;
      const s = this.stages[e.stage];
      const mdot = (e.level * e.type.thrustVacN) / (e.type.ispVac * G0);
      s.prop[e.unit] = Math.max(0, s.prop[e.unit] - mdot * dt);
    }
  }

  // ------------------------------------------------------------------ powered flight
  private stepPowered(dt: number) {
    this.timeline();
    if (this.phase !== 'ascent' && this.phase !== 'prm') return;
    this.guidance();
    this.throttles();
    this.updateEngines(dt);
    this.control(dt);
    this.updateSlosh(dt);
    this.integrate(dt);
    this.consume(dt);
    this.t += dt;
    if (++this.mpCounter % 5 === 0) this.refreshMass();
    this.checks();
  }

  private timeline() {
    const alt = this.altitude;
    if (alt > TOWER_HEIGHT + 2 && this.once('tower')) {
      this.towerClearAt = this.t;
      this.event('tower', 'Tower cleared. Roll and pitch program');
    }
    // boosters: burnout → separation
    for (const s of this.stages) {
      if (!s.attached) continue;
      if (s.lit && !s.shutdown) {
        const solidDone = s.def.kind === 'solid' && this.t - s.litAt >= s.def.thrustCurve![s.def.thrustCurve!.length - 1][0];
        const liquidDone = s.def.kind === 'liquid' && s.prop.every((p) => p <= 0);
        if (solidDone || liquidDone) {
          this.shutdownStage(s, 'burnout');
          if (s.def.role === 'booster') this.event('bo', `${s.def.name} burnout`);
          else if (s.def.role === 'core') this.event('meco', this.vehicle.upperInAscent ? 'Main engine cutoff' : 'Main engine cutoff (propellant depletion)', this.vehicle.upperInAscent ? 'info' : 'caution');
          else this.event('seco', 'Upper stage propellant depleted', 'caution');
        }
      }
      if (s.shutdown && this.t >= s.sepAt) this.separate(s);
    }
    // upper-stage ignition in the ascent
    const upper = this.stageBy('upper')!;
    const core = this.stageBy('core')!;
    if (this.vehicle.upperInAscent && !core.attached && !upper.lit && this.t >= core.sepAt + (upper.def.ignitionDelay ?? 0)) {
      if (this.failNow('upperIgnition')) {
        this.event('fail', `${FAILURE_NAMES.upperIgnition}`, 'warning');
        upper.lit = true;
        upper.shutdown = true;
      } else {
        this.ignite(upper);
        this.event('ignition', `${upper.def.name} ignition (${upper.def.engine.name})`);
      }
    }
    // fairing panels and abort tower
    const boosterSep = this.stageBy('booster')!;
    if (!boosterSep.attached && this.payload.las) {
      const lasT = boosterSep.sepAt + this.vehicle.lasJettisonAfterSep;
      if (this.payload.fairing && this.t >= lasT - 5 && this.air.q < 2_000) this.jettison('fairing');
      if (this.t >= lasT && this.air.q < 1_000) this.jettison('las');
    } else if (!boosterSep.attached && this.payload.fairing && !this.payload.las && this.t >= boosterSep.sepAt + this.vehicle.lasJettisonAfterSep - 5 && this.air.q < 2_000) {
      this.jettison('fairing');
    }
    // failures
    for (const f of this.pending) {
      if (f.t <= this.t && !this.flags.has(`fail:${f.kind}:${f.t}`)) {
        this.flags.add(`fail:${f.kind}:${f.t}`);
        this.applyFailure(f);
      }
    }
  }

  private failNow(kind: FailureKind): boolean {
    return this.pending.some((f) => f.kind === kind);
  }

  private applyFailure(f: FailureSpec) {
    const core = this.stageBy('core')!;
    const booster = this.stageBy('booster')!;
    switch (f.kind) {
      case 'engineOut': {
        const list = this.engines.filter((e) => e.stage === core.index);
        const e = list[(f.engine ?? 0) % list.length];
        if (core.shutdown || !core.attached) return;
        e.failed = true;
        this.event('fail', `${FAILURE_NAMES.engineOut}: ${e.type.name} #${(f.engine ?? 0) % list.length + 1}`, 'warning');
        break;
      }
      case 'boosterBreach':
        if (!booster.attached || booster.def.kind !== 'solid' || booster.shutdown) return;
        this.event('fail', `${FAILURE_NAMES.boosterBreach}: hot gas through the case joint`, 'warning');
        this.lose('Booster case breach: the vehicle broke up', true, 0.6);
        break;
      case 'tvcHardover': {
        const list = this.engines.filter((e) => this.stages[e.stage].attached && !this.stages[e.stage].shutdown && e.type.gimbalDeg > 0);
        if (!list.length) return;
        const e = list[(f.engine ?? 0) % list.length];
        e.stuck = true;
        e.gy = e.type.gimbalDeg * DEG;
        e.gz = 0;
        this.event('fail', `${FAILURE_NAMES.tvcHardover}: ${e.type.name} gimbal stuck at ${e.type.gimbalDeg}°`, 'warning');
        break;
      }
      case 'sepFail':
        if (!booster.attached || booster.def.units.length < 2) return;
        booster.stuckUnit = 0;
        break;
      case 'underperform':
        if (core.shutdown) return;
        core.perf = 1 - (f.magnitude ?? 0.06);
        this.event('fail', `${FAILURE_NAMES.underperform}: thrust ${((f.magnitude ?? 0.06) * 100).toFixed(0)}% low`, 'warning');
        break;
      case 'imuDrift':
        this.imuDriftRate = (f.magnitude ?? 0.4) * DEG;
        this.event('fail', `${FAILURE_NAMES.imuDrift}: navigation attitude drifting`, 'caution');
        break;
      case 'upperIgnition':
        break;
    }
  }

  private separate(s: StageRun) {
    if (!s.attached) return;
    const units = s.def.units.map((_, i) => i).filter((i) => i !== s.stuckUnit);
    s.attached = false;
    if (s.stuckUnit >= 0) {
      this.event('fail', `${FAILURE_NAMES.sepFail}: one ${s.def.name.toLowerCase().replace(/s$/, '')} still attached`, 'warning');
    } else {
      this.event('sep', `${s.def.name} separation`);
    }
    const qI = this.q;
    for (const u of units) {
      const [uy, uz] = s.def.units[u];
      const center: V3 = [(s.def.x0 + s.def.x1) / 2, uy, uz];
      const rel = qrot(qI, vsub(center, this.mp.cg));
      const out = Math.hypot(uy, uz) > 0 ? vnorm(qrot(qI, [0, uy, uz])) : qrot(qI, [-1, 0, 0]);
      this.debris.push({
        stage: s.index, unit: u, r: vadd(this.r, rel), v: vadd(vadd(this.v, vcross(qrot(qI, this.w), rel)), vscale(out, Math.hypot(uy, uz) > 0 ? 9 : 2)),
        q: qI, w: Math.hypot(uy, uz) > 0 ? [0, uz * 0.004, -uy * 0.004] : [0, 0.01, 0.004], t0: this.t, kind: 'stage',
      });
    }
    if (s.def.role === 'booster') this.fireDefects('boosterSep');
    this.refreshMass();
    if (s.def.role === 'booster' && this.phase === 'ascent' && this.once('closedLoop')) {
      this.steer.active = true;
      this.nextGuidance = this.t;
      this.event('guidance', 'Closed-loop guidance engaged');
    }
  }

  private jettison(what: 'fairing' | 'las') {
    if (!this.payload[what]) return;
    this.payload[what] = false;
    const x = what === 'las' ? this.stack.cmX0 + 5 : this.stack.smX0 + 2;
    const rel = qrot(this.q, vsub([x, 0, 0], this.mp.cg));
    const ax = qrot(this.q, [1, 0, 0]);
    this.debris.push({
      stage: -1, unit: 0, r: vadd(this.r, rel), v: vadd(this.v, vscale(ax, what === 'las' ? 60 : 3)),
      q: this.q, w: what === 'las' ? [0, 0.02, 0] : [0.05, 0.1, 0], t0: this.t, kind: what,
    });
    this.event(what, what === 'las' ? 'Launch abort system jettisoned' : 'Service-module fairing panels jettisoned');
    if (what === 'las') this.fireDefects('lasJettison');
    this.refreshMass();
  }

  private fireDefects(trigger: DefectTrigger) {
    if (this.firedDefects.has(trigger)) return;
    this.firedDefects.add(trigger);
    for (const d of this.cfg.defects) {
      if (d.trigger === trigger) this.event('defect', `${d.system}: ${d.text}`, 'caution', d.consequence);
    }
  }

  // ------------------------------------------------------------------ guidance
  private segments(): { segs: BurnSegment[]; mass: number } {
    const segs: BurnSegment[] = [];
    const stages = this.stages.filter((s) => s.attached && (s.def.role !== 'upper' || this.vehicle.upperInAscent) && !(s.shutdown && s.def.role !== 'upper'));
    for (let i = 0; i < stages.length; i++) {
      const s = stages[i];
      if (s.def.role === 'booster') continue;
      if (s.shutdown && s.lit) continue;
      const engines = this.engines.filter((e) => e.stage === s.index && !e.failed);
      const prop = s.prop.reduce((a, b) => a + b, 0);
      const adapters = this.vehicle.adapters.filter((a) => a.withStage === s.def.id).reduce((a, b) => a + b.kg, 0);
      const next = stages[i + 1];
      segs.push({
        thrustVac: engines.reduce((a, e) => a + e.type.thrustVacN, 0) * s.perf,
        exitArea: engines.reduce((a, e) => a + exitArea(e.type), 0),
        isp: s.def.engine.ispVac,
        propKg: prop,
        throttleMin: s.def.engine.throttleMin,
        dropKg: s.def.dryKg * s.def.units.length + adapters,
        coastS: next ? s.def.separationDelay + (next.def.ignitionDelay ?? 0) : 0,
      });
    }
    let mass = this.mp.mass;
    for (const s of this.stages) {
      if (s.attached && s.shutdown && s.def.role !== 'upper') {
        const adapters = this.vehicle.adapters.filter((a) => a.withStage === s.def.id).reduce((a, b) => a + b.kg, 0);
        mass -= s.def.dryKg * s.def.units.length + adapters + s.prop.reduce((a, b) => a + b, 0);
      }
    }
    return { segs, mass };
  }

  private guidance() {
    const up = vnorm(this.r);
    const plan = this.cfg.plan;
    let X: V3;
    if (this.phase === 'prm' || (this.steer.active && this.phase === 'ascent' && this.finalAscentStage().shutdown)) {
      X = vnorm(this.v);
    } else if (this.steer.active) {
      if (this.t >= this.nextGuidance) {
        this.nextGuidance = this.t + GUIDANCE_PERIOD;
        const { segs, mass } = this.segments();
        const lasDrop = this.payload.las ? this.stack.spacecraft.lasKg : 0;
        const guess = this.steer.converged || this.steer.A !== 0
          ? { A: this.steer.A + this.steer.B * (this.t - this.steer.at), B: this.steer.B }
          : initialGuess(this.r, this.v, 300);
        if (this.steer.tgo > 8 || !this.steer.converged) {
          const sol = solveSteering(this.r, this.v, mass - lasDrop * 0.5, segs, this.target, guess, plan.gLimit);
          this.steer = { ...this.steer, A: sol.A, B: sol.B, at: this.t, tgo: sol.tgo, converged: sol.converged, short: sol.short, shortfall: sol.shortfall };
          if (sol.short && this.once('short')) this.event('guidance', `Guidance: performance shortfall of ${sol.shortfall.toFixed(0)} m/s. Cannot reach the target orbit`, 'warning');
        }
      }
      const A = this.steer.A + this.steer.B * (this.t - this.steer.at);
      const accel = this.engines.reduce((a, e) => a + e.thrust, 0) / this.mp.mass;
      X = steeringDirection(this.r, this.v, this.n, A, this.steer.tgo - (this.t - this.steer.at), accel);
      // never sink back into the dense air: keep enough vertical thrust while low and descending
      const vr = vdot(this.v, up);
      if (this.altitude < 75_000 && vr < 150 && accel > 0) {
        const g = MU_EARTH / vlen(this.r) ** 2 - (vlen(this.v) ** 2 - vr * vr) / vlen(this.r);
        const need = Math.min(0.95, Math.max(0, (g + (150 - vr) * 0.02) / accel));
        const s = vdot(X, up);
        if (s < need) {
          const horiz = vnorm(vsub(X, vscale(up, s)));
          X = vnorm(vadd(vscale(horiz, Math.sqrt(1 - need * need)), vscale(up, need)));
        }
      }

    } else if (this.t < this.towerClearAt || this.t < 1) {
      X = qrot(this.q0, [1, 0, 0]);
      X = vnorm(qrot(qz(OMEGA_EARTH * 0), X));
      this.qTarget = this.q0;
      return;
    } else {
      const dr = vcross(this.n, up);
      const kick = plan.kickDeg * DEG * smooth((this.t - Math.max(plan.kickStart, this.towerClearAt)) / plan.kickDuration);
      const vAir = this.airVelocity(plan.loadRelief);
      const vPlane = vsub(vAir, vscale(this.n, vdot(vAir, this.n)));
      const tiltV = Math.acos(Math.max(-1, Math.min(1, vdot(vnorm(vPlane), up))));
      const kickDone = this.t > Math.max(plan.kickStart, this.towerClearAt) + plan.kickDuration;
      if (kickDone && tiltV >= plan.kickDeg * DEG && vlen(vPlane) > 30) {
        X = vnorm(vPlane);
        this.kickHold = false;
      } else {
        X = vnorm(vadd(vscale(up, Math.cos(kick)), vscale(dr, Math.sin(kick))));
        this.kickHold = true;
      }
    }
    // load relief: while the air still bites, keep the angle of attack inside the structural q·α limit
    if (this.air.q > 500 && this.phase === 'ascent') {
      const vAir = vnorm(this.airVelocity(1));
      const maxAlpha = Math.min(0.5, (0.6 * this.vehicle.qAlphaLimit) / this.air.q);
      const ang = Math.acos(Math.max(-1, Math.min(1, vdot(X, vAir))));
      if (ang > maxAlpha) {
        const f = maxAlpha / ang;
        X = vnorm(vadd(vscale(vAir, 1 - f), vscale(X, f)));
      }
    }
    let Z = vcross(X, this.n);
    if (vlen(Z) < 1e-6) Z = vcross(X, up);
    Z = vnorm(Z);
    const Y = vcross(Z, X);
    this.qTarget = qFromAxes(X, Y, Z);
  }

  private airVelocity(windShare = 1): V3 {
    const vEarth = vcross([0, 0, OMEGA_EARTH], this.r);
    const h = this.altitude;
    const [we, wn] = windAt(this.cfg.winds, h);
    const up = vnorm(this.r);
    const east = vnorm(vcross([0, 0, 1], up));
    const north = vcross(up, east);
    const wind = vadd(vscale(east, we), vscale(north, wn));
    return vsub(vsub(this.v, vEarth), vscale(wind, windShare));
  }

  private throttles() {
    const plan = this.cfg.plan;
    const boostersOn = this.stages.some((s) => s.def.role === 'booster' && s.attached);
    for (const s of this.stages) {
      if (s.def.kind !== 'liquid' || !s.lit || s.shutdown) continue;
      let level = 1;
      if (s.def.role === 'core' && plan.bucket && this.t >= plan.bucket.start && this.t <= plan.bucket.end) level = plan.bucket.level;
      if (s.def.boostPhaseThrottle && boostersOn && this.t >= s.def.boostPhaseThrottle.after) level = Math.min(level, s.def.boostPhaseThrottle.level);
      if (this.manual.active && this.manual.throttle !== null && s.def.role !== 'booster') level = this.manual.throttle;
      // crew g limit: liquid engines throttle back for whatever the solids cannot
      const solids = this.engines.filter((e) => this.stages[e.stage].def.kind === 'solid').reduce((a, e) => a + e.thrust, 0);
      const liquidMax = this.engines
        .filter((e) => { const st = this.stages[e.stage]; return st.def.kind === 'liquid' && st.lit && !st.shutdown && st.attached && !e.failed; })
        .reduce((a, e) => a + e.type.thrustVacN * this.stages[e.stage].perf, 0);
      if (liquidMax > 0 && this.phase === 'ascent' || this.phase === 'prm') {
        const allowed = (plan.gLimit * G0 * this.mp.mass - solids) / Math.max(1, liquidMax);
        level = Math.min(level, allowed);
      }
      s.throttle = Math.max(s.def.engine.throttleMin, Math.min(1, level));
    }
    // cutoff
    const fin = this.finalAscentStage();
    if (this.phase === 'ascent' && this.steer.active && fin.lit && !fin.shutdown && fin.attached) {
      if (vlen(this.v) >= this.target.v) {
        this.shutdownStage(fin, 'cutoff');
        const o = orbitOf(this.r, this.v);
        this.event(fin.def.role === 'core' ? 'meco' : 'seco', `${fin.def.role === 'core' ? 'Main engine cutoff' : 'Upper stage cutoff'}. Orbit ${o.perigeeKm.toFixed(0)} × ${o.apogeeKm.toFixed(0)} km, ${o.inclinationDeg.toFixed(1)}°`);
        this.fireDefects('meco');
      }
    }
    if (this.phase === 'prm') {
      const upper = this.stageBy('upper')!;
      const o = orbitOf(this.r, this.v);
      if (o.perigeeKm >= this.cfg.plan.parkingPerigeeKm || upper.prop.every((p) => p <= 0)) {
        upper.shutdown = true;
        upper.shutdownAt = this.t;
        this.event('prm', `Perigee raise complete: ${o.perigeeKm.toFixed(0)} × ${o.apogeeKm.toFixed(0)} km`);
        this.enterOrbit();
      }
    }
  }

  // ------------------------------------------------------------------ attitude control
  private control(dt: number) {
    if (this.manual.active && this.qManual) {
      const maxRate: V3 = [5 * DEG, 2.5 * DEG, 2.5 * DEG];
      const w: V3 = [this.manual.rate[0] * maxRate[0], this.manual.rate[1] * maxRate[1], this.manual.rate[2] * maxRate[2]];
      const half = vscale(w, dt / 2);
      this.qManual = qnormalize(qmul(this.qManual, [1, half[0], half[1], half[2]]));
    }
    const target = this.manual.active && this.qManual ? this.qManual : this.qTarget;
    // navigation: a drifting IMU makes the flight computer see a rotated attitude
    if (this.imuDriftRate > 0) {
      this.imuDrift += this.imuDriftRate * dt;
      if (this.cfg.redundancy >= 2 && this.imuDrift > 1.2 * DEG) {
        this.imuDriftRate = 0;
        this.imuDrift = 0;
        this.event('fdir', 'Flight computer voted out the failed IMU: navigation restored', 'caution');
      }
    }
    const qNav = this.imuDrift ? qmul(this.q, [Math.cos(this.imuDrift / 2), 0, Math.sin(this.imuDrift / 2), 0]) : this.q;
    const e = attitudeError(qNav, target);
    const kp: V3 = [0.8, 0.7, 0.7];
    const maxW: V3 = [5 * DEG, 2.5 * DEG, 2.5 * DEG];
    const wCmd: V3 = [0, 1, 2].map((i) => Math.max(-maxW[i], Math.min(maxW[i], kp[i] * e[i]))) as V3;
    const kw = 2.2;
    const I = this.mp.I;
    const alpha: V3 = [kw * (wCmd[0] - this.w[0]), kw * (wCmd[1] - this.w[1]), kw * (wCmd[2] - this.w[2])];
    const Iw: V3 = [I[0] * this.w[0], I[1] * this.w[1], I[2] * this.w[2]];
    const gyro = vcross(this.w, Iw);
    // feed forward: 80 % of the aerodynamic moment (the flight software's aero model) and the thrust trim
    const trim = this.thrustMoment(true);
    const M: V3 = [
      I[0] * alpha[0] + gyro[0] - 0.8 * this.aeroMoment[0] - trim[0],
      I[1] * alpha[1] + gyro[1] - 0.8 * this.aeroMoment[1] - trim[1],
      I[2] * alpha[2] + gyro[2] - 0.8 * this.aeroMoment[2] - trim[2],
    ];
    this.allocate(M);
  }

  /** Moment of the thrust about the CG; with `neutral`, as if every gimbal were centred (actual stuck gimbals kept). */
  private thrustMoment(neutral: boolean): V3 {
    const cg = this.mp.cg;
    let M: V3 = [0, 0, 0];
    for (const e of this.engines) {
      if (e.thrust <= 0) continue;
      const gy = neutral && !e.stuck ? 0 : e.gy;
      const gz = neutral && !e.stuck ? 0 : e.gz;
      const F: V3 = vscale(vnorm([1, gy, gz]), e.thrust);
      M = vadd(M, vcross(vsub(e.at, cg), F));
    }
    return M;
  }

  private allocate(M: V3) {
    const cg = this.mp.cg;
    let s1 = 0;
    let sRoll = 0;
    const active = this.engines.filter((e) => e.thrust > 0 && e.type.gimbalDeg > 0 && !e.stuck);
    for (const e of active) {
      s1 += e.thrust * (e.at[0] - cg[0]);
      sRoll += e.thrust * Math.hypot(e.at[1] - cg[1], e.at[2] - cg[2]);
    }
    if (active.length === 0 || Math.abs(s1) < 1) {
      this.rcs = [0, 0, 0];
      return;
    }
    const dy = M[2] / s1;
    const dz = -M[1] / s1;
    const dr = sRoll > active[0].thrust * 0.05 ? M[0] / sRoll : 0;
    const rcsTorque = this.stages.find((s) => s.attached && s.lit && !s.shutdown && s.def.rcsTorqueNm)?.def.rcsTorqueNm ?? 0;
    this.rcs = [dr === 0 ? Math.max(-rcsTorque, Math.min(rcsTorque, M[0])) : 0, 0, 0];
    for (const e of active) {
      const ly = e.at[1] - cg[1];
      const lz = e.at[2] - cg[2];
      const rho = Math.hypot(ly, lz);
      let cy = dy + (rho > 0.1 ? (-dr * lz) / rho : 0);
      let cz = dz + (rho > 0.1 ? (dr * ly) / rho : 0);
      const lim = e.type.gimbalDeg * DEG;
      const mag = Math.hypot(cy, cz);
      if (mag > lim) {
        cy *= lim / mag;
        cz *= lim / mag;
      }
      e.cy = cy;
      e.cz = cz;
    }
  }

  private rcs: V3 = [0, 0, 0];

  // ------------------------------------------------------------------ slosh
  private refreshSlosh() {
    const parts = this.stack.parts.filter((p) => p.tank && p.tank.fluid !== 'solid' && p.y === 0 && p.z === 0 && this.partAttached(p));
    const keep = this.slosh.filter((s) => parts.includes(s.part));
    for (const p of parts) if (!keep.some((s) => s.part === p)) keep.push({ part: p, d: [0, 0], dv: [0, 0] });
    this.slosh = keep;
  }

  private sloshForces(): { F: V3; M: V3 } {
    let F: V3 = [0, 0, 0];
    let M: V3 = [0, 0, 0];
    const axial = Math.max(0.1, this.lastSensed[0]);
    for (const s of this.slosh) {
      const st = this.stages[s.part.stage];
      const tank = s.part.tank!;
      const liquid = st.prop[s.part.unit] * tank.share;
      if (liquid <= 1) continue;
      const ms = 0.03 * liquid;
      const R = s.part.r;
      const fill = (liquid / (st.def.propKg * tank.share)) * (s.part.x1 - s.part.x0);
      const w2 = axial * (1.84 / R) * Math.tanh((1.84 * fill) / R);
      const w = Math.sqrt(w2);
      const zeta = 0.01;
      const f: V3 = [0, ms * (w2 * s.d[0] + 2 * zeta * w * s.dv[0]), ms * (w2 * s.d[1] + 2 * zeta * w * s.dv[1])];
      const x = s.part.x0 + fill / 2;
      F = vadd(F, f);
      M = vadd(M, vcross([x - this.mp.cg[0], -this.mp.cg[1], -this.mp.cg[2]], f));
    }
    return { F, M };
  }

  private updateSlosh(dt: number) {
    const axial = Math.max(0.1, this.lastSensed[0]);
    for (const s of this.slosh) {
      const st = this.stages[s.part.stage];
      const tank = s.part.tank!;
      const liquid = st.prop[s.part.unit] * tank.share;
      if (liquid <= 1) continue;
      const R = s.part.r;
      const fill = (liquid / (st.def.propKg * tank.share)) * (s.part.x1 - s.part.x0);
      const w2 = axial * (1.84 / R) * Math.tanh((1.84 * fill) / R);
      const w = Math.sqrt(w2);
      const x = s.part.x0 + fill / 2 - this.mp.cg[0];
      // lateral acceleration of the tank: rigid-body acceleration plus angular acceleration × arm
      const aLat: [number, number] = [this.lastSensed[1] + this.lastWdot[2] * x, this.lastSensed[2] - this.lastWdot[1] * x];
      for (let k = 0; k < 2; k++) {
        const acc = -w2 * s.d[k] - 2 * 0.01 * w * s.dv[k] - aLat[k];
        s.dv[k] += acc * dt;
        s.d[k] += s.dv[k] * dt;
        s.d[k] = Math.max(-R * 0.4, Math.min(R * 0.4, s.d[k]));
      }
    }
  }

  // ------------------------------------------------------------------ dynamics
  private forces(r: V3, v: V3, q: Q, w: V3, out: { F: V3; M: V3; sensed: V3; record: boolean }) {
    const h = altitudeOf(r);
    const mp = this.mp;
    let Fb: V3 = [0, 0, 0];
    let Mb: V3 = [0, 0, 0];
    // thrust
    for (const e of this.engines) {
      if (e.thrust <= 0) continue;
      const F = vscale(vnorm([1, e.gy, e.gz]), e.thrust);
      Fb = vadd(Fb, F);
      Mb = vadd(Mb, vcross(vsub(e.at, mp.cg), F));
    }
    // aerodynamics
    if (h < 150_000) {
      const air = atmosphere(h);
      const vEarth = vcross([0, 0, OMEGA_EARTH], r);
      const [we, wn] = windAt(this.cfg.winds, h);
      const up = vnorm(r);
      const east = vnorm(vcross([0, 0, 1], up));
      const north = vcross(up, east);
      const vAir = vsub(vsub(v, vEarth), vadd(vscale(east, we), vscale(north, wn)));
      const vb = qrotInv(q, vAir);
      const V = vlen(vb);
      if (V > 0.5) {
        const aero = this.vehicle.aero;
        const mach = V / air.soundSpeed;
        const qd = 0.5 * air.density * V * V;
        const lat = Math.hypot(vb[1], vb[2]);
        const alpha = Math.atan2(lat, Math.max(1e-6, vb[0]));
        const top = this.payload.las ? this.stack.lasX1 : this.payload.cm ? this.stack.cmX0 + this.stack.spacecraft.capsuleHeight : this.stack.smX0;
        const length = top - Math.min(...this.vehicle.stages.map((s) => s.x0));
        const xcp = top - lookup(aero.xcp, mach) * length;
        const Fa: V3 = [-qd * aero.sRef * lookup(aero.ca, mach) * Math.sign(vb[0] || 1), 0, 0];
        if (lat > 1e-6) {
          const fn = qd * aero.sRef * lookup(aero.cnAlpha, mach) * Math.sin(alpha);
          Fa[1] = (-fn * vb[1]) / lat;
          Fa[2] = (-fn * vb[2]) / lat;
        }
        const Ma = vcross([xcp - mp.cg[0], -mp.cg[1], -mp.cg[2]], [0, Fa[1], Fa[2]]);
        // pitch/yaw damping
        const damp = (qd * aero.sRef * length * length * 0.5) / V;
        Ma[1] -= damp * w[1];
        Ma[2] -= damp * w[2];
        Fb = vadd(Fb, Fa);
        Mb = vadd(Mb, Ma);
        if (out.record) {
          this.air = { h, rho: air.density, p: air.pressure, mach, q: qd, alpha, speed: V, a: air.soundSpeed };
          this.aeroMoment = Ma;
        }
      } else if (out.record) {
        this.air = { h, rho: air.density, p: air.pressure, mach: 0, q: 0, alpha: 0, speed: V, a: air.soundSpeed };
        this.aeroMoment = [0, 0, 0];
      }
    } else if (out.record) {
      this.air = { h, rho: 0, p: 0, mach: 0, q: 0, alpha: 0, speed: 0, a: 300 };
      this.aeroMoment = [0, 0, 0];
    }
    // slosh and reaction control
    const sl = this.sloshForces();
    Fb = vadd(Fb, sl.F);
    Mb = vadd(Mb, vadd(sl.M, this.rcs));
    out.sensed = vscale(Fb, 1 / mp.mass);
    out.F = qrot(q, Fb);
    out.M = Mb;
  }

  private integrate(dt: number) {
    const m = this.mp.mass;
    const I = this.mp.I;
    const gAcc = new Float64Array(3);
    const model = { j2: true, moon: null };
    const deriv = (r: V3, v: V3, q: Q, w: V3, record: boolean) => {
      const out = { F: [0, 0, 0] as V3, M: [0, 0, 0] as V3, sensed: [0, 0, 0] as V3, record };
      this.forces(r, v, q, w, out);
      gravityAcceleration(0, r[0], r[1], r[2], model, gAcc);
      const a: V3 = [out.F[0] / m + gAcc[0], out.F[1] / m + gAcc[1], out.F[2] / m + gAcc[2]];
      const Iw: V3 = [I[0] * w[0], I[1] * w[1], I[2] * w[2]];
      const gyro = vcross(w, Iw);
      const wd: V3 = [(out.M[0] - gyro[0]) / I[0], (out.M[1] - gyro[1]) / I[1], (out.M[2] - gyro[2]) / I[2]];
      const qd = qmul(q, [0, w[0] / 2, w[1] / 2, w[2] / 2]);
      if (record) {
        this.lastSensed = out.sensed;
        this.lastWdot = wd;
      }
      return { dr: v, dv: a, dq: qd, dw: wd };
    };
    const addQ = (q: Q, d: Q, s: number): Q => [q[0] + d[0] * s, q[1] + d[1] * s, q[2] + d[2] * s, q[3] + d[3] * s];
    const { r, v, q, w } = this;
    const k1 = deriv(r, v, q, w, true);
    const k2 = deriv(vadd(r, vscale(k1.dr, dt / 2)), vadd(v, vscale(k1.dv, dt / 2)), addQ(q, k1.dq, dt / 2), vadd(w, vscale(k1.dw, dt / 2)), false);
    const k3 = deriv(vadd(r, vscale(k2.dr, dt / 2)), vadd(v, vscale(k2.dv, dt / 2)), addQ(q, k2.dq, dt / 2), vadd(w, vscale(k2.dw, dt / 2)), false);
    const k4 = deriv(vadd(r, vscale(k3.dr, dt)), vadd(v, vscale(k3.dv, dt)), addQ(q, k3.dq, dt), vadd(w, vscale(k3.dw, dt)), false);
    const comb = (a: V3, b: V3, c: V3, d: V3): V3 => [
      (a[0] + 2 * b[0] + 2 * c[0] + d[0]) / 6, (a[1] + 2 * b[1] + 2 * c[1] + d[1]) / 6, (a[2] + 2 * b[2] + 2 * c[2] + d[2]) / 6,
    ];
    this.r = vadd(r, vscale(comb(k1.dr, k2.dr, k3.dr, k4.dr), dt));
    this.v = vadd(v, vscale(comb(k1.dv, k2.dv, k3.dv, k4.dv), dt));
    this.w = vadd(w, vscale(comb(k1.dw, k2.dw, k3.dw, k4.dw), dt));
    const dq: Q = [0, 1, 2, 3].map((i) => (k1.dq[i] + 2 * k2.dq[i] + 2 * k3.dq[i] + k4.dq[i]) / 6) as Q;
    this.q = qnormalize(addQ(q, dq, dt));
  }

  // ------------------------------------------------------------------ monitoring
  private checks() {
    const air = this.air;
    const g = vlen(this.lastSensed) / G0;
    this.maxG = Math.max(this.maxG, g);
    if (air.q > this.maxQ) {
      this.maxQ = air.q;
      this.maxQAt = this.t;
    } else if (this.maxQ > 5_000 && air.q < this.maxQ * 0.97 && this.once('maxQ')) {
      this.events.push({ t: this.maxQAt, kind: 'maxq', text: `Max-Q: ${(this.maxQ / 1000).toFixed(1)} kPa`, severity: 'info' });
      this.fireDefects('maxQ');
    }
    if (air.mach >= 1 && this.once('mach1')) this.event('mach', 'Mach 1');
    // structural loads
    const qa = air.q * air.alpha;
    const limit = this.vehicle.qAlphaLimit;
    if (qa > limit && this.once('qaWarn')) this.event('loads', `Aerodynamic loads above limit: qα ${(qa / limit * 100).toFixed(0)}%`, 'caution');
    this.qAlphaOver = qa > limit * 1.3 ? this.qAlphaOver + DT_POWERED : 0;
    if (this.qAlphaOver > 0.4 && this.payload.las && this.cfg.autoAbort && !this.abort) this.triggerAbort('las', 'Emergency detection: structural loads');
    if (qa > limit * 1.7) this.lose('Aerodynamic loads broke the vehicle up', true, 0);
    // loss of control
    const wRel = this.w.map((x, i) => x - qrotInv(this.q, [0, 0, OMEGA_EARTH])[i]) as V3;
    const rate = vlen(wRel);
    const pyRate = Math.hypot(wRel[1], wRel[2]);
    const errV = attitudeError(this.q, this.manual.active && this.qManual ? this.qManual : this.qTarget);
    const err = Math.hypot(errV[1], errV[2]);
    if (this.phase === 'ascent' && (rate > 10 * DEG || (err > 15 * DEG && pyRate > 4 * DEG))) {
      if (this.cfg.autoAbort && !this.abort && (this.payload.las || this.availableAborts().entry)) this.triggerAbort(undefined, 'Emergency detection: loss of control');
      if (rate > 20 * DEG) this.lose('Loss of control: the vehicle tumbled and broke up', true, 0);
    }
    // ground
    if (this.altitude < -5 && this.t > 5) this.lose('Ground impact', true, 0);
    // fell back: final stage burned out below orbit
    const fin = this.finalAscentStage();
    if (this.phase === 'ascent' && fin.shutdown && !fin.attached) this.enterCoast();
    if (this.phase === 'ascent' && fin.shutdown && fin.attached && this.t > fin.shutdownAt + fin.def.separationDelay + 0.1 && fin.def.separationDelay === 0) this.enterCoast();
  }

  private enterCoast() {
    this.phase = 'coast';
    const o = orbitOf(this.r, this.v);
    if (o.perigeeKm < 80 && this.vehicle.upperInAscent) this.event('orbit', `Suborbital: perigee ${o.perigeeKm.toFixed(0)} km. Abort required`, 'warning');
    if (!this.vehicle.upperInAscent || o.perigeeKm < this.cfg.plan.parkingPerigeeKm - 2) {
      this.event('coast', `Coasting to apogee (${o.apogeeKm.toFixed(0)} km) for the perigee raise`);
    } else {
      this.enterOrbit();
    }
  }

  private enterOrbit() {
    this.phase = 'orbit';
    const o = orbitOf(this.r, this.v);
    this.event('orbit', `Parking orbit: ${o.perigeeKm.toFixed(0)} × ${o.apogeeKm.toFixed(0)} km, ${o.inclinationDeg.toFixed(2)}°`);
    this.fireDefects('orbit');
  }

  /** Vehicle lost. `explosive`: a fireball the crew survives only if the abort started at least `margin` s earlier. */
  lose(reason: string, explosive: boolean, margin = 0.5) {
    if (this.phase === 'lost') return;
    this.lostAt = this.t;
    this.lostReason = reason;
    this.event('lost', reason, 'warning');
    if (!this.abort && this.payload.las && this.cfg.autoAbort && explosive) {
      // the emergency detection system fires the abort motor within milliseconds of the cue
      this.triggerAbort('las', 'Emergency detection system');
      this.abortAt = this.t - margin - 0.1;
    }
    if (!this.abort) this.crewLost = true;
    else if (explosive && this.t - this.abortAt < margin && this.abortMode === 'las') this.crewLost = true;
    else if (explosive && this.abortMode !== 'las' && this.t - this.abortAt < 0.5) this.crewLost = true;
    this.phase = 'lost';
  }

  // ------------------------------------------------------------------ coast and after
  private stepCoast(dt: number) {
    this.timeline();
    // after cutoff: the stack coasts (3-DOF), attitude held prograde
    const gAcc = new Float64Array(3);
    const model = { j2: true, moon: null };
    const f = (r: V3): V3 => {
      gravityAcceleration(0, r[0], r[1], r[2], model, gAcc);
      return [gAcc[0], gAcc[1], gAcc[2]];
    };
    const a1 = f(this.r);
    const rMid = vadd(this.r, vadd(vscale(this.v, dt / 2), vscale(a1, dt * dt / 8)));
    const a2 = f(rMid);
    const vMid = vadd(this.v, vscale(a1, dt / 2));
    this.r = vadd(this.r, vadd(vscale(this.v, dt), vscale(vadd(a1, a2), dt * dt / 4)));
    this.v = vadd(vMid, vscale(a2, dt / 2));
    this.t += dt;
    const X = vnorm(this.v);
    let Z = vnorm(vcross(X, this.n));
    if (vlen(Z) < 1e-6) Z = [0, 0, 1];
    this.q = qFromAxes(X, vcross(Z, X), Z);
    this.qTarget = this.q;
    this.w = [0, 0, 0];
    this.air.q = 0;
    this.air.mach = 0;
    this.lastSensed = [0, 0, 0];
    for (const e of this.engines) e.thrust = e.level = 0;
    if (this.phase !== 'coast') return;
    const o = orbitOf(this.r, this.v);
    if (this.altitude < 100_000 && vdot(this.r, this.v) < 0) {
      this.lose('Re-entered from a suborbital trajectory', false);
      return;
    }
    const upper = this.stageBy('upper')!;
    if (upper.attached && !upper.lit && o.perigeeKm < this.cfg.plan.parkingPerigeeKm - 2 && Number.isFinite(o.toApogeeS)) {
      const thrust = upper.def.engineAt.length * upper.def.engine.thrustVacN;
      const dvNeed = this.prmDv(o);
      const burn = (this.mp.mass * (1 - Math.exp(-dvNeed / (upper.def.engine.ispVac * G0)))) / (thrust / (upper.def.engine.ispVac * G0));
      if (o.toApogeeS <= burn / 2 + 1) {
        if (this.failNow('upperIgnition')) {
          upper.lit = true;
          upper.shutdown = true;
          this.event('fail', `${FAILURE_NAMES.upperIgnition}: no perigee raise. Perigee ${o.perigeeKm.toFixed(0)} km`, 'warning');
        } else {
          this.ignite(upper);
          upper.throttle = 1;
          this.phase = 'prm';
          this.event('prm', `Perigee raise burn (${upper.def.engine.name}), Δv ${dvNeed.toFixed(0)} m/s`);
          this.refreshMass();
        }
      }
    }
  }

  private prmDv(o: Orbit): number {
    const ra = R_EARTH + o.apogeeKm * 1000;
    const rp = R_EARTH + o.perigeeKm * 1000;
    const rpNew = R_EARTH + this.cfg.plan.parkingPerigeeKm * 1000;
    const vNow = Math.sqrt(MU_EARTH * (2 / ra - 2 / (ra + rp)));
    const vNew = Math.sqrt(MU_EARTH * (2 / ra - 2 / (ra + rpNew)));
    return Math.max(0, vNew - vNow);
  }

  private stepAfter(dt: number) {
    // the safed or broken-up launch vehicle falls ballistically (for the cameras); simple Euler is enough
    const rr = vlen(this.r);
    this.v = vadd(this.v, vscale(this.r, (-MU_EARTH / (rr * rr * rr)) * dt));
    const h = altitudeOf(this.r);
    if (h < 80_000) {
      const air = atmosphere(Math.max(0, h));
      const vAir = vsub(this.v, vcross([0, 0, OMEGA_EARTH], this.r));
      const V = vlen(vAir);
      const drag = 0.5 * air.density * V * V * this.vehicle.aero.sRef * 1.2;
      this.v = vsub(this.v, vscale(vAir, (drag / Math.max(1, this.mp.mass) / Math.max(V, 1)) * dt));
    }
    this.r = vadd(this.r, vscale(this.v, dt));
    this.q = qnormalize(qmul(this.q, [1, 0.002 * dt, 0.01 * dt, 0]));
    this.t += dt;
    for (const e of this.engines) e.thrust = e.level = 0;
    if (this.phase === 'abort' && h < 0) this.phase = 'lost';
  }

  private stepDebris(dt: number) {
    for (const d of this.debris) {
      const h = altitudeOf(d.r);
      if (h < 0) continue;
      const rr = vlen(d.r);
      d.v = vadd(d.v, vscale(d.r, (-MU_EARTH / (rr * rr * rr)) * dt));
      if (h < 90_000) {
        const air = atmosphere(h);
        const vAir = vsub(d.v, vcross([0, 0, OMEGA_EARTH], d.r));
        const V = vlen(vAir);
        const k = d.kind === 'stage' ? 0.004 : 0.02; // drag area per kg (m²/kg)
        d.v = vsub(d.v, vscale(vAir, 0.5 * air.density * V * k * dt));
      }
      d.r = vadd(d.r, vscale(d.v, dt));
      d.q = qnormalize(qmul(d.q, [1, d.w[0] * dt / 2, d.w[1] * dt / 2, d.w[2] * dt / 2]));
    }
  }

  // ------------------------------------------------------------------ outputs
  telemetry(): AscentTelemetry {
    const origin = this.originEci();
    const ecef = eciToEcef(origin, this.t);
    const geo = ecefToGeodetic(ecef);
    const up = vnorm(this.r);
    const X = qrot(this.q, [1, 0, 0]);
    const pitch = Math.asin(Math.max(-1, Math.min(1, vdot(X, up)))) / DEG;
    const east = vnorm(vcross([0, 0, 1], up));
    const north = vcross(up, east);
    const heading = (Math.atan2(vdot(X, east), vdot(X, north)) / DEG + 360) % 360;
    const siteNow = ecefToEci(this.site.ecef, this.t);
    const downrange = R_EARTH * Math.acos(Math.max(-1, Math.min(1, vdot(vnorm(siteNow), up))));
    const fdErr = attitudeError(this.q, this.qTarget);
    const vAir = this.airVelocity();
    const aborts = this.availableAborts();
    const sc = this.abortVehicle();
    const fin = this.finalAscentStage();
    const liquid = this.stages.find((s) => s.lit && !s.shutdown && s.def.kind === 'liquid' && s.def.role !== 'booster') ?? this.stageBy('core')!;
    return {
      t: this.t,
      phase: this.phase,
      altitude: this.altitude,
      downrange,
      speed: vlen(this.v),
      groundSpeed: vlen(vsub(this.v, vcross([0, 0, OMEGA_EARTH], this.r))),
      airspeed: vlen(vAir),
      mach: this.air.mach,
      q: this.air.q,
      g: vlen(this.lastSensed) / G0,
      alphaDeg: this.air.alpha / DEG,
      qAlpha: this.air.q * this.air.alpha,
      qAlphaLimit: this.vehicle.qAlphaLimit,
      throttle: liquid.lit && !liquid.shutdown ? liquid.throttle * liquid.perf : 0,
      pitchDeg: pitch,
      headingDeg: heading,
      latDeg: geo.latDeg,
      lonDeg: geo.lonDeg,
      mass: this.mp.mass,
      stages: this.stages.map((s) => ({
        name: s.def.name,
        propPct: (100 * s.prop.reduce((a, b) => a + b, 0)) / (s.def.propKg * s.def.units.length),
        state: !s.attached ? 'separated' : s.shutdown ? (s.lit ? 'shut down' : 'off') : s.lit ? 'burning' : 'standby',
      })),
      orbit: orbitOf(this.r, this.v),
      guidance: {
        mode: this.phase === 'prm' ? 'Perigee raise' : this.phase === 'coast' ? 'Coast' : this.steer.active ? (fin.shutdown ? 'Cutoff' : 'Closed loop') : this.t < this.towerClearAt ? 'Vertical rise' : this.kickHold ? 'Pitch program' : 'Gravity turn',
        converged: this.steer.converged,
        tgo: Math.max(0, this.steer.tgo - (this.t - this.steer.at)),
        short: this.steer.short,
        shortfall: this.steer.shortfall,
      },
      abortModes: aborts,
      atoDv: atoDeltaV(this.r, this.v),
      scDv: spacecraftDeltaV(sc),
      maxQ: this.maxQ,
      maxQAt: this.maxQAt,
      maxG: this.maxG,
      fd: { pitch: fdErr[1] / DEG, yaw: fdErr[2] / DEG },
      lasAttached: this.payload.las,
      manual: this.manual.active,
    };
  }

  /** Body origin (ECEF) and attitude body→ECEF, for rendering in an Earth-fixed scene. */
  pose(): { origin: V3; q: Q } {
    const rot = qz(-OMEGA_EARTH * this.t);
    return { origin: eciToEcef(this.originEci(), this.t), q: qmul(rot, this.q) };
  }

  /** Any ECI₀ point → ECEF at the current time. */
  toEcef(p: V3): V3 {
    return eciToEcef(p, this.t);
  }

  /** Any body attitude → ECEF. */
  qToEcef(q: Q): Q {
    return qmul(qz(-OMEGA_EARTH * this.t), q);
  }

  get conj() {
    return qconj;
  }
}
