import { R_EARTH, R_MOON } from '../core/constants';
import { Dopri5, type Dopri5Options } from '../core/integrators';
import { add, cross, fromArray, norm, normalize, scale, sub, vec3, type Vec3 } from '../core/vec3';
import { coastDerivative, type GravityModel } from './gravity';

/** Integrator settings for coasting flight: ~mm position accuracy per step. */
export const COAST_OPTIONS: Dopri5Options = {
  rtol: 1e-10,
  atol: Float64Array.of(1e-3, 1e-3, 1e-3, 1e-6, 1e-6, 1e-6),
  hMax: 600,
  hInit: 10,
};

/**
 * A maneuver node, defined like a real flight-dynamics officer would: Δv components (m/s) in the local
 * velocity frame relative to Earth or the Moon at the moment of the burn.
 *   prograde: along velocity · normal: along orbit normal (r × v) · radial: outward, (prograde × normal)
 */
export interface ManeuverNode {
  t: number;
  prograde: number;
  normal: number;
  radial: number;
  frame: 'earth' | 'moon';
}

export const nodeMagnitude = (n: ManeuverNode): number => Math.hypot(n.prograde, n.normal, n.radial);

/** Converts a node to an inertial Δv vector given the spacecraft state and (for moon frame) the Moon state. */
export function nodeToInertial(r: Vec3, v: Vec3, node: ManeuverNode, moonR?: Vec3, moonV?: Vec3): Vec3 {
  const rr = node.frame === 'moon' && moonR ? sub(r, moonR) : r;
  const vv = node.frame === 'moon' && moonV ? sub(v, moonV) : v;
  const vHat = normalize(vv);
  const nHat = normalize(cross(rr, vv));
  const rHat = cross(vHat, nHat);
  return add(add(scale(vHat, node.prograde), scale(nHat, node.normal)), scale(rHat, node.radial));
}

export function applyNode(state: Float64Array, node: ManeuverNode, model: GravityModel): void {
  const r = fromArray(state, 0);
  const v = fromArray(state, 3);
  const moon = model.moon;
  const dv = nodeToInertial(r, v, node, moon?.position(node.t), moon?.velocity(node.t));
  state[3] += dv.x;
  state[4] += dv.y;
  state[5] += dv.z;
}

export type ImpactBody = 'earth' | 'moon';

/** Returns the body the spacecraft is inside, if any (surface contact). */
export function impactCheck(t: number, s: Float64Array, model: GravityModel): ImpactBody | null {
  if (Math.hypot(s[0], s[1], s[2]) < R_EARTH) return 'earth';
  if (model.moon) {
    const m = model.moon.position(t);
    if (Math.hypot(s[0] - m.x, s[1] - m.y, s[2] - m.z) < R_MOON) return 'moon';
  }
  return null;
}

export interface PredictedPath {
  /** Earth-centred inertial positions in km, flattened [x, y, z, ...]. */
  pointsKm: Float32Array;
  times: Float64Array;
  /** Index of the first point after the maneuver (-1 if none in the window). */
  maneuverIndex: number;
  closestMoon: { t: number; distance: number } | null;
  impact: { body: ImpactBody; t: number } | null;
  endTime: number;
}

/** Propagates a copy of the state through an optional maneuver and returns the path for drawing. */
export function predictPath(
  state: Float64Array,
  t0: number,
  duration: number,
  model: GravityModel,
  node: ManeuverNode | null,
  hMax = 900,
): PredictedPath {
  const s = Float64Array.from(state);
  const integrator = new Dopri5(6, coastDerivative(model), { ...COAST_OPTIONS, rtol: 1e-9, hMax });
  const pts: number[] = [s[0] / 1000, s[1] / 1000, s[2] / 1000];
  const times: number[] = [t0];
  let closest: { t: number; distance: number } | null = null;
  let impact: PredictedPath['impact'] = null;

  const onStep = (t: number, y: Float64Array): boolean => {
    pts.push(y[0] / 1000, y[1] / 1000, y[2] / 1000);
    times.push(t);
    if (model.moon) {
      const m = model.moon.position(t);
      const d = Math.hypot(y[0] - m.x, y[1] - m.y, y[2] - m.z);
      if (!closest || d < closest.distance) closest = { t, distance: d };
    }
    const hit = impactCheck(t, y, model);
    if (hit) impact = { body: hit, t };
    return hit !== null;
  };

  const t1 = t0 + duration;
  let t = t0;
  let maneuverIndex = -1;
  if (node && node.t >= t0 && node.t < t1) {
    t = integrator.integrate(t, s, node.t, onStep);
    if (!impact) {
      applyNode(s, node, model);
      maneuverIndex = times.length;
      // restart the step-size controller after the velocity jump
      const after = new Dopri5(6, coastDerivative(model), { ...COAST_OPTIONS, rtol: 1e-9, hMax });
      t = after.integrate(t, s, t1, onStep);
    }
  } else {
    t = integrator.integrate(t, s, t1, onStep);
  }
  return {
    pointsKm: Float32Array.from(pts),
    times: Float64Array.from(times),
    maneuverIndex,
    closestMoon: closest,
    impact,
    endTime: t,
  };
}

/** Earth-relative altitude and speed for display. */
export function earthAltitudeSpeed(s: Float64Array): { altitude: number; speed: number } {
  return { altitude: norm(vec3(s[0], s[1], s[2])) - R_EARTH, speed: Math.hypot(s[3], s[4], s[5]) };
}
