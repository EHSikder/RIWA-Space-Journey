import { describe, expect, it } from 'vitest';
import { ORION_REFERENCE } from '../src/sim/design/design';
import { HE_AMBIENT_C, loadChecks, loadTargets, settledPressure, stepHe, usablePropellant, type HeFill } from '../src/game/site/loads';
import { cartRule, disconnectSpills, leakIsFire, newSite, PURGE_MIN_OK } from '../src/game/site/siteRules';
import { newRollout, pathAt, rolloutPath, stepRollout, TILT_LIMIT, type RolloutState } from '../src/launch/rollout';
import { setPad } from '../src/launch/frame';
import { setupSpacecraft, type LaunchSetup } from '../src/launch/launchState';
import { spacecraftFromDesign } from '../src/sim/ascent/stack';

const none = { throttle: 0, steer: 0, level: 0, erect: false };

function drive(r: RolloutState, guided: boolean, inp = none, maxH = 48): RolloutState {
  for (let t = 0; t < maxH * 3600 && r.phase !== 'done'; t += 2) r = stepRollout(r, 2, guided, inp);
  return r;
}

describe('launch-site loads', () => {
  const t = loadTargets(ORION_REFERENCE);

  it('splits the propellant at the mixture ratio', () => {
    expect(t.oxKg / t.fuelKg).toBeCloseTo(t.ratio, 6);
    expect(t.fuelKg + t.oxKg).toBeCloseTo(ORION_REFERENCE.propellantKg, 3);
  });

  it('strands the excess of whichever propellant is over-loaded', () => {
    const exact = usablePropellant(t, { fuelKg: t.fuelKg, oxKg: t.oxKg });
    expect(exact.strandedKg).toBeCloseTo(0, 6);
    const rich = usablePropellant(t, { fuelKg: t.fuelKg * 1.05, oxKg: t.oxKg });
    expect(rich.usableKg).toBeCloseTo(t.fuelKg + t.oxKg, 3);
    expect(rich.strandedKg).toBeCloseTo(t.fuelKg * 0.05, 3);
    const lean = usablePropellant(t, { fuelKg: t.fuelKg, oxKg: t.oxKg * 0.9 });
    expect(lean.usableKg).toBeLessThan(t.fuelKg + t.oxKg * 0.9);
    expect(lean.strandedKg).toBeGreaterThan(0);
  });

  it('grades every load against its tolerance', () => {
    const checks = loadChecks(t, { fuelKg: t.fuelKg * 1.001, oxKg: t.oxKg * 1.01, heMpa: 35.2, hePeakC: 40 });
    const by = Object.fromEntries(checks.map((c) => [c.key, c.status]));
    expect(by.fuel).toBe('good');
    expect(by.ox).toBe('waiver');
    expect(by.he).toBe('good');
    expect(by.nh3).toBe('missing');
    const hot = loadChecks(t, { heMpa: 35, hePeakC: 70 }).find((c) => c.key === 'he')!;
    expect(hot.status).toBe('bad');
  });

  it('heats the helium bottle on a fast fill, which then settles short', () => {
    const fill = (rate: number): HeFill => {
      let s: HeFill = { p: 0, T: HE_AMBIENT_C, peak: HE_AMBIENT_C };
      while (s.p < 35) s = stepHe(s, rate, 1);
      return s;
    };
    const fast = fill(3);
    const slow = fill(0.3);
    expect(fast.peak).toBeGreaterThan(slow.peak + 10);
    expect(settledPressure(fast)).toBeLessThan(settledPressure(slow));
    expect(settledPressure(slow)).toBeGreaterThan(33);
  });
});

describe('hazardous servicing rules', () => {
  it('lets one propellant in at a time and warns about residue', () => {
    const s = newSite();
    expect(cartRule(s, true, false)).toEqual({ block: null, warn: null });
    expect(cartRule(s, true, true).warn).toMatch(/Both propellants/);
    const afterFuel = { ...s, carts: { fuel: false, ox: false }, decon: false };
    expect(cartRule(afterFuel, false, true).warn).toMatch(/decontaminated/);
  });

  it('turns a leak into a fire when the other propellant is present', () => {
    const s = newSite();
    expect(leakIsFire({ ...s, carts: { fuel: true, ox: false } }, 'fuel')).toBe(false);
    expect(leakIsFire({ ...s, carts: { fuel: true, ox: true } }, 'fuel')).toBe(true);
    expect(leakIsFire({ ...s, carts: { fuel: false, ox: true }, decon: false }, 'ox')).toBe(true);
  });

  it('spills far more often after a short purge', () => {
    let short = 0, full = 0;
    for (let seed = 0; seed < 400; seed++) {
      if (disconnectSpills(seed, 5, 'fuel')) short++;
      if (disconnectSpills(seed, PURGE_MIN_OK, 'fuel')) full++;
    }
    expect(short).toBeGreaterThan(300);
    expect(full).toBeLessThan(30);
  });
});

describe('rollout', () => {
  it('climbs the ramp from the ground to the pad deck with eased grades', () => {
    setPad('lc39b');
    const p = rolloutPath('sls_b1');
    expect(pathAt(p, 0).y).toBeCloseTo(-13, 6);
    expect(pathAt(p, p.length).y).toBeCloseTo(0, 6);
    expect(pathAt(p, p.rampStart + 1).slope).toBeLessThan(0.01);
    const mid = pathAt(p, (p.rampStart + p.length) / 2);
    expect(Math.tan(mid.slope)).toBeGreaterThan(0.04);
    expect(Math.tan(mid.slope)).toBeLessThan(0.06);
    // the last segment heads due north up the ramp
    expect(Math.abs(pathAt(p, p.length - 1).heading)).toBeLessThan(1e-6);
  });

  it('guided crawler: arrives level, sets down, about five hours, no incidents', () => {
    setPad('lc39b');
    let r = newRollout('sls_b1');
    let maxTilt = 0;
    while (r.phase !== 'done' && r.t < 48 * 3600) {
      r = stepRollout(r, 2, true, none);
      if (r.phase === 'drive') maxTilt = Math.max(maxTilt, Math.abs(r.tilt));
    }
    expect(r.phase).toBe('done');
    expect(r.incidents).toEqual([]);
    expect(r.setDown).toBe(1);
    expect(maxTilt).toBeLessThan(TILT_LIMIT);
    expect(r.t / 3600).toBeGreaterThan(3);
    expect(r.t / 3600).toBeLessThan(8);
  });

  it('expert crawler that never levels tilts the stack on the ramp and is stopped', () => {
    setPad('lc39b');
    const r = drive(newRollout('sls_b1'), false, { throttle: 1, steer: 0, level: 0, erect: false });
    expect(r.incidents.some((i) => /Tilt/.test(i))).toBe(true);
    expect(r.stops).toBeGreaterThan(0);
  });

  it('Falcon Heavy is raised vertical at the pad; Vulcan rolls in on its rails', () => {
    setPad('lc39a');
    const te = drive(newRollout('falcon_heavy'), true);
    expect(te.phase).toBe('done');
    expect(te.erect).toBe(90);
    setPad('slc41');
    const rail = drive(newRollout('vulcan_vc6'), true);
    expect(rail.phase).toBe('done');
    expect(rail.incidents).toEqual([]);
  });
});

describe('loads carry into the flight', () => {
  it('flies the usable propellant and carries the stranded part as dead mass', () => {
    const base = spacecraftFromDesign(ORION_REFERENCE);
    const setup = { design: ORION_REFERENCE, cgOffset: [0, 0], loaded: { propKg: 8000, strandedKg: 120 } } as unknown as LaunchSetup;
    const sc = setupSpacecraft(setup);
    expect(sc.smPropKg).toBe(8000);
    expect(sc.smDryKg).toBeCloseTo(base.smDryKg + 120, 6);
  });
});
