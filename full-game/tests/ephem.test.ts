import { describe, expect, it } from 'vitest';
import { DAY, DEG, J2000_JD } from '../src/sim/core/constants';
import { moonEcliptic, meanObliquity } from '../src/sim/ephem/moonElp';
import { earthHeliocentric } from '../src/sim/ephem/sunVsop';

const tFromJdTT = (jd: number) => (jd - J2000_JD) * DAY;

describe('ELP/Meeus Moon', () => {
  it('Meeus example 47.a: 1992 April 12, 0h TD', () => {
    const e = moonEcliptic(tFromJdTT(2_448_724.5));
    expect(e.lambda / DEG).toBeCloseTo(133.162655, 5);
    expect(e.beta / DEG).toBeCloseTo(-3.229126, 5);
    expect(e.distance / 1000).toBeCloseTo(368409.7, 0);
  });
  it('mean obliquity, Meeus example 22.a (1987 April 10): 23°26′27.407″', () => {
    expect(meanObliquity(tFromJdTT(2_446_895.5)) / DEG).toBeCloseTo(23 + 26 / 60 + 27.407 / 3600, 6);
  });
});

describe('VSOP87 Earth', () => {
  it('Meeus example 25.b: 1992 October 13.0 TD', () => {
    const e = earthHeliocentric(tFromJdTT(2_448_908.5));
    const L = ((e.L % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    expect(L).toBeCloseTo(0.34744919, 6);
    expect(e.B).toBeCloseTo(-0.00000312, 7);
    expect(e.R).toBeCloseTo(0.99760775, 7);
  });
});

import { Ephemeris, moonBodyAxes, selenographic } from '../src/sim/ephem/ephemeris';
import { moonPositionElp } from '../src/sim/ephem/moonElp';
import { norm, sub, scale, dot } from '../src/sim/core/vec3';

describe('mission ephemeris', () => {
  const t0 = tFromJdTT(2_461_500.5); // 2027 March
  const e = new Ephemeris(t0);

  it('interpolates the Moon to well under a metre of the series', () => {
    for (let k = 0; k < 20; k++) {
      const t = t0 + k * 7_777.7;
      expect(norm(sub(e.position(t), moonPositionElp(t)))).toBeLessThan(1);
    }
  });

  it('Moon speed and distance are lunar', () => {
    const v = norm(e.velocity(t0));
    expect(v).toBeGreaterThan(960);
    expect(v).toBeLessThan(1090);
    expect(e.radius / 1000).toBeGreaterThan(356_000);
    expect(e.radius / 1000).toBeLessThan(407_000);
  });

  it('the near side faces the Earth: sub-Earth point within the libration limits', () => {
    for (let k = 0; k < 30; k++) {
      const t = t0 + k * DAY;
      // the Earth's centre seen from the Moon
      const s = selenographic(e, t, scale(e.position(t), 0), 0);
      expect(Math.abs(s.lat) / DEG).toBeLessThan(7.0);
      expect(Math.abs(s.lon) / DEG).toBeLessThan(8.5);
    }
  });

  it('the lunar pole is 1.54° from the ecliptic pole', () => {
    const z = moonBodyAxes(t0).z;
    const eps = 23.4392911 * DEG;
    const eclPole = { x: 0, y: -Math.sin(eps), z: Math.cos(eps) };
    expect(Math.acos(dot(z, eclPole)) / DEG).toBeCloseTo(1.54, 1);
  });
});
