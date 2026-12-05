import {
  AUX_THRUSTERS, AVIONICS, BATTERY, CAPSULES, CO2_REMOVAL, CONSUMABLES, ECLSS_BASE, ENGINES, GIMBALS, HEAT_SHIELD_AREA_FACTOR,
  HEAT_SHIELD_CARRIER_KG_M2, HEAT_SHIELDS, HGA, OPTICAL_NAV, PROPELLANTS, RADIATOR_KG_PER_M2, SERVICE_MODULE_BASE_KG,
  SHELTERS, SOLAR_CELLS,
} from '../../sim/design/catalog';
import type { Design } from '../../sim/design/design';
import { computeBudgets } from '../../sim/design/budgets';
import type { GroupKey } from '../draft';
import { BAY_ANGLES, bayLabel, cmGeom, polar, smGeom } from './geometry';
import { BOLT_TORQUE, FITTING_TORQUE, SPEC } from './tools';
import type { Carry, ItemDef, ItemDims, ItemKind, ModuleId, Mount, Plan, Point, Step, Vec3 } from './types';
import { buildSiteItems } from '../site/sitePlan';

/**
 * The build plan: every flight item the design produces, where it can mount, and its work-order steps,
 * in the order a real integration team would sequence them (structure → propulsion → equipment →
 * closeouts → outer panels → mechanisms → crew module outfitting → heat shield → mate → abort system).
 *
 * Torques, bonding and leak limits follow common aerospace practice (see tools.ts). Item masses split the
 * budget masses of src/sim/design/budgets.ts so the built spacecraft weighs what the design says.
 */

const deg = Math.PI / 180;

// ------------------------------------------------------------------ point helpers
const pt = (id: string, p: Vec3, n: Vec3 = [1, 0, 0], label?: string): Point => ({ id, p, n, label });

/** Points on an arc around the local y axis (angles in radians, 0 = +x). */
function arcPts(prefix: string, n: number, r: number, y: number, a0: number, a1: number, normal: 'out' | 'up' = 'out', start = 1): Point[] {
  return Array.from({ length: n }, (_, i) => {
    const a = n === 1 ? (a0 + a1) / 2 : a0 + ((a1 - a0) * i) / (n - (Math.abs(a1 - a0 - 2 * Math.PI) < 1e-6 ? 0 : 1));
    const c = Math.cos(a), s = Math.sin(a);
    return pt(`${prefix}${i + start}`, [r * c, y, r * s], normal === 'up' ? [0, 1, 0] : [c, 0, s]);
  });
}

/** Standard cross pattern for a closed bolt circle (1-5-3-7-2-6-4-8 …); centre-out for open rows. */
export function starOrder(n: number, closed: boolean): number[] {
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);
  if (!closed) {
    const mid = (n - 1) / 2;
    return Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b);
  }
  const chosen: number[] = [];
  const dist = (a: number, b: number) => Math.min(Math.abs(a - b), n - Math.abs(a - b));
  const remaining = new Set(Array.from({ length: n }, (_, i) => i));
  while (remaining.size) {
    let best = -1, bestD = -1;
    for (const i of remaining) {
      const d = chosen.length ? Math.min(...chosen.map((c) => dist(c, i))) : n;
      if (d > bestD) { bestD = d; best = i; }
    }
    chosen.push(best);
    remaining.delete(best);
    if (n % 2 === 0) {
      const opp = (best + n / 2) % n;
      if (remaining.has(opp)) { chosen.push(opp); remaining.delete(opp); }
    }
  }
  return chosen;
}

// ------------------------------------------------------------------ step builders
const S = {
  place: (carry: Carry, text?: string): Step => ({ kind: 'place', text: text ?? (carry === 'crane' ? 'Rig, lift and lower onto the mount (guide pins)' : 'Kit from bonded stores, carry, align on the guide pins and seat'), hours: carry === 'crane' ? 2 : 0.5 }),
  torque: (points: Point[], size: string, closed: boolean, nm = BOLT_TORQUE[size]): Step => ({
    kind: 'torque', points, size, spec: nm, order: starOrder(points.length, closed),
    text: `Torque ${points.length}× ${size} to ${fmtNm(nm)} N·m${points.length > 2 ? (closed ? ', cross pattern' : ', centre-out') : ''}`,
    hours: 0.05 * points.length,
  }),
  stripe: (points: Point[]): Step => ({ kind: 'stripe', points, text: 'Apply torque stripe across fastener head and washer', hours: 0.02 * points.length }),
  mate: (points: Point[]): Step => ({ kind: 'mate', points, text: `Mate ${points.map((p) => p.id).join(', ')} (38999): turn coupling to the click, no red band`, hours: 0.1 * points.length }),
  rf: (points: Point[]): Step => ({ kind: 'rf', points, spec: 0.9, text: `Mate ${points.map((p) => p.id).join(', ')} (SMA), torque 0.9 N·m`, hours: 0.1 * points.length }),
  fitting: (points: Point[], size: string): Step => ({ kind: 'fitting', points, size, spec: FITTING_TORQUE[size], text: `Torque ${points.length}× ${size} B-nut to ${FITTING_TORQUE[size]} N·m (crowfoot)`, hours: 0.15 * points.length }),
  leak: (points: Point[]): Step => ({ kind: 'leak', points, spec: SPEC.leakMax, text: `Helium leak check ${points.length} joint${points.length > 1 ? 's' : ''} ≤ 1×10⁻⁶ scc/s`, hours: 0.2 * points.length }),
  prep: (points: Point[]): Step => ({ kind: 'prep', points, text: 'Prep bonding surfaces: abrade to bare metal, IPA wipe', hours: 0.1 * points.length }),
  bond: (points: Point[]): Step => ({ kind: 'bond', points, spec: SPEC.bondMaxMohm, text: `Measure bonding ≤ ${SPEC.bondMaxMohm} mΩ`, hours: 0.1 * points.length }),
  tim: (p: Point): Step => ({ kind: 'tim', points: [p], text: 'Apply thermal interface pad to the mounting face', hours: 0.2 }),
  tape: (points: Point[]): Step => ({ kind: 'tape', points, text: `Tape ${points.length} blanket seams (no lifted edges)`, hours: 0.1 * points.length }),
  clamp: (points: Point[]): Step => ({ kind: 'clamp', points, text: `Close ${points.length} P-clamps, trim ties, collect clippings`, hours: 0.05 * points.length }),
  lockwire: (points: Point[]): Step => ({ kind: 'lockwire', points, text: `Safety-wire ${points.length} bolt pairs, ${SPEC.twists[0]}–${SPEC.twists[1]} twists per inch`, hours: 0.15 * points.length }),
  align: (text: string): Step => ({ kind: 'align', text, spec: 0.05, hours: 1.5 }),
  strap: (points: Point[]): Step => ({ kind: 'strap', points, text: 'Secure stowage straps', hours: 0.05 * points.length }),
  inspect: (points: Point[], text = 'Closeout inspection: look for FOD and loose items'): Step => ({ kind: 'inspect', points, text, hours: 0.3 }),
  photo: (points: Point[]): Step => ({ kind: 'photo', points, text: 'Closeout photographs', hours: 0.1 * points.length }),
  qa: (text = 'QA buy-off'): Step => ({ kind: 'qa', text, hours: 0.5 }),
};
const fmtNm = (x: number) => (x < 10 ? x.toFixed(1) : x.toFixed(0));

// ------------------------------------------------------------------ item builder
interface Spec {
  id: string;
  pn: string;
  name: string;
  module: ModuleId;
  group: GroupKey;
  kind: ItemKind;
  massKg: number;
  heatW?: number;
  dims?: ItemDims;
  carry: Carry;
  esd?: boolean;
  mounts: Mount[];
  requires?: string[];
  steps: Step[];
  routine?: boolean;
  leadDays: number;
  optional?: boolean;
  note?: string;
}

function item(s: Spec): ItemDef {
  const dims = s.dims ?? {};
  return {
    ...s,
    heatW: s.heatW ?? 0,
    dims,
    esd: !!s.esd,
    requires: s.requires ?? [],
    routine: !!s.routine,
    specKey: `${s.kind}:${JSON.stringify(dims)}:${s.mounts.map((m) => m.id).join(',')}`,
  };
}

const fixed = (id: string, label: string, pos: Vec3, rotY = 0, zone?: string): Mount => ({ id, label, pos, rotY, zone });
const radial = (id: string, label: string, r: number, theta: number, y: number, zone?: string): Mount =>
  ({ id, label, pos: polar(r, theta, y), rotY: -theta, zone });
/** Interior mount on the cabin wall: item +x points inward. */
const inward = (id: string, label: string, r: number, theta: number, y: number, zone = 'cabin'): Mount =>
  ({ id, label, pos: polar(r, theta, y), rotY: -theta + Math.PI, zone });

/** Bolt/connector layout for a rack-mounted electronics box (base at x = 0, front face at x = depth). */
function boxPoints(w: number, h: number, depth: number, connectors: number, rfs = 0) {
  const ear = w / 2 + 0.035;
  const bolts = [pt('B1', [0.012, 0.05, -ear]), pt('B2', [0.012, h - 0.05, ear]), pt('B3', [0.012, h - 0.05, -ear]), pt('B4', [0.012, 0.05, ear])];
  const conns = Array.from({ length: connectors }, (_, i) => pt(`J${i + 1}`, [depth, h * 0.62, -w / 2 + (w * (i + 0.5)) / Math.max(connectors + rfs, 1)]));
  const rf = Array.from({ length: rfs }, (_, i) => pt(`RF${i + 1}`, [depth, h * 0.62, -w / 2 + (w * (connectors + i + 0.5)) / (connectors + rfs)]));
  const bondPads = [pt('E1', [0.006, 0.02, -(ear + 0.04)]), pt('E2', [0.006, 0.02, ear + 0.04])];
  const tim = pt('TIM', [0.004, h / 2, 0]);
  return { bolts, conns, rf, bondPads, tim };
}

interface BoxSpec {
  id: string; pn: string; name: string; group: GroupKey; massKg: number; heatW: number; w: number; h: number; depth: number;
  connectors: number; rfs?: number; esd?: boolean; bond?: boolean; tim?: boolean; size?: string; fittings?: number;
  color?: string; label?: string; requires?: string[]; leadDays?: number; note?: string;
}

/** A box that mounts in a service-module equipment bay slot: the player chooses which bay. */
function bayBox(b: BoxSpec, mounts: Mount[], kind: ItemKind = 'box'): ItemDef {
  const pts = boxPoints(b.w, b.h, b.depth, b.connectors, b.rfs ?? 0);
  const size = b.size ?? 'M5';
  const fittings = Array.from({ length: b.fittings ?? 0 }, (_, i) => pt(`F${i + 1}`, [b.depth, b.h * 0.25, -b.w / 4 + (i * b.w) / 2]));
  const steps: Step[] = [
    ...(b.bond ? [S.prep(pts.bondPads)] : []),
    ...(b.tim !== false ? [S.tim(pts.tim)] : []),
    S.place('hand'),
    S.torque(pts.bolts, size, true),
    S.stripe(pts.bolts),
    ...(fittings.length ? [S.fitting(fittings, '⅜″'), S.leak(fittings)] : []),
    ...(pts.conns.length ? [S.mate(pts.conns)] : []),
    ...(pts.rf.length ? [S.rf(pts.rf)] : []),
    ...(b.bond ? [S.bond(pts.bondPads)] : []),
    S.qa(),
  ];
  return item({
    id: b.id, pn: b.pn, name: b.name, module: 'sm', group: b.group, kind, massKg: b.massKg, heatW: b.heatW,
    dims: { w: b.w, h: b.h, depth: b.depth, color: b.color, label: b.label ?? '' }, carry: 'hand', esd: b.esd,
    mounts, requires: ['sm.harness', ...(b.requires ?? [])], steps, leadDays: b.leadDays ?? 6, note: b.note,
  });
}

// ------------------------------------------------------------------ the plan
export function buildPlan(d: Design): Plan {
  const g = smGeom(d);
  const c = cmGeom(d);
  const items: ItemDef[] = [];
  const add = (...xs: ItemDef[]) => items.push(...xs);

  const r = computeBudgets(d);
  const engine = ENGINES[d.mainEngine];
  const prop = PROPELLANTS[engine.propellant];
  const capsule = CAPSULES[d.capsule];
  const avionics = AVIONICS[d.avionics];
  const co2 = CO2_REMOVAL[d.co2Removal];
  const shelter = SHELTERS[d.shelter];
  const cell = SOLAR_CELLS[d.cells];
  const gimbal = GIMBALS[d.gimbal];
  const { R, L } = g;

  // ================================================================ service module: primary structure
  const smStructure = SERVICE_MODULE_BASE_KG;
  const longeronKg = 18, ringKg = 380, panelKg = 22, strutKg = 8, rcsPodKg = 25, harnessKg = 120, regKg = 45, lineKg = 12;
  const pcduKg = 25, heaterCtlKg = 12, pumpKg = 30, mliKg = 10;
  const allocated = 8 * longeronKg + ringKg + 4 * panelKg + 4 * strutKg + 6 * rcsPodKg + harnessKg + regKg + 3 * lineKg + pcduKg + heaterCtlKg + pumpKg + 4 * mliKg + 2 * 15;
  const aftKg = Math.max(600, smStructure - allocated);

  add(item({
    id: 'sm.aft', pn: 'RW-SM-1001', name: 'Aft bulkhead & thrust structure', module: 'sm', group: 'D', kind: 'bulkhead',
    massKg: aftKg, dims: { R, h: g.aftH, holeR: g.holeR }, carry: 'crane', mounts: [fixed('stand', 'SM work stand', [0, 0, 0])],
    steps: [S.place('crane'), S.torque(arcPts('B', 12, R - 0.1, g.aftH, 0, 2 * Math.PI, 'up'), 'M12', true), S.stripe(arcPts('B', 12, R - 0.1, g.aftH, 0, 2 * Math.PI, 'up')), S.qa()],
    leadDays: 5, note: 'Primary load path: everything on the service module hangs off this ring. Bolted to the stand adapter for integration.',
  }));

  // engine on the thrust frame, through the bulkhead opening
  const engFlange = arcPts('B', 8, g.engine.flangeR, 0.02, 0, 2 * Math.PI, 'up');
  const wires = arcPts('W', 4, g.engine.flangeR + 0.04, 0.05, Math.PI / 8, 2 * Math.PI + Math.PI / 8, 'up');
  add(item({
    id: 'sm.engine', pn: `RW-PR-2001`, name: `Main engine (${engine.name.split(' (')[0]})`, module: 'sm', group: 'D', kind: 'engine',
    massKg: engine.massKg, dims: { exitR: g.engine.exitR, len: g.engine.len, cryo: g.engine.cryo }, carry: 'crane',
    mounts: [fixed('thrust', 'Thrust frame', [0, g.aftH, 0])], requires: ['sm.aft'],
    steps: [S.place('crane', 'Lower through the open frame onto the thrust frame'), S.torque(engFlange, 'M10', true), S.lockwire(wires), S.stripe(engFlange),
      S.align('Align the thrust axis to the module axis with the laser tracker (shim the mount pads) ≤ 0.05°'), S.qa()],
    leadDays: 10, note: 'Thrust misalignment is paid for in flight with RCS propellant and gimbal trim. Lockwire the flange bolts.',
  }));
  for (const [i, a] of [0, 90].entries()) {
    const theta = a * deg;
    add(item({
      id: `sm.tvc${i + 1}`, pn: `RW-PR-210${i + 1}`, name: `Engine gimbal actuator ${i + 1} (${i ? 'yaw' : 'pitch'})`, module: 'sm', group: 'D', kind: 'actuator',
      massKg: 15, heatW: 20, dims: { len: 0.55 }, carry: 'hand', mounts: [radial(`tvc${i}`, i ? 'Yaw bracket' : 'Pitch bracket', 0.78, theta, g.aftH)],
      requires: ['sm.engine'],
      steps: [S.place('hand'), S.torque([pt('B1', [0.03, 0.04, -0.07]), pt('B2', [0.03, 0.04, 0.07]), pt('B3', [-0.05, 0.04, -0.07]), pt('B4', [-0.05, 0.04, 0.07])], 'M8', true),
        S.stripe([pt('B1', [0.03, 0.04, -0.07]), pt('B2', [0.03, 0.04, 0.07]), pt('B3', [-0.05, 0.04, -0.07]), pt('B4', [-0.05, 0.04, 0.07])]),
        S.mate([pt('J1', [0.08, 0.22, 0])]), S.qa()],
      leadDays: 7,
    }));
  }

  for (let k = 0; k < 8; k++) {
    const theta = k * 45 * deg;
    const bolts = [pt('B1', [0.07, 0.07, -0.035]), pt('B2', [0.07, 0.07, 0.035])];
    add(item({
      id: `sm.long${k + 1}`, pn: `RW-SM-11${String(k + 1).padStart(2, '0')}`, name: `Longeron ${k + 1} (${k * 45}°)`, module: 'sm', group: 'D', kind: 'longeron',
      massKg: longeronKg, dims: { len: L - g.aftH - g.ringH }, carry: 'hand', mounts: [radial(`l${k}`, `Station ${k * 45}°`, R - 0.08, theta, g.aftH)],
      requires: ['sm.aft'], steps: [S.place('hand'), S.torque(bolts, 'M8', false), S.stripe(bolts)], routine: true, leadDays: 4,
    }));
  }

  // propellant tanks: opposite pairs hold the same fluid so the centre of mass stays on the axis as they drain
  g.tanks.forEach((t, i) => {
    const bolts = arcPts('B', 8, t.r + 0.04, 0.03, -70 * deg, 70 * deg);
    add(item({
      id: `sm.tank${i + 1}`, pn: `RW-PR-22${i + 1}0`, name: `${t.fluid} propellant tank (${t.label.split(' ').pop()})`, module: 'sm', group: 'D', kind: 'tank',
      massKg: (prop.tankMassFraction * d.propellantKg) / 4 * (t.fluid === 'LH2' ? 1.4 : t.fluid === 'LOX' ? 0.6 : 1),
      dims: { r: t.r, cyl: t.cyl, fluid: t.fluid }, carry: 'crane',
      mounts: [radial(`t${i}`, `Tank bay ${Math.round(t.angle / deg)}°`, g.tankD, t.angle, g.tankBase)],
      requires: ['sm.aft', 'sm.tvc1', 'sm.tvc2'],
      steps: [S.place('crane'), S.torque(bolts, 'M10', false), S.stripe(bolts), S.qa()], leadDays: 8,
      note: t.cyl === 0 ? 'Spherical: your propellant load fits without a cylindrical section.' : `Cylindrical section ${t.cyl.toFixed(2)} m long.`,
    }));
  });

  for (const [i, a] of [90, 270].entries()) {
    const bolts = [pt('B1', [0.0, 0.03, -0.3]), pt('B2', [0.0, 0.03, 0.3]), pt('B3', [-0.3, 0.03, -0.3]), pt('B4', [-0.3, 0.03, 0.3])];
    add(item({
      id: `sm.copv${i + 1}`, pn: `RW-PR-230${i + 1}`, name: `Helium pressurant bottle ${i + 1} (COPV)`, module: 'sm', group: 'D', kind: 'copv',
      massKg: prop.pressurizationKg / 2, dims: { r: g.copvR }, carry: 'crane', mounts: [radial(`c${i}`, `Bay ${bayLabel(a)} floor`, 1.55, a * deg, g.aftH)],
      requires: ['sm.aft'], steps: [S.place('crane'), S.torque(bolts, 'M8', true), S.stripe(bolts), S.qa()], leadDays: 8,
      note: 'Composite-overwrapped pressure vessel at 31 MPa. Handle with the lifting fixture only; no dents, no scratches.',
    }));
  }

  const ringBolts = Array.from({ length: 8 }, (_, k) => [-4, 4].map((o, j) => {
    const a = (k * 45 + o) * deg;
    return pt(`B${k * 2 + j + 1}`, [(R - 0.02) * Math.cos(a), 0.06, (R - 0.02) * Math.sin(a)], [Math.cos(a), 0, Math.sin(a)]);
  })).flat();
  add(item({
    id: 'sm.ring', pn: 'RW-SM-1201', name: 'Forward ring frame', module: 'sm', group: 'D', kind: 'ring', massKg: ringKg,
    dims: { R, h: g.ringH }, carry: 'crane', mounts: [fixed('fwd', 'Forward frame', [0, L - g.ringH, 0])],
    requires: [...Array.from({ length: 8 }, (_, k) => `sm.long${k + 1}`), 'sm.tank1', 'sm.tank2', 'sm.tank3', 'sm.tank4', 'sm.copv1', 'sm.copv2'],
    steps: [S.place('crane', 'Lower over the longerons; guide pins into every clip'), S.torque(ringBolts, 'M8', true), S.stripe(ringBolts), S.qa('QA buy-off: primary structure complete')],
    leadDays: 5, note: 'Closes the primary structure. The tanks cannot come out past it any more.',
  }));

  g.tanks.forEach((t, i) => {
    const top = g.tankBase + t.height;
    const end = polar(R - 0.22, t.angle, L - g.ringH);
    const start = polar(g.tankD, t.angle, top);
    const len = Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]);
    const bolts = [pt('B1', [len - 0.05, 0.03, -0.03]), pt('B2', [len - 0.05, 0.03, 0.03])];
    add(item({
      id: `sm.strut${i + 1}`, pn: `RW-SM-130${i + 1}`, name: `Tank support strut ${i + 1}`, module: 'sm', group: 'D', kind: 'strut',
      massKg: strutKg, dims: { len, rise: end[1] - start[1] }, carry: 'hand',
      mounts: [radial(`s${i}`, 'Tank dome boss', g.tankD, t.angle, top)], requires: ['sm.ring', `sm.tank${i + 1}`],
      steps: [S.place('hand'), S.torque(bolts, 'M8', false), S.stripe(bolts)], routine: true, leadDays: 4,
    }));
  });

  // regulator panel lives in the +X bay bottom slot
  {
    const b0 = g.bays[0].slots[0];
    const w = 0.5, h = 0.38, depth = 0.22;
    const pts = boxPoints(w, h, depth, 2);
    const fittings = [0, 1, 2, 3].map((i) => pt(`F${i + 1}`, [depth, 0.1, -0.18 + i * 0.12]));
    add(item({
      id: 'sm.reg', pn: 'RW-PR-2401', name: 'Pressure regulation & isolation valve panel', module: 'sm', group: 'D', kind: 'regPanel',
      massKg: regKg, heatW: 15, dims: { w, h, depth }, carry: 'hand', mounts: [radial(b0.id, 'Bay +X, slot 1', g.bayR, 0, b0.y0, 'b0')],
      requires: ['sm.copv1', 'sm.copv2', 'sm.ring'],
      steps: [S.place('hand'), S.torque(pts.bolts, 'M6', true), S.stripe(pts.bolts), S.fitting(fittings, '¼″'), S.leak(fittings), S.qa()],
      leadDays: 7, note: 'Drops 31 MPa helium to tank pressure. Every joint must be leak-tight.',
    }));
  }

  // propellant feed lines: two tanks of a fluid → engine inlet
  const fluidPairs: [string, number[]][] = g.engine.cryo ? [['LH2', [0, 2]], ['LOX', [1, 3]]] : [['MMH', [0, 2]], ['MON-3', [1, 3]]];
  fluidPairs.forEach(([fluid, tanks], i) => {
    const inletA = (i === 0 ? 20 : 200) * deg;
    const ends = tanks.map((ti) => polar(g.tankD - g.tanks[ti].r * 0.55, g.tanks[ti].angle, g.tankBase + 0.1));
    const inlet = polar(0.47, inletA, g.aftH + 0.15);
    const fittings = [pt('F1', ends[0]), pt('F2', ends[1]), pt('F3', inlet)];
    const clamps = [pt('C1', polar(0.85, g.tanks[tanks[0]].angle - 0.25, g.aftH + 0.08), [0, 1, 0]), pt('C2', polar(0.85, g.tanks[tanks[1]].angle + 0.25, g.aftH + 0.08), [0, 1, 0])];
    add(item({
      id: `sm.feed${i + 1}`, pn: `RW-PR-25${i + 1}0`, name: `${fluid} feed line set`, module: 'sm', group: 'D', kind: 'feedLine',
      massKg: lineKg, dims: { path: [ends[0], inlet, ends[1]] as Vec3[], fluid }, carry: 'hand', mounts: [fixed('feed', 'Feed routing', [0, 0, 0])],
      requires: [`sm.tank${tanks[0] + 1}`, `sm.tank${tanks[1] + 1}`, 'sm.engine'],
      steps: [S.place('hand'), S.fitting(fittings, '½″'), S.leak(fittings), S.clamp(clamps), S.qa()], leadDays: 6,
    }));
  });
  {
    const reg = polar(g.bayR + 0.22, 0, g.bays[0].slots[0].y0 + 0.1);
    const tops = g.tanks.map((t) => polar(g.tankD, t.angle, g.tankBase + t.height));
    const fittings = [pt('F1', reg), ...tops.map((p, i) => pt(`F${i + 2}`, p, [0, 1, 0]))];
    add(item({
      id: 'sm.press', pn: 'RW-PR-2601', name: 'Pressurant line set', module: 'sm', group: 'D', kind: 'pressLine',
      massKg: lineKg, dims: { path: [reg, ...tops] as Vec3[] }, carry: 'hand', mounts: [fixed('press', 'Pressurant routing', [0, 0, 0])],
      requires: ['sm.reg', 'sm.strut1', 'sm.strut2', 'sm.strut3', 'sm.strut4'],
      steps: [S.place('hand'), S.fitting(fittings, '¼″'), S.leak(fittings), S.qa()], leadDays: 6,
    }));
  }

  // main harness: a ring above the bulkhead with a riser in every bay
  {
    const clamps = arcPts('C', 8, 1.85, g.aftH + 0.2, 22.5 * deg, 2 * Math.PI + 22.5 * deg, 'up');
    add(item({
      id: 'sm.harness', pn: 'RW-EP-3001', name: 'Service module main harness', module: 'sm', group: 'E', kind: 'harness',
      massKg: harnessKg, dims: { r: 1.85, y: g.aftH + 0.2, riserTop: L - 0.5 }, carry: 'hand', mounts: [fixed('harness', 'Harness routing', [0, 0, 0])],
      requires: ['sm.ring'], steps: [S.place('hand', 'Lay the harness into the routing path'), S.clamp(clamps), S.qa()], leadDays: 6,
      note: 'Every box in the bays plugs into this harness. Missed clamps chafe through insulation under vibration.',
    }));
  }

  // equipment bay boxes: the player picks the bay; slots are shared
  const slotMounts = (exclude: string[] = []) =>
    g.bays.flatMap((b) => b.slots.filter((s) => !exclude.includes(s.id)).map((s, i) =>
      radial(s.id, `${b.label}, slot ${b.id === 'b0' ? i + 2 : i + 1}`, g.bayR, b.angle, s.y0, b.id)));
  const bays = slotMounts([g.bays[0].slots[0].id]);
  add(bayBox({ id: 'sm.pcdu', pn: 'RW-EP-3101', name: 'Power control & distribution unit', group: 'E', massKg: pcduKg, heatW: 180, w: 0.5, h: 0.34, depth: 0.32, connectors: 4, esd: true, bond: true, color: '#3a3f47', label: 'PCDU', note: 'Dissipates ~180 W: put it in a bay with radiator margin.' }, bays));
  const packs = Math.max(2, Math.ceil(d.batteryKwh / 4));
  for (let i = 0; i < packs; i++)
    add(bayBox({ id: `sm.bat${i + 1}`, pn: `RW-EP-32${String(i + 1).padStart(2, '0')}`, name: `Li-ion battery pack ${i + 1} (${(d.batteryKwh / packs).toFixed(1)} kWh)`, group: 'E', massKg: (d.batteryKwh * 1000) / BATTERY.whPerKg / packs, heatW: 25, w: 0.46, h: 0.3, depth: 0.36, connectors: 1, size: 'M6', color: '#5a4a2c', label: 'BATT', note: 'Heavy: where you put the packs moves the centre of mass.' }, bays, 'battery'));
  add(bayBox({ id: 'sm.xpdr', pn: 'RW-CM-4101', name: `${d.band}-band transponder`, group: 'G', massKg: HGA.txBaseKg + 3, heatW: 40, w: 0.32, h: 0.22, depth: 0.28, connectors: 2, rfs: 1, esd: true, bond: true, color: '#4a5263', label: 'XPDR' }, bays));
  add(bayBox({ id: 'sm.sspa', pn: 'RW-CM-4201', name: `Power amplifier (${d.txPowerW} W RF)`, group: 'G', massKg: HGA.txKgPerW * d.txPowerW + 2, heatW: d.txPowerW * 1.5, w: 0.3, h: 0.2, depth: 0.3, connectors: 1, rfs: 2, esd: true, bond: true, color: '#6b5a2a', label: 'SSPA', note: 'RF cable loss grows with the distance to the antenna side.' }, bays));
  add(bayBox({ id: 'sm.htr', pn: 'RW-TC-5101', name: `Heater controller (${d.heaterW} W)`, group: 'F', massKg: heaterCtlKg, heatW: 15, w: 0.3, h: 0.2, depth: 0.22, connectors: 3, esd: true, color: '#45505c', label: 'HTR' }, bays));
  add(bayBox({ id: 'sm.pump', pn: 'RW-TC-5201', name: 'Coolant pump package', group: 'F', massKg: pumpKg, heatW: 60, w: 0.46, h: 0.34, depth: 0.32, connectors: 1, fittings: 2, color: '#556170', label: 'PUMP' }, bays));

  // closeouts of each bay, then the shear panels
  for (const b of g.bays) {
    const a = b.angle;
    const insp = [0.25, 0.5, 0.78].map((f, i) => pt(`I${i + 1}`, polar(1.7, a + (i - 1) * 0.35, g.aftH + (L - 0.6) * f)));
    add(item({
      id: `sm.co.${b.id}`, pn: `CO-SM-${b.id.toUpperCase()}`, name: `Closeout: ${b.label}`, module: 'sm', group: 'J', kind: 'closeout', massKg: 0,
      dims: { bay: b.id }, carry: 'none', mounts: [fixed('co', b.label, [0, 0, 0], 0, b.id)], requires: ['sm.harness', 'sm.press', 'sm.feed1', 'sm.feed2'],
      steps: [S.inspect(insp), S.photo(insp.slice(0, 2).map((p, i) => ({ ...p, id: `P${i + 1}` }))), S.qa('QA closeout buy-off')], leadDays: 0,
      note: 'Last look inside before the panel goes on. Anything left in there flies to the Moon.',
    }));
    const edge = [-42, 42].flatMap((e) => [0.15, 0.5, 0.85].map((f) => [e, f] as [number, number]));
    const bolts = [...edge, [0, 0.03], [0, 0.97]].map(([e, f], i) => {
      const ang = e * deg;
      return pt(`B${i + 1}`, [R * Math.cos(ang) - R + 0.01, g.aftH + (L - g.aftH - g.ringH) * f - g.aftH, R * Math.sin(ang)], [Math.cos(ang), 0, Math.sin(ang)]);
    });
    add(item({
      id: `sm.panel.${b.id}`, pn: `RW-SM-14${Math.round(a / deg / 90)}0`, name: `Shear panel ${bayLabel(Math.round(a / deg))}`, module: 'sm', group: 'D', kind: 'shearPanel',
      massKg: panelKg, dims: { R, h: L - g.aftH - g.ringH, span: 88 }, carry: 'hand', mounts: [radial('panel', b.label, R, a, g.aftH, b.id)],
      requires: [`sm.co.${b.id}`], steps: [S.place('hand'), S.torque(bolts, 'M5', false), S.stripe(bolts)], routine: true, leadDays: 4,
    }));
  }

  // radiators on the panels (+ deployable wings when the body is too small), then MLI
  const bodyRadArea = Math.min(d.radiatorAreaM2, 2 * Math.PI * R * L * 0.45);
  const radH = Math.min(L - 0.9, bodyRadArea / 4 / (R * 80 * deg));
  for (const b of g.bays) {
    const a = b.angle;
    const y0 = g.aftH + (L - g.aftH - g.ringH - radH) / 2;
    const bolts = [-38, 38].flatMap((e) => [0.1, 0.5, 0.9].map((f) => [e, f] as [number, number])).map(([e, f], i) => {
      const ang = e * deg;
      return pt(`B${i + 1}`, [(R + 0.03) * Math.cos(ang) - R, radH * f, (R + 0.03) * Math.sin(ang)], [Math.cos(ang), 0, Math.sin(ang)]);
    });
    const fittings = [-8, 8].map((e, i) => pt(`F${i + 1}`, [(R + 0.05) * Math.cos(e * deg) - R, -0.04, (R + 0.05) * Math.sin(e * deg)]));
    add(item({
      id: `sm.rad.${b.id}`, pn: `RW-TC-53${Math.round(a / deg / 90)}0`, name: `Radiator panel ${bayLabel(Math.round(a / deg))} (${(bodyRadArea / 4).toFixed(1)} m²)`, module: 'sm', group: 'F', kind: 'radiator',
      massKg: (bodyRadArea / 4) * RADIATOR_KG_PER_M2, dims: { R, h: radH, span: 80, coating: d.coating }, carry: 'hand',
      mounts: [radial('rad', b.label, R, a, y0)], requires: [`sm.panel.${b.id}`, 'sm.pump'],
      steps: [S.place('hand'), S.torque(bolts, 'M5', false), S.stripe(bolts), S.fitting(fittings, '⅜″'), S.leak(fittings), S.qa()], leadDays: 7,
    }));
    const seams = [-43, 43].flatMap((e) => [0.2, 0.8].map((f) => [e, f] as [number, number])).map(([e, f], i) =>
      pt(`S${i + 1}`, [(R + 0.06) * Math.cos(e * deg) - R, (L - g.aftH - g.ringH) * f, (R + 0.06) * Math.sin(e * deg)], [Math.cos(e * deg), 0, Math.sin(e * deg)]));
    const tab = [pt('G1', [0.06, 0.08, 0])];
    add(item({
      id: `sm.mli.${b.id}`, pn: `RW-TC-54${Math.round(a / deg / 90)}0`, name: `MLI blanket ${bayLabel(Math.round(a / deg))}`, module: 'sm', group: 'F', kind: 'mli',
      massKg: mliKg, dims: { R, h: L - g.aftH - g.ringH, span: 88, radY0: y0 - g.aftH, radH }, carry: 'hand',
      mounts: [radial('mli', b.label, R, a, g.aftH)], requires: [`sm.rad.${b.id}`],
      steps: [S.place('hand'), S.tape(seams), S.torque(tab, 'M4', false), S.qa()], routine: true, leadDays: 5,
      note: '20-layer aluminised Kapton. Ground tab to structure so charge cannot build up on the blanket.',
    }));
  }

  // RCS pods and auxiliary engines
  for (let k = 0; k < 6; k++) {
    const a = (30 + 60 * k) * deg;
    const bolts = [pt('B1', [0.02, -0.12, -0.12]), pt('B2', [0.02, 0.12, 0.12]), pt('B3', [0.02, 0.12, -0.12]), pt('B4', [0.02, -0.12, 0.12])];
    add(item({
      id: `sm.rcs${k + 1}`, pn: `RW-PR-27${k + 1}0`, name: `RCS thruster pod ${k + 1} (4 × 220 N)`, module: 'sm', group: 'D', kind: 'thrusterPod',
      massKg: rcsPodKg, heatW: 0, dims: {}, carry: 'hand', mounts: [radial(`p${k}`, `Upper ring ${(30 + 60 * k)}°`, R + 0.05, a, L - 0.55)],
      requires: ['sm.ring', 'sm.press'],
      steps: [S.place('hand'), S.torque(bolts, 'M6', true), S.stripe(bolts), S.fitting([pt('F1', [0.06, -0.2, 0])], '¼″'), S.leak([pt('F1', [0.06, -0.2, 0])]), S.mate([pt('J1', [0.06, 0.2, 0])]), S.qa()],
      leadDays: 7,
    }));
  }
  if (d.auxThrusters)
    for (let k = 0; k < 4; k++) {
      const a = k * 90 * deg;
      const bolts = [pt('B1', [0.02, 0.05, -0.15]), pt('B2', [0.02, 0.05, 0.15]), pt('B3', [0.02, 0.22, -0.15]), pt('B4', [0.02, 0.22, 0.15])];
      add(item({
        id: `sm.aux${k + 1}`, pn: `RW-PR-28${k + 1}0`, name: `Auxiliary engine pair ${k + 1} (2 × 490 N)`, module: 'sm', group: 'D', kind: 'auxPair',
        massKg: AUX_THRUSTERS.massKg / 4, dims: {}, carry: 'hand', mounts: [radial(`a${k}`, `Aft ring ${k * 90}°`, R + 0.04, a, 0.05)],
        requires: ['sm.feed1', 'sm.feed2'],
        steps: [S.place('hand'), S.torque(bolts, 'M6', true), S.stripe(bolts), S.fitting([pt('F1', [0.08, 0.3, 0])], '¼″'), S.leak([pt('F1', [0.08, 0.3, 0])]), S.mate([pt('J1', [0.08, 0.36, 0.1])]), S.qa()],
        leadDays: 7,
      }));
    }

  // solar arrays: drives on the primary longerons, wings stowed against the panels
  const wingLen = Math.min(d.arrayAreaM2 / 4 / 1.92, L * 2.2);
  for (let k = 0; k < 4; k++) {
    const a = (45 + 90 * k) * deg;
    const neighbours = [g.bays[k].id, g.bays[(k + 1) % 4].id];
    if (d.gimbal !== 'fixed')
      add(item({
        id: `sm.sada${k + 1}`, pn: `RW-EP-33${k + 1}0`, name: `Array drive ${k + 1} (${d.gimbal === 'twoAxis' ? '2-axis' : '1-axis'})`, module: 'sm', group: 'E', kind: 'sada',
        massKg: gimbal.massKg / 4, heatW: 10, dims: {}, carry: 'hand', mounts: [radial(`d${k}`, `Longeron ${45 + 90 * k}°`, R + 0.03, a, 0.45)],
        requires: neighbours.map((n) => `sm.mli.${n}`),
        steps: [S.place('hand'), S.torque([pt('B1', [0.01, 0.03, -0.1]), pt('B2', [0.01, 0.2, 0.1]), pt('B3', [0.01, 0.2, -0.1]), pt('B4', [0.01, 0.03, 0.1])], 'M6', true),
          S.stripe([pt('B1', [0.01, 0.03, -0.1]), pt('B2', [0.01, 0.2, 0.1]), pt('B3', [0.01, 0.2, -0.1]), pt('B4', [0.01, 0.03, 0.1])]), S.mate([pt('J1', [0.2, 0.12, 0])]), S.qa()],
        leadDays: 9,
      }));
    const hdrm = [0.25, 0.55, 0.85].map((f, i) => pt(`B${i + 1}`, [0.32, wingLen / 3 * f + 0.3, i % 2 ? 0.7 : -0.7]));
    add(item({
      id: `sm.wing${k + 1}`, pn: `RW-EP-34${k + 1}0`, name: `Solar array wing ${k + 1} (stowed, ${(d.arrayAreaM2 / 4).toFixed(1)} m²)`, module: 'sm', group: 'E', kind: 'wing',
      massKg: (d.arrayAreaM2 * cell.kgPerM2) / 4, dims: { len: wingLen, width: 1.92, cells: d.cells }, carry: 'crane',
      mounts: [radial(`w${k}`, `Wing station ${45 + 90 * k}°`, R + 0.2, a, 0.3)],
      requires: d.gimbal !== 'fixed' ? [`sm.sada${k + 1}`] : neighbours.map((n) => `sm.mli.${n}`),
      steps: [S.place('crane', 'Lift the stowed wing on its handling fixture; engage the hold-down cups'), S.torque(hdrm, 'M8', false), S.stripe(hdrm), S.mate([pt('J1', [0.15, 0.2, -0.2]), pt('J2', [0.15, 0.2, 0.2])]), S.qa()],
      leadDays: 9, note: 'Hold-down and release mechanisms keep the folded panels rigid through launch vibration.',
    }));
  }

  // antennas
  const hgaBig = d.hgaDiameterM > 1.4;
  const hgaMounts = [90, 270].map((a) => radial(`h${a}`, `Panel ${bayLabel(a)}`, R + 0.06, a * deg, L * 0.7));
  add(item({
    id: 'sm.hga', pn: 'RW-CM-4301', name: `High-gain antenna (${d.hgaDiameterM.toFixed(1)} m, ${d.band}-band)`, module: 'sm', group: 'G', kind: 'hga',
    massKg: HGA.baseKg + HGA.kgPerM2 * d.hgaDiameterM ** 2, dims: { D: d.hgaDiameterM }, carry: hgaBig ? 'crane' : 'hand', mounts: hgaMounts,
    requires: ['sm.mli.b90', 'sm.mli.b270'],
    steps: [S.place(hgaBig ? 'crane' : 'hand'), S.torque([pt('B1', [0.01, -0.1, -0.1]), pt('B2', [0.01, 0.1, 0.1]), pt('B3', [0.01, 0.1, -0.1]), pt('B4', [0.01, -0.1, 0.1])], 'M6', true),
      S.stripe([pt('B1', [0.01, -0.1, -0.1]), pt('B2', [0.01, 0.1, 0.1]), pt('B3', [0.01, 0.1, -0.1]), pt('B4', [0.01, -0.1, 0.1])]),
      S.rf([pt('RF1', [0.12, -0.15, -0.05]), pt('RF2', [0.12, -0.15, 0.05])]), S.mate([pt('J1', [0.12, 0.15, 0])]), S.qa()],
    leadDays: 8, note: 'The side you choose sets the RF cable run to the transponder and the balance against RELAY-1.',
  }));
  for (const [i, [a, y]] of ([[0, L - 0.25], [180, 0.4]] as [number, number][]).entries()) {
    const bolts = [pt('B1', [0.01, -0.05, -0.06]), pt('B2', [0.01, 0.05, 0.06]), pt('B3', [0.01, 0.05, -0.06])];
    add(item({
      id: `sm.lga${i + 1}`, pn: `RW-CM-440${i + 1}`, name: `Low-gain antenna ${i + 1}`, module: 'sm', group: 'G', kind: 'lga', massKg: 2, dims: {}, carry: 'hand',
      mounts: [radial(`g${i}`, `${a}° ${i ? 'aft' : 'forward'}`, R + 0.06, a * deg, y)], requires: [`sm.mli.b${a}`],
      steps: [S.place('hand'), S.torque(bolts, 'M4', true), S.rf([pt('RF1', [0.06, -0.06, 0])])], routine: true, leadDays: 5,
    }));
  }

  // RELAY-1 and its deployer: the side is the player's call (centre of mass!)
  const deployerKg = r.mass.deployerKg;
  add(item({
    id: 'sm.depl', pn: 'RW-PL-6101', name: 'RELAY-1 deployer & separation system', module: 'sm', group: 'I', kind: 'deployer', massKg: deployerKg,
    dims: { size: Math.min(1.4, 0.7 + deployerKg / 200) }, carry: 'hand',
    mounts: [0, 180].map((a) => radial(`r${a}`, `Panel ${bayLabel(a)}`, R + 0.06, a * deg, L * 0.62 - 0.4)),
    requires: ['sm.mli.b0', 'sm.mli.b180'],
    steps: [S.place('hand'), S.torque(arcPts('B', 8, 0.42, 0.4, -Math.PI, Math.PI, 'out').map((p) => ({ ...p, p: [0.02, 0.4 + p.p[2], p.p[0] * 0.9] as Vec3, n: [1, 0, 0] as Vec3 })), 'M8', true),
      S.stripe(arcPts('B', 8, 0.42, 0.4, -Math.PI, Math.PI, 'out').map((p) => ({ ...p, p: [0.02, 0.4 + p.p[2], p.p[0] * 0.9] as Vec3, n: [1, 0, 0] as Vec3 }))),
      S.mate([pt('J1', [0.3, 0.05, -0.25]), pt('J2', [0.3, 0.05, 0.25])]), S.prep([pt('E1', [0.01, 0.0, 0.5])]), S.bond([pt('E1', [0.01, 0.0, 0.5])]), S.qa()],
    leadDays: 10, note: `RELAY-1 is ${Math.round(r.mass.relayKg)} kg on one side of the stack. Balance it.`,
  }));
  add(item({
    id: 'sm.relay', pn: 'RW-PL-6001', name: `RELAY-1 satellite (${Math.round(r.mass.relayKg)} kg wet)`, module: 'sm', group: 'I', kind: 'relaySat', massKg: r.mass.relayKg,
    dims: { bus: 1.1 * Math.cbrt(Math.max(200, 180 + 2 * d.relayDishM ** 2 + d.relayPropellantKg) / 380), dish: d.relayDishM, array: d.relayArrayM2 }, carry: 'crane',
    mounts: [fixed('onDeployer', 'On the deployer', [0, 0, 0])], requires: ['sm.depl'],
    steps: [S.place('crane', 'Lift RELAY-1 on its fixture and seat it in the separation ring'), S.torque([pt('B1', [0.05, 0.4, -0.5]), pt('B2', [0.05, 0.4, 0.5])], 'M8', false),
      S.stripe([pt('B1', [0.05, 0.4, -0.5]), pt('B2', [0.05, 0.4, 0.5])]), S.mate([pt('J1', [0.05, 0.15, -0.3]), pt('J2', [0.05, 0.15, 0.3])]), S.qa('QA buy-off: payload integrated')],
    leadDays: 14, note: 'Delivered fuelled and tested by its contractor. Clamp-band bolts set the separation preload.',
  }));

  // crew module adapter, star trackers and nav camera (on the adapter)
  const adapterBolts = arcPts('B', 16, R - 0.1, 0.05, 0, 2 * Math.PI, 'out');
  add(item({
    id: 'sm.cma', pn: 'RW-CA-7001', name: 'Crew module adapter', module: 'sm', group: 'C', kind: 'adapter', massKg: 450,
    dims: { R, topR: g.adapterTopR, h: g.adapterH }, carry: 'crane', mounts: [fixed('top', 'Forward frame', [0, L, 0])],
    requires: ['sm.ring', 'sm.harness', ...['b0', 'b90', 'b180', 'b270'].map((b) => `sm.panel.${b}`)],
    steps: [S.place('crane'), S.torque(adapterBolts, 'M8', true), S.stripe(adapterBolts), S.mate([pt('J1', [R - 0.15, 0.35, 0.2]), pt('J2', [R - 0.15, 0.35, -0.2])]), S.qa()],
    leadDays: 6,
  }));
  const trackerMounts = BAY_ANGLES.map((a) => {
    const rr = g.adapterR(0.3) + 0.05;
    return { id: `st${a}`, label: `Adapter ${bayLabel(a)}`, pos: polar(rr, a * deg, L + 0.3), rotY: -a * deg } as Mount;
  });
  for (let i = 0; i < 2; i++) {
    const bolts = [pt('B1', [0.01, -0.06, -0.07]), pt('B2', [0.01, 0.06, 0.07]), pt('B3', [0.01, 0.06, -0.07])];
    add(item({
      id: `sm.st${i + 1}`, pn: `RW-GN-810${i + 1}`, name: `Star tracker ${i + 1}`, module: 'sm', group: 'H', kind: 'tracker', massKg: 4, heatW: 10,
      dims: { baffle: 0.22 }, carry: 'hand', esd: true, mounts: trackerMounts, requires: ['sm.cma'],
      steps: [S.place('hand'), S.torque(bolts, 'M5', true), S.align('Align the boresight to the alignment cube with the laser tracker ≤ 0.05°'), S.stripe(bolts), S.mate([pt('J1', [0.06, -0.08, 0])]), S.qa()],
      leadDays: 8, note: 'Two trackers about 90° apart give the best cross-axis accuracy; back-to-back gives the worst.',
    }));
  }
  if (d.opticalNav) {
    const bolts = [pt('B1', [0.01, -0.06, -0.07]), pt('B2', [0.01, 0.06, 0.07]), pt('B3', [0.01, 0.06, -0.07])];
    add(item({
      id: 'sm.opnav', pn: 'RW-GN-8201', name: 'Optical navigation camera', module: 'sm', group: 'H', kind: 'tracker', massKg: OPTICAL_NAV.massKg, heatW: OPTICAL_NAV.powerW,
      dims: { baffle: 0.35 }, carry: 'hand', esd: true, mounts: [{ id: 'on45', label: 'Adapter 45°', pos: polar(g.adapterR(0.3) + 0.05, 45 * deg, L + 0.3), rotY: -45 * deg }],
      requires: ['sm.cma'],
      steps: [S.place('hand'), S.torque(bolts, 'M5', true), S.align('Align the camera boresight ≤ 0.05°'), S.stripe(bolts), S.mate([pt('J1', [0.06, -0.08, 0])]), S.qa()], leadDays: 8,
    }));
  }

  // optional ballast on the aft ring
  for (let k = 0; k < 4; k++) {
    const bolts = [pt('B1', [0.01, 0.05, -0.15]), pt('B2', [0.01, 0.05, 0.15]), pt('B3', [0.01, 0.2, -0.15]), pt('B4', [0.01, 0.2, 0.15])];
    add(item({
      id: `sm.ballast${k + 1}`, pn: `RW-SM-190${k + 1}`, name: `Ballast plate ${k + 1} (25 kg tungsten)`, module: 'sm', group: 'D', kind: 'ballast', massKg: 25, dims: {}, carry: 'hand',
      mounts: BAY_ANGLES.map((a) => radial(`ba${a}`, `Aft ring ${bayLabel(a)}`, R + 0.02, (a + 22.5) * deg, 0.04)), requires: ['sm.aft'],
      steps: [S.place('hand'), S.torque(bolts, 'M10', true), S.stripe(bolts)], leadDays: 3, optional: true,
      note: 'Optional. Trims the lateral centre of mass at the cost of 25 kg each.',
    }));
  }

  // ================================================================ crew module
  const hsArea = Math.PI * c.Rb ** 2 * HEAT_SHIELD_AREA_FACTOR;
  const hsKg = hsArea * ((d.heatShieldCm / 100) * HEAT_SHIELDS[d.heatShield].densityKgM3 + HEAT_SHIELD_CARRIER_KG_M2);
  const seatKg = 45, displayKg = 12, ctlKg = 4, bsKg = 24, chuteKg = d.capsule === 'orion' ? 135 : 60, drogueKg = 50, fbcKg = 60, cmRcsKg = 15;
  const cmHarnessKg = avionics.massPerStringKg * d.redundancy * 0.35;
  const fcKg = d.avionics === 'radHard' ? 20 : 8;
  const vesselKg = Math.max(1500, capsule.baseMassKg - (seatKg * d.crewSize + displayKg * 3 + ctlKg * 2 + bsKg * 6 + chuteKg * 3 + drogueKg + fbcKg + cmRcsKg * 4));
  const vesselBolts = arcPts('B', 12, c.Rb - 0.12, 0.06, 0, 2 * Math.PI, 'out');
  add(item({
    id: 'cm.pv', pn: 'RW-CM-9001', name: `Crew module pressure vessel (${capsule.name.split(' (')[0]})`, module: 'cm', group: 'C', kind: 'vessel', massKg: vesselKg,
    dims: { Rb: c.Rb, H: c.H }, carry: 'crane', mounts: [fixed('stand', 'CM work stand', [0, 0, 0])],
    steps: [S.place('crane', 'Lift the welded, proof-tested vessel onto the CM stand'), S.torque(vesselBolts, 'M12', true), S.qa()], leadDays: 8,
    note: 'Friction-stir-welded aluminium-lithium, proof-tested at 1.5× cabin pressure by the supplier.',
  }));

  const wallR = (y: number) => c.outerR(y) - c.wall;
  /** Box against the slanted cabin wall: the mount sits at the wall radius of the box top. */
  const interior = (id: string, label: string, thetaDeg: number, y: number, h: number) => inward(id, label, wallR(y + h) - 0.02, thetaDeg * deg, y);
  const cabinHarnessClamps = arcPts('C', 6, wallR(0.75) - 0.05, 0.75, 20 * deg, 340 * deg, 'up');
  add(item({
    id: 'cm.harness', pn: 'RW-AV-8301', name: 'Cabin harness & data network', module: 'cm', group: 'H', kind: 'cabinHarness', massKg: cmHarnessKg,
    dims: { r: wallR(0.75) - 0.05, y: 0.75 }, carry: 'hand', mounts: [fixed('cabin', 'Cabin routing', [0, 0, 0], 0, 'cabin')], requires: ['cm.pv'],
    steps: [S.place('hand', 'Carry in through the hatch and lay into the cabin routing'), S.clamp(cabinHarnessClamps), S.qa()], leadDays: 6,
  }));

  const cmBox = (b: { id: string; pn: string; name: string; group: GroupKey; kind?: ItemKind; massKg: number; heatW: number; w: number; h: number; depth: number; connectors: number; esd?: boolean; bond?: boolean; tim?: boolean; fittings?: number; mounts: Mount[]; color?: string; label?: string; routine?: boolean; note?: string; align?: boolean }) => {
    const pts = boxPoints(b.w, b.h, b.depth, b.connectors);
    const fittings = Array.from({ length: b.fittings ?? 0 }, (_, i) => pt(`F${i + 1}`, [b.depth, b.h * 0.25, -b.w / 4 + (i * b.w) / 2]));
    return item({
      id: b.id, pn: b.pn, name: b.name, module: 'cm', group: b.group, kind: b.kind ?? 'box', massKg: b.massKg, heatW: b.heatW,
      dims: { w: b.w, h: b.h, depth: b.depth, color: b.color, label: b.label ?? '' }, carry: 'hand', esd: b.esd, mounts: b.mounts, requires: ['cm.harness'],
      steps: [
        ...(b.bond ? [S.prep(pts.bondPads)] : []),
        ...(b.tim ? [S.tim(pts.tim)] : []),
        S.place('hand', 'Carry in through the hatch, align on the guide pins and seat'),
        S.torque(pts.bolts, 'M5', true),
        ...(b.align ? [S.align('Align the sensor axes to the vehicle reference with the laser tracker ≤ 0.05°')] : []),
        S.stripe(pts.bolts),
        ...(fittings.length ? [S.fitting(fittings, '¼″'), S.leak(fittings)] : []),
        ...(pts.conns.length ? [S.mate(pts.conns)] : []),
        ...(b.bond ? [S.bond(pts.bondPads)] : []),
        S.qa(),
      ],
      routine: b.routine, leadDays: 6, note: b.note,
    });
  };

  for (let i = 0; i < d.redundancy; i++)
    add(cmBox({ id: `cm.fc${i + 1}`, pn: `RW-AV-810${i + 1}`, name: `Flight computer ${String.fromCharCode(65 + i)} (${avionics.name.toLowerCase()})`, group: 'H', massKg: fcKg, heatW: avionics.powerPerStringW * 0.4,
      w: 0.36, h: 0.3, depth: 0.3, connectors: 3, esd: true, bond: true, tim: true, mounts: [interior(`fc${i}`, `Avionics bay ${i + 1}`, 160 + i * 25, 0.5, 0.3)], color: '#30353d', label: `FC-${String.fromCharCode(65 + i)}` }));
  for (let i = 0; i < 2; i++)
    add(cmBox({ id: `cm.imu${i + 1}`, pn: `RW-GN-830${i + 1}`, name: `Inertial measurement unit ${i + 1}`, group: 'H', massKg: 9, heatW: 35, w: 0.24, h: 0.22, depth: 0.24, connectors: 1, esd: true, tim: true, align: true,
      mounts: [interior(`imu${i}`, `IMU shelf ${i + 1}`, i ? 248 : 232, 0.5, 0.22)], color: '#2d3a48', label: `IMU${i + 1}` }));
  for (let i = 0; i < 3; i++)
    add(cmBox({ id: `cm.dcu${i + 1}`, pn: `RW-AV-840${i + 1}`, name: `Display unit ${i + 1}`, group: 'H', kind: 'console', massKg: displayKg, heatW: 60, w: 0.42, h: 0.32, depth: 0.12, connectors: 2, esd: true,
      mounts: [interior(`dcu${i}`, `Instrument panel ${i + 1}`, 65 + i * 25, 1.15, 0.32)], color: '#1d2228', label: 'DCU' }));
  for (let i = 0; i < 2; i++)
    add(cmBox({ id: `cm.hc${i + 1}`, pn: `RW-AV-850${i + 1}`, name: i ? 'Translational hand controller' : 'Rotational hand controller', group: 'H', kind: 'controller', massKg: ctlKg, heatW: 2, w: 0.14, h: 0.16, depth: 0.14, connectors: 1, esd: true,
      mounts: [interior(`hc${i}`, `Panel ${i ? 'left' : 'right'} grip`, i ? 120 : 60, 0.95, 0.16)], color: '#20242a', label: '', routine: false }));
  add(cmBox({ id: 'cm.co2', pn: 'RW-LS-9101', name: co2.name.split(' (')[0] === 'LiOH canisters' ? 'LiOH canister housing' : 'CO₂ removal unit (amine swing-bed)', group: 'C', massKg: co2.hardwareKg, heatW: co2.powerW * 0.6,
    w: 0.5, h: 0.42, depth: 0.32, connectors: 1, fittings: 2, tim: false, mounts: [interior('co2', 'ECLSS bay aft', 340, 0.5, 0.42)], color: '#7c8794', label: 'CO₂' }));
  add(cmBox({ id: 'cm.fan', pn: 'RW-LS-9201', name: 'Cabin fan assembly', group: 'C', massKg: 15, heatW: 80, w: 0.36, h: 0.26, depth: 0.24, connectors: 1, tim: false, mounts: [interior('fan', 'Ducting bay', 215, 1.05, 0.26)], color: '#8a939e', label: 'FAN' }));
  add(cmBox({ id: 'cm.pca', pn: 'RW-LS-9301', name: 'Pressure control assembly', group: 'C', massKg: 25, heatW: 20, w: 0.4, h: 0.3, depth: 0.24, connectors: 1, fittings: 2, tim: false, mounts: [interior('pca', 'ECLSS bay forward', 165, 1.05, 0.3)], color: '#6d7884', label: 'PCA' }));
  const o2Kg = CONSUMABLES.oxygenKg * CONSUMABLES.oxygenTankFactor * d.crewSize * r.timeline.suppliedDays;
  const waterKg = (CONSUMABLES.waterKg + co2.waterLossKgPerCrewDay) * CONSUMABLES.waterTankFactor * d.crewSize * r.timeline.suppliedDays;
  const eclssRest = Math.max(0, ECLSS_BASE.hardwareKg + ECLSS_BASE.hardwarePerCrewKg * d.crewSize - 15 - 25 - 45 - 4 * 20);
  for (let i = 0; i < 2; i++) {
    const bolts = [pt('B1', [0.01, 0.06, -0.2]), pt('B2', [0.01, 0.06, 0.2]), pt('B3', [0.01, 0.5, -0.2]), pt('B4', [0.01, 0.5, 0.2])];
    const fit = [pt('F1', [0.25, 0.62, 0])];
    add(item({
      id: `cm.o2${i + 1}`, pn: `RW-LS-940${i + 1}`, name: `O₂/N₂ tank ${i + 1}`, module: 'cm', group: 'C', kind: 'tankSmall', massKg: 20 + o2Kg / 2, dims: { r: 0.18, h: 0.6, color: '#2f6fbe' },
      carry: 'hand', mounts: [interior(`o2${i}`, `Aft bay ${i ? 'left' : 'right'}`, i ? 145 : 128, 0.5, 0.6)], requires: ['cm.harness'],
      steps: [S.place('hand'), S.torque(bolts, 'M6', true), S.stripe(bolts), S.fitting(fit, '¼″'), S.leak(fit), S.qa()], leadDays: 6,
    }));
    add(item({
      id: `cm.h2o${i + 1}`, pn: `RW-LS-950${i + 1}`, name: `Potable water tank ${i + 1}`, module: 'cm', group: 'C', kind: 'tankSmall', massKg: 20 + waterKg / 2, dims: { r: 0.2, h: 0.55, color: '#d8dde2' },
      carry: 'hand', mounts: [interior(`w${i}`, `Floor bay ${i + 1}`, i ? 35 : 15, 0.5, 0.55)], requires: ['cm.harness'],
      steps: [S.place('hand'), S.torque(bolts, 'M6', true), S.stripe(bolts), S.fitting(fit, '¼″'), S.leak(fit), S.qa()], leadDays: 6,
    }));
  }
  {
    const bolts = [pt('B1', [0.01, 0.05, -0.25]), pt('B2', [0.01, 0.05, 0.25]), pt('B3', [0.01, 0.7, -0.25]), pt('B4', [0.01, 0.7, 0.25])];
    add(item({
      id: 'cm.wms', pn: 'RW-LS-9601', name: 'Waste management system (toilet)', module: 'cm', group: 'C', kind: 'toilet', massKg: 45 + eclssRest * 0.1, dims: {},
      carry: 'hand', mounts: [interior('wms', 'Hygiene bay', 310, 0.45, 0.75)], requires: ['cm.harness'],
      steps: [S.place('hand'), S.torque(bolts, 'M6', true), S.stripe(bolts), S.mate([pt('J1', [0.35, 0.5, 0.2])]), S.qa()], leadDays: 6,
    }));
  }
  // stowage lockers on the upper wall, clear of the hatch (257–283°)
  const lockers = Array.from({ length: 14 }, (_, k) => interior(`lk${k}`, `Locker ${k + 1}`, (290 + k * 24) % 360, 1.5, 0.25));
  const foodKg = (CONSUMABLES.foodKg + co2.consumableKgPerCrewDay) * d.crewSize * r.timeline.suppliedDays;
  const bags = Math.max(2, Math.min(14, Math.ceil(foodKg / 25)));
  for (let i = 0; i < bags; i++)
    add(item({
      id: `cm.bag${i + 1}`, pn: `RW-CS-97${String(i + 1).padStart(2, '0')}`, name: `Stowage bag ${i + 1} (food${co2.consumableKgPerCrewDay > 0 ? ' + LiOH' : ''})`, module: 'cm', group: 'C', kind: 'bag',
      massKg: foodKg / bags, dims: {}, carry: 'hand', mounts: lockers, requires: ['cm.harness'],
      steps: [S.place('hand', 'Stow in a locker'), S.strap([pt('S1', [0.3, 0.12, -0.18]), pt('S2', [0.3, 0.12, 0.18])])], routine: true, leadDays: 2,
    }));
  if (d.shelter !== 'none') {
    const n = d.shelter === 'waterWall' ? 4 : 2;
    for (let i = 0; i < n; i++)
      add(item({
        id: `cm.shelter${i + 1}`, pn: `RW-CS-980${i + 1}`, name: d.shelter === 'waterWall' ? `Water-wall bladder ${i + 1} (filled at the pad)` : `Storm-shelter stowage kit ${i + 1}`, module: 'cm', group: 'C', kind: 'bladder',
        massKg: shelter.massKg / n, dims: {}, carry: 'hand', mounts: [interior(`sh${i}`, `Shelter stowage ${i + 1}`, [72, 90, 108, 90][i], [0.5, 0.5, 0.5, 0.82][i], 0.3)], requires: ['cm.harness'],
        steps: [S.place('hand'), S.strap([pt('S1', [0.25, 0.1, -0.2]), pt('S2', [0.25, 0.1, 0.2])])], routine: true, leadDays: 3,
      }));
  }
  for (let i = 0; i < d.crewSize; i++) {
    const row = i < 2 ? 0 : 1;
    const side = i % 2 ? 1 : -1;
    const bolts = [pt('B1', [0.35, 0.02, -0.25]), pt('B2', [0.35, 0.02, 0.25]), pt('B3', [-0.35, 0.02, -0.25]), pt('B4', [-0.35, 0.02, 0.25])].map((p) => ({ ...p, n: [0, 1, 0] as Vec3 }));
    add(item({
      id: `cm.seat${i + 1}`, pn: `RW-CS-990${i + 1}`, name: `Crew seat ${i + 1}`, module: 'cm', group: 'C', kind: 'seat', massKg: seatKg, dims: { row },
      carry: 'hand', mounts: [fixed(`seat${i}`, `Seat position ${i + 1}`, [row ? -0.45 : 0.35, c.floorY + row * 0.35, side * 0.42], 0, 'cabin')],
      requires: ['cm.harness', ...Array.from({ length: d.redundancy }, (_, k) => `cm.fc${k + 1}`), 'cm.co2', 'cm.pca', 'cm.fan', 'cm.imu1', 'cm.imu2', 'cm.o21', 'cm.o22', 'cm.h2o1', 'cm.h2o2', 'cm.wms'],
      steps: [S.place('hand'), S.torque(bolts, 'M10', true), S.stripe(bolts), S.qa()], leadDays: 6,
      note: 'Seats go in last: once they are in, the floor bays are hard to reach.',
    }));
  }
  {
    const insp = [0, 90, 180, 270].map((a, i) => pt(`I${i + 1}`, polar(0.9, a * deg, 0.9)));
    add(item({
      id: 'cm.co', pn: 'CO-CM-CABIN', name: 'Closeout: crew cabin', module: 'cm', group: 'J', kind: 'closeout', massKg: 0, dims: { cabin: true }, carry: 'none',
      mounts: [fixed('co', 'Cabin', [0, 0, 0], 0, 'cabin')],
      requires: ['cm.harness', ...Array.from({ length: d.crewSize }, (_, k) => `cm.seat${k + 1}`), ...Array.from({ length: 3 }, (_, k) => `cm.dcu${k + 1}`), 'cm.hc1', 'cm.hc2',
        ...Array.from({ length: bags }, (_, k) => `cm.bag${k + 1}`), ...Array.from({ length: d.shelter === 'none' ? 0 : d.shelter === 'waterWall' ? 4 : 2 }, (_, k) => `cm.shelter${k + 1}`)],
      steps: [S.inspect(insp, 'Cabin closeout: every locker, behind every seat, under the floor panels'), S.photo(insp.slice(0, 3).map((p, i) => ({ ...p, id: `P${i + 1}` }))),
        { kind: 'hatch', text: 'Close and latch the side hatch', points: [pt('H1', polar(c.outerR(1.0), c.hatchAngle, 1.0))], hours: 0.5 }, S.qa('QA closeout buy-off: cabin')],
      leadDays: 0,
    }));
  }

  // exterior: thrusters, backshell, parachutes, forward bay cover
  for (let k = 0; k < 4; k++) {
    const a = (45 + 90 * k) * deg;
    const y = c.H * 0.6;
    const bolts = [pt('B1', [0.01, -0.08, -0.08]), pt('B2', [0.01, 0.08, 0.08]), pt('B3', [0.01, 0.08, -0.08]), pt('B4', [0.01, -0.08, 0.08])];
    add(item({
      id: `cm.rcs${k + 1}`, pn: `RW-CM-910${k + 1}`, name: `CM reaction-control cluster ${k + 1} (3 × 160 N)`, module: 'cm', group: 'C', kind: 'cmThruster', massKg: cmRcsKg, dims: {},
      carry: 'hand', mounts: [radial(`cr${k}`, `Backshell ${45 + 90 * k}°`, c.outerR(y) + 0.02, a, y)], requires: ['cm.pv'],
      steps: [S.place('hand'), S.torque(bolts, 'M6', true), S.stripe(bolts), S.fitting([pt('F1', [0.05, -0.15, 0])], '¼″'), S.leak([pt('F1', [0.05, -0.15, 0])]), S.mate([pt('J1', [0.05, 0.15, 0])]), S.qa()],
      leadDays: 7, note: 'Hydrazine thrusters steer the capsule after it leaves the service module.',
    }));
  }
  for (let k = 0; k < 6; k++) {
    const a = (30 + 60 * k) * deg;
    const yb = 0.18, yt = c.H * 0.8;
    const ym = (yb + yt) / 2;
    const bolts = [[-27, 0.15], [27, 0.15], [-27, 0.85], [27, 0.85], [0, 0.03], [0, 0.97]].map(([e, f], i) => {
      const y = yb + (yt - yb) * f;
      const rr = c.outerR(y) + 0.03;
      const ang = e * deg;
      return pt(`B${i + 1}`, [rr * Math.cos(ang) - c.outerR(ym), y - ym, rr * Math.sin(ang)], [Math.cos(ang), 0.5, Math.sin(ang)]);
    });
    add(item({
      id: `cm.bs${k + 1}`, pn: `RW-CM-92${k + 1}0`, name: `Backshell TPS panel ${k + 1}`, module: 'cm', group: 'C', kind: 'backshell', massKg: bsKg, dims: { yb, yt, span: 58 },
      carry: 'hand', mounts: [radial(`bs${k}`, `Sector ${30 + 60 * k}°`, c.outerR(ym), a, ym)], requires: ['cm.rcs1', 'cm.rcs2', 'cm.rcs3', 'cm.rcs4'],
      steps: [S.place('hand'), S.torque(bolts, 'M5', false), S.stripe(bolts)], routine: true, leadDays: 6,
    }));
  }
  for (let k = 0; k < 3; k++) {
    const a = (k * 120 + 30) * deg;
    const bolts = arcPts('B', 4, 0.34, 0.03, 0, 2 * Math.PI, 'up');
    add(item({
      id: `cm.main${k + 1}`, pn: `RW-CM-930${k + 1}`, name: `Main parachute pack ${k + 1}`, module: 'cm', group: 'C', kind: 'chute', massKg: chuteKg, dims: { r: 0.32, h: 0.6 },
      carry: 'crane', mounts: [radial(`mp${k}`, `Forward bay ${k + 1}`, c.Rt * 0.72 + 0.32, a, c.H * 0.82)], requires: ['cm.co'],
      steps: [S.place('crane'), S.torque(bolts, 'M10', true), S.stripe(bolts), S.mate([pt('J1', [0.3, 0.45, 0])]), S.qa()], leadDays: 7,
    }));
  }
  add(item({
    id: 'cm.drogue', pn: 'RW-CM-9401', name: 'Drogue & pilot mortar pack', module: 'cm', group: 'C', kind: 'drogue', massKg: drogueKg, dims: {}, carry: 'hand',
    mounts: [radial('dp', 'Forward bay centre', c.Rt * 0.72 + 0.3, 270 * deg, c.H * 0.82)], requires: ['cm.main1', 'cm.main2', 'cm.main3'],
    steps: [S.place('hand'), S.torque([pt('B1', [0.01, 0.03, -0.12]), pt('B2', [0.01, 0.03, 0.12]), pt('B3', [-0.2, 0.03, 0])], 'M8', true),
      S.mate([pt('J1', [0.12, 0.3, -0.08]), pt('J2', [0.12, 0.3, 0.08])]), S.qa('QA buy-off: pyrotechnic circuits safed')], leadDays: 7,
    note: 'Pyrotechnic mortars: safe plugs stay in until the pad.',
  }));
  {
    const bolts = arcPts('B', 8, c.Rt + 0.02, 0.02, 0, 2 * Math.PI, 'up');
    add(item({
      id: 'cm.fbc', pn: 'RW-CM-9501', name: 'Forward bay cover', module: 'cm', group: 'C', kind: 'cover', massKg: fbcKg, dims: { r: c.Rt + 0.05, h: c.H * 0.2 },
      carry: 'crane', mounts: [fixed('fbc', 'Forward bay', [0, c.H * 0.8, 0])], requires: ['cm.drogue', ...Array.from({ length: 6 }, (_, k) => `cm.bs${k + 1}`)],
      steps: [S.place('crane'), S.torque(bolts, 'M6', true), S.stripe(bolts), S.qa()], leadDays: 6,
    }));
  }
  {
    const bolts = arcPts('B', 12, c.Rb - 0.06, -0.02, 0, 2 * Math.PI, 'out');
    add(item({
      id: 'cm.hs', pn: 'RW-CM-9601', name: `Heat shield (${HEAT_SHIELDS[d.heatShield].name.split(' (')[0]}, ${d.heatShieldCm.toFixed(1)} cm)`, module: 'cm', group: 'C', kind: 'heatShield',
      massKg: hsKg, dims: { Rb: c.Rb, t: c.shieldT }, carry: 'crane', mounts: [fixed('hs', 'Aft of the pressure vessel', [0, 0, 0])], requires: ['cm.fbc'],
      steps: [
        { kind: 'crane', op: 'raiseCm', text: 'Lift the crew module 3 m above its stand', hours: 1.5 },
        S.place('crane', 'Lift the heat shield on its fixture into the stand'),
        { kind: 'crane', op: 'lowerCm', text: 'Lower the crew module onto the heat shield (guide pins)', hours: 1.5 },
        S.torque(bolts, 'M10', true), S.stripe(bolts), S.prep([pt('E1', [c.Rb - 0.15, 0.02, 0.4]), pt('E2', [-(c.Rb - 0.15), 0.02, -0.4])]),
        S.bond([pt('E1', [c.Rb - 0.15, 0.02, 0.4]), pt('E2', [-(c.Rb - 0.15), 0.02, -0.4])]), S.qa('QA buy-off: crew module complete')],
      leadDays: 12, note: 'The thickness you chose; the shield is bolted to the carrier ring through compression pads.',
    }));
  }

  // ================================================================ mate and abort system
  {
    const ties = arcPts('B', 6, g.adapterTopR - 0.1, L + g.adapterH + 0.05, 0, 2 * Math.PI, 'out');
    add(item({
      id: 'stack.mate', pn: 'MT-CM-SM', name: 'Mate crew module to service module', module: 'sm', group: 'J', kind: 'mate', massKg: 0, dims: {}, carry: 'none',
      mounts: [fixed('mate', 'Adapter interface', [0, 0, 0])], requires: ['cm.hs', 'sm.cma', 'sm.st1', 'sm.st2', 'sm.relay'],
      steps: [{ kind: 'crane', op: 'cmToStack', text: 'Lift the crew module and lower it onto the adapter (guide pins)', hours: 3 },
        S.torque(ties, 'M12', true), S.stripe(ties), S.mate([pt('J1', [g.adapterTopR - 0.1, L + g.adapterH - 0.1, 0.3]), pt('J2', [g.adapterTopR - 0.1, L + g.adapterH - 0.1, -0.3])]),
        S.qa('QA buy-off: integrated spacecraft')],
      leadDays: 0, note: 'Six tension ties hold the crew module until they are cut by pyros at separation.',
    }));
  }
  if (d.las) {
    const bolts = arcPts('B', 4, c.Rb + 0.06, 0.12, Math.PI / 4, 2 * Math.PI + Math.PI / 4, 'out');
    add(item({
      id: 'cm.las', pn: 'RW-LA-9901', name: 'Launch abort system', module: 'cm', group: 'B', kind: 'las', massKg: capsule.lasMassKg, dims: { Rb: c.Rb, Rt: c.Rt, H: c.H }, carry: 'crane',
      mounts: [fixed('las', 'Crew module', [0, 0, 0])], requires: ['stack.mate'],
      steps: [S.place('crane', 'Lower the abort tower and fairing over the crew module'), S.torque(bolts, 'M16', true), S.stripe(bolts), S.mate([pt('J1', [c.Rb + 0.06, 0.3, 0])]), S.qa('QA buy-off: abort system')],
      leadDays: 10, note: 'Installed last, after the spacecraft has passed its tests.',
    }));
  }
  {
    const insp = [0, 120, 240].map((a, i) => pt(`I${i + 1}`, polar(R + 0.3, a * deg, L * 0.5)));
    add(item({
      id: 'final.co', pn: 'CO-FINAL', name: 'Final closeout: remove-before-flight items, tool count', module: 'sm', group: 'J', kind: 'final', massKg: 0, dims: {}, carry: 'none',
      mounts: [fixed('final', 'Whole spacecraft', [0, 0, 0])], requires: d.las ? ['cm.las'] : ['stack.mate'],
      steps: [S.inspect(insp, 'Walk-down: FOD, loose items, every RBF streamer'), { kind: 'rbf', text: 'Remove every remove-before-flight item', hours: 0.5 }, S.qa('QA buy-off: ready to ship')],
      leadDays: 0,
    }));
  }

  // ================================================================ launch site (after the Flight Readiness Review)
  add(...buildSiteItems(d));

  // only keep requirements that exist in this design (optional hardware)
  const ids = new Set(items.map((i) => i.id));
  for (const it of items) it.requires = it.requires.filter((x) => ids.has(x));

  return { items, byId: Object.fromEntries(items.map((i) => [i.id, i])) };
}

/** Distance an item's dims say it reaches (for crane rigging heights). */
export const itemHeight = (it: ItemDef): number => {
  const d = it.dims as Record<string, number>;
  switch (it.kind) {
    case 'bulkhead': return d.h;
    case 'tank': return (d.cyl ?? 0) + 2 * d.r;
    case 'copv': return 2 * d.r + 0.1;
    case 'ring': return d.h;
    case 'engine': return 0.3;
    case 'wing': return d.len / 3 + 0.6;
    case 'adapter': return d.h;
    case 'vessel': return d.H;
    case 'chute': return d.h;
    case 'cover': return d.h;
    case 'heatShield': return 0.1;
    case 'las': return d.H * 1.05 + 6.5;
    case 'relaySat': return (d.bus as number) * 1.1 + 0.6;
    case 'hga': return 0.4;
    default: return 0.5;
  }
};
