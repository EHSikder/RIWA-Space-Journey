/**
 * Step 4A: the cislunar flight-dynamics core, flown in the full Earth–Moon–Sun ephemeris.
 * Slow solvers (NRHO arrival, relay transfers) are exercised once each with generous timeouts.
 */
import { describe, expect, it } from 'vitest';
import { DEG, MU_EARTH, MU_MOON, R_EARTH, R_MOON } from '../src/sim/core/constants';
import { createRng } from '../src/sim/core/rng';
import { simTimeFromUnixMs } from '../src/sim/core/time';
import { cross, normalize, vec3 } from '../src/sim/core/vec3';
import { Ephemeris } from '../src/sim/ephem/ephemeris';
import { burnDuration, executeBurn, NO_DISPERSION, targetFiniteBurn } from '../src/sim/fdo/burns';
import { dsnBest, stationInertial, sunlight } from '../src/sim/fdo/geometry';
import { navBurn, navCoast, navDsn, navInit, navOptical, navSigma } from '../src/sim/fdo/nav';
import { nrhoWindowFrom, refStateAt, targetNrhoArrival } from '../src/sim/fdo/nrho';
import { elfoRelayPlan, haloReference, lunarOrbitOf, planRelayToHalo } from '../src/sim/fdo/relay';
import { applyImpulse, ARRIVAL, coast, impulseMagnitude, insertionImpulse, lunarRadius, targetFreeReturn, targetMcc, targetTli } from '../src/sim/fdo/targeting';
import { launchAzimuth, lunarWindows, PADS, siteInertial } from '../src/sim/fdo/window';
import { propagateStm } from '../src/sim/orbit/multishoot';
import { haloL2, nrho92, orbitAz, orbitPerilune, TIME_UNIT_DAYS } from '../src/sim/orbit/periodic';

const t0 = simTimeFromUnixMs(Date.UTC(2027, 4, 11));
const eph = new Ephemeris(t0);
const model = { j2: true, moon: eph, sun: (tt: number) => eph.sun(tt), moonHarmonics: false };
const AJ10 = { thrust: 26_700, isp: 316 };

/** A 185 km circular parking orbit in the window's plane, 20° past the pad, 10 minutes after liftoff. */
function parkingOrbit(transferDays: number) {
  const w = lunarWindows(PADS.lc39b, t0, t0 + 86_400, eph, { transferDays })[0];
  const az = launchAzimuth(PADS.lc39b, w.centre, eph, { transferDays });
  const rs = normalize(siteInertial(PADS.lc39b, w.centre));
  const along = cross(az.normal, rs);
  const c = Math.cos(20 * DEG), s = Math.sin(20 * DEG);
  const rhat = normalize(vec3(rs.x * c + along.x * s, rs.y * c + along.y * s, rs.z * c + along.z * s));
  const vhat = cross(az.normal, rhat);
  const r0 = R_EARTH + 185_000, v0 = Math.sqrt(MU_EARTH / r0);
  return { s: Float64Array.of(rhat.x * r0, rhat.y * r0, rhat.z * r0, vhat.x * v0, vhat.y * v0, vhat.z * v0), t: w.centre + 600 };
}

/** A circular polar lunar orbit at altitude alt, at time t; `inPlane` (if given) lies in its plane. */
function polarLunarOrbit(alt: number, t: number, inPlane?: { x: number; y: number; z: number }) {
  const m = eph.position(t), mv = eph.velocity(t);
  const pole = eph.bodyAxes(t).z;
  const xh = inPlane ? normalize(cross(cross(pole, inPlane), pole)) : normalize(cross(pole, vec3(1, 0, 0)));
  const vh = normalize(cross(xh, cross(pole, xh)));
  const r = R_MOON + alt, v = Math.sqrt(MU_MOON / r);
  return Float64Array.of(m.x + xh.x * r, m.y + xh.y * r, m.z + xh.z * r, mv.x + vh.x * v, mv.y + vh.y * v, mv.z + vh.z * v);
}

describe('launch windows', () => {
  it('two lunar windows a day from the Cape, each a few hours', () => {
    const ws = lunarWindows(PADS.lc39b, t0, t0 + 86_400, eph, { transferDays: 3.5 });
    expect(ws.length).toBe(2);
    for (const w of ws) {
      const h = (w.close - w.open) / 3600;
      expect(h).toBeGreaterThan(3.5);
      expect(h).toBeLessThan(6);
      const az = launchAzimuth(PADS.lc39b, w.centre, eph, { transferDays: 3.5 }).az / DEG;
      expect(az).toBeGreaterThan(72);
      expect(az).toBeLessThan(108);
    }
  });
});

describe('three-body orbits', () => {
  it('the 9:2 NRHO: 6.56-day period, perilune ≈ 3 250 km, apolune ≈ 70 000 km', () => {
    const o = nrho92();
    expect(o.period * TIME_UNIT_DAYS).toBeCloseTo(6.562, 2);
    expect(orbitPerilune(o) * 384_400).toBeGreaterThan(3_000);
    expect(orbitPerilune(o) * 384_400).toBeLessThan(3_500);
    expect(orbitAz(o) * 384_400).toBeGreaterThan(65_000);
  });

  it('a Queqiao-like L2 halo: 13 000 km amplitude, ≈ 14.8 days', () => {
    const o = haloL2(13_000 / 384_400);
    expect(orbitAz(o) * 384_400).toBeCloseTo(13_000, -2);
    expect(o.period * TIME_UNIT_DAYS).toBeGreaterThan(14.5);
    expect(o.period * TIME_UNIT_DAYS).toBeLessThan(15.1);
  });

  it('the NRHO converges in the real ephemeris to millimetres', () => {
    const w = nrhoWindowFrom(t0 + 6 * 86_400, model) as unknown as { defect: number };
    expect(w.defect).toBeLessThan(1);
  }, 60_000);
});

describe('translunar targeting', () => {
  it('TLI to a 100 km polar perilune, LOI ≈ 880 m/s into LLO', () => {
    const p0 = parkingOrbit(3.5);
    const tli = targetTli(p0.s, p0.t, model, { kind: 'perilune', rp: lunarRadius(ARRIVAL.llo.periluneAlt), inc: ARRIVAL.llo.inc });
    expect(tli.ok).toBe(true);
    expect(impulseMagnitude(tli.burn)).toBeGreaterThan(3_050);
    expect(impulseMagnitude(tli.burn)).toBeLessThan(3_200);
    const p = tli.enc.perilune!;
    expect((p.rp - R_MOON) / 1000).toBeCloseTo(100, 0);
    expect(p.inc / DEG).toBeCloseTo(90, 1);
    const loi = insertionImpulse(p, 'llo', model);
    expect(loi.dv).toBeGreaterThan(820);
    expect(loi.dv).toBeLessThan(920);
  }, 60_000);

  it('the crew ELFO: 300 × 8 500 km, 12 h, 57.7°, for ≈ 400 m/s', () => {
    const p0 = parkingOrbit(3.5);
    const tli = targetTli(p0.s, p0.t, model, { kind: 'perilune', rp: lunarRadius(ARRIVAL.elfo.periluneAlt), inc: ARRIVAL.elfo.inc });
    expect(tli.ok).toBe(true);
    const p = tli.enc.perilune!;
    const ins = insertionImpulse(p, 'elfo', model);
    expect(ins.dv).toBeLessThan(450);
    const o = lunarOrbitOf(applyImpulse(p.s, ins.burn, model), p.t, eph);
    expect(o.period / 3600).toBeCloseTo(12, 1);
    expect(o.inc / DEG).toBeCloseTo(57.7, 0);
    expect(o.apo / 1000).toBeGreaterThan(8_300);
    expect(o.apo / 1000).toBeLessThan(8_700);
  }, 60_000);

  it('a free return comes back into the entry corridor with no burn', () => {
    const p0 = parkingOrbit(3.5);
    const fr = targetFreeReturn(p0.s, p0.t, model, 50_000);
    expect(fr.ok).toBe(true);
    expect(fr.enc.returnPerigeeAlt! / 1000).toBeGreaterThan(20);
    expect(fr.enc.returnPerigeeAlt! / 1000).toBeLessThan(90);
  }, 120_000);

  it('a midcourse correction cancels a TLI execution error for a few m/s', () => {
    const p0 = parkingOrbit(3.5);
    const goal = { kind: 'perilune' as const, rp: lunarRadius(100_000), inc: ARRIVAL.llo.inc };
    const tli = targetTli(p0.s, p0.t, model, goal);
    // a 0.3 m/s overburn (a realistic TLI cutoff error)
    const bad = { ...tli.burn, prograde: tli.burn.prograde + 0.3 };
    const s1 = applyImpulse(coast(p0.s, p0.t, bad.t, model), bad, model);
    const mcc = targetMcc(s1, bad.t, bad.t + 86_400, model, goal);
    expect(mcc.ok).toBe(true);
    expect(impulseMagnitude(mcc.burn)).toBeLessThan(10);
    expect(Math.abs(mcc.enc.perilune!.rp - goal.rp)).toBeLessThan(2_000);
  }, 120_000);

  it('LOI as a 12-minute AJ10 burn: LOI-1 targeted as flown, then a small LOI-2 circularises (as Apollo)', () => {
    const p0 = parkingOrbit(3.5);
    const tli = targetTli(p0.s, p0.t, model, { kind: 'perilune', rp: lunarRadius(100_000), inc: ARRIVAL.llo.inc });
    const p = tli.enc.perilune!;
    const loi = insertionImpulse(p, 'llo', model);
    const mass = 26_000;
    const dur = burnDuration(loi.dv, mass, AJ10);
    expect(dur / 60).toBeGreaterThan(10);
    const sTli = applyImpulse(coast(p0.s, p0.t, tli.burn.t, model), tli.burn, model);
    const stateAt = (t: number) => coast(sTli, tli.burn.t, t, model);
    // the impulsive plan flown as a centred finite burn: the ship sinks while it brakes
    const naive = executeBurn(stateAt(p.t - dur / 2), mass, loi.burn, AJ10, model, 10_000, NO_DISPERSION);
    const o1 = lunarOrbitOf(naive.s, naive.t, eph);
    expect(o1.peri / 1000).toBeLessThan(60);
    // LOI-1 targeted as flown: the 100 km orbit's energy, as round as one burn can make it
    const aGoal = R_MOON + 100_000;
    const goal = (s: Float64Array, t: number) => {
      const m = eph.position(t), mv = eph.velocity(t);
      const r = Math.hypot(s[0] - m.x, s[1] - m.y, s[2] - m.z), v = Math.hypot(s[3] - mv.x, s[4] - mv.y, s[5] - mv.z);
      const a = 1 / (2 / r - (v * v) / MU_MOON);
      const o = lunarOrbitOf(s, t, eph);
      return [(a - aGoal) / 1e4, (o.apo - o.peri) / 2e4];
    };
    const fb = targetFiniteBurn(stateAt, mass, loi.burn, AJ10, model, 10_000, goal);
    const o2 = lunarOrbitOf(fb.result.s, fb.result.t, eph);
    expect(o2.peri / 1000).toBeGreaterThan(60);
    expect(o2.apo / 1000).toBeLessThan(160);
    expect(fb.result.dv).toBeLessThan(loi.dv * 1.03);
    // LOI-2 at the next apolune: two-body circularisation to the 100 km energy is a few tens of m/s
    const ra = R_MOON + o2.apo, rp = R_MOON + o2.peri;
    const vApo = Math.sqrt(MU_MOON * (2 / ra - 2 / (ra + rp)));
    const loi2 = Math.abs(Math.sqrt(MU_MOON / ra) - vApo);
    expect(loi2).toBeLessThan(40);
  }, 120_000);
});

describe('arrival at the NRHO and RELAY-1 to its station', () => {
  it('Artemis-style arrival: OPF + NRI ≈ 550 m/s, then on the NRHO to the kilometre', () => {
    const p0 = parkingOrbit(4.5);
    const a = targetNrhoArrival(p0.s, p0.t, model);
    expect(a.ok).toBe(true);
    expect(a.totalDv).toBeLessThan(600);
    const p = a.tli.enc.perilune!;
    const atNri = coast(applyImpulse(p.s, a.opf, model), a.opf.t, a.nri.t, model);
    const on = applyImpulse(atNri, a.nri, model);
    for (const d of [1, 3, 6]) {
      const tt = a.nri.t + d * 86_400;
      const x = coast(on, a.nri.t, tt, model), y = refStateAt(a.ref, tt, model);
      expect(Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])).toBeLessThan(1_000);
    }
  }, 180_000);

  it('NRHO → L2 halo: a direct two-burn transfer that stays on the halo', () => {
    const tRel = simTimeFromUnixMs(Date.UTC(2027, 4, 20, 12));
    const halo = haloReference(tRel, model);
    const nrho = nrhoWindowFrom(tRel - 1.5 * 86_400, model);
    const s = refStateAt(nrho, tRel, model);
    const tr = planRelayToHalo(s, tRel, model, halo, 6.56 * 86_400);
    expect(tr.burns.length).toBe(2);
    expect(tr.totalDv).toBeLessThan(700);
    let st: Float64Array = s, tt = tRel;
    for (const b of tr.burns) {
      st = applyImpulse(coast(st, tt, b.t, model), b, model);
      tt = b.t;
    }
    const later = coast(st, tt, tt + 3 * 86_400, model), ref = refStateAt(halo, tt + 3 * 86_400, model);
    expect(Math.hypot(later[0] - ref[0], later[1] - ref[1], later[2] - ref[2])).toBeLessThan(2_000);
  }, 120_000);

  it('crew ELFO → L2 halo goes by a staging orbit (three burns)', () => {
    const tRel = simTimeFromUnixMs(Date.UTC(2027, 4, 20, 12));
    const halo = haloReference(tRel, model);
    const m = eph.position(tRel), mv = eph.velocity(tRel);
    const pole = eph.bodyAxes(tRel).z;
    const xh = normalize(cross(pole, vec3(1, 0, 0)));
    const vh = normalize(cross(xh, cross(pole, xh)));
    const rp = R_MOON + 300_000, a = Math.cbrt((MU_MOON * 43_200 ** 2) / (4 * Math.PI ** 2));
    const v = Math.sqrt(MU_MOON * (2 / rp - 1 / a));
    const s = Float64Array.of(m.x + xh.x * rp, m.y + xh.y * rp, m.z + xh.z * rp, mv.x + vh.x * v, mv.y + vh.y * v, mv.z + vh.z * v);
    const tr = planRelayToHalo(s, tRel, model, halo, 43_200);
    expect(tr.burns.length).toBe(3);
    expect(tr.totalDv).toBeLessThan(650);
  }, 120_000);

  it('the relay ELFO from LLO: 200 × 16 000 km, 24 h', () => {
    const tRel = simTimeFromUnixMs(Date.UTC(2027, 4, 20, 12));
    const s = polarLunarOrbit(100_000, tRel);
    const plan = elfoRelayPlan(s, tRel, model);
    let st: Float64Array = s, tt = tRel;
    for (const b of plan.burns) {
      st = applyImpulse(coast(st, tt, b.t, model), b, model);
      tt = b.t;
    }
    const o = lunarOrbitOf(st, tt, eph);
    expect(plan.totalDv).toBeLessThan(600);
    expect(o.apo / 1000).toBeGreaterThan(15_850);
    expect(o.apo / 1000).toBeLessThan(16_150);
    expect(o.peri / 1000).toBeLessThan(300);
    expect(o.period / 3600).toBeGreaterThan(23);
    expect(o.period / 3600).toBeLessThan(25.5);
  }, 60_000);
});

describe('sunlight and line of sight', () => {
  it('full Sun, umbra and penumbra behind the Earth', () => {
    const sun = eph.sun(t0), moon = eph.position(t0);
    const u = normalize(sun);
    const r = R_EARTH + 400_000;
    expect(sunlight(vec3(u.x * r, u.y * r, u.z * r), sun, moon)).toBe(1);
    expect(sunlight(vec3(-u.x * r, -u.y * r, -u.z * r), sun, moon)).toBe(0);
    // grazing the shadow edge: partly lit
    const side = normalize(cross(u, vec3(0, 0, 1)));
    let partial = false;
    for (let k = -2000; k <= 2000 && !partial; k += 2) {
      const off = R_EARTH + k * 100;
      const p = vec3(-u.x * 1e7 + side.x * off, -u.y * 1e7 + side.y * off, -u.z * 1e7 + side.z * off);
      const f = sunlight(p, sun, moon);
      partial = f > 0.05 && f < 0.95;
    }
    expect(partial).toBe(true);
  });

  it('a 100 km polar LLO with the Sun in its plane: ≈ 45 min eclipse, Earth hidden ≈ 40% of each orbit', () => {
    let s: Float64Array = polarLunarOrbit(100_000, t0, normalize(eph.sun(t0)));
    let dark = 0, hidden = 0;
    const dt = 30, n = Math.round(7080 / dt);
    for (let k = 0; k < n; k++) {
      const t = t0 + k * dt;
      const p = vec3(s[0], s[1], s[2]), moon = eph.position(t);
      if (sunlight(p, eph.sun(t), moon) < 0.5) dark += dt;
      if (!dsnBest(p, t, moon)) hidden += dt;
      s = coast(s, t, t + dt, model);
    }
    expect(dark / 60).toBeGreaterThan(40);
    expect(dark / 60).toBeLessThan(48);
    // hidden by the Moon or below every DSN mask
    expect(hidden / 7080).toBeGreaterThan(0.25);
    expect(hidden / 7080).toBeLessThan(0.6);
  }, 60_000);

  it('the DSN keeps the Moon in view round the clock', () => {
    let seen = 0;
    for (let h = 0; h < 48; h++) {
      const t = t0 + h * 3600;
      const m = eph.position(t);
      // a point 20 000 km beside the Moon (never behind it as seen from Earth)
      const side = normalize(cross(m, vec3(0, 0, 1)));
      const p = vec3(m.x + side.x * 2e7, m.y + side.y * 2e7, m.z + side.z * 2e7);
      if (dsnBest(p, t, m)) seen++;
    }
    expect(seen).toBe(48);
  });
});

describe('navigation', () => {
  it('a coast grows the uncertainty, a DSN pass shrinks it, a burn adds to it', () => {
    const rng = createRng(7);
    const p0 = parkingOrbit(3.5);
    const tli = targetTli(p0.s, p0.t, model, { kind: 'perilune', rp: lunarRadius(100_000), inc: ARRIVAL.llo.inc });
    let truth = applyImpulse(coast(p0.s, p0.t, tli.burn.t, model), tli.burn, model);
    let t = tli.burn.t;
    let nav = navInit(1_000, 1, rng);
    const before = navSigma(nav);
    // one day of coast with the true state-transition matrix
    const { s, phi } = propagateStm(truth, t, t + 86_400, model);
    nav = navCoast(nav, phi, 86_400, rng);
    truth = s;
    t += 86_400;
    const coasted = navSigma(nav);
    expect(coasted.pos).toBeGreaterThan(before.pos * 10);
    // a two-hour pass from the best station, a point every 10 minutes
    for (let k = 0; k < 12; k++) {
      const { s: s2, phi: f2 } = propagateStm(truth, t, t + 600, model);
      nav = navCoast(nav, f2, 600, rng);
      truth = s2;
      t += 600;
      const sv = dsnBest(vec3(truth[0], truth[1], truth[2]), t, eph.position(t));
      if (sv) nav = navDsn(nav, truth, stationInertial(sv.station, t).r, rng);
    }
    const tracked = navSigma(nav);
    expect(tracked.pos).toBeLessThan(coasted.pos / 10);
    expect(Math.hypot(nav.e[0], nav.e[1], nav.e[2])).toBeLessThan(5 * tracked.pos + 100);
    // optical fix on the Moon also pins the cross-track position
    const opt = navOptical(nav, truth, eph.position(t), rng);
    expect(navSigma(opt).pos).toBeLessThanOrEqual(tracked.pos + 1e-6);
    const burned = navBurn(nav, vec3(0, 50, 0), rng);
    expect(navSigma(burned).vel).toBeGreaterThan(tracked.vel);
  }, 60_000);
});
