import { ORION_REFERENCE, type Design } from '../sim/design/design';

/**
 * A design in progress. Every decision starts empty (null): nothing is preset. A subsystem can be
 * released to fabrication once all of its decisions are made.
 */
export type Draft = { [K in keyof Design]: Design[K] | null };

export type GroupKey = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J';
export const GROUP_KEYS: GroupKey[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

export const GROUP_FIELDS: Record<GroupKey, (keyof Design)[]> = {
  A: ['crewSize', 'lunarOrbit', 'trajectory', 'opsDays', 'relayOrbit'],
  B: ['launchVehicle', 'las'],
  C: ['capsule', 'heatShield', 'heatShieldCm', 'co2Removal', 'shelter', 'consumableMarginPct'],
  D: ['mainEngine', 'propellantKg', 'auxThrusters'],
  E: ['arrayAreaM2', 'cells', 'gimbal', 'batteryKwh'],
  F: ['radiatorAreaM2', 'coating', 'heaterW'],
  G: ['band', 'hgaDiameterM', 'txPowerW', 'groundNetwork'],
  H: ['opticalNav', 'avionics', 'redundancy'],
  I: ['relayDishM', 'relayTxW', 'relayPropellantKg', 'relayArrayM2', 'relayBatteryWh'],
  J: ['testCampaign', 'costReservePct'],
};

export const GROUP_INFO: Record<GroupKey, { title: string; station: string; blurb: string }> = {
  A: { title: 'Mission architecture', station: 'Mission Planning', blurb: 'Crew, lunar orbit, trajectory, operations, relay orbit' },
  B: { title: 'Launch vehicle', station: 'Launch Services', blurb: 'Rocket and launch abort system' },
  C: { title: 'Crew module', station: 'Crew Module Engineering', blurb: 'Capsule, heat shield, life support, storm shelter, consumables' },
  D: { title: 'Service module & propulsion', station: 'Propulsion', blurb: 'Main engine, propellant load, backup thrusters' },
  E: { title: 'Power', station: 'Electrical Power', blurb: 'Solar arrays, cells, pointing, batteries' },
  F: { title: 'Thermal control', station: 'Thermal Control', blurb: 'Radiators, coatings, heaters' },
  G: { title: 'Communications', station: 'Communications', blurb: 'Band, antenna, transmitter, ground network' },
  H: { title: 'GNC & avionics', station: 'GNC & Avionics', blurb: 'Navigation camera, flight computers, redundancy' },
  I: { title: 'RELAY-1 satellite', station: 'Payload: RELAY-1', blurb: 'Relay dish, transmitter, hydrazine, power' },
  J: { title: 'Program', station: 'Program Office', blurb: 'Test campaign and cost reserve' },
};

export const emptyDraft = (): Draft =>
  Object.fromEntries(Object.keys(ORION_REFERENCE).map((k) => [k, null])) as Draft;

export const groupComplete = (d: Draft, g: GroupKey): boolean => GROUP_FIELDS[g].every((f) => d[f] !== null);

export const groupProgress = (d: Draft, g: GroupKey): [number, number] => [
  GROUP_FIELDS[g].filter((f) => d[f] !== null).length,
  GROUP_FIELDS[g].length,
];

export const draftComplete = (d: Draft): boolean => GROUP_KEYS.every((g) => groupComplete(d, g));

export const toDesign = (d: Draft): Design | null => (draftComplete(d) ? (d as Design) : null);

/**
 * Geometry-only completion for drawing installed hardware before every subsystem exists. Only parts whose
 * own subsystem is released are drawn, so the reference values used for the missing fields never show.
 */
export const fillDraft = (d: Draft): Design => {
  const out = { ...ORION_REFERENCE } as Record<string, unknown>;
  for (const [k, v] of Object.entries(d)) if (v !== null) out[k] = v;
  return out as unknown as Design;
};

export const groupOfField = (field: keyof Design): GroupKey =>
  GROUP_KEYS.find((g) => GROUP_FIELDS[g].includes(field))!;
