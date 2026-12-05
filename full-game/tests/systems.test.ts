/**
 * Step 4B: the ship's systems in flight, driven by the reference design and analytic orbits.
 */
import { describe, expect, it } from 'vitest';
import { MU_EARTH, R_EARTH, R_MOON } from '../src/sim/core/constants';
import { createRng } from '../src/sim/core/rng';
import { simTimeFromUnixMs } from '../src/sim/core/time';
import { cross, normalize, vec3, type Vec3 } from '../src/sim/core/vec3';
import { computeBudgets } from '../src/sim/design/budgets';
import { ORION_REFERENCE, type Design } from '../src/sim/design/design';
import { LUNAR_ORBITS } from '../src/sim/design/mission';
import { Ephemeris } from '../src/sim/ephem/ephemeris';
import { loadTargets } from '../src/game/site/loads';
import { linkNow, linkSpec } from '../src/sim/systems/comms';
import { activityAt, buildTimeline, type MissionEvent } from '../src/sim/systems/crew';
import { acknowledge, masterAlarm } from '../src/sim/systems/cw';
import { changeCanister } from '../src/sim/systems/eclss';
import { effectsAt, failureSchedule, NO_EFFECTS, type Effects, type Failure } from '../src/sim/systems/failures';
import { backgroundDoseRate, eventDoseRate, solarEvents } from '../src/sim/systems/radiation';
import { systemsSpec, systemsStart, systemsStep, type SystemsEnv } from '../src/sim/systems/vehicle';

const t0 = simTimeFromUnixMs(Date.UTC(2027, 4, 15));
const eph = new Ephemeris(t0);
const SUN = eph.sun(t0), MOON = eph.position(t0);
const H = 3600, DAY = 86_400;

const setup = (patch: Partial<Design> = {}) => {
  const d = { ...ORION_REFERENCE, ...patch };
  const lt = loadTargets(d);
  const spec = systemsSpec(d, { o2Kg: lt.o2Kg, n2Kg: lt.n2Kg, waterKg: lt.waterKg });
  return { d, spec, st: systemsStart(spec, d, t0) };
};

/** A circular orbit about the Moon at altitude alt, the Sun in its plane (worst-case eclipses). */
function lunarOrbitAt(alt: number, t: number): Vec3 {
  const r = R_MOON + alt;
  const n = Math.sqrt(4.9028e12 / r ** 3);
  const u = normalize(vec3(SUN.x - MOON.x, SUN.y - MOON.y, SUN.z - MOON.z));
  const w = normalize(cross(u, vec3(0, 0, 1)));
  const a = n * (t - t0);
  return vec3(MOON.x + r * (Math.cos(a) * u.x + Math.sin(a) * w.x), MOON.y + r * (Math.cos(a) * u.y + Math.sin(a) * w.y), MOON.z + r * (Math.cos(a) * u.z + Math.sin(a) * w.z));
}

/** A point on the NRHO's side of the Moon, 60 000 km south of it: always sunlit, always in view of Earth. */
const NRHO_POINT = vec3(MOON.x, MOON.y, MOON.z - 6e7);

const env = (p: Vec3, activities: SystemsEnv['activities'], over: Partial<SystemsEnv> = {}): SystemsEnv => ({
  p, sun: SUN, moon: MOON, stationRange: 4e8, activities, arraysLocked: false, hgaCanPoint: true, sheltered: false, events: [], ...over,
});

/** Fly the systems for `hours` at `step` seconds, position by `where(t)`. */
function fly(s: ReturnType<typeof setup>, hours: number, where: (t: number) => Vec3, opts: { step?: number; activities?: (t: number) => SystemsEnv['activities']; eff?: (t: number) => Effects; over?: Partial<SystemsEnv>; each?: (t: number, st: typeof s.st) => typeof s.st } = {}) {
  const step = opts.step ?? 300;
  let st = s.st;
  const seen = new Set<string>();
  let minSoc = 1, maxCabin = 0, maxCo2 = 0, minTank = 1e9;
  const crew = s.d.crewSize;
  for (let k = 0; k < (hours * H) / step; k++) {
    const t = st.t;
    const acts = opts.activities ? opts.activities(t) : Array.from({ length: crew }, () => 'work' as const);
    const out = systemsStep(s.spec, st, env(where(t), acts, opts.over), opts.eff ? opts.eff(t) : NO_EFFECTS, step);
    st = opts.each ? opts.each(out.state.t, out.state) : out.state;
    for (const a of st.alarms) seen.add(a.id);
    minSoc = Math.min(minSoc, out.telemetry.soc);
    maxCabin = Math.max(maxCabin, out.telemetry.cabinK);
    maxCo2 = Math.max(maxCo2, out.telemetry.co2Kpa);
    minTank = Math.min(minTank, out.telemetry.tankK);
  }
  return { st, seen, minSoc, maxCabin, maxCo2, minTank };
}

describe('power', () => {
  it('the reference ship in full Sun near the NRHO: battery full, nothing shed', () => {
    const r = fly(setup(), 24, () => NRHO_POINT);
    expect(r.minSoc).toBeGreaterThan(0.99);
    expect(r.st.power.shed).toEqual([]);
  });

  it('a 100 km LLO with the Sun in its plane: eclipses cycle the battery within its depth-of-discharge limit', () => {
    const s = setup({ lunarOrbit: 'llo' });
    const r = fly(s, 12, (t) => lunarOrbitAt(100_000, t), { step: 60 });
    const dod = computeBudgets(s.d).power.depthOfDischargeLimit;
    expect(r.minSoc).toBeLessThan(0.95);
    expect(r.minSoc).toBeGreaterThan(1 - dod - 0.05);
  });

  it('an undersized battery in LLO runs down: loads are shed and the caution comes on', () => {
    const r = fly(setup({ lunarOrbit: 'llo', batteryKwh: 2 }), 6, (t) => lunarOrbitAt(100_000, t), { step: 60 });
    expect(r.seen.has('bat-c')).toBe(true);
    expect(r.seen.has('shed-c')).toBe(true);
  });
});

describe('thermal', () => {
  it('cruise: the cabin holds 22 °C and the propellant stays warm', () => {
    const r = fly(setup(), 72, () => NRHO_POINT);
    expect(r.st.thermal.cabinK).toBeGreaterThan(293);
    expect(r.st.thermal.cabinK).toBeLessThan(297);
    expect(r.minTank).toBeGreaterThan(285);
    expect([...r.seen]).toEqual([]);
  });

  it('no heaters: the propellant bay cools toward freezing over days', () => {
    const r = fly(setup({ heaterW: 0 }), 24 * 10, () => NRHO_POINT, { step: 600 });
    expect(r.seen.has('tank-c')).toBe(true);
  });

  it('too little radiator low over the sunlit Moon: the loop and then the cabin overheat', () => {
    const r = fly(setup({ lunarOrbit: 'llo', radiatorAreaM2: 5 }), 12, (t) => lunarOrbitAt(100_000, t), { step: 60 });
    expect(r.seen.has('loop-c')).toBe(true);
    expect(r.maxCabin).toBeGreaterThan(300);
  });

  it('a failing coolant pump shows as a creeping temperature before any alarm', () => {
    const s = setup();
    const f: Failure[] = [{ id: 'p', mode: 'pumpDegrade', tOnset: t0 + 2 * H, magnitude: 1, cause: 'random' }];
    let firstAlarm = Infinity, warmBy = Infinity;
    fly(s, 24, () => NRHO_POINT, {
      eff: (t) => effectsAt(f, t),
      each: (t, st) => {
        if (st.thermal.cabinK > 296 && warmBy === Infinity) warmBy = t;
        if (st.alarms.some((a) => a.id === 'cab-c') && firstAlarm === Infinity) firstAlarm = t;
        return st;
      },
    });
    expect(warmBy).toBeLessThan(firstAlarm);
    expect(firstAlarm).toBeLessThan(t0 + 24 * H);
  });
});

describe('life support', () => {
  it('amine beds hold CO₂ near 2 mmHg for four crew; oxygen use ≈ 0.84 kg per crew-day', () => {
    const s = setup();
    const o2 = s.st.eclss.o2TankKg + s.st.eclss.o2Kg;
    const items = buildTimeline([], 4, t0, t0 + 2 * DAY, { lioh: false });
    const r = fly(s, 48, () => NRHO_POINT, { activities: (t) => [0, 1, 2, 3].map((i) => activityAt(items, i, t)) });
    expect(r.maxCo2).toBeLessThan(0.53);
    const used = o2 - (r.st.eclss.o2TankKg + r.st.eclss.o2Kg);
    // breathing plus the oxygen share of cabin leakage
    expect(used / 8).toBeGreaterThan(0.75);
    expect(used / 8).toBeLessThan(0.95);
  });

  it('LiOH canisters: changed on the flight plan the CO₂ stays low; skip the changes and it climbs past the caution', () => {
    const items = buildTimeline([], 3, t0, t0 + 2 * DAY, { lioh: true });
    const changes = items.filter((it) => it.kind === 'scrubber').map((it) => it.t0);
    const acts = (t: number) => [0, 1, 2].map((i) => activityAt(items, i, t));
    const good = setup({ co2Removal: 'lioh', crewSize: 3, capsule: 'apollo' });
    const done = new Set<number>();
    const r1 = fly(good, 48, () => NRHO_POINT, {
      activities: acts,
      each: (t, st) => {
        for (const c of changes) if (c <= t && !done.has(c)) { done.add(c); st = { ...st, eclss: changeCanister(st.eclss) }; }
        return st;
      },
    });
    expect(r1.seen.has('co2-c')).toBe(false);
    const r2 = fly(setup({ co2Removal: 'lioh', crewSize: 3, capsule: 'apollo' }), 48, () => NRHO_POINT, { activities: acts });
    expect(r2.seen.has('co2-c')).toBe(true);
  });

  it('a slow cabin leak: nitrogen makeup hides it in the pressure, the N₂ gauge gives it away', () => {
    const s = setup();
    const f: Failure[] = [{ id: 'l', mode: 'cabinLeak', tOnset: t0, magnitude: 1, cause: 'random' }];
    const r = fly(s, 24 * 6, () => NRHO_POINT, { step: 600, eff: (t) => effectsAt(f, t) });
    expect(r.seen.has('n2t-c')).toBe(true);
    expect(r.seen.has('p-w')).toBe(false);
  });
});

describe('radiation', () => {
  it('a fast translunar crossing of the belts costs about 2 mSv', () => {
    // radial outbound at TLI energy through the geomagnetic equator, 1.03 → 12 Earth radii
    const a = 2e8;
    let dose = 0;
    for (let r = 1.03 * R_EARTH; r < 12 * R_EARTH; ) {
      const v = Math.sqrt(MU_EARTH * (2 / r - 1 / a));
      const dt = 30;
      dose += (backgroundDoseRate(vec3(r, 0, 0), 4e8) * dt) / 3600;
      r += v * dt;
    }
    expect(dose).toBeGreaterThan(1);
    expect(dose).toBeLessThan(3.5);
  });

  it('deep space: about 1 mSv a day; less low over the Moon, which blocks part of the sky', () => {
    const far = backgroundDoseRate(vec3(3e8, 0, 0), 1e8) * 24;
    const low = backgroundDoseRate(vec3(3e8, 0, 0), R_MOON + 100_000) * 24;
    expect(far).toBeCloseTo(1, 1);
    expect(low).toBeLessThan(far * 0.7);
  });

  it('solar particle events are seeded, rise and decay, and the shelter cuts the dose', () => {
    const rng = createRng(3);
    const evs = solarEvents(t0, t0 + 365 * DAY, rng);
    expect(evs.length).toBeGreaterThan(0);
    expect(evs.length).toBeLessThan(10);
    const e = evs[0];
    let total = 0;
    for (let t = e.tFlare; t < e.tPeak + 10 * e.decay; t += 600) total += (eventDoseRate(e, t) * 600) / 3600;
    expect(total).toBeCloseTo(e.doseMSv, -1);
    const s = setup();
    const big = { ...e, tFlare: t0, tOnset: t0 + 1800, tPeak: t0 + 4 * H, decay: 20 * H, doseMSv: 200 };
    const open = fly(s, 72, () => NRHO_POINT, { step: 600, over: { events: [big] } }).st.doseMSv;
    const shel = fly(s, 72, () => NRHO_POINT, { step: 600, over: { events: [big], sheltered: true } }).st.doseMSv;
    expect(shel).toBeLessThan(open * 0.5);
  });
});

describe('communications', () => {
  it('the link at the design distance matches the design budget; the omni is far slower; no station is a blackout', () => {
    const d = ORION_REFERENCE;
    const spec = linkSpec(d);
    const b = computeBudgets(d);
    const hga = linkNow(spec, LUNAR_ORBITS[d.lunarOrbit].earthDistanceM, true, true);
    expect(hga.mbps).toBeCloseTo(b.comms.earthRateMbps, 3);
    // the 34 m dishes still hear the omni at megabits, but with ~25 dB less margin
    const lga = linkNow(spec, LUNAR_ORBITS[d.lunarOrbit].earthDistanceM, false, true);
    expect(hga.marginDb - lga.marginDb).toBeGreaterThan(20);
    expect(linkNow(spec, null, true, true).blackout).toBe(true);
    expect(hga.lightTime).toBeGreaterThan(1.2);
  });
});

describe('the crew day', () => {
  const tli = t0 + 3 * H, mcc = t0 + 26 * H, loi = t0 + 4.4 * DAY;
  const events: MissionEvent[] = [
    { id: 'tli', title: 'TLI', t: tli, kind: 'burn', prepH: 1.5, durH: 0.3 },
    { id: 'mcc1', title: 'MCC-1', t: mcc, kind: 'burn', prepH: 1, durH: 0.1 },
    { id: 'loi', title: 'LOI', t: loi, kind: 'burn', prepH: 2, durH: 0.4 },
  ];
  const items = buildTimeline(events, 4, t0, t0 + 6 * DAY, { lioh: true, awakeSinceH: 6 });

  it('never sleeps through a burn or its preparation', () => {
    for (const e of events)
      for (const it of items.filter((x) => x.kind === 'sleep')) expect(it.t1 <= e.t - e.prepH * H || it.t0 >= e.t + e.durH * H).toBe(true);
  });

  it('about 8.5 hours of sleep a day, exercise for everyone daily, a canister change every 12 hours', () => {
    const sleep = items.filter((x) => x.kind === 'sleep').reduce((s, x) => s + (x.t1 - x.t0), 0) / H;
    expect(sleep / 6).toBeGreaterThan(7);
    expect(sleep / 6).toBeLessThan(9.5);
    for (let i = 0; i < 4; i++) expect(items.filter((x) => x.kind === 'exercise' && x.crew.includes(i)).length).toBeGreaterThanOrEqual(5);
    expect(items.filter((x) => x.kind === 'scrubber').length).toBeGreaterThanOrEqual(10);
  });

  it('activities drive metabolism: asleep at night, exercising in the slot', () => {
    const sl = items.find((x) => x.kind === 'sleep')!;
    expect(activityAt(items, 0, (sl.t0 + sl.t1) / 2)).toBe('sleep');
    const ex = items.find((x) => x.kind === 'exercise')!;
    expect(activityAt(items, ex.crew[0], ex.t0 + 60)).toBe('exercise');
  });
});

describe('failures and caution & warning', () => {
  it('the schedule is fixed by the seed', () => {
    const a = failureSchedule(ORION_REFERENCE, [], t0, t0 + 25 * DAY, [t0 + H, t0 + 4 * DAY], createRng(11));
    const b = failureSchedule(ORION_REFERENCE, [], t0, t0 + 25 * DAY, [t0 + H, t0 + 4 * DAY], createRng(11));
    expect(a).toEqual(b);
  });

  it('a protoflight ship fails more often than a fully qualified one', () => {
    const count = (testCampaign: Design['testCampaign']) => {
      let n = 0;
      for (let s = 0; s < 400; s++) n += failureSchedule({ ...ORION_REFERENCE, testCampaign }, [], t0, t0 + 25 * DAY, [t0], createRng(s)).length;
      return n;
    };
    expect(count('protoflight')).toBeGreaterThan(count('fullQual') * 1.2);
  });

  it('a bad escaped build defect usually shows up in flight, as the failure of its subsystem', () => {
    let shown = 0;
    for (let s = 0; s < 200; s++) {
      const f = failureSchedule(ORION_REFERENCE, [{ id: 'D1', group: 'F', kind: 'tim', sev: 0.9 }], t0, t0 + 25 * DAY, [], createRng(s));
      if (f.some((x) => x.defectId === 'D1' && x.mode === 'pumpDegrade')) shown++;
    }
    expect(shown / 200).toBeGreaterThan(0.6);
  });

  it('effects ramp in after onset and stop when the failure is worked', () => {
    const f: Failure[] = [{ id: 's', mode: 'scrubberDegrade', tOnset: t0, magnitude: 1, cause: 'random' }];
    expect(effectsAt(f, t0 - 1).scrubberFactor).toBe(1);
    expect(effectsAt(f, t0 + 1.5 * H).scrubberFactor).toBeGreaterThan(effectsAt(f, t0 + 3 * H).scrubberFactor);
    expect(effectsAt(f, t0 + 3 * H, new Set(['s'])).scrubberFactor).toBe(1);
  });

  it('a degrading scrubber: CO₂ climbs, the caution sounds the master alarm, the crew acknowledges it', () => {
    const s = setup();
    const f: Failure[] = [{ id: 's', mode: 'scrubberDegrade', tOnset: t0 + H, magnitude: 1, cause: 'random' }];
    const r = fly(s, 24, () => NRHO_POINT, { eff: (t) => effectsAt(f, t) });
    expect(r.seen.has('co2-c')).toBe(true);
    expect(masterAlarm(r.st.alarms)).toBe(true);
    expect(masterAlarm(acknowledge(r.st.alarms))).toBe(false);
  });
});
