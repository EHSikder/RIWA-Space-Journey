import type {
  AvionicsId,
  BandId,
  CapsuleId,
  CellId,
  Co2RemovalId,
  CoatingId,
  EngineId,
  GimbalId,
  GroundNetworkId,
  HeatShieldId,
  LaunchVehicleId,
  ShelterId,
  TestCampaignId,
} from './catalog';
import type { LunarOrbitId, RelayOrbitId, TrajectoryId } from './mission';

/**
 * Every engineering decision the player makes in the design bay. Decision IDs (A1, D2, …) match
 * docs/02-game-design.md section 5 and are used by the design review and, later, the consequence engine.
 */
export interface Design {
  // A. Mission architecture
  crewSize: number; // A1
  opsDays: number; // A2
  lunarOrbit: LunarOrbitId; // A3
  trajectory: TrajectoryId; // A4
  relayOrbit: RelayOrbitId; // A6
  // B. Launch
  launchVehicle: LaunchVehicleId; // B1
  las: boolean; // B2
  // C. Crew module
  capsule: CapsuleId; // C1
  heatShield: HeatShieldId; // C2
  heatShieldCm: number; // C2
  co2Removal: Co2RemovalId; // C3
  shelter: ShelterId; // C4
  consumableMarginPct: number; // C5
  // D. Service module
  mainEngine: EngineId; // D1
  propellantKg: number; // D2
  auxThrusters: boolean; // D3
  // E. Power
  arrayAreaM2: number; // E1
  cells: CellId; // E1
  gimbal: GimbalId; // E3
  batteryKwh: number; // E2
  // F. Thermal
  radiatorAreaM2: number; // F1
  coating: CoatingId; // F1
  heaterW: number; // F2
  // G. Communications
  band: BandId; // G1
  hgaDiameterM: number; // G2
  txPowerW: number; // G2
  groundNetwork: GroundNetworkId; // G3
  // H. GNC and avionics
  opticalNav: boolean; // H1
  avionics: AvionicsId; // H2
  redundancy: number; // H3
  // I. RELAY-1
  relayDishM: number; // I1
  relayTxW: number; // I1
  relayPropellantKg: number; // I2
  relayArrayM2: number; // I3
  relayBatteryWh: number; // I3
  // J. Program
  testCampaign: TestCampaignId; // J1
  costReservePct: number; // J3
}

/** Slider ranges and steps for numeric decisions. */
export const RANGES = {
  crewSize: { min: 2, max: 4, step: 1, unit: 'crew' },
  opsDays: { min: 3, max: 20, step: 1, unit: 'days' },
  heatShieldCm: { min: 2, max: 6, step: 0.1, unit: 'cm' },
  consumableMarginPct: { min: 0, max: 50, step: 5, unit: '%' },
  propellantKg: { min: 2_000, max: 20_000, step: 100, unit: 'kg' },
  arrayAreaM2: { min: 10, max: 80, step: 1, unit: 'm²' },
  batteryKwh: { min: 2, max: 60, step: 1, unit: 'kWh' },
  radiatorAreaM2: { min: 5, max: 60, step: 1, unit: 'm²' },
  heaterW: { min: 0, max: 3_000, step: 50, unit: 'W' },
  hgaDiameterM: { min: 0.3, max: 2.5, step: 0.1, unit: 'm' },
  txPowerW: { min: 5, max: 200, step: 5, unit: 'W' },
  redundancy: { min: 1, max: 3, step: 1, unit: 'strings' },
  relayDishM: { min: 0.5, max: 4.2, step: 0.1, unit: 'm' },
  relayTxW: { min: 5, max: 100, step: 5, unit: 'W' },
  relayPropellantKg: { min: 10, max: 400, step: 5, unit: 'kg' },
  relayArrayM2: { min: 1, max: 15, step: 0.5, unit: 'm²' },
  relayBatteryWh: { min: 200, max: 4_000, step: 100, unit: 'Wh' },
  costReservePct: { min: 0, max: 40, step: 5, unit: '%' },
} as const satisfies Partial<Record<keyof Design, { min: number; max: number; step: number; unit: string }>>;

/**
 * Orion-like reference design: public Artemis numbers where they exist (SLS Block 1, Orion CM,
 * ESA service module with AJ10, 4 crew, NRHO), sensible choices elsewhere.
 */
export const ORION_REFERENCE: Design = {
  crewSize: 4,
  opsDays: 10,
  lunarOrbit: 'nrho',
  trajectory: 'fast',
  relayOrbit: 'l2halo',
  launchVehicle: 'sls_b1',
  las: true,
  capsule: 'orion',
  heatShield: 'avcoat',
  heatShieldCm: 4.0,
  co2Removal: 'amine',
  shelter: 'stowage',
  consumableMarginPct: 10,
  mainEngine: 'aj10_190',
  propellantKg: 8_600,
  auxThrusters: true,
  arrayAreaM2: 49,
  cells: 'gaas3j',
  gimbal: 'twoAxis',
  batteryKwh: 12,
  radiatorAreaM2: 28,
  coating: 'osr',
  heaterW: 600,
  band: 'S',
  hgaDiameterM: 1.0,
  txPowerW: 20,
  groundNetwork: 'dsn',
  opticalNav: true,
  avionics: 'radHard',
  redundancy: 2,
  relayDishM: 3.4,
  relayTxW: 40,
  relayPropellantKg: 145, // the flown NRHO → L2-halo transfer (≈ 660 m/s) + 2 years of station-keeping, 10% margin
  relayArrayM2: 5,
  relayBatteryWh: 1_200,
  testCampaign: 'fullQual',
  costReservePct: 20,
};

export function clampDesign(d: Design): Design {
  const out = { ...d } as Record<string, unknown>;
  for (const [key, r] of Object.entries(RANGES)) {
    const v = out[key];
    if (typeof v === 'number') out[key] = Math.min(r.max, Math.max(r.min, v));
  }
  return out as unknown as Design;
}
