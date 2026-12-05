import { describe, expect, it } from 'vitest';
import { ORION_REFERENCE, type Design } from '../src/sim/design/design';
import { computeBudgets } from '../src/sim/design/budgets';
import { buildPlan, starOrder } from '../src/game/ait/plan';
import {
  blockReason, completeStep, currentTask, deliver, freeMounts, isComplete, massProps, newAit, openItems, pendingPoints, qaBuyOff,
  recordPoint, removeFod, syncAit, woState, type Ait,
} from '../src/game/ait/engine';
import { GROUP_KEYS, type GroupKey } from '../src/game/draft';
import type { Plan } from '../src/game/ait/types';
import { applyRework, campaignReady, finishTest, newCampaign, type Campaign } from '../src/game/ait/campaign';

const allReleased = Object.fromEntries(GROUP_KEYS.map((g) => [g, true])) as Record<GroupKey, boolean>;

/** A perfect technician: does every step exactly to spec. Returns the finished state. */
function buildEverything(plan: Plan, seed = 7, prefer?: (id: string) => string | undefined): Ait {
  let ait = syncAit(newAit(seed), plan, allReleased);
  ait = { ...ait, clock: 10_000 };
  ait = deliver(ait).ait;
  for (let guard = 0; guard < 20_000; guard++) {
    const open = plan.items.filter((d) => !d.optional && !d.site && !isComplete(d, ait.items[d.id]));
    if (open.length === 0) return ait;
    const id = open.map((d) => d.id).find((x) => ['ready', 'inwork', 'qa'].includes(woState(plan, ait, x)));
    if (!id) throw new Error(`deadlock: ${open.map((d) => `${d.id} (${blockReason(plan, ait, d.id)})`).join('; ')}`);
    const d = plan.byId[id];
    const s = ait.items[id];
    const t = currentTask(d, s)!;
    const k = t.step.kind;
    if (k === 'place') {
      const m = prefer?.(id) ?? freeMounts(plan, ait, id)[0]?.id ?? s.mount!;
      ait = { ...ait, items: { ...ait.items, [id]: { ...s, mount: m, status: 'installed' } } };
      ait = completeStep(ait, plan, id);
    } else if (k === 'crane') {
      const loc = t.step.op === 'raiseCm' ? 'raised' : t.step.op === 'lowerCm' ? 'stand' : 'stack';
      ait = completeStep({ ...ait, cm: loc }, plan, id);
    } else if (k === 'align') ait = completeStep(ait, plan, id, { alignErr: 0.01 });
    else if (k === 'hatch' || k === 'rbf') ait = completeStep(ait, plan, id);
    else if (k === 'qa') {
      const r = qaBuyOff(ait, plan, id, []);
      ait = r.ait;
    } else {
      // multi-mount items choose a mount before the first point (prep / TIM happen at the mount)
      if (!s.mount && d.mounts.length > 1) {
        const m = prefer?.(id) ?? freeMounts(plan, ait, id)[0].id;
        ait = { ...ait, items: { ...ait.items, [id]: { ...s, mount: m } } };
      }
      const pts = pendingPoints(d, ait.items[id], ait);
      if (pts.length === 0) {
        // inspection left FOD in view: pick it up
        const fod = ait.fod.find((f) => f.seen && !f.trapped);
        if (!fod) throw new Error(`stuck on ${id} step ${t.step.kind}`);
        ait = removeFod(ait, fod.id);
        continue;
      }
      const p = pts[0];
      const v = k === 'torque' || k === 'fitting' || k === 'rf' ? t.step.spec! : k === 'lockwire' ? 8.5 : 1;
      ait = recordPoint(ait, plan, id, p.id, v, { mode: 'guided', tool: 'tw-m' }).ait;
      // after recording, settle may wait on FOD
      const left = pendingPoints(d, ait.items[id], ait);
      if (left.length === 0 && currentTask(d, ait.items[id])?.step.kind === 'inspect') {
        for (const f of ait.fod.filter((x) => x.seen && !x.trapped)) ait = removeFod(ait, f.id);
        ait = recordPoint(ait, plan, id, p.id, 1, { mode: 'guided' }).ait;
      }
    }
  }
  throw new Error('build did not finish');
}

describe('build plan', () => {
  const plan = buildPlan(ORION_REFERENCE);

  it('has a component-level parts list for the reference design', () => {
    const physical = plan.items.filter((d) => d.carry !== 'none');
    expect(physical.length).toBeGreaterThan(100);
    expect(physical.length).toBeLessThan(170);
    expect(new Set(plan.items.map((d) => d.id)).size).toBe(plan.items.length);
  });

  it('references only existing items and has no dependency cycles', () => {
    for (const d of plan.items) for (const r of d.requires) expect(plan.byId[r], `${d.id} → ${r}`).toBeDefined();
    const seen = new Set<string>(), stack = new Set<string>();
    const visit = (id: string) => {
      if (stack.has(id)) throw new Error(`cycle at ${id}`);
      if (seen.has(id)) return;
      stack.add(id);
      for (const r of plan.byId[id].requires) visit(r);
      stack.delete(id);
      seen.add(id);
    };
    plan.items.forEach((d) => visit(d.id));
  });

  it('gives every work step what it needs', () => {
    for (const d of plan.items) {
      expect(d.mounts.length, d.id).toBeGreaterThan(0);
      expect(d.steps.at(-1)!.kind === 'qa' || ['longeron', 'strut', 'shearPanel', 'lga', 'bag', 'bladder', 'backshell', 'ballast'].includes(d.kind), d.id).toBe(true);
      if (d.carry !== 'none') expect(d.steps.some((s) => s.kind === 'place'), d.id).toBe(true);
      for (const s of d.steps) {
        if (['torque', 'fitting', 'mate', 'rf', 'leak', 'bond', 'tape', 'clamp', 'lockwire', 'strap', 'inspect', 'photo', 'prep', 'tim'].includes(s.kind))
          expect(s.points?.length, `${d.id} ${s.kind}`).toBeGreaterThan(0);
        if (s.kind === 'torque' || s.kind === 'fitting') expect(s.spec, `${d.id} ${s.kind}`).toBeGreaterThan(0);
        if (s.order) expect([...s.order].sort((a, b) => a - b)).toEqual(s.points!.map((_p, i) => i));
      }
    }
  });

  it('weighs what the design says', () => {
    const r = computeBudgets(ORION_REFERENCE);
    // the abort tower is jettisoned during ascent, so the TLI stack does not carry it
    const built = plan.items.reduce((s, d) => s + (d.optional || d.kind === 'las' ? 0 : d.massKg), 0);
    // dry modules + consumables + RELAY-1 + deployer (no growth allowances, crew or main propellant)
    const expected = r.mass.stackAtTliKg - ORION_REFERENCE.propellantKg - 100 * ORION_REFERENCE.crewSize
      - r.mass.items.filter((x) => x.name.startsWith('Mass growth')).reduce((s, x) => s + x.kg, 0);
    expect(built / expected).toBeGreaterThan(0.85);
    expect(built / expected).toBeLessThan(1.15);
  });

  it('cross-pattern torque sequences', () => {
    expect(starOrder(8, true)).toEqual([0, 4, 2, 6, 1, 5, 3, 7]);
    expect(starOrder(4, true)).toEqual([0, 2, 1, 3]);
    expect(starOrder(5, false)[0]).toBe(2);
  });

  it('sizes hardware from the design', () => {
    const big = buildPlan({ ...ORION_REFERENCE, propellantKg: 16_000, batteryKwh: 30, crewSize: 2, redundancy: 3, auxThrusters: false });
    const tank = (p: Plan) => (p.byId['sm.tank1'].dims as { r: number; cyl: number }).cyl;
    expect(tank(big)).toBeGreaterThan(tank(plan));
    expect(big.items.filter((d) => d.kind === 'battery').length).toBeGreaterThan(plan.items.filter((d) => d.kind === 'battery').length);
    expect(big.items.filter((d) => d.kind === 'seat').length).toBe(2);
    expect(big.items.filter((d) => d.id.startsWith('cm.fc')).length).toBe(3);
    expect(big.byId['sm.aux1']).toBeUndefined();
  });
});

describe('build floor rules', () => {
  const plan = buildPlan(ORION_REFERENCE);

  it('can be built start to finish without a deadlock', () => {
    const ait = buildEverything(plan);
    expect(openItems(plan, ait)).toHaveLength(0);
    expect(ait.cm).toBe('stack');
  });

  it('builds other designs too', () => {
    for (const d of [
      { ...ORION_REFERENCE, capsule: 'apollo', crewSize: 3, las: false, shelter: 'waterWall', gimbal: 'fixed' },
      { ...ORION_REFERENCE, mainEngine: 'rl10b2', propellantKg: 9_000, batteryKwh: 40, opticalNav: false, redundancy: 1 },
    ] as Design[]) {
      const p = buildPlan(d);
      expect(openItems(p, buildEverything(p, 3))).toHaveLength(0);
    }
  });

  it('delivers parts after their lead time', () => {
    let ait = syncAit(newAit(1), plan, { ...Object.fromEntries(GROUP_KEYS.map((g) => [g, false])), D: true } as Record<GroupKey, boolean>);
    expect(ait.items['sm.aft'].status).toBe('fab');
    expect(ait.items['sm.pcdu']).toBeUndefined();
    ait = deliver({ ...ait, clock: 4 * 16 }).ait;
    expect(ait.items['sm.aft'].status).toBe('fab');
    ait = deliver({ ...ait, clock: 5 * 16 }).ait;
    expect(ait.items['sm.aft'].status).toBe('stores');
  });

  it('turns an under-torqued bolt into a hidden defect that a QA audit may find', () => {
    let ait = deliver({ ...syncAit(newAit(11), plan, allReleased), clock: 1000 }).ait;
    ait = { ...ait, items: { ...ait.items, 'sm.aft': { ...ait.items['sm.aft'], status: 'installed' } } };
    ait = completeStep(ait, plan, 'sm.aft');
    const step = currentTask(plan.byId['sm.aft'], ait.items['sm.aft'])!;
    for (const p of pendingPoints(plan.byId['sm.aft'], ait.items['sm.aft'], ait))
      ait = recordPoint(ait, plan, 'sm.aft', p.id, p.id === 'B1' ? step.step.spec! * 0.6 : step.step.spec!, { mode: 'guided' }).ait;
    const loose = ait.defects.find((x) => x.kind === 'loose');
    expect(loose).toBeDefined();
    expect(loose!.found).toBe(false);
  });

  it('keeps partially mated connectors as latent defects', () => {
    let ait = deliver({ ...syncAit(newAit(5), plan, allReleased), clock: 1000 }).ait;
    const id = 'sm.tvc1';
    ait = { ...ait, items: { ...ait.items, [id]: { ...ait.items[id], status: 'installed' } } };
    ait = completeStep(ait, plan, id);
    const d = plan.byId[id];
    for (let guard = 0; guard < 20; guard++) {
      const t = currentTask(d, ait.items[id])!;
      if (t.step.kind === 'qa') break;
      for (const p of pendingPoints(d, ait.items[id], ait))
        ait = recordPoint(ait, plan, id, p.id, t.step.kind === 'mate' ? 0.7 : t.step.spec ?? 1, { mode: 'guided' }).ait;
    }
    expect(ait.defects.some((x) => x.kind === 'demate' && x.item === id)).toBe(true);
  });

  it('will not close a bay while equipment still needs its slots', () => {
    let ait = buildEverything(plan);
    // reopen: pretend the PCDU was never installed and three bays are already closed
    const reset = { ...ait.items['sm.pcdu'], status: 'stores' as const, mount: null, step: 0 };
    ait = { ...ait, items: { ...ait.items, 'sm.pcdu': reset } };
    // the PCDU can still go somewhere only if a bay is open; with all closed it has no free mount
    expect(freeMounts(plan, ait, 'sm.pcdu')).toHaveLength(0);
    expect(blockReason(plan, ait, 'sm.pcdu')).toMatch(/No free mount/);
  });

  it('feels where the heavy things went: RELAY-1 on one side moves the centre of mass', () => {
    const sameSide = buildEverything(plan, 7, (id) => (id === 'sm.depl' ? 'r0' : id.startsWith('sm.bat') ? undefined : undefined));
    const balanced = buildEverything(plan, 7, (id) => {
      if (id === 'sm.depl') return 'r0';
      if (id.startsWith('sm.bat')) return freeSlotOpposite(plan, id);
      return undefined;
    });
    const a = massProps(plan, sameSide, ORION_REFERENCE);
    const b = massProps(plan, balanced, ORION_REFERENCE);
    expect(a.lateralMm).toBeGreaterThan(5);
    expect(b.lateralMm).toBeLessThan(a.lateralMm);
  });
});

/** A bay slot on the −X side (opposite RELAY-1 at +X). */
function freeSlotOpposite(plan: Plan, id: string) {
  const n = Number(id.replace('sm.bat', ''));
  return plan.byId[id].mounts.filter((m) => m.zone === 'b180')[n - 1]?.id;
}

describe('test campaign', () => {
  const plan = buildPlan(ORION_REFERENCE);
  const built = (() => {
    // everything except the abort system and the final closeout, as when the campaign starts
    const full = buildEverything(plan);
    const items = { ...full.items };
    for (const id of ['cm.las', 'final.co']) items[id] = { ...items[id], step: 0, vals: {}, rework: [], status: id === 'cm.las' ? 'stores' : 'installed' };
    return { ...full, items };
  })();

  it('is ready once the crew module is mated and the orders are bought off', () => {
    expect(campaignReady(plan, built)).toBe(true);
    expect(campaignReady(plan, { ...built, cm: 'stand' })).toBe(false);
  });

  it('finds a loose bolt in vibration, reopens the order with rework, and fails the test', () => {
    const wing = plan.byId['sm.wing1'];
    const step = wing.steps.findIndex((s) => s.kind === 'torque');
    const ait: Ait = { ...built, defects: [...built.defects, { id: 'DX1', item: 'sm.wing1', sn: 1, kind: 'loose', point: 'B2', step, sev: 0.6, found: false, fixed: false, by: 'player', at: 0 }] };
    let c: Campaign = { ...newCampaign(), stackAt: 'vibe' };
    let found = false;
    let a = ait;
    for (let run = 0; run < 6 && !found; run++) {
      const r = finishTest(a, c, plan, ORION_REFERENCE, 'vibe');
      a = r.ait;
      c = r.c;
      found = r.found.some((d) => d.item === 'sm.wing1');
    }
    expect(found).toBe(true);
    expect(c.tests.vibe.status).toBe('failed');
    expect(a.items['sm.wing1'].rework[0].points).toEqual(['B2']);
    expect(woState(plan, a, 'sm.wing1')).toBe('inwork');
  });

  it('a hot box inside a closed bay costs the bay: panel, radiator, blanket and what hangs on them come off', () => {
    const pcdu = plan.byId['sm.pcdu'];
    const zone = pcdu.mounts.find((m) => m.id === built.items['sm.pcdu'].mount)!.zone!;
    const d = { id: 'DX2', item: 'sm.pcdu', sn: 1, kind: 'tim' as const, sev: 0.8, found: true, fixed: false, by: 'player' as const, at: 0, step: 1, point: 'TIM' };
    const r = applyRework(built, plan, d, { id: 'DR-900', defect: 'DX2', item: 'sm.pcdu', test: 'tvac', text: 'hot', accessHours: 0 });
    expect(r.accessHours).toBeGreaterThan(10);
    expect(r.ait.items[`sm.panel.${zone}`].status).toBe('stores');
    expect(r.ait.items[`sm.co.${zone}`].step).toBe(0);
    expect(r.ait.items['sm.pcdu'].step).toBe(0);
    // the crew module has to come off too: the adapter sat on those panels
    expect(r.ait.cm).toBe('stand');
  });
});

describe('launch-site flow', () => {
  const plan = buildPlan(ORION_REFERENCE);
  const built = buildEverything(plan, 11);

  /** A perfect launch-site crew: every console load, connection, torque and check done to spec. */
  function runSite(ait: Ait, id: string, lvLoc: string): Ait {
    const d = plan.byId[id];
    for (let guard = 0; guard < 500; guard++) {
      if (isComplete(d, ait.items[id])) return ait;
      const why = blockReason(plan, ait, id);
      if (why) throw new Error(`${id} blocked: ${why}`);
      const t = currentTask(d, ait.items[id])!;
      const k = t.step.kind;
      if (k === 'console') ait = completeStep(ait, plan, id);
      else if (k === 'crane') ait = completeStep({ ...ait, at: lvLoc }, plan, id);
      else if (k === 'qa') ait = qaBuyOff(ait, plan, id, []).ait;
      else {
        const pts = pendingPoints(d, ait.items[id], ait);
        if (!pts.length) throw new Error(`stuck on ${id} step ${k}`);
        const v = k === 'torque' || k === 'fitting' ? t.step.spec! : 1;
        ait = recordPoint(ait, plan, id, pts[0].id, v, { mode: 'guided', tool: 'tw-m' }).ait;
      }
    }
    throw new Error(`${id} did not finish`);
  }

  it('the site orders wait for the spacecraft to arrive in their building', () => {
    expect(blockReason(plan, { ...built, at: 'stand' }, 'site.fuel')).toMatch(/Ship the spacecraft/);
    expect(blockReason(plan, { ...built, at: 'mppf' }, 'site.fuel')).toBeNull();
  });

  it('services the spacecraft at the MPPF, then mates it to SLS in the VAB', () => {
    let ait: Ait = { ...built, at: 'mppf' };
    for (const id of ['site.fuel', 'site.ox', 'site.svc']) ait = runSite(ait, id, 'mppf');
    expect(blockReason(plan, ait, 'site.mate')).toMatch(/Ship the spacecraft/);
    ait = runSite({ ...ait, at: 'vab' }, 'site.mate', 'vabLv');
    expect(ait.at).toBe('vabLv');
    for (const id of ['site.fuel', 'site.ox', 'site.svc', 'site.mate']) expect(isComplete(plan.byId[id], ait.items[id])).toBe(true);
  });
});
