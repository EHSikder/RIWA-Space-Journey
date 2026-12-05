/**
 * Ascent aborts, 3-DOF over the rotating Earth:
 *  - LAS (Orion "Mode 1"): the abort motor pulls the crew module off the stack, the attitude control
 *    motor steers it away and turns it heat shield forward, the jettison motor removes the tower, then
 *    drogue and main parachutes.
 *  - Abort to orbit: the spacecraft separates and its own main engine finishes the climb.
 *  - Entry abort (Modes 2/3): the crew module separates and flies a lifting entry to the ocean.
 *  - Service-module perigee raise: after cutoff, if the upper stage cannot raise the perigee.
 */
import { MU_EARTH, OMEGA_EARTH } from '../core/constants';
import { atmosphere } from './atmosphere';
import { windAt, type WindProfile } from './winds';
import { altitudeOf, ecefToGeodetic, eciToEcef, orbitOf, vadd, vcross, vdot, vlen, vnorm, vscale, vsub, type V3 } from './frames';

const G0 = 9.806_65;

export type AbortMode = 'las' | 'ato' | 'entry' | 'smRaise';

export const ABORT_NAMES: Record<AbortMode, string> = {
  las: 'Launch abort system (Mode 1)',
  ato: 'Abort to orbit',
  entry: 'Entry abort (Mode 2)',
  smRaise: 'Service-module perigee raise',
};

export interface AbortVehicle {
  cmKg: number;
  lasKg: number;
  smDryKg: number;
  smPropKg: number;
  engineThrustN: number;
  engineIsp: number;
  capsuleDiameter: number;
}

export type AbortOutcome = 'safe' | 'land' | 'injured' | 'lost' | 'orbit';

export interface AbortEvent {
  t: number;
  text: string;
}

/** Abort-motor thrust trace (N vs s): ~500,000 lbf peak; propellant set by the impulse at Isp 245 s. */
const AM_CURVE: [number, number][] = [[0, 0], [0.1, 2.0e6], [1.6, 2.0e6], [2.0, 1.1e6], [3.2, 0.9e6], [4.0, 0]];
const AM_ISP = 245;
const DROGUE_CDS = 40;
const MAIN_CDS = 2_300;

function amThrust(t: number): number {
  for (let i = 1; i < AM_CURVE.length; i++) {
    if (t <= AM_CURVE[i][0]) {
      const [t0, f0] = AM_CURVE[i - 1];
      const [t1, f1] = AM_CURVE[i];
      return f0 + ((t - t0) / (t1 - t0)) * (f1 - f0);
    }
  }
  return 0;
}

/** Florida's Atlantic shoreline (longitude, deg) by latitude: Melbourne, the Cape, Playalinda, New Smyrna, Jacksonville. */
const FLORIDA_COAST: [number, number][] = [
  [25, -80.1], [27, -80.2], [28.08, -80.6], [28.3, -80.6], [28.46, -80.53], [28.6, -80.59], [28.75, -80.69], [29, -80.9], [30, -81.3], [31, -81.4],
];

/** Rough land mask for the Cape and the Atlantic launch corridor (deg). */
export function isLand(latDeg: number, lonDeg: number): boolean {
  if (latDeg > 25 && latDeg < 31 && lonDeg > -83) {
    let coast = FLORIDA_COAST[0][1];
    for (let i = 1; i < FLORIDA_COAST.length; i++) {
      if (latDeg <= FLORIDA_COAST[i][0]) {
        const [a0, l0] = FLORIDA_COAST[i - 1];
        const [a1, l1] = FLORIDA_COAST[i];
        coast = l0 + ((latDeg - a0) / (a1 - a0)) * (l1 - l0);
        break;
      }
    }
    if (lonDeg < coast) return true; // Florida
  }
  if (latDeg >= 31 && latDeg < 45 && lonDeg < -81.4 + (latDeg - 31) * 0.55 && lonDeg > -90) return true; // US east coast
  if (latDeg > 36 && latDeg < 44 && lonDeg > -9.5 && lonDeg < 20) return true; // Iberia
  if (latDeg >= 44 && latDeg < 60 && lonDeg > -10 && lonDeg < 30) return true; // Europe
  if (latDeg > 5 && latDeg <= 36 && lonDeg > -17.5 + Math.max(0, latDeg - 21) * 0.5 && lonDeg < 40) return true; // Africa
  return false;
}

export class AbortSim {
  mode: AbortMode;
  t = 0;
  r: V3;
  v: V3;
  /** Unit vector along the capsule's axis (nose), for rendering. */
  axis: V3;
  mass: number;
  lasOn: boolean;
  smOn: boolean;
  smProp: number;
  phase: 'motor' | 'coast' | 'burn' | 'entry' | 'drogue' | 'main' | 'landed' | 'orbit' = 'coast';
  events: AbortEvent[] = [];
  peakG = 0;
  gNow = 0;
  peakHeat = 0;
  outcome: AbortOutcome | null = null;
  landing: { latDeg: number; lonDeg: number; water: boolean; speed: number } | null = null;
  mainArea = 0;
  private veh: AbortVehicle;
  private steerDir: V3;
  private tAbs: number;
  private lasJettisonAt = Infinity;
  private amProp = 0;
  /** Pad and low-altitude aborts steer hard toward the ocean. */
  private lowAbort: boolean;

  /** tAbs: mission elapsed time at the abort (for the Earth's rotation); steer: direction to move away (inertial unit). */
  private winds: WindProfile | null;

  constructor(mode: AbortMode, veh: AbortVehicle, r: V3, v: V3, axis: V3, tAbs: number, steer: V3, winds: WindProfile | null = null) {
    this.winds = winds;
    this.mode = mode;
    this.veh = veh;
    this.r = r;
    this.v = v;
    this.axis = vnorm(axis);
    this.tAbs = tAbs;
    this.steerDir = steer;
    this.lowAbort = altitudeOf(r) < 5_000;
    this.lasOn = mode === 'las';
    this.smOn = mode === 'ato' || mode === 'smRaise';
    this.smProp = this.smOn ? veh.smPropKg : 0;
    this.amProp = this.lasOn ? 5.28e6 / (AM_ISP * G0) : 0;
    this.mass = veh.cmKg + (this.lasOn ? veh.lasKg : 0) + (this.smOn ? veh.smDryKg + veh.smPropKg : 0);
    if (mode === 'las') {
      this.phase = 'motor';
      this.event('Abort motor ignition: crew module pulled off the stack');
    } else if (mode === 'entry') {
      this.phase = 'entry';
      this.event('Crew module separation: entry abort');
    } else {
      this.phase = mode === 'ato' ? 'burn' : 'coast';
      this.event(mode === 'ato' ? 'Spacecraft separation: abort to orbit on the main engine' : 'Spacecraft separation: coasting to apogee for a perigee raise');
    }
  }

  private event(text: string) {
    this.events.push({ t: this.t, text });
  }

  get altitude(): number {
    return altitudeOf(this.r);
  }

  /** Advance by dt seconds. */
  step(dt: number) {
    if (this.outcome && this.phase !== 'orbit') return;
    if (this.phase === 'orbit') {
      this.coast(dt);
      return;
    }
    const h = this.altitude;
    const air = h < 120_000 ? atmosphere(h) : null;
    const rho = air ? air.density : 0;
    let vAir = vsub(this.v, vcross([0, 0, OMEGA_EARTH], this.r));
    if (this.winds && h < 25_000) {
      // the capsule drifts with the wind, most of all under parachutes
      const [we, wn] = windAt(this.winds, h);
      const up0 = vnorm(this.r);
      const east = vnorm(vcross([0, 0, 1], up0));
      const north = vcross(up0, east);
      vAir = vsub(vAir, vadd(vscale(east, we), vscale(north, wn)));
    }
    const speed = vlen(vAir);
    const vHat = speed > 0 ? vscale(vAir, 1 / speed) : this.axis;
    const up = vnorm(this.r);
    const area = Math.PI * (this.veh.capsuleDiameter / 2) ** 2;
    const qd = 0.5 * rho * speed * speed;
    let force: V3 = [0, 0, 0];
    let cdA = area * (this.lasOn ? 0.55 : 1.3);
    let liftOverDrag = 0;

    // --- phase logic
    if (this.phase === 'motor') {
      const T = this.amProp > 0 ? amThrust(this.t) : 0;
      if (this.t < 2.5) {
        // attitude control motor: steer away from the stack's path
        const target = vnorm(vadd(vscale(this.axis, 1), vscale(this.steerDir, this.lowAbort ? 0.5 : 0.06)));
        this.axis = vnorm(vadd(this.axis, vscale(vsub(target, this.axis), Math.min(1, dt * 2))));
      }
      if (T > 0) {
        force = vadd(force, vscale(this.axis, T));
        this.amProp = Math.max(0, this.amProp - (T / (AM_ISP * G0)) * dt);
        this.mass -= (T / (AM_ISP * G0)) * dt;
      }
      if (this.t >= 4) {
        this.phase = 'coast';
        this.event('Abort motor burnout. Attitude control motor turning the capsule heat shield forward');
        this.lasJettisonAt = this.t + (h > 30_000 ? 16 : 10);
      }
    } else if (this.lasOn && this.phase === 'coast') {
      // reorient heat shield forward (axis against the airflow)
      const target = vscale(vHat, -1);
      this.axis = vnorm(vadd(this.axis, vscale(vsub(target, this.axis), Math.min(1, dt * 0.4))));
      if (this.t >= this.lasJettisonAt) {
        this.lasOn = false;
        this.mass = this.veh.cmKg;
        this.phase = 'entry';
        this.event('Jettison motor fired: abort tower away');
      }
    } else if (this.phase === 'burn' || (this.phase === 'coast' && this.smOn)) {
      const o = orbitOf(this.r, this.v);
      const T = this.veh.engineThrustN;
      const burnTime = (this.smProp * this.veh.engineIsp * G0) / T;
      const wantBurn = this.phase === 'burn' || (this.mode === 'smRaise' && o.toApogeeS < burnTime / 2 + 5);
      if (wantBurn && this.phase !== 'burn') {
        this.phase = 'burn';
        this.event('Service-module main engine ignition');
      }
      if (this.phase === 'burn') {
        const vr = vdot(this.v, up);
        const hdir = vnorm(vsub(this.v, vscale(up, vr)));
        const pitch = Math.max(-0.15, Math.min(0.5, (-vr) / 400 + (h < 140_000 ? 0.12 : 0)));
        const dir = vnorm(vadd(vscale(hdir, Math.cos(pitch)), vscale(up, Math.sin(pitch))));
        this.axis = dir;
        const mdot = T / (this.veh.engineIsp * G0);
        force = vadd(force, vscale(dir, T));
        this.smProp -= mdot * dt;
        this.mass -= mdot * dt;
        if (o.perigeeKm >= 160 && o.apogeeKm > 160) {
          this.phase = 'orbit';
          this.outcome = 'orbit';
          this.event(`Main engine cutoff: safe orbit ${o.perigeeKm.toFixed(0)} × ${o.apogeeKm.toFixed(0)} km. The lunar mission is lost; the crew is safe`);
        } else if (this.smProp <= 0) {
          this.event('Service-module propellant depleted short of orbit');
          this.smOn = false;
          this.mass = this.veh.cmKg;
          this.phase = 'entry';
          this.event('Crew module separation for entry');
        }
      }
    } else if (this.phase === 'coast' && !this.lasOn) {
      this.phase = 'entry';
    }

    if (this.phase === 'entry' || this.phase === 'drogue' || this.phase === 'main') {
      if (this.smOn && h < 120_000 && vdot(this.v, up) < 0) {
        this.smOn = false;
        this.mass = this.veh.cmKg;
        this.event('Service module jettisoned before entry');
      }
      this.axis = vscale(vHat, -1);
      liftOverDrag = this.phase === 'entry' && speed > 600 ? 0.25 : 0;
      if (this.phase === 'entry' && h < 7_600 && speed < 260) {
        this.phase = 'drogue';
        this.event('Drogue parachutes deployed');
      }
      if (this.phase === 'drogue') cdA = DROGUE_CDS;
      if (this.phase === 'drogue' && h < 2_400) {
        this.phase = 'main';
        this.event('Main parachutes deployed');
      }
      if (this.phase === 'main') {
        this.mainArea = Math.min(MAIN_CDS, this.mainArea + (MAIN_CDS / 4) * dt);
        cdA = DROGUE_CDS * 0.2 + this.mainArea;
      }
    }

    // --- aerodynamics
    if (rho > 0 && speed > 0.1) {
      const drag = qd * cdA;
      force = vadd(force, vscale(vHat, -drag));
      if (liftOverDrag > 0) {
        const liftDir = vnorm(vsub(up, vscale(vHat, vdot(up, vHat))));
        force = vadd(force, vscale(liftDir, drag * liftOverDrag));
      }
      const heat = 1.74e-4 * Math.sqrt(rho / (this.veh.capsuleDiameter * 1.2)) * speed ** 3 / 1e4; // W/cm²
      this.peakHeat = Math.max(this.peakHeat, heat);
    }

    const sensed = vlen(force) / this.mass / G0;
    this.gNow = sensed;
    if (this.t > 0.05) this.peakG = Math.max(this.peakG, sensed);

    // --- integrate (semi-implicit Euler is enough at these step sizes)
    const rr = vlen(this.r);
    const grav = vscale(this.r, -MU_EARTH / (rr * rr * rr));
    const acc = vadd(grav, vscale(force, 1 / this.mass));
    this.v = vadd(this.v, vscale(acc, dt));
    this.r = vadd(this.r, vscale(this.v, dt));
    this.t += dt;

    if (this.altitude <= 0) this.land(speed);
  }

  private coast(dt: number) {
    const rr = vlen(this.r);
    this.v = vadd(this.v, vscale(this.r, (-MU_EARTH / (rr * rr * rr)) * dt));
    this.r = vadd(this.r, vscale(this.v, dt));
    this.t += dt;
  }

  private land(speed: number) {
    const g = ecefToGeodetic(eciToEcef(this.r, this.tAbs + this.t));
    const water = !isLand(g.latDeg, g.lonDeg);
    this.landing = { latDeg: g.latDeg, lonDeg: g.lonDeg, water, speed };
    this.phase = 'landed';
    if (this.peakG > 20 || speed > 30) {
      this.outcome = 'lost';
      this.event(`Impact at ${speed.toFixed(0)} m/s${this.peakG > 20 ? ` after a ${this.peakG.toFixed(0)} g peak` : ''}`);
    } else if (this.peakG > 15) {
      this.outcome = 'injured';
      this.event(`Splashdown. Peak load ${this.peakG.toFixed(1)} g: the crew is injured`);
    } else {
      this.outcome = water ? 'safe' : 'land';
      this.event(water ? `Splashdown ${g.latDeg.toFixed(2)}°, ${g.lonDeg.toFixed(2)}° at ${speed.toFixed(1)} m/s. Recovery forces on the way` : `Landing on land at ${speed.toFixed(1)} m/s: hard, but survivable`);
    }
  }
}

/** Δv the spacecraft needs to reach a safe orbit from this state (impulsive estimate). */
export function atoDeltaV(r: V3, v: V3): number {
  const o = orbitOf(r, v);
  const R = vlen(r) - altitudeOf(r);
  const safe = R + 160_000;
  const ra = R + o.apogeeKm * 1000;
  if (o.apogeeKm >= 160 && Number.isFinite(o.apogeeKm)) {
    const a = (ra + (R + o.perigeeKm * 1000)) / 2;
    const vNow = Math.sqrt(MU_EARTH * (2 / ra - 1 / a));
    const vNeed = Math.sqrt(MU_EARTH * (2 / ra - 2 / (ra + safe)));
    return Math.max(0, vNeed - vNow);
  }
  const up = vnorm(r);
  const vr = vdot(v, up);
  const vh = Math.sqrt(Math.max(0, vlen(v) ** 2 - vr * vr));
  const vc = Math.sqrt(MU_EARTH / vlen(r));
  return Math.max(0, vc - vh) + Math.abs(Math.min(0, vr)) + 150;
}

export const spacecraftDeltaV = (veh: AbortVehicle): number =>
  veh.engineIsp * G0 * Math.log((veh.cmKg + veh.smDryKg + veh.smPropKg) / (veh.cmKg + veh.smDryKg));
