/**
 * The predicted path ahead, for the trajectory page and the map: the ship's coast propagated in the full
 * model for up to `days`, sampled every half hour, stopped at an impact. Kept both ways: geocentric
 * inertial (the 3D map) and in the Earth–Moon rotating frame at each sample's own time (the 2D page,
 * where a translunar path reads as the familiar figure).
 */
import { Dopri5 } from '../sim/core/integrators';
import { R_EARTH, R_MOON } from '../sim/core/constants';
import { coastDerivative, type GravityModel } from '../sim/orbit/gravity';

const OPTS = { rtol: 1e-9, atol: Float64Array.of(1, 1, 1, 1e-3, 1e-3, 1e-3), hMax: 1800, hInit: 30 };

export interface Prediction {
  inertial: Float64Array;
  rotating: Float64Array;
  /** Time of the first sample and spacing (s). */
  t0: number;
  dt: number;
  impact: 'earth' | 'moon' | null;
}

export function predictPath(s0: Float64Array, t0: number, model: GravityModel, days = 8, dt = 1800): Prediction {
  const moon = model.moon!;
  const n = Math.floor((days * 86_400) / dt);
  const inertial = new Float64Array((n + 1) * 3), rotating = new Float64Array((n + 1) * 3);
  const s = Float64Array.from(s0);
  const integ = new Dopri5(6, coastDerivative(model), OPTS);
  let impact: Prediction['impact'] = null;
  let k = 0;
  for (; k <= n; k++) {
    const t = t0 + k * dt;
    if (k > 0) integ.integrate(t - dt, s, t);
    const m = moon.position(t), mv = moon.velocity(t);
    inertial.set([s[0], s[1], s[2]], k * 3);
    const L = Math.hypot(m.x, m.y, m.z);
    const ex = [m.x / L, m.y / L, m.z / L];
    const hz = [m.y * mv.z - m.z * mv.y, m.z * mv.x - m.x * mv.z, m.x * mv.y - m.y * mv.x];
    const hl = Math.hypot(hz[0], hz[1], hz[2]);
    const ez = [hz[0] / hl, hz[1] / hl, hz[2] / hl];
    const ey = [ez[1] * ex[2] - ez[2] * ex[1], ez[2] * ex[0] - ez[0] * ex[2], ez[0] * ex[1] - ez[1] * ex[0]];
    // scaled to the Moon's mean distance so the Moon sits still on the page
    const f = 384_400_000 / L;
    rotating.set([(s[0] * ex[0] + s[1] * ex[1] + s[2] * ex[2]) * f, (s[0] * ey[0] + s[1] * ey[1] + s[2] * ey[2]) * f, (s[0] * ez[0] + s[1] * ez[1] + s[2] * ez[2]) * f], k * 3);
    if (Math.hypot(s[0], s[1], s[2]) < R_EARTH) { impact = 'earth'; break; }
    if (Math.hypot(s[0] - m.x, s[1] - m.y, s[2] - m.z) < R_MOON) { impact = 'moon'; break; }
  }
  const len = Math.min(n + 1, k + 1) * 3;
  return { inertial: inertial.slice(0, len), rotating: rotating.slice(0, len), t0, dt, impact };
}
