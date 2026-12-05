import { describe, expect, it } from 'vitest';
import { DEG, MU_EARTH, MU_MOON, R_EARTH, R_MOON } from '../src/sim/core/constants';
import { vec3 } from '../src/sim/core/vec3';
import {
  circularSpeed,
  elementsToState,
  hohmann,
  hyperbolicPeriapsisSpeed,
  orbitalPeriod,
  stateToElements,
} from '../src/sim/orbit/kepler';
import { deltaV, propellantForDeltaV } from '../src/sim/propulsion/rocket';

// Reference values: docs/01-space-mission-knowledge-base.md sections 2 and 3.
describe('two-body orbital mechanics', () => {
  const rLeo = R_EARTH + 185_000;

  it('185 km parking orbit: 7.793 km/s and 88.2 min', () => {
    expect(circularSpeed(MU_EARTH, rLeo) / 1000).toBeCloseTo(7.793, 3);
    expect(orbitalPeriod(MU_EARTH, rLeo) / 60).toBeCloseTo(88.19, 2);
  });

  it('TLI from 185 km to lunar distance needs ≈ 3.13 km/s and takes ≈ 5 days (Hohmann bound)', () => {
    const t = hohmann(MU_EARTH, rLeo, 384_400_000);
    expect(t.dv1 / 1000).toBeCloseTo(3.135, 2);
    expect(t.timeOfFlight / 86_400).toBeCloseTo(4.98, 1);
  });

  it('100 km low lunar orbit: 1.634 km/s and ≈ 118 min', () => {
    const r = R_MOON + 100_000;
    expect(circularSpeed(MU_MOON, r) / 1000).toBeCloseTo(1.6335, 3);
    expect(orbitalPeriod(MU_MOON, r) / 60).toBeCloseTo(117.8, 0);
  });

  it('lunar orbit insertion from v∞ = 0.9 km/s into 100 km LLO costs ≈ 0.85 km/s', () => {
    const r = R_MOON + 100_000;
    const loi = hyperbolicPeriapsisSpeed(MU_MOON, 900, r) - circularSpeed(MU_MOON, r);
    expect(loi / 1000).toBeCloseTo(0.846, 2);
  });

  it('orbital elements round-trip', () => {
    const el = { a: 24_000_000, e: 0.6, i: 28.5 * DEG, raan: 1.1, argp: 2.3, nu: 0.7 };
    const { r, v } = elementsToState(MU_EARTH, el);
    const back = stateToElements(MU_EARTH, r, v);
    expect(back.a).toBeCloseTo(el.a, 0);
    expect(back.e).toBeCloseTo(el.e, 10);
    expect(back.i).toBeCloseTo(el.i, 10);
    expect(back.raan).toBeCloseTo(el.raan, 10);
    expect(back.argp).toBeCloseTo(el.argp, 10);
    expect(back.nu).toBeCloseTo(el.nu, 10);
  });

  it('circular orbit has apoapsis = periapsis', () => {
    const v = circularSpeed(MU_EARTH, rLeo);
    const el = stateToElements(MU_EARTH, vec3(rLeo, 0, 0), vec3(0, v, 0));
    expect(el.e).toBeLessThan(1e-12);
    expect(el.ra - el.rp).toBeLessThan(1e-3);
  });
});

describe('rocket equation', () => {
  it('Orion-class service module: 26.4 t, 8.6 t propellant, Isp 316 s → ≈ 1.22 km/s', () => {
    expect(deltaV(316, 26_375, 26_375 - 8_600) / 1000).toBeCloseTo(1.223, 2);
  });

  it('propellant for a Δv inverts the rocket equation', () => {
    const mp = propellantForDeltaV(316, 26_375, 1_000);
    expect(deltaV(316, 26_375, 26_375 - mp)).toBeCloseTo(1_000, 6);
  });
});
