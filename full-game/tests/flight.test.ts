/**
 * Step 4C: the flight simulation the scene runs, the path predictor and the display-unit keys.
 */
import { describe, expect, it } from 'vitest';
import { R_EARTH, R_MOON } from '../src/sim/core/constants';
import { loadTargets } from '../src/game/site/loads';
import { ORION_REFERENCE } from '../src/sim/design/design';
import { applyImpulse, coast, targetTli } from '../src/sim/fdo/targeting';
import { DU_H, DU_W, hitDu } from '../src/flight/displays';
import { parkingOrbit } from '../src/flight/flightState';
import { FlightSim } from '../src/flight/flightSim';
import { predictPath } from '../src/flight/predict';

const DAY_MS = Date.UTC(2027, 4, 11);

function makeSim() {
  const d = ORION_REFERENCE;
  const lt = loadTargets(d);
  const p = parkingOrbit(DAY_MS, 3.5);
  return new FlightSim({
    design: d, t: p.t, s: p.s, massKg: 26_000, propellantKg: d.propellantKg,
    loaded: { o2Kg: lt.o2Kg, n2Kg: lt.n2Kg, waterKg: lt.waterKg }, seed: 7, defects: [], events: [], durationS: 10 * 86_400,
  });
}

describe('the flight simulation', () => {
  it('coasts the parking orbit under warp and runs the systems: a quiet ship', () => {
    const sim = makeSim();
    for (let k = 0; k < 600; k++) sim.advance(30); // five hours at 30 s per frame
    const r = Math.hypot(sim.s[0], sim.s[1], sim.s[2]);
    expect((r - R_EARTH) / 1000).toBeGreaterThan(150);
    expect((r - R_EARTH) / 1000).toBeLessThan(230);
    expect(sim.last).not.toBeNull();
    expect(sim.sys.alarms.map((a) => a.id)).toEqual([]);
    expect(sim.met).toBeCloseTo(5 * 3600, 0);
    expect(sim.dvRemaining()).toBeGreaterThan(1000);
  });

  it('the crew plan and the failures come from the design and the seed', () => {
    const a = makeSim(), b = makeSim();
    expect(a.timeline.filter((x) => x.kind === 'sleep').length).toBeGreaterThanOrEqual(9);
    expect(a.failures).toEqual(b.failures);
  });
});

describe('the predicted path', () => {
  it('a parking orbit closes on itself; a TLI arc reaches the Moon', () => {
    const sim = makeSim();
    const park = predictPath(sim.s, sim.t, sim.model, 1);
    expect(park.impact).toBeNull();
    const n = park.inertial.length / 3;
    for (let i = 0; i < n; i++) expect(Math.hypot(park.inertial[i * 3], park.inertial[i * 3 + 1], park.inertial[i * 3 + 2])).toBeLessThan(R_EARTH + 300_000);
    const tli = targetTli(sim.s, sim.t, sim.model, { kind: 'perilune', rp: R_MOON + 100_000, inc: Math.PI / 2 });
    const s1 = applyImpulse(coast(sim.s, sim.t, tli.burn.t, sim.model), tli.burn, sim.model);
    const out = predictPath(s1, tli.burn.t, sim.model, 4);
    let closest = Infinity;
    for (let i = 0; i < out.inertial.length / 3; i++) {
      const t = out.t0 + i * out.dt;
      const m = sim.ephem.position(t);
      closest = Math.min(closest, Math.hypot(out.inertial[i * 3] - m.x, out.inertial[i * 3 + 1] - m.y, out.inertial[i * 3 + 2] - m.z));
    }
    // sampled every half hour, so the closest sample is near, not at, the 100 km perilune
    expect(closest).toBeLessThan(R_MOON + 6_000_000);
    // in the rotating frame the Moon stays put at the mean distance: the arc ends near x ≈ 384 400 km
    const last = out.rotating.length - 3;
    expect(out.rotating[last] / 1000).toBeGreaterThan(300_000);
  }, 60_000);
});

describe('display-unit keys', () => {
  it('the top row selects pages, the bottom row the page keys, the last bottom key zooms', () => {
    const top = (x: number) => hitDu('flight', 0, null, x / DU_W, 1 - 20 / DU_H);
    expect(top(10)).toEqual({ kind: 'page', page: 'flight' });
    expect(top(DU_W - 10)).toEqual({ kind: 'page', page: 'cw' });
    const bottom = (page: Parameters<typeof hitDu>[0], x: number) => hitDu(page, 0, null, x / DU_W, 20 / DU_H);
    expect(bottom('flight', 10)).toEqual({ kind: 'soft', id: 'att:sun' });
    expect(bottom('sys', DU_W / 8 + 10)).toEqual({ kind: 'soft', id: 'sys:1' });
    expect(bottom('cw', DU_W - 10)).toEqual({ kind: 'soft', id: 'zoom' });
    expect(bottom('relay', DU_W / 2)).toBeNull();
    expect(hitDu('flight', 0, null, 0.5, 0.5)).toBeNull();
  });
});
