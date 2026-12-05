import type { StepKind } from './types';

/**
 * The tool crib. Every tool has a shadow on the board; checking one out leaves an empty outline.
 * Torque wrenches are click-type: you set the value, pull until it clicks, and stop. A wrench is accurate
 * (±4%) between 20% and 100% of its range (ISO 6789); one wrench is past its calibration due date.
 */
export type ToolId =
  | 'tw-s' | 'tw-m' | 'tw-m2' | 'tw-l' | 'tw-x' | 'crowfoot' | 'sma' | 'pen' | 'lockwire' | 'tape' | 'tim'
  | 'prep' | 'mohm' | 'sniffer' | 'light' | 'camera' | 'vapor';

export interface ToolDef {
  id: ToolId;
  name: string;
  short: string;
  kind: 'wrench' | 'crowfoot' | 'sma' | 'pen' | 'lockwire' | 'tape' | 'tim' | 'prep' | 'meter' | 'sniffer' | 'light' | 'camera' | 'vapor';
  /** Wrench range (N·m). */
  range?: [number, number];
  /** Serial number and calibration due date shown on the sticker. */
  sn: string;
  calDue: string;
  /** Multiplier on the torque actually applied (1 = calibrated). */
  calError: number;
  /** Shadow-board slot (column, row). */
  slot: [number, number];
}

export const TOOLS: ToolDef[] = [
  { id: 'tw-s', name: 'Torque wrench 1–12 N·m (¼″ drive)', short: 'TW 1–12', kind: 'wrench', range: [1, 12], sn: 'TW-0112', calDue: '2027-09-30', calError: 1, slot: [0, 0] },
  { id: 'tw-m', name: 'Torque wrench 8–60 N·m (⅜″ drive)', short: 'TW 8–60', kind: 'wrench', range: [8, 60], sn: 'TW-0603', calDue: '2027-11-15', calError: 1, slot: [1, 0] },
  // Past due: reads low, so the bolts get ~18% more torque than the dial says.
  { id: 'tw-m2', name: 'Torque wrench 8–60 N·m (⅜″ drive)', short: 'TW 8–60 #2', kind: 'wrench', range: [8, 60], sn: 'TW-0417', calDue: '2026-08-31', calError: 1.18, slot: [2, 0] },
  { id: 'tw-l', name: 'Torque wrench 40–200 N·m (½″ drive)', short: 'TW 40–200', kind: 'wrench', range: [40, 200], sn: 'TW-2001', calDue: '2027-06-01', calError: 1, slot: [3, 0] },
  { id: 'tw-x', name: 'Torque wrench 100–500 N·m (¾″ drive)', short: 'TW 100–500', kind: 'wrench', range: [100, 500], sn: 'TW-5002', calDue: '2027-04-12', calError: 1, slot: [4, 0] },
  { id: 'crowfoot', name: 'Crowfoot tube-fitting torque wrench 5–60 N·m', short: 'Crowfoot', kind: 'crowfoot', range: [5, 60], sn: 'CF-0060', calDue: '2027-10-01', calError: 1, slot: [0, 1] },
  { id: 'sma', name: 'SMA break-over torque wrench 0.9 N·m', short: 'SMA 0.9', kind: 'sma', range: [0.9, 0.9], sn: 'RF-0009', calDue: '2027-12-01', calError: 1, slot: [1, 1] },
  { id: 'lockwire', name: 'Lockwire pliers + 0.8 mm (0.032″) safety wire', short: 'Lockwire', kind: 'lockwire', sn: 'LW-0032', calDue: '—', calError: 1, slot: [2, 1] },
  { id: 'pen', name: 'Torque-stripe lacquer pen', short: 'Stripe pen', kind: 'pen', sn: 'TS-0001', calDue: '—', calError: 1, slot: [3, 1] },
  { id: 'tape', name: 'MLI tape + blanket shears', short: 'MLI tape', kind: 'tape', sn: 'ML-0001', calDue: '—', calError: 1, slot: [4, 1] },
  { id: 'tim', name: 'Thermal interface pads (kit)', short: 'TIM pads', kind: 'tim', sn: 'TI-0001', calDue: '—', calError: 1, slot: [0, 2] },
  { id: 'prep', name: 'Bond prep kit (abrasive pad + IPA wipes)', short: 'Bond prep', kind: 'prep', sn: 'BP-0001', calDue: '—', calError: 1, slot: [1, 2] },
  { id: 'mohm', name: 'Milliohm meter (4-wire bonding tester)', short: 'mΩ meter', kind: 'meter', sn: 'MO-0025', calDue: '2027-08-20', calError: 1, slot: [2, 2] },
  { id: 'sniffer', name: 'Helium leak detector (sniffer probe)', short: 'He sniffer', kind: 'sniffer', sn: 'HE-0106', calDue: '2027-05-05', calError: 1, slot: [3, 2] },
  { id: 'light', name: 'Inspection flashlight + mirror', short: 'Flashlight', kind: 'light', sn: 'FL-0001', calDue: '—', calError: 1, slot: [4, 2] },
  { id: 'camera', name: 'Closeout camera', short: 'Camera', kind: 'camera', sn: 'CC-0001', calDue: '—', calError: 1, slot: [5, 2] },
  // issued at the launch site's hazardous servicing facility (not on the clean-room board)
  { id: 'vapor', name: 'Hypergol vapor detector (MMH / NO₂, ppb range)', short: 'Vapor det.', kind: 'vapor', sn: 'VD-0204', calDue: '2027-09-01', calError: 1, slot: [5, 1] },
];

export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t])) as Record<ToolId, ToolDef>;

/** Tools on the clean-room shadow board (the vapor detector is issued at the hazardous servicing facility). */
export const CRIB_TOOLS = TOOLS.filter((t) => t.id !== 'vapor');

/** How many tools fit on the tool belt / in the bag. */
export const BELT_SIZE = 6;

/** The date the game treats as "today" for calibration stickers (campaign start). */
export const CAMPAIGN_START = '2027-01-11';

export const calExpired = (t: ToolDef) => t.calDue !== '—' && t.calDue < CAMPAIGN_START;

/** Tool kinds that can do a step (null = bare hands or a station). */
export function toolKindsFor(step: StepKind): ToolDef['kind'][] | null {
  switch (step) {
    case 'torque': return ['wrench'];
    case 'fitting': return ['crowfoot'];
    case 'rf': return ['sma'];
    case 'stripe': return ['pen'];
    case 'lockwire': return ['lockwire'];
    case 'tape': return ['tape'];
    case 'tim': return ['tim'];
    case 'prep': return ['prep'];
    case 'bond': return ['meter'];
    case 'leak': return ['sniffer'];
    case 'inspect': return ['light'];
    case 'photo': return ['camera'];
    case 'vapor': return ['vapor'];
    case 'decap': return ['wrench'];
    default: return null;
  }
}

/** Whether a wrench can be set to `nm`. */
export const wrenchFits = (t: ToolDef, nm: number) => !!t.range && nm >= t.range[0] - 1e-9 && nm <= t.range[1] + 1e-9;

/** Tools that would do a step with spec `nm`, best first (calibrated before expired). */
export function toolsFor(step: StepKind, nm?: number): ToolDef[] {
  const kinds = toolKindsFor(step);
  if (!kinds) return [];
  return TOOLS.filter((t) => kinds.includes(t.kind) && (nm === undefined || !t.range || wrenchFits(t, nm))).sort(
    (a, b) => Number(calExpired(a)) - Number(calExpired(b)),
  );
}

/** Metric fastener torque (A286 / titanium, lubricated): typical aerospace values. */
export const BOLT_TORQUE: Record<string, number> = { M4: 2.5, M5: 5.0, M6: 8.5, M8: 21, M10: 41, M12: 72, M16: 180 };
/** Flared tube fittings (B-nuts), aluminium/steel. */
export const FITTING_TORQUE: Record<string, number> = { '¼″': 15, '⅜″': 30, '½″': 50 };

/** Hypergol vapor alarm thresholds (ppm): ACGIH TLVs for MMH and NO₂. */
export const VAPOR_LIMIT = { fuel: 0.01, ox: 0.2 };

export const SPEC = {
  /** NASA-STD-4003 class R bonding. */
  bondMaxMohm: 2.5,
  /** Helium leak rate allowed per joint (scc/s). */
  leakMax: 1e-6,
  /** Safety-wire twists per inch for 0.032″ wire. */
  twists: [7, 10] as [number, number],
  /** Torque accepted by QA as a fraction of spec. */
  torqueTol: [0.9, 1.1] as [number, number],
  /** Beyond these the fastener is a latent defect. */
  torqueLoose: 0.85,
  torqueYield: 1.15,
};
