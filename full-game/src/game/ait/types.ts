import type { GroupKey } from '../draft';

/**
 * Assembly, integration and test (AIT): the hands-on build of the spacecraft in the high bay.
 * Item-local frames: +y up along the module axis, +x is the service direction (the side a technician
 * works from), z is lateral. A mount places the item frame in its module frame.
 */
export type Vec3 = [number, number, number];

/** The two build stands: the service-module stack (SM, adapter, RELAY-1) and the crew module. */
export type ModuleId = 'sm' | 'cm';

export type ItemKind =
  | 'bulkhead' | 'engine' | 'actuator' | 'longeron' | 'tank' | 'copv' | 'ring' | 'strut' | 'regPanel'
  | 'feedLine' | 'pressLine' | 'harness' | 'box' | 'battery' | 'thrusterPod' | 'auxPair' | 'shearPanel'
  | 'radiator' | 'mli' | 'sada' | 'wing' | 'hga' | 'lga' | 'deployer' | 'relaySat' | 'adapter' | 'tracker'
  | 'ballast' | 'vessel' | 'seat' | 'console' | 'controller' | 'tankSmall' | 'toilet' | 'bag' | 'bladder'
  | 'cmThruster' | 'backshell' | 'chute' | 'drogue' | 'cover' | 'heatShield' | 'las' | 'cabinHarness'
  | 'closeout' | 'mate' | 'final'
  // launch-site operations
  | 'servicing' | 'lvMate';

export type Carry = 'hand' | 'crane' | 'none';

/** A point the player works on: a bolt, connector, fitting, seam, clamp, inspection spot. */
export interface Point {
  id: string;
  /** Item-local position (m). */
  p: Vec3;
  /** Item-local outward normal (marker orientation). */
  n: Vec3;
  label?: string;
}

export type StepKind =
  | 'place' // carry or crane the part to its mount and seat it
  | 'prep' // abrade + solvent-wipe bonding surfaces
  | 'tim' // apply thermal interface pad
  | 'torque' // fasteners with a calibrated torque wrench
  | 'stripe' // torque-stripe lacquer on every torqued fastener
  | 'mate' // MIL-DTL-38999 connectors
  | 'rf' // SMA connectors with a 0.9 N·m break-over wrench
  | 'fitting' // flared tube fittings (B-nuts) with a crowfoot torque wrench
  | 'leak' // helium sniffer leak check
  | 'bond' // bonding resistance with a milliohm meter
  | 'tape' // MLI blanket seams
  | 'clamp' // harness P-clamps
  | 'lockwire' // safety wire
  | 'align' // laser tracker alignment with shims
  | 'strap' // stowage straps
  | 'inspect' // closeout / FOD inspection with a flashlight
  | 'photo' // closeout photographs
  | 'hatch' // close the crew hatch
  | 'rbf' // remove-before-flight items
  | 'crane' // a crane operation that is not a part placement
  | 'qa' // quality-assurance buy-off
  // launch-site hazardous servicing
  | 'decap' // remove a flight cap from a fill/drain valve
  | 'qd' // connect a ground quick-disconnect: push and turn until the sleeve locks
  | 'vapor' // sniff a joint with the hypergol vapor detector
  | 'console' // an operation run from a console (loading, purging, bay configuration)
  | 'disconnect'; // disconnect a ground quick-disconnect

export type CraneOp = 'raiseCm' | 'lowerCm' | 'cmToStack' | 'stackOnLv';

/** Launch-site buildings where site work orders are done. */
export type SiteId = 'mppf' | 'vab' | 'hif' | 'vif';

/** Console operations of the site work orders. */
export type ConsoleOp = 'bay-fuel' | 'load-fuel' | 'purge-fuel' | 'bay-ox' | 'load-ox' | 'purge-ox' | 'he' | 'nh3' | 'water' | 'o2n2' | 'n2h4';

export interface Step {
  kind: StepKind;
  text: string;
  points?: Point[];
  /** torque/fitting: N·m; bond: mΩ limit; leak: scc/s limit. */
  spec?: number;
  /** Fastener or tube size shown on the work order. */
  size?: string;
  /** Required working order of `points` (indices); omitted = any order. */
  order?: number[];
  op?: CraneOp;
  /** Console operation (step kind 'console'). */
  console?: ConsoleOp;
  /** Labor hours this step adds to the program clock. */
  hours: number;
}

export interface Mount {
  id: string;
  label: string;
  /** Position of the item frame in the module frame. */
  pos: Vec3;
  /** Rotation about +y that turns item +x into the module direction. */
  rotY: number;
  /** Equipment bay / zone this mount belongs to (for closeouts, thermal and access). */
  zone?: string;
}

export interface ItemDims {
  [k: string]: number | number[] | Vec3[] | string | boolean | undefined;
}

export interface ItemDef {
  id: string;
  /** Part number on the work order and the bin label. */
  pn: string;
  name: string;
  module: ModuleId;
  group: GroupKey;
  kind: ItemKind;
  massKg: number;
  /** Heat dissipated in operation (W): drives bay thermal balance. */
  heatW: number;
  dims: ItemDims;
  carry: Carry;
  /** Electrostatic-discharge sensitive: handle only while grounded. */
  esd: boolean;
  mounts: Mount[];
  /** Items (or closeouts) that must be complete first. */
  requires: string[];
  steps: Step[];
  /** Technicians may take this work order. */
  routine: boolean;
  /** Fabrication lead time after release (days). */
  leadDays: number;
  /** Changes when the design changes the part: an installed part with a stale key is obsolete. */
  specKey: string;
  /** Not required for flight readiness (e.g. ballast). */
  optional?: boolean;
  /** Short engineering note shown on the work order. */
  note?: string;
  /** Launch-site work order: done after the Flight Readiness Review, at this building. */
  site?: SiteId;
}

export interface Plan {
  items: ItemDef[];
  byId: Record<string, ItemDef>;
}

export const isPhysical = (d: ItemDef) => d.carry !== 'none';

/** Work orders of the build floor (everything before the launch site). */
export const isBuildItem = (d: ItemDef) => !d.site;
