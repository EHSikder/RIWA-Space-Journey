import { describe, expect, it } from 'vitest';
import { ORION_REFERENCE } from '../src/sim/design/design';
import { atmosphere } from '../src/sim/ascent/atmosphere';
import { AscentSim, defaultPlan, designPitchProgram, type AscentConfig, type FailureSpec } from '../src/sim/ascent/flight';
import { spacecraftFromDesign } from '../src/sim/ascent/stack';
import { curveIntegral, solidThrustVac, VEHICLES } from '../src/sim/ascent/vehicles';
import { windProfile } from '../src/sim/ascent/winds';
import type { LaunchVehicleId } from '../src/sim/design/catalog';

const G0 = 9.806_65;
const designs: Partial<Record<LaunchVehicleId, number>> = {};

function config(vehicleId: LaunchVehicleId = 'sls_b1', failures: FailureSpec[] = [], extraKg = 0): AscentConfig {
  const sc = spacecraftFromDesign({ ...ORION_REFERENCE, launchVehicle: vehicleId });
  sc.smDryKg += extraKg;
  const cfg: AscentConfig = { vehicleId, spacecraft: sc, plan: defaultPlan(vehicleId), winds: windProfile(7, 3), failures, defects: [], autoAbort: true, redundancy: 2 };
  cfg.plan.kickDeg = (designs[vehicleId] ??= designPitchProgram(cfg).kickDeg);
  return cfg;
}

/** Fly until orbit, loss, or the abort capsule has landed. */
function fly(sim: AscentSim, limit = 9_000) {
  while (sim.t < limit) {
    if (sim.phase === 'orbit') break;
    if (sim.abort && (sim.abort.outcome || sim.abort.phase === 'orbit')) break;
    if (sim.phase === 'lost' && !sim.abort) break;
    sim.advance(sim.phase === 'coast' ? 20 : 1);
  }
  return sim;
}

describe('US Standard Atmosphere 1976', () => {
  it('matches the published table', () => {
    const cases: [number, number, number][] = [
      [0, 101_325, 1.225],
      // geometric altitudes (USSA76 Table I)
      [11_000, 22_700, 0.3648],
      [20_000, 5_529.3, 0.088_91],
      [32_000, 889.06, 0.013_555],
      [50_000, 79.779, 1.0269e-3],
      [80_000, 1.0524, 1.846e-5],
    ];
    for (const [h, p, rho] of cases) {
      const a = atmosphere(h);
      expect(a.pressure / p).toBeCloseTo(1, 2);
      expect(a.density / rho).toBeCloseTo(1, 2);
    }
    expect(atmosphere(100_000).density / 5.604e-7).toBeCloseTo(1, 3);
    expect(atmosphere(1_200_000).density).toBe(0);
  }, 60_000);
});

describe('vehicle data', () => {
  it('solid motor traces carry exactly the propellant impulse', () => {
    const srb = VEHICLES.sls_b1.stages[0];
    let impulse = 0;
    for (let t = 0; t < 126; t += 0.01) impulse += solidThrustVac(srb, t + 0.005) * 0.01;
    expect(impulse / (srb.propKg * srb.engine.ispVac * G0)).toBeCloseTo(1, 2);
    expect(curveIntegral(srb.thrustCurve!)).toBeGreaterThan(90);
    const peak = Math.max(...Array.from({ length: 127 }, (_, t) => solidThrustVac(srb, t)));
    expect(peak / 16e6).toBeGreaterThan(0.97);
    expect(peak / 16e6).toBeLessThan(1.06);
  }, 60_000);

  it('SLS Block 1 liftoff mass and thrust match NASA figures', () => {
    const sim = new AscentSim(config());
    expect(sim.mp.mass / 2.61e6).toBeCloseTo(1, 1);
    sim.advance(13);
    const thrust = sim.engines.reduce((a, e) => a + e.thrust, 0);
    expect(thrust / 39.1e6).toBeGreaterThan(0.88);
    expect(thrust / 39.1e6).toBeLessThan(1.08);
  }, 60_000);
});

describe('6-DOF ascent', () => {
  it('the day-of-launch pitch program reaches staging at the planned flight-path angle in any wind', () => {
    for (const [seed, month] of [[1, 1], [3, 7], [7, 3]]) {
      const sc = spacecraftFromDesign(ORION_REFERENCE);
      const d = designPitchProgram({ vehicleId: 'sls_b1', spacecraft: sc, plan: defaultPlan('sls_b1'), winds: windProfile(seed, month), failures: [], defects: [], autoAbort: true, redundancy: 2 });
      expect(Math.abs(d.gammaDeg - 20)).toBeLessThan(1.5);
      expect(d.altitudeKm).toBeGreaterThan(40);
      expect(d.altitudeKm).toBeLessThan(60);
    }
  }, 60_000);

  it('SLS flies the Artemis I profile into a 185 km parking orbit', () => {
    const sim = fly(new AscentSim(config()));
    const ev = (k: string) => sim.events.find((e) => e.kind === k);
    expect(sim.phase).toBe('orbit');
    expect(ev('sep')!.t).toBeGreaterThan(128);
    expect(ev('sep')!.t).toBeLessThan(136);
    const maxQ = ev('maxq')!;
    expect(maxQ.t).toBeGreaterThan(50);
    expect(maxQ.t).toBeLessThan(85);
    const tl = sim.telemetry();
    expect(tl.maxQ).toBeGreaterThan(25_000);
    expect(tl.maxQ).toBeLessThan(45_000);
    expect(tl.maxG).toBeLessThan(4);
    const meco = ev('meco')!;
    expect(meco.t).toBeGreaterThan(440);
    expect(meco.t).toBeLessThan(500);
    expect(tl.orbit.perigeeKm).toBeGreaterThan(180);
    expect(tl.orbit.perigeeKm).toBeLessThan(195);
    expect(tl.orbit.apogeeKm).toBeGreaterThan(1_700);
    expect(tl.orbit.inclinationDeg).toBeCloseTo(28.5, 0);
    expect(sim.crewLost).toBe(false);
  }, 60_000);

  it('is deterministic for the same seed', () => {
    const a = new AscentSim(config());
    const b = new AscentSim(config());
    a.advance(200);
    b.advance(200);
    expect(a.r).toEqual(b.r);
  }, 60_000);

  it('an overweight stack cannot reach orbit', () => {
    const sim = new AscentSim(config('sls_b1', [], 25_000));
    sim.advance(160);
    expect(sim.events.some((e) => e.text.includes('shortfall'))).toBe(true);
  }, 60_000);

  it('Falcon Heavy reaches a circular parking orbit inside the crew g limit', () => {
    const sim = fly(new AscentSim(config('falcon_heavy')));
    expect(sim.phase).toBe('orbit');
    const tl = sim.telemetry();
    expect(tl.orbit.perigeeKm).toBeGreaterThan(175);
    expect(tl.maxG).toBeLessThan(3.6);
  }, 60_000);

  it('survives a late core engine-out on closed-loop guidance', () => {
    const sim = fly(new AscentSim(config('sls_b1', [{ kind: 'engineOut', t: 330, engine: 1 }])));
    expect(sim.crewLost).toBe(false);
    expect(sim.events.some((e) => e.text.includes('Core engine shutdown'))).toBe(true);
    expect(sim.phase === 'orbit' || sim.abort?.outcome === 'orbit').toBe(true);
  }, 60_000);
});

describe('aborts', () => {
  it('a booster case breach triggers the abort system and the crew splashes down', () => {
    const sim = fly(new AscentSim(config('sls_b1', [{ kind: 'boosterBreach', t: 40 }])));
    expect(sim.abortMode).toBe('las');
    expect(sim.crewLost).toBe(false);
    expect(sim.abort!.landing!.water).toBe(true);
    expect(sim.abort!.peakG).toBeLessThan(15);
    expect(['safe', 'land']).toContain(sim.abort!.outcome);
  }, 60_000);

  it('a pad abort carries the crew clear and, in calm air, lands in the ocean', () => {
    const calm = { ...windProfile(7, 3), layers: [{ hKm: 0, speed: 0, fromDeg: 0 }, { hKm: 80, speed: 0, fromDeg: 0 }], shear: [] };
    const sim = new AscentSim({ ...config(), winds: calm });
    sim.advance(5);
    expect(sim.triggerAbort('las')).toBe('las');
    fly(sim);
    expect(sim.abort!.outcome).toBe('safe');
    expect(sim.abort!.peakG).toBeGreaterThan(5);
    expect(sim.abort!.peakG).toBeLessThan(15);
  }, 60_000);

  it('after the tower is gone an entry abort lands in the Atlantic', () => {
    const sim = new AscentSim(config());
    sim.advance(300);
    expect(sim.availableAborts().las).toBe(false);
    expect(sim.availableAborts().entry).toBe(true);
    sim.triggerAbort('entry');
    fly(sim);
    expect(sim.abort!.landing!.water).toBe(true);
    expect(sim.abort!.outcome).not.toBe('lost');
  }, 60_000);

  it('abort to orbit becomes available late in the core burn', () => {
    const sim = new AscentSim(config());
    sim.advance(200);
    expect(sim.availableAborts().ato).toBe(false);
    sim.advance(260);
    expect(sim.availableAborts().ato).toBe(true);
  }, 60_000);
});

describe('from the integration center to the pad', () => {
  it('builds a launch-day setup from a career save, with the build defects that escaped the tests', async () => {
    const { useGame } = await import('../src/game/store');
    const { setupFromCareer } = await import('../src/launch/fromCareer');
    const g = useGame.getState();
    g.newGame('guided');
    const s = useGame.getState();
    s.ait.defects.push({ id: 'd1', item: 'sm.engine', sn: 1, kind: 'demate', sev: 0.6, found: false, fixed: false, by: 'player', at: 0 });
    const setup = setupFromCareer(useGame.getState());
    expect(setup.source).toBe('career');
    expect(setup.defects.some((d) => d.trigger === 'liftoff')).toBe(true);
    expect(setup.month).toBeGreaterThanOrEqual(1);
    const sim = new AscentSim({ vehicleId: setup.design.launchVehicle, spacecraft: spacecraftFromDesign(setup.design, setup.cgOffset), plan: defaultPlan(setup.design.launchVehicle), winds: windProfile(setup.seed, setup.month), failures: [], defects: setup.defects, autoAbort: true, redundancy: 2 });
    sim.advance(10);
    expect(sim.events.some((e) => e.kind === 'defect')).toBe(true);
  }, 60_000);
});
