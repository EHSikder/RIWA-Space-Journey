import type { Design } from '../../sim/design/design';
import { HOURS_PER_DAY, isComplete, isPlaced, massProps, rand, type Ait, type Defect, type DefectKind, type ItemState, type Rework } from './engine';
import type { ItemDef, Plan } from './types';
import type { StackLoc } from '../site/sitePlan';

/**
 * The test campaign: what each test can find, and what finding something costs. Floor tests run on the
 * service-module stand from the test conductor's console; environmental tests need the integrated stack
 * moved into the test wing. A test passes when a run finds nothing; anything it finds becomes a
 * discrepancy report (DR) with rework, and the test must be run again afterwards.
 */

export type TestId = 'cont' | 'func' | 'deploy' | 'mass' | 'acoustic' | 'vibe' | 'tvac' | 'emc';
export type TestSite = 'stand' | 'acoustic' | 'vibe' | 'tvac' | 'emc';
/** Where the integrated stack is: the build floor and test wing, or (after the review) the launch site. */
export type Site = TestSite | StackLoc;

export interface TestDef {
  id: TestId;
  name: string;
  site: Site;
  days: number;
  /** Probability that one run finds a latent defect of each kind (scaled by severity). */
  detects: Partial<Record<DefectKind, number>>;
  what: string;
}

export const TESTS: TestDef[] = [
  { id: 'cont', name: 'Harness continuity & isolation', site: 'stand', days: 2, detects: { demate: 0.6, clamp: 0.3, rfLoose: 0.2 },
    what: 'Every pin-to-pin path rung out and insulation megged at 500 V. Finds connectors that are not fully home and chafed wiring.' },
  { id: 'func', name: 'Integrated functional test', site: 'stand', days: 3, detects: { esd: 0.55, demate: 0.5, rfLoose: 0.45 },
    what: 'Power-on of every box through ground support equipment, command and telemetry checks, RF loop-back through the antennas.' },
  { id: 'deploy', name: 'Mechanism deployment tests', site: 'stand', days: 2, detects: { loose: 0.35, yield: 0.25, lockwire: 0.3 },
    what: 'Solar array wings deployed on a gravity-offload rig, antenna gimbals swept. Hold-downs and hinges must release cleanly.' },
  { id: 'mass', name: 'Mass properties', site: 'stand', days: 1, detects: {},
    what: 'Weigh the stack and measure its centre of mass on the spin balance: the numbers the guidance software flies with.' },
  { id: 'acoustic', name: 'Reverberant acoustic test (141 dB)', site: 'acoustic', days: 3, detects: { seam: 0.5, loose: 0.25, fod: 0.25, strap: 0.4, clamp: 0.2 },
    what: 'Launch noise from horns in a concrete reverberant room: blankets, panels and stowage take the beating.' },
  { id: 'vibe', name: 'Sine and random vibration (3 axes)', site: 'vibe', days: 7, detects: { loose: 0.75, yield: 0.35, preload: 0.5, fod: 0.45, lockwire: 0.5, clamp: 0.4, strap: 0.6 },
    what: 'Low-level sine signatures before and after full-level random vibration on the shaker. A shifted mode means something came loose.' },
  { id: 'tvac', name: 'Thermal vacuum (4 cycles + balance)', site: 'tvac', days: 21, detects: { tim: 0.85, seam: 0.6, esd: 0.35, demate: 0.25 },
    what: 'Vacuum, liquid-nitrogen shrouds and heater lamps: hot and cold extremes of the mission. Hot boxes and heat leaks show up here.' },
  { id: 'emc', name: 'Electromagnetic compatibility', site: 'emc', days: 6, detects: { rfLoose: 0.6, demate: 0.3, esd: 0.15 },
    what: 'Radiated emissions and susceptibility in an anechoic chamber. Loose RF connectors and poor shielding radiate.' },
];
export const TEST_BY_ID = Object.fromEntries(TESTS.map((t) => [t.id, t])) as Record<TestId, TestDef>;

export interface TestRun {
  runs: number;
  status: 'todo' | 'running' | 'passed' | 'failed';
  endsAt: number;
  lastFound: string[];
  /** One-line engineering result of the last run. */
  result: string;
}

export interface Dr {
  id: string;
  defect: string;
  item: string;
  test: TestId;
  text: string;
  /** Hours of de-integration the fix needs before the rework can start. */
  accessHours: number;
}

export interface Campaign {
  tests: Record<TestId, TestRun>;
  stackAt: Site;
  drs: Dr[];
}

export const newCampaign = (): Campaign => ({
  tests: Object.fromEntries(TESTS.map((t) => [t.id, { runs: 0, status: 'todo', endsAt: 0, lastFound: [], result: '' } as TestRun])) as unknown as Record<TestId, TestRun>,
  stackAt: 'stand',
  drs: [],
});

/** Moving the stack between the stand and a chamber (lift, transporter, set-down). */
export const MOVE_HOURS = 16;

/** The campaign starts once the crew module is mated and everything but the abort system is bought off. */
export function campaignReady(plan: Plan, ait: Ait): boolean {
  if (ait.cm !== 'stack') return false;
  return plan.items.every((d) => d.optional || d.site || d.kind === 'las' || d.kind === 'final' || isComplete(d, ait.items[d.id]));
}

export const campaignDone = (c: Campaign) => TESTS.every((t) => c.tests[t.id].status === 'passed');

export function testBlock(plan: Plan, ait: Ait, c: Campaign, id: TestId): string | null {
  const t = TEST_BY_ID[id];
  if (!campaignReady(plan, ait)) return 'The integrated spacecraft must be mated and every order bought off first';
  if (TESTS.some((x) => c.tests[x.id].status === 'running')) return 'Another test is running';
  if (c.stackAt !== t.site) return t.site === 'stand' ? 'Bring the stack back to the service-module stand' : `Move the stack into the ${siteName(t.site)}`;
  const open = plan.items.filter((d) => !d.optional && !d.site && d.kind !== 'las' && d.kind !== 'final' && !isComplete(d, ait.items[d.id]));
  if (open.length) return `${open.length} work order${open.length > 1 ? 's' : ''} still open (rework first)`;
  return null;
}

export const siteName = (s: Site) =>
  ({
    stand: 'service-module stand', acoustic: 'reverberant acoustic chamber', vibe: 'vibration lab', tvac: 'thermal-vacuum chamber', emc: 'anechoic EMC chamber',
    mppf: 'Multi-Payload Processing Facility', vab: 'VAB transfer aisle', vabLv: 'top of SLS in the VAB', hif: 'Falcon Heavy hangar',
    hifLv: 'Falcon Heavy payload adapter', vif: 'Vertical Integration Facility', vifLv: 'top of Vulcan in the VIF',
  })[s];

/** Test-campaign sites (the transporter in the test wing serves only these). */
export const isTestSite = (s: Site): s is TestSite => s === 'stand' || s === 'acoustic' || s === 'vibe' || s === 'tvac' || s === 'emc';

export function moveBlock(plan: Plan, ait: Ait, c: Campaign, to: Site): string | null {
  if (!campaignReady(plan, ait)) return 'The integrated spacecraft must be mated and every order bought off first';
  if (TESTS.some((x) => c.tests[x.id].status === 'running')) return 'A test is running';
  if (c.stackAt === to) return 'Already there';
  return null;
}

export function startTest(ait: Ait, c: Campaign, id: TestId, design: Design): Campaign {
  const days = TEST_BY_ID[id].days * (design.testCampaign === 'protoflight' ? 0.8 : 1);
  return { ...c, tests: { ...c.tests, [id]: { ...c.tests[id], status: 'running', endsAt: ait.clock + days * HOURS_PER_DAY } } };
}

const DR_TEXT: Record<DefectKind, (d: ItemDef, p?: string) => string> = {
  loose: (d, p) => `${d.name}: fastener ${p} found below breakaway torque`,
  yield: (d, p) => `${d.name}: fastener ${p} necked — over-torqued at installation, replace and re-torque`,
  preload: (d) => `${d.name}: uneven joint preload (bolts pulled down out of sequence), re-torque in pattern`,
  demate: (d, p) => `${d.name}: intermittent on ${p} — connector not fully mated`,
  rfLoose: (d, p) => `${d.name}: RF leakage at ${p} — SMA below torque`,
  tim: (d) => `${d.name}: baseplate over temperature — incomplete thermal interface, remove and re-pad`,
  seam: (d, p) => `${d.name}: lifted seam ${p}, local heat leak`,
  clamp: (d, p) => `${d.name}: harness chafe at ${p} — clamp not latched`,
  lockwire: (d, p) => `${d.name}: safety wire ${p} slack`,
  strap: (d, p) => `${d.name}: stowage strap ${p} loose`,
  esd: (d) => `${d.name}: unit failed — latent electrostatic damage, replace`,
  fod: (d) => `Loose object rattling inside ${d.name.replace('Closeout: ', '').toLowerCase()} — open it up and retrieve`,
  impact: (d) => `${d.name}: impact damage from handling`,
};

/** Results of a finished run: detection, DRs, rework, and the engineering readout. */
export function finishTest(ait: Ait, c: Campaign, plan: Plan, design: Design, id: TestId): { ait: Ait; c: Campaign; found: Dr[] } {
  const t = TEST_BY_ID[id];
  const run = c.tests[id].runs + 1;
  const mult = design.testCampaign === 'protoflight' ? 1.1 : 1;
  const found: Defect[] = [];
  for (const d of ait.defects) {
    if (d.found || d.fixed) continue;
    const p = (t.detects[d.kind] ?? 0) * Math.min(1, 0.45 + d.sev) * mult;
    if (p > 0 && rand(ait.seed, `${id}${run}${d.id}`) < p) found.push(d);
  }
  // trapped FOD shows up as a defect record the first time a test hears it
  const fodFound: { zone: string; id: string }[] = [];
  for (const f of ait.fod) {
    if (!f.trapped) continue;
    const p = (t.detects.fod ?? 0) * mult;
    if (p > 0 && rand(ait.seed, `${id}${run}${f.id}`) < p) fodFound.push({ zone: f.zone, id: f.id });
  }
  const drs: Dr[] = [];
  let next = ait;
  for (const d of found) {
    const item = plan.byId[d.item];
    if (!item) continue;
    const dr: Dr = { id: `DR-${String(c.drs.length + drs.length + 1).padStart(3, '0')}`, defect: d.id, item: d.item, test: id, text: DR_TEXT[d.kind](item, d.point), accessHours: 0 };
    const r = applyRework(next, plan, d, dr);
    next = r.ait;
    dr.accessHours = r.accessHours;
    drs.push(dr);
  }
  for (const f of fodFound) {
    const co = plan.byId[`sm.co.${f.zone}`] ?? plan.byId['cm.co'];
    const dr: Dr = { id: `DR-${String(c.drs.length + drs.length + 1).padStart(3, '0')}`, defect: f.id, item: co.id, test: id, text: DR_TEXT.fod(co), accessHours: 0 };
    const r = openZone(next, plan, f.zone);
    next = { ...r.ait, fod: r.ait.fod.map((x) => (x.id === f.id ? { ...x, trapped: false, seen: true } : x)) };
    dr.accessHours = r.hours;
    drs.push(dr);
  }
  next = { ...next, defects: next.defects.map((x) => (found.some((f) => f.id === x.id) ? { ...x, found: true } : x)) };
  const result = readout(id, next, plan, design, drs);
  const status: TestRun['status'] = drs.length ? 'failed' : 'passed';
  return {
    ait: next,
    c: { ...c, drs: [...c.drs, ...drs], tests: { ...c.tests, [id]: { runs: run, status, endsAt: 0, lastFound: drs.map((x) => x.id), result } } },
    found: drs,
  };
}

/** One line a test engineer would write in the test report. */
function readout(id: TestId, ait: Ait, plan: Plan, design: Design, drs: Dr[]): string {
  const n = drs.length;
  switch (id) {
    case 'mass': {
      const mp = massProps(plan, ait, design);
      return `Mass ${(mp.massKg / 1000).toFixed(2)} t (flight) · CG lateral ${mp.lateralMm.toFixed(0)} mm, axial ${(mp.cg[1]).toFixed(2)} m`;
    }
    case 'vibe': {
      const f0 = 34 + rand(ait.seed, 'mode') * 8;
      const shift = drs.filter((d) => /fastener|preload|wire/.test(d.text)).length * 1.4;
      return `First lateral mode ${f0.toFixed(1)} Hz pre-test → ${(f0 * (1 - shift / 100)).toFixed(1)} Hz post-test (${shift ? `−${shift.toFixed(1)}%: something moved` : 'no shift'})${drs.some((d) => /rattling/.test(d.text)) ? '; particle impact noise' : ''}`;
    }
    case 'tvac': return n ? `Hot case: ${drs.filter((d) => /temperature/.test(d.text)).length} unit(s) over limit; cold case heater duty ${(55 + rand(ait.seed, 'cold') * 20).toFixed(0)}%` : 'All units within limits in 4 hot/cold cycles; thermal balance matched the model within 3 °C';
    case 'emc': return n ? `${n} emission(s) above the limit line` : 'Radiated emissions under the limit line; no susceptibility';
    case 'acoustic': return n ? `${n} discrepancy(ies) at 141 dB OASPL` : 'No damage at 141 dB OASPL for 2 minutes';
    default: return n ? `${n} discrepancy(ies)` : 'All checks nominal';
  }
}

// ------------------------------------------------------------------ fixing what tests find
/**
 * Puts the rework for a found defect on its item. Things inside a closed bay or the closed cabin need
 * access first: panels and everything bolted onto them come off (the team does that; the clock pays).
 */
export function applyRework(ait: Ait, plan: Plan, d: Defect, dr: Dr): { ait: Ait; accessHours: number } {
  const item = plan.byId[d.item];
  let accessHours = 0;
  const s = ait.items[d.item];
  if (!item || !s) return { ait, accessHours };
  const zone = (item.mounts.find((m) => m.id === s.mount) ?? item.mounts[0]).zone;
  const closedBay = zone?.startsWith('b') && isPlaced(plan.byId[`sm.panel.${zone}`], ait.items[`sm.panel.${zone}`]);
  if (closedBay || zone === 'cabin') {
    const r = openZone(ait, plan, zone!);
    ait = r.ait;
    accessHours = r.hours;
  }
  const st = ait.items[d.item];
  if (d.kind === 'tim' || d.kind === 'esd') {
    // remove the unit: TIM is redone on the same unit; an ESD-damaged unit is replaced
    const replace = d.kind === 'esd';
    const r = resetItems(ait, plan, [d.item], replace);
    return { ait: r.ait, accessHours: accessHours + r.hours };
  }
  const points = d.kind === 'preload' ? (item.steps[d.step ?? 0].points ?? []).map((p) => p.id) : d.point ? [d.point] : [];
  if (!points.length || d.step === undefined) return { ait, accessHours };
  const rw: Rework = { id: `rw${ait.seq}-${dr.id}`, step: d.step, points, reason: `${dr.id}: ${dr.text}`, defect: d.id };
  const qa = item.steps.findIndex((x) => x.kind === 'qa');
  const next: ItemState = { ...st, rework: [...st.rework, rw], step: qa >= 0 ? Math.min(st.step, qa) : st.step };
  return { ait: { ...ait, seq: ait.seq + 1, items: { ...ait.items, [d.item]: next } }, accessHours };
}

/** Reopens a closed bay (panel and everything on it) or the cabin hatch. */
export function openZone(ait: Ait, plan: Plan, zone: string): { ait: Ait; hours: number } {
  if (zone === 'cabin') {
    const co = plan.byId['cm.co'];
    const st = ait.items['cm.co'];
    if (!co || !st) return { ait, hours: 0 };
    return { ait: { ...ait, items: { ...ait.items, 'cm.co': { ...st, step: 0, vals: {}, rework: [] } } }, hours: 2 };
  }
  return resetItems(ait, plan, [`sm.co.${zone}`], false);
}

/**
 * Takes items off the spacecraft along with everything that depends on them: parts go back to stores
 * (or back to fabrication when replaced), closeouts and mates must be done again. If the mate is undone the
 * crew module comes back to its stand.
 */
export function resetItems(ait: Ait, plan: Plan, ids: string[], replace: boolean): { ait: Ait; hours: number } {
  const set = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const d of plan.items) {
      if (set.has(d.id)) continue;
      const s = ait.items[d.id];
      if (!s || (s.step === 0 && s.status !== 'installed') || (d.carry === 'none' && s.step === 0)) continue;
      if (d.requires.some((r) => set.has(r))) { set.add(d.id); grew = true; }
    }
  }
  const items = { ...ait.items };
  let hours = 0;
  let cm = ait.cm;
  for (const id of set) {
    const d = plan.byId[id];
    const s = items[id];
    if (!d || !s) continue;
    hours += d.steps.reduce((h, x) => h + x.hours, 0) * 0.4;
    if (d.kind === 'mate' && cm === 'stack') cm = 'stand';
    const keepMount = d.mounts.length === 1 ? d.mounts[0].id : s.mount;
    if (d.carry === 'none') items[id] = { ...s, step: 0, vals: {}, rework: [] };
    else if (replace && ids.includes(id)) items[id] = { ...s, status: 'fab', readyAt: ait.clock + d.leadDays * HOURS_PER_DAY, sn: s.sn + 1, step: 0, vals: {}, rework: [], mount: keepMount };
    else items[id] = { ...s, status: d.carry === 'crane' ? 'stores' : 'stores', step: 0, vals: {}, rework: [], mount: keepMount };
  }
  // defects on parts that come off are cleared (the work is redone)
  const defects = ait.defects.map((x) => (set.has(x.item) && !x.fixed ? { ...x, fixed: true } : x));
  return { ait: { ...ait, items, cm, defects }, hours };
}

/** Latent defects still on board: what flies if nothing else finds them. */
export const latentDefects = (ait: Ait) => ait.defects.filter((d) => !d.found && !d.fixed);
