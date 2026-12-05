import { describe, expect, it } from 'vitest';
import { AU, DAY, DEG, J2000_JD, MOON_EQUATOR_INCLINATION, MOON_ORBIT_INCLINATION } from '../src/sim/core/constants';
import { gmst, julianDateFromUnixMs, simTimeFromUnixMs, TT_MINUS_UTC } from '../src/sim/core/time';
import { angleBetween, norm, rotX, vec3 } from '../src/sim/core/vec3';
import { createMoonModel, meanLunarElements } from '../src/sim/orbit/moon';
import { sunPosition } from '../src/sim/orbit/sun';

/** Simulation time (TT seconds since J2000) for a Julian Date given in TT (Meeus examples use TD ≈ TT). */
const tFromJdTT = (jd: number) => (jd - J2000_JD) * DAY;
const OBLIQUITY = 23.4392911 * DEG;

describe('time scales', () => {
  it('Meeus example 7.a: 1957 Oct 4.81 UT is JD 2436116.31', () => {
    expect(julianDateFromUnixMs(Date.UTC(1957, 9, 4) + 0.81 * 86_400_000)).toBeCloseTo(2_436_116.31, 6);
  });

  it('J2000.0 epoch is 2000-01-01 12:00 TT', () => {
    expect(simTimeFromUnixMs(Date.UTC(2000, 0, 1, 12)) - TT_MINUS_UTC).toBeCloseTo(0, 6);
  });

  it('Meeus example 12.a: GMST at 1987 Apr 10 0h UT is 197.693195°', () => {
    const t = simTimeFromUnixMs(Date.UTC(1987, 3, 10));
    expect(gmst(t) / DEG).toBeCloseTo(197.693_195, 4);
  });
});

describe('Sun position', () => {
  it('Meeus example 25.a: 1992 Oct 13.0 TD → R = 0.99766 AU, declination ≈ −7.785°', () => {
    const s = sunPosition(tFromJdTT(2_448_908.5));
    const r = norm(s);
    expect(r / AU).toBeCloseTo(0.99766, 4);
    expect(Math.asin(s.z / r) / DEG).toBeCloseTo(-7.785, 2);
  });
});

describe('Moon model', () => {
  const t = tFromJdTT(2_448_724.5); // Meeus example 47.a: 1992 April 12, 0h TD
  const moon = createMoonModel(t);

  it('mean elements match Meeus example 47.a', () => {
    const el = meanLunarElements(t);
    expect(((el.meanLongitude / DEG) % 360 + 360) % 360).toBeCloseTo(134.290_182, 4);
    expect(((el.ascendingNode / DEG) % 360 + 360) % 360).toBeCloseTo(274.400_656, 4);
  });

  it('position is within the equation-of-centre error of the true Moon (λ 133.16°, β −3.23°)', () => {
    const ecl = rotX(moon.position(t), -OBLIQUITY);
    const lambda = ((Math.atan2(ecl.y, ecl.x) / DEG) % 360 + 360) % 360;
    const beta = Math.asin(ecl.z / norm(ecl)) / DEG;
    expect(Math.abs(lambda - 133.163)).toBeLessThan(7);
    expect(Math.abs(beta - -3.229)).toBeLessThan(0.3);
  });

  it('circular CR3BP-consistent orbit: 384,400 km, period ≈ 27.28 d', () => {
    expect(norm(moon.position(t + 5 * DAY)) / 1000).toBeCloseTo(384_400, 3);
    expect(moon.period / DAY).toBeCloseTo(27.28, 2);
  });

  it('orbit inclined 5.145° to the ecliptic; spin axis 6.69° from orbit normal (Cassini)', () => {
    const eclipticPole = rotX(vec3(0, 0, 1), OBLIQUITY);
    expect(angleBetween(moon.orbitNormal, eclipticPole) / DEG).toBeCloseTo(MOON_ORBIT_INCLINATION / DEG, 6);
    expect(angleBetween(moon.spinAxis, moon.orbitNormal) / DEG).toBeCloseTo(
      (MOON_ORBIT_INCLINATION + MOON_EQUATOR_INCLINATION) / DEG,
      6,
    );
  });

  it('velocity is the time derivative of position', () => {
    const h = 1;
    const p1 = moon.position(t + h);
    const p0 = moon.position(t - h);
    const v = moon.velocity(t);
    expect((p1.x - p0.x) / (2 * h)).toBeCloseTo(v.x, 4);
    expect((p1.z - p0.z) / (2 * h)).toBeCloseTo(v.z, 4);
    // circular model: a·n = 1.0245 km/s (real mean orbital speed 1.022 km/s)
    expect(norm(v)).toBeCloseTo(1024.5, 0);
  });
});
