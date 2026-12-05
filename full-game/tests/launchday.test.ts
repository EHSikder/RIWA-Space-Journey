import { describe, expect, it } from 'vitest';
import {
  BUILT_INS, CALL_TO_STATIONS, completeGate, gateDone, newCount, openGates, recycle, setLate, signFd, stepCount, WINDOW_H, type CountState, type FdResult,
} from '../src/game/launchday/countdown';
import { violations, weatherAt } from '../src/game/launchday/weather';
import { ORION_REFERENCE } from '../src/sim/design/design';
import { dayWinds, runFlightDynamics } from '../src/launch/flightDynamics';
import type { LaunchSetup } from '../src/launch/launchState';

const GO_FD: FdResult = { kickDeg: 10, gammaDeg: 20, maxQ: 34_000, peakQAlpha: 1, qAlphaLimit: 2, margin: 0.5, go: true };
const DAY = Date.UTC(2027, 2, 12, 19, 0, 0);

/** A window whose weather is acceptable from start to end (search seeds). */
function goodSeed(month: number, open: number): number {
  for (let seed = 1; seed < 500; seed++) {
    let ok = true;
    for (let t = open - 15 * 60_000; t <= open + WINDOW_H * 3_600_000; t += 5 * 60_000) if (violations(weatherAt(seed, 1, month, t)).length) { ok = false; break; }
    if (ok) return seed;
  }
  throw new Error('no good-weather seed');
}

/** A perfect crew: every gate done the moment it opens. */
function run(s: CountState, opts: { skip?: string[]; minutes?: number } = {}): CountState {
  for (let i = 0; i < 20_000 && s.phase === 'count'; i++) {
    s = stepCount(s, (opts.minutes ?? 1) * 60_000).s;
    for (const g of openGates(s)) {
      if (opts.skip?.includes(g.id)) continue;
      s = g.id === 'fd' ? signFd(s, GO_FD) : completeGate(s, g.id);
    }
    if (s.balloonDue) s = setLate(s, GO_FD);
  }
  return s;
}

describe('countdown', () => {
  const month = 3;
  const seed = goodSeed(month, DAY);
  const fresh = () => newCount({ vehicle: 'sls_b1', callsign: 'Orion', seed, month, windowOpen: DAY });

  it('plans the built-in holds so that T-0 falls at the window opening', () => {
    const s = fresh();
    expect(s.t).toBe(CALL_TO_STATIONS);
    const span = -CALL_TO_STATIONS * 1000 + BUILT_INS.reduce((a, b) => a + b.minutes * 60_000, 0);
    expect(DAY - s.utc).toBe(span);
    expect(s.release.h10).toBe(DAY - 10 * 60_000);
  });

  it('a perfect crew in good weather reaches the hand-off on time', () => {
    const s = run(fresh());
    expect(s.phase).toBe('handoff');
    // hand-off at T-40 s, at the window opening
    expect(Math.abs(s.utc + 40_000 - DAY)).toBeLessThan(2 * 60_000);
    expect(s.tanked).toBe(true);
    expect(s.hatch && s.caaRetracted).toBe(true);
    expect(s.log.some((l) => /Call to stations/.test(l.text))).toBe(true);
    expect(s.log.some((l) => /GO for tanking/.test(l.text))).toBe(true);
  });

  it('holds the count when the crew is late, and resumes when the job is done', () => {
    let s = fresh();
    for (let i = 0; i < 6000 && !(s.hold?.kind === 'gate'); i++) {
      s = stepCount(s, 60_000).s;
      // never sign the trajectory
    }
    expect(s.hold?.id).toBe('fd');
    expect(s.t).toBe(-20 * 3600);
    const t = s.t;
    s = stepCount(s, 30 * 60_000).s;
    expect(s.t).toBe(t);
    s = signFd(s, GO_FD);
    s = stepCount(s, 5 * 60_000).s;
    expect(s.hold).toBeNull();
    expect(s.t).toBeGreaterThan(t);
  });

  it('a mistake in a check costs an unplanned hold', () => {
    let s = fresh();
    s = signFd(s, GO_FD);
    s = completeGate(s, 'rest', [{ text: 'Suit pressure decay out of limits', minutes: 20 }]);
    expect(s.hold?.kind).toBe('issue');
    const t = s.t;
    s = stepCount(s, 19 * 60_000).s;
    expect(s.t).toBe(t);
    s = stepCount(s, 3 * 60_000).s;
    expect(s.hold).toBeNull();
  });

  it('scrubs when the weather stays bad through the window, and recycles a day or two later', () => {
    // find a day with a long violation over the window
    let bad = -1;
    for (let sd = 1; sd < 800 && bad < 0; sd++) {
      let all = true;
      for (let t = DAY - 15 * 60_000; t <= DAY + WINDOW_H * 3_600_000; t += 10 * 60_000) if (!violations(weatherAt(sd, 1, 7, t)).length) { all = false; break; }
      if (all) bad = sd;
    }
    expect(bad).toBeGreaterThan(0);
    const s = run(newCount({ vehicle: 'sls_b1', callsign: 'Orion', seed: bad, month: 7, windowOpen: DAY }));
    expect(s.phase).toBe('scrubbed');
    expect(s.costM).toBeGreaterThan(0);
    const r = recycle(s);
    expect(r.phase).toBe('count');
    expect(r.attempt).toBeGreaterThan(s.attempt);
    expect(r.windowOpen - s.windowOpen).toBeGreaterThanOrEqual(24 * 3_600_000);
    expect(gateDone(r, 'fd')).toBe(false);
    expect(r.scrubs).toHaveLength(1);
  });
});

describe('launch weather', () => {
  it('summer afternoons build storms far more often than winter mornings', () => {
    let summer = 0;
    let winter = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const pm = Date.UTC(2027, 6, 10, 21, 0, 0);
      const am = Date.UTC(2027, 0, 10, 14, 0, 0);
      if (violations(weatherAt(seed, 1, 7, pm)).some((v) => v.rule === 'cumulus' || v.rule === 'anvil' || v.rule === 'lightning')) summer++;
      if (violations(weatherAt(seed, 1, 1, am)).some((v) => v.rule === 'cumulus' || v.rule === 'anvil' || v.rule === 'lightning')) winter++;
    }
    expect(summer).toBeGreaterThan(winter * 2);
    expect(summer).toBeGreaterThan(40);
  });

  it('is deterministic for a seed', () => {
    const a = weatherAt(42, 1, 5, DAY);
    const b = weatherAt(42, 1, 5, DAY);
    expect(a).toEqual(b);
  });
});

describe('flight dynamics desk', () => {
  const setup = { source: 'career', mode: 'guided', design: ORION_REFERENCE, cgOffset: [0, 0], seed: 1, month: 1, utcMs: DAY, failures: [], defects: [] } as LaunchSetup;

  it('designs the pitch-over for the day and reads the load margin', () => {
    const winds = dayWinds(7, 1, 1, 'forecast');
    const { plan, result } = runFlightDynamics(setup, winds);
    expect(plan.kickDeg).toBeGreaterThan(2);
    expect(plan.kickDeg).toBeLessThan(25);
    expect(result.gammaDeg).toBeGreaterThan(15);
    expect(result.peakQAlpha).toBeGreaterThan(0);
    expect(result.margin).toBeLessThan(1);
    expect(result.go).toBe(result.margin >= 0);
  }, 30_000);

  it('the late balloon differs from the forecast', () => {
    const f = dayWinds(7, 1, 1, 'forecast');
    const l = dayWinds(7, 1, 1, 'late');
    expect(l.jetSpeed).not.toBeCloseTo(f.jetSpeed, 3);
  });
});
