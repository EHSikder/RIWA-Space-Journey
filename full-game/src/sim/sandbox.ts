import { MU_EARTH, R_EARTH, R_MOON } from './core/constants';
import { Dopri5 } from './core/integrators';
import { cross, dot, fromArray, norm, normalize, scale, type Vec3 } from './core/vec3';
import { coastDerivative, type GravityModel } from './orbit/gravity';
import { circularSpeed, orbitalPeriod, visViva } from './orbit/kepler';
import { createMoonModel, type MoonModel } from './orbit/moon';
import {
  applyNode,
  COAST_OPTIONS,
  impactCheck,
  predictPath,
  type ImpactBody,
  type ManeuverNode,
  type PredictedPath,
} from './orbit/propagate';

export const PARKING_ALTITUDE = 185_000;

/**
 * Step-1 physics sandbox: the real Earth–Moon system plus one test probe in a 185 km parking orbit.
 * It exercises the same gravity model, integrator and maneuver nodes the full mission will use.
 */
export class Sandbox {
  readonly moon: MoonModel;
  readonly gravity: GravityModel;
  t: number;
  readonly probe = new Float64Array(6);
  node: ManeuverNode | null = null;
  impact: { body: ImpactBody; t: number } | null = null;
  private integrator!: Dopri5;

  constructor(readonly epoch: number) {
    this.moon = createMoonModel(epoch);
    this.gravity = { j2: true, moon: this.moon };
    this.t = epoch;
    this.resetProbe();
  }

  /** Circular 185 km orbit in the Moon's orbital plane, on the far side of Earth from the Moon. */
  resetProbe(): void {
    const r0 = R_EARTH + PARKING_ALTITUDE;
    const xHat = normalize(this.moon.position(this.t));
    const yHat = cross(this.moon.orbitNormal, xHat);
    const v0 = circularSpeed(MU_EARTH, r0);
    const r = scale(xHat, -r0);
    const v = scale(yHat, -v0);
    this.probe.set([r.x, r.y, r.z, v.x, v.y, v.z]);
    this.node = null;
    this.impact = null;
    this.integrator = new Dopri5(6, coastDerivative(this.gravity), COAST_OPTIONS);
  }

  /** Advances the simulation clock, executing a pending maneuver node when its time comes. */
  advanceTo(t1: number): void {
    if (t1 <= this.t) return;
    if (this.impact) {
      this.t = t1;
      return;
    }
    const stopOnImpact = (t: number, y: Float64Array): boolean => {
      const hit = impactCheck(t, y, this.gravity);
      if (hit) this.impact = { body: hit, t };
      return hit !== null;
    };
    if (this.node && this.node.t <= t1) {
      const tNode = Math.max(this.node.t, this.t);
      this.t = this.integrator.integrate(this.t, this.probe, tNode, stopOnImpact);
      if (this.impact) return;
      applyNode(this.probe, { ...this.node, t: tNode }, this.gravity);
      this.node = null;
      this.integrator = new Dopri5(6, coastDerivative(this.gravity), COAST_OPTIONS);
    }
    this.t = this.integrator.integrate(this.t, this.probe, t1, stopOnImpact);
    if (!this.impact) this.t = t1;
  }

  predict(duration: number): PredictedPath {
    return predictPath(this.probe, this.t, duration, this.gravity, this.node);
  }

  probePosition(): Vec3 {
    return fromArray(this.probe, 0);
  }

  probeVelocity(): Vec3 {
    return fromArray(this.probe, 3);
  }
}

export interface TliPlan {
  node: ManeuverNode;
  /** Predicted closest approach to the Moon's centre (m) and time. */
  closestDistance: number;
  closestTime: number;
  transferTime: number;
}

/**
 * Plans a trans-lunar injection from the sandbox's coplanar parking orbit.
 *  1. Analytic guess: Hohmann-like transfer to lunar distance, burn timed so the probe reaches apogee
 *     where the Moon will be (lead angle).
 *  2. Numerical refinement with the full Earth–Moon gravity model: a pattern search on burn time and
 *     Δv until the predicted closest approach equals the requested perilune radius.
 */
export function planTli(sb: Sandbox, targetPeriluneAltitude = 300_000): TliPlan {
  const t = sb.t;
  const r = sb.probePosition();
  const v = sb.probeVelocity();
  const moonR = sb.moon.position(t);
  const xHat = normalize(moonR);
  const yHat = cross(sb.moon.orbitNormal, xHat);
  const rMag = Math.hypot(r.x, r.y, r.z);
  const theta = Math.atan2(dot(r, yHat), dot(r, xHat));
  const n0 = norm(cross(r, v)) / (rMag * rMag);
  const nm = sb.moon.meanMotion;

  const ra = sb.moon.radius;
  const a = (rMag + ra) / 2;
  const tof = orbitalPeriod(MU_EARTH, a) / 2;
  const twoPi = 2 * Math.PI;
  const lead = (((nm * tof - Math.PI - theta) % twoPi) + twoPi) % twoPi;
  let tau = lead / (n0 - nm);
  if (tau < 120) tau += twoPi / (n0 - nm); // leave the player at least two minutes
  const dv0 = visViva(MU_EARTH, rMag, a) - Math.hypot(v.x, v.y, v.z);

  const target = R_MOON + targetPeriluneAltitude;
  const evaluate = (dt: number, ddv: number) => {
    const node: ManeuverNode = { t: t + tau + dt, prograde: dv0 + ddv, normal: 0, radial: 0, frame: 'earth' };
    const path = predictPath(sb.probe, t, tau + dt + tof * 1.6, sb.gravity, node, 1800);
    const c = path.closestMoon;
    const miss = c ? Math.abs(c.distance - target) : Infinity;
    return { node, miss, c };
  };

  let best = evaluate(0, 0);
  for (const dt of [-900, -600, -300, 0, 300, 600, 900]) {
    for (const ddv of [-6, -3, 0, 3, 6, 12]) {
      const e = evaluate(dt, ddv);
      if (e.miss < best.miss) best = e;
    }
  }
  let stepT = 150;
  let stepV = 1.5;
  for (let iter = 0; iter < 40 && (stepT > 0.5 || stepV > 0.005); iter++) {
    let improved = false;
    const bt = best.node.t - (t + tau);
    const bv = best.node.prograde - dv0;
    for (const [dt, ddv] of [[stepT, 0], [-stepT, 0], [0, stepV], [0, -stepV]] as const) {
      const e = evaluate(bt + dt, bv + ddv);
      if (e.miss < best.miss) {
        best = e;
        improved = true;
      }
    }
    if (!improved) {
      stepT /= 2;
      stepV /= 2;
    }
  }
  return {
    node: best.node,
    closestDistance: best.c?.distance ?? Infinity,
    closestTime: best.c?.t ?? NaN,
    transferTime: tof,
  };
}
