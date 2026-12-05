import { describe, expect, it } from 'vitest';
import { DAY, MU_EARTH, R_EARTH, R_MOON } from '../src/sim/core/constants';
import { Dopri5, rk4Step } from '../src/sim/core/integrators';
import { simTimeFromUnixMs } from '../src/sim/core/time';
import { fromArray, norm } from '../src/sim/core/vec3';
import { jacobiConstant } from '../src/sim/orbit/cr3bp';
import { coastDerivative } from '../src/sim/orbit/gravity';
import { circularSpeed, orbitalPeriod } from '../src/sim/orbit/kepler';
import { createMoonModel } from '../src/sim/orbit/moon';
import { COAST_OPTIONS, predictPath } from '../src/sim/orbit/propagate';
import { planTli, Sandbox } from '../src/sim/sandbox';

const epoch = simTimeFromUnixMs(Date.UTC(2026, 10, 14, 12));

const energy = (s: Float64Array) =>
  (s[3] ** 2 + s[4] ** 2 + s[5] ** 2) / 2 - MU_EARTH / Math.hypot(s[0], s[1], s[2]);

describe('integrators', () => {
  it('Dopri5 holds a 400 km orbit for 30 days (~470 orbits) with < 10 m semi-major-axis drift', () => {
    const r = R_EARTH + 400_000;
    const s = Float64Array.of(r, 0, 0, 0, circularSpeed(MU_EARTH, r), 0);
    const e0 = energy(s);
    const d = new Dopri5(6, coastDerivative({ j2: false, moon: null }), COAST_OPTIONS);
    d.integrate(0, s, 30 * DAY);
    const a = -MU_EARTH / (2 * energy(s));
    expect(Math.abs(a - -MU_EARTH / (2 * e0))).toBeLessThan(10);
  });

  it('Dopri5 returns to the start point after exactly one Kepler period', () => {
    const r = R_EARTH + 400_000;
    const s = Float64Array.of(r, 0, 0, 0, circularSpeed(MU_EARTH, r), 0);
    const d = new Dopri5(6, coastDerivative({ j2: false, moon: null }), COAST_OPTIONS);
    d.integrate(0, s, orbitalPeriod(MU_EARTH, r));
    expect(Math.hypot(s[0] - r, s[1], s[2])).toBeLessThan(1); // metres
  });

  it('RK4 agrees with Dopri5 on a short burn-length arc', () => {
    const f = coastDerivative({ j2: true, moon: null });
    const r = R_EARTH + 185_000;
    const a = Float64Array.of(r, 0, 0, 0, circularSpeed(MU_EARTH, r), 0);
    const b = Float64Array.from(a);
    const out = new Float64Array(6);
    for (let i = 0; i < 600; i++) {
      rk4Step(f, i * 0.5, a, 0.5, out);
      a.set(out);
    }
    new Dopri5(6, f, COAST_OPTIONS).integrate(0, b, 300);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.01);
  });
});

describe('Earth–Moon three-body dynamics', () => {
  const moon = createMoonModel(epoch);

  it('conserves the CR3BP Jacobi constant on a translunar trajectory (10 days)', () => {
    const model = { j2: false, moon };
    const r = R_EARTH + 185_000;
    const s = Float64Array.of(-r, 0, 0, 0, -10_920, 1_000);
    const c0 = jacobiConstant(epoch, fromArray(s), fromArray(s, 3), moon);
    new Dopri5(6, coastDerivative(model), COAST_OPTIONS).integrate(epoch, s, epoch + 10 * DAY);
    const c1 = jacobiConstant(epoch + 10 * DAY, fromArray(s), fromArray(s, 3), moon);
    expect(Math.abs((c1 - c0) / c0)).toBeLessThan(1e-7);
  });

  it('J2 regresses a 28.5° LEO node by ≈ −7.9°/day', () => {
    const r = R_EARTH + 185_000;
    const v = circularSpeed(MU_EARTH, r);
    const inc = (28.5 * Math.PI) / 180;
    const s = Float64Array.of(r, 0, 0, 0, v * Math.cos(inc), v * Math.sin(inc));
    new Dopri5(6, coastDerivative({ j2: true, moon: null }), COAST_OPTIONS).integrate(0, s, DAY);
    const h = { x: s[1] * s[5] - s[2] * s[4], y: s[2] * s[3] - s[0] * s[5] };
    const raan = (Math.atan2(h.x, -h.y) * 180) / Math.PI;
    expect(raan).toBeCloseTo(-7.9, 0);
  });
});

describe('sandbox TLI', () => {
  it('planned TLI from 185 km reaches the Moon with ~3.1 km/s', () => {
    const sb = new Sandbox(epoch);
    const plan = planTli(sb, 300_000);
    expect(plan.node.prograde / 1000).toBeGreaterThan(3.0);
    expect(plan.node.prograde / 1000).toBeLessThan(3.2);
    expect(plan.closestDistance - R_MOON).toBeGreaterThan(200_000);
    expect(plan.closestDistance - R_MOON).toBeLessThan(400_000);

    // flying the plan with the real-time stepper gives the same encounter as the prediction
    sb.node = plan.node;
    const pred = predictPath(sb.probe, sb.t, plan.closestTime - sb.t + 3600, sb.gravity, sb.node);
    sb.advanceTo(plan.closestTime);
    const m = sb.moon.position(sb.t);
    const flown = norm({ x: sb.probe[0] - m.x, y: sb.probe[1] - m.y, z: sb.probe[2] - m.z });
    expect(Math.abs(flown - plan.closestDistance)).toBeLessThan(5_000);
    expect(pred.impact).toBeNull();
  });
});
