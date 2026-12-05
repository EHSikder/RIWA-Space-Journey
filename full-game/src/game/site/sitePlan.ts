/**
 * Launch-site work orders. They join the build plan as a final phase, done after the Flight Readiness
 * Review at the launch site: hypergolic fueling in SCAPE suits at the Multi-Payload Processing Facility,
 * the console loads, then mating the spacecraft onto its rocket in the rocket's integration building.
 * They use the same tools, skill actions and QA buy-offs as the build floor.
 */
import type { LaunchVehicleId } from '../../sim/design/catalog';
import type { Design } from '../../sim/design/design';
import { polar, smGeom } from '../ait/geometry';
import { BOLT_TORQUE, FITTING_TORQUE, VAPOR_LIMIT } from '../ait/tools';
import type { ConsoleOp, ItemDef, Mount, Point, SiteId, Step, Vec3 } from '../ait/types';
import { loadTargets } from './loads';

const deg = Math.PI / 180;

/** The building where each rocket and the spacecraft come together. */
export type LvSite = 'vab' | 'hif' | 'vif';
export const LV_SITE: Record<LaunchVehicleId, LvSite> = { sls_b1: 'vab', sls_b1b: 'vab', falcon_heavy: 'hif', vulcan_vc6: 'vif' };

export const SITE_NAMES: Record<SiteId, string> = {
  mppf: 'Multi-Payload Processing Facility',
  vab: 'Vehicle Assembly Building, High Bay 3',
  hif: 'Falcon Heavy integration hangar, Pad 39A',
  vif: 'Vertical Integration Facility, SLC-41',
};

/** Where the integrated spacecraft can be: the build floor and test wing, or a launch-site building. */
export type StackLoc = 'mppf' | 'vab' | 'vabLv' | 'hif' | 'hifLv' | 'vif' | 'vifLv';

/** The building a stack location belongs to. */
export const LOC_SITE: Record<StackLoc, SiteId> = { mppf: 'mppf', vab: 'vab', vabLv: 'vab', hif: 'hif', hifLv: 'hif', vif: 'vif', vifLv: 'vif' };

/** Convoy time (working hours) to move the spacecraft: lift onto the transporter, drive, set down. */
export const SHIP_HOURS: Record<SiteId, number> = { mppf: 16, vab: 14, hif: 20, vif: 20 };

const pt = (id: string, p: Vec3, n: Vec3 = [1, 0, 0], label?: string): Point => ({ id, p, n, label });
const radial = (id: string, label: string, r: number, theta: number, y: number): Mount => ({ id, label, pos: polar(r, theta, y), rotY: -theta });

const consoleStep = (op: ConsoleOp, text: string, hours: number): Step => ({ kind: 'console', console: op, text, hours });

/** Fill/drain valve panels sit on opposite sides of the service module so the two propellants never meet. */
export const FDV_ANGLE = { fuel: 22.5 * deg, ox: 202.5 * deg };
export const FDV_Y = 0.9;
export const UMB_ANGLE = 112.5 * deg;
export const UMB_Y = 1.6;

function hypergolOrder(d: Design, which: 'fuel' | 'ox'): ItemDef {
  const g = smGeom(d);
  const t = loadTargets(d);
  const name = which === 'fuel' ? t.fuelName : t.oxName;
  const kg = which === 'fuel' ? t.fuelKg : t.oxKg;
  const fdv = pt('FDV', [0.07, 0, 0], [1, 0, 0], 'Fill/drain valve');
  const hose = pt('HOSE', [0.3, -0.18, 0], [1, 0.3, 0], 'Ground hose B-nut');
  const ppm = VAPOR_LIMIT[which];
  const steps: Step[] = [
    consoleStep(which === 'fuel' ? 'bay-fuel' : 'bay-ox', `Bay configuration: ${which === 'fuel' ? 'fuel' : 'oxidizer'} cart in, the other cart out, scrubber on`, 1),
    { kind: 'decap', points: [fdv], text: 'Remove the flight cap from the fill/drain valve (counter-torque with a wrench)', hours: 0.2 },
    { kind: 'qd', points: [fdv], text: 'Connect the ground quick-disconnect: push and turn until the sleeve locks', hours: 0.3 },
    { kind: 'fitting', points: [hose], size: '½″', spec: FITTING_TORQUE['½″'], text: `Torque the ground hose B-nut to ${FITTING_TORQUE['½″']} N·m (crowfoot)`, hours: 0.2 },
    { kind: 'vapor', points: [fdv, hose], spec: ppm, text: `Sniff both joints with the vapor detector (alarm ${ppm} ppm)`, hours: 0.3 },
    consoleStep(which === 'fuel' ? 'load-fuel' : 'load-ox', `Load ${kg.toFixed(0)} kg of ${name} by mass at the cart console`, 4),
    consoleStep(which === 'fuel' ? 'purge-fuel' : 'purge-ox', 'Drain the ground line and purge it with nitrogen', 1),
    { kind: 'disconnect', points: [fdv], text: 'Disconnect the quick-disconnect', hours: 0.2 },
    { kind: 'torque', points: [pt('FDV', [0.07, 0, 0])], size: 'cap', spec: 20, text: 'Install the flight cap, torque 20 N·m', hours: 0.2 },
    { kind: 'vapor', points: [fdv], spec: ppm, text: `Final vapor check at the capped valve (alarm ${ppm} ppm)`, hours: 0.2 },
    { kind: 'qa', text: `QA buy-off: ${name} load`, hours: 0.5 },
  ];
  return {
    id: which === 'fuel' ? 'site.fuel' : 'site.ox', pn: which === 'fuel' ? 'OP-HZ-0101' : 'OP-HZ-0102',
    name: `Load ${name}${t.rcsOnly ? ' (RCS)' : ''}`, module: 'sm', group: 'J', kind: 'servicing', massKg: 0, heatW: 0, dims: {},
    carry: 'none', esd: false,
    mounts: [radial(which === 'fuel' ? 'fdv-f' : 'fdv-o', which === 'fuel' ? 'Fuel servicing panel' : 'Oxidizer servicing panel', g.R + 0.02, FDV_ANGLE[which], FDV_Y)],
    requires: which === 'fuel' ? ['final.co'] : ['site.fuel'],
    steps, routine: false, leadDays: 0, specKey: `servicing:${which}`, site: 'mppf',
    note: which === 'fuel'
      ? `Hazardous operation: SCAPE suits, one propellant in the bay at a time. ${name} is toxic and ignites on contact with the oxidizer.`
      : `Hazardous operation. ${name} fumes are toxic (NO₂); the fuel cart must be out of the bay and decontaminated.`,
  };
}

export function buildSiteItems(d: Design): ItemDef[] {
  const g = smGeom(d);
  const t = loadTargets(d);
  const lv = LV_SITE[d.launchVehicle];
  const svc: ItemDef = {
    id: 'site.svc', pn: 'OP-SV-0201', name: 'Servicing: helium, ammonia, water, oxygen/nitrogen, hydrazine', module: 'sm', group: 'J', kind: 'servicing',
    massKg: 0, heatW: 0, dims: {}, carry: 'none', esd: false, mounts: [{ id: 'svc', label: 'Servicing console', pos: [0, 0, 0], rotY: 0 }],
    requires: ['site.ox'],
    steps: [
      consoleStep('he', `Pressurize the helium bottles to ${t.heMpa} MPa (slowly: liner limit 65 °C)`, 3),
      consoleStep('nh3', `Load ${t.nh3Kg} kg of ammonia for the boiler`, 1.5),
      consoleStep('water', `Load ${t.waterKg.toFixed(0)} kg of potable water`, 1.5),
      consoleStep('o2n2', `Charge oxygen (${t.o2Kg.toFixed(0)} kg) and nitrogen (${t.n2Kg} kg)`, 2),
      consoleStep('n2h4', `Load ${t.n2h4Kg} kg of hydrazine into the crew module's thrusters`, 2),
      { kind: 'qa', text: 'QA buy-off: servicing complete', hours: 0.5 },
    ],
    routine: false, leadDays: 0, specKey: 'servicing:svc', site: 'mppf',
  };
  const bolts = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return pt(`B${i + 1}`, [(g.R - 0.14) * Math.cos(a), 0.06, (g.R - 0.14) * Math.sin(a)], [Math.cos(a), 0, Math.sin(a)]);
  });
  const order = [0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11];
  const umbPos = (k: number): Vec3 => {
    const p = polar(g.R + 0.08, UMB_ANGLE + (k - 1) * 0.07, UMB_Y);
    return p;
  };
  const insp = [0, 120, 240].map((a, i) => pt(`I${i + 1}`, polar(g.R + 0.35, a * deg, 0.25)));
  const lvName = lv === 'vab' ? 'SLS' : lv === 'hif' ? 'Falcon Heavy' : 'Vulcan';
  const mate: ItemDef = {
    id: 'site.mate', pn: 'OP-LV-0301', name: `Mate the spacecraft to ${lvName}`, module: 'sm', group: 'J', kind: 'lvMate', massKg: 0, heatW: 0, dims: {},
    carry: 'none', esd: false, mounts: [{ id: 'lv', label: 'Launch vehicle interface', pos: [0, 0, 0], rotY: 0 }],
    requires: ['site.svc'],
    steps: [
      { kind: 'crane', op: 'stackOnLv', text: lv === 'hif' ? 'Roll the spacecraft on its integration cart onto the payload adapter (guide pins)' : 'Lift the spacecraft onto the rocket and lower it onto the stage adapter (guide pins)', hours: lv === 'vab' ? 6 : 4 },
      { kind: 'torque', points: bolts, size: 'M16', spec: BOLT_TORQUE.M16, order, text: `Torque 12× M16 adapter bolts to ${BOLT_TORQUE.M16} N·m, cross pattern`, hours: 1.2 },
      { kind: 'stripe', points: bolts, text: 'Torque-stripe the adapter bolts', hours: 0.3 },
      { kind: 'mate', points: [1, 2, 3].map((k) => pt(`GU${k}`, umbPos(k), [Math.cos(UMB_ANGLE), 0, Math.sin(UMB_ANGLE)])), text: 'Connect the ground umbilical (power, data, cooling): no red band', hours: 0.6 },
      { kind: 'inspect', points: insp, text: 'Closeout inspection of the launch-vehicle interface', hours: 0.4 },
      { kind: 'photo', points: insp, text: 'Closeout photographs', hours: 0.2 },
      { kind: 'qa', text: 'QA buy-off: integrated with the launch vehicle', hours: 0.5 },
    ],
    routine: false, leadDays: 0, specKey: `lvmate:${lv}`, site: lv,
    note: lv === 'hif' ? 'Falcon Heavy is integrated horizontally on its transporter-erector, then raised at the pad.' : 'The spacecraft goes on top of a rocket that is already stacked.',
  };
  return [hypergolOrder(d, 'fuel'), hypergolOrder(d, 'ox'), svc, mate];
}
