/**
 * Parts catalog for the design bay. Every number has a source note; "estimate: true" marks values
 * that are engineering estimates or calibrations rather than published figures (shown with ⚠ in the UI).
 * Masses kg, thrust N, Isp s, power W, cost $M (US dollars, then-year).
 */

export interface Sourced {
  source: string;
  estimate: boolean;
}

// ------------------------------------------------------------------ launch vehicles
export type LaunchVehicleId = 'sls_b1' | 'sls_b1b' | 'falcon_heavy' | 'vulcan_vc6';

export interface LaunchVehicle extends Sourced {
  name: string;
  /** Payload to trans-lunar injection (C3 ≈ −2 km²/s²). */
  tliKg: number;
  leoKg: number;
  crewRated: boolean;
  flightProven: boolean;
  /** Price per launch, including ground systems where applicable ($M). */
  costM: number;
  /** Probability the launch vehicle delivers the payload to TLI (gameplay estimate from flight record). */
  reliability: number;
  note: string;
}

export const LAUNCH_VEHICLES: Record<LaunchVehicleId, LaunchVehicle> = {
  sls_b1: {
    name: 'SLS Block 1',
    tliKg: 27_000,
    leoKg: 95_000,
    crewRated: true,
    flightProven: true,
    costM: 2_800,
    reliability: 0.97,
    note: 'The Artemis I/II rocket. $2.2B per rocket plus ~$0.6B ground systems per launch.',
    source: 'NASA NTRS 20180007861 (≥26–27 t to TLI); NASA OIG IG-22-003 ($2.2B SLS, ~$0.6B ground systems)',
    estimate: false,
  },
  sls_b1b: {
    name: 'SLS Block 1B (crew)',
    tliKg: 37_000,
    leoKg: 105_000,
    crewRated: true,
    flightProven: false,
    costM: 3_100,
    reliability: 0.94,
    note: 'Exploration Upper Stage. More lift, but not yet flown: higher risk and cost.',
    source: 'NASA NTRS 20180007861 (Block 1B 34–37+ t to TLI); cost is an estimate',
    estimate: true,
  },
  falcon_heavy: {
    name: 'Falcon Heavy (expendable)',
    tliKg: 16_000,
    leoKg: 63_800,
    crewRated: false,
    flightProven: true,
    costM: 150,
    reliability: 0.99,
    note: 'Cheap and proven, but not human-rated and too weak for an Orion-class ship in one launch.',
    source: 'SpaceX (63.8 t LEO); TLI not published, estimated from GTO/Mars figures',
    estimate: true,
  },
  vulcan_vc6: {
    name: 'Vulcan Centaur VC6',
    tliKg: 12_100,
    leoKg: 27_200,
    crewRated: false,
    flightProven: true,
    costM: 110,
    reliability: 0.98,
    note: 'Proven commercial rocket. Lunar capability fits a robotic mission, not a crewed one.',
    source: 'ULA / Wikipedia (12,100 kg TLI, 27,200 kg LEO); price ~$110M',
    estimate: true,
  },
};

/** Cost of human-rating a vehicle that is not crew-rated (LAS integration, analysis, certification). */
export const HUMAN_RATING_COST_M = 1_000;

// ------------------------------------------------------------------ crew modules
export type CapsuleId = 'orion' | 'apollo';

export interface Capsule extends Sourced {
  name: string;
  seats: number;
  diameter: number;
  height: number;
  habitableM3: number;
  /** Structure, cabin, seats, parachutes, wiring: everything except the items the player sizes. */
  baseMassKg: number;
  lasMassKg: number;
  costM: number;
  /** Mass growth allowance applied to this design's dry mass. */
  mga: number;
  heritage: string;
}

export const CAPSULES: Record<CapsuleId, Capsule> = {
  orion: {
    name: 'Orion-class (4 seats)',
    seats: 4,
    diameter: 5.02,
    height: 3.3,
    habitableM3: 8.95,
    baseMassKg: 6_300,
    lasMassKg: 7_300,
    // Structure, integration and crew systems. With the reference avionics, ECLSS and heat shield
    // the crew module totals ≈ $1.0B, matching NASA OIG's per-unit Orion figure.
    costM: 760,
    mga: 0.05,
    heritage: 'Flown (Artemis I, II)',
    source: 'NASA Orion reference (5.02 m, 8.95–9.3 m³, CM ≈ 9.3 t); NASA OIG ($1.0B per Orion); base mass calibrated',
    estimate: true,
  },
  apollo: {
    name: 'Apollo-class (3 seats)',
    seats: 3,
    diameter: 3.91,
    height: 3.47,
    habitableM3: 6.17,
    baseMassKg: 3_600,
    lasMassKg: 4_200,
    costM: 560,
    mga: 0.15,
    heritage: 'New build of a retired design',
    source: 'Apollo CM (3.91 m, 6.17 m³, ~5.8 t); LES ~4.2 t; cost is an estimate',
    estimate: true,
  },
};

/** Astronaut + launch/entry suit + personal kit. */
export const CREW_MEMBER_KG = 100;

// ------------------------------------------------------------------ heat shields
export type HeatShieldId = 'avcoat' | 'pica';

export const HEAT_SHIELDS: Record<HeatShieldId, Sourced & {
  name: string;
  densityKgM3: number;
  /** Ablator thickness needed for a ~11 km/s lunar-return entry, before margin. */
  requiredCm: number;
  costPerM2M: number;
}> = {
  avcoat: {
    name: 'Avcoat (Apollo / Orion)',
    densityKgM3: 530,
    requiredCm: 3.3,
    costPerM2M: 4,
    source: 'Orion heat shield up to 1.6 in (4.06 cm) of Avcoat (NASA); required thickness is an estimate',
    estimate: true,
  },
  pica: {
    name: 'PICA (Stardust / Dragon)',
    densityKgM3: 270,
    requiredCm: 2.6,
    costPerM2M: 6,
    source: 'PICA density ~0.27 g/cm³ (NASA Ames); required thickness is an estimate',
    estimate: true,
  },
};

/** Titanium/composite carrier structure under the ablator. */
export const HEAT_SHIELD_CARRIER_KG_M2 = 25;
/** Spherical-section heat shield surface area relative to its projected disk. */
export const HEAT_SHIELD_AREA_FACTOR = 1.12;

// ------------------------------------------------------------------ propulsion
export type EngineId = 'aj10_190' | 'aj10_137' | 'rl10b2';
export type PropellantType = 'hypergolic' | 'cryogenic';

export interface Engine extends Sourced {
  name: string;
  thrustN: number;
  isp: number;
  massKg: number;
  propellant: PropellantType;
  maxRestarts: number;
  /** Probability that one engine start succeeds (gameplay estimate). */
  startReliability: number;
  costM: number;
  nozzleExitM: number;
  lengthM: number;
  note: string;
}

export const ENGINES: Record<EngineId, Engine> = {
  aj10_190: {
    name: 'AJ10-190 (Orion main engine)',
    thrustN: 26_700,
    isp: 316,
    massKg: 118,
    propellant: 'hypergolic',
    maxRestarts: 1_000,
    startReliability: 0.9995,
    costM: 0,
    nozzleExitM: 1.17,
    lengthM: 1.96,
    note: 'Refurbished Space Shuttle OMS engine. Proven and storable, but low thrust (long burns).',
    source: 'ESA/NASA ESM (26.6–26.7 kN, 6,000 lbf); Isp ~316 s for AJ10-190 (estimate)',
    estimate: true,
  },
  aj10_137: {
    name: 'AJ10-137 (Apollo SPS)',
    thrustN: 91_200,
    isp: 314,
    massKg: 293,
    propellant: 'hypergolic',
    maxRestarts: 50,
    startReliability: 0.999,
    costM: 150,
    nozzleExitM: 2.5,
    lengthM: 3.9,
    note: 'Apollo service propulsion engine: 3.4× the thrust, but must be re-qualified ($150M).',
    source: 'Apollo SPS (91.2 kN / 20,500 lbf, Isp 314 s); mass and requalification cost are estimates',
    estimate: true,
  },
  rl10b2: {
    name: 'RL10B-2 (LOX/LH2)',
    thrustN: 110_100,
    isp: 465.5,
    massKg: 301,
    propellant: 'cryogenic',
    maxRestarts: 15,
    startReliability: 0.999,
    costM: 40,
    nozzleExitM: 2.15,
    lengthM: 4.15,
    note: 'Highest Isp, but liquid hydrogen boils off every day and needs huge tanks.',
    source: 'Aerojet Rocketdyne RL10B-2 (110.1 kN, 465.5 s, 301 kg); restarts and boil-off are estimates',
    estimate: true,
  },
};

export const PROPELLANTS: Record<PropellantType, Sourced & {
  name: string;
  /** Bulk density at the engine's mixture ratio. */
  bulkDensity: number;
  tankMassFraction: number;
  pressurizationKg: number;
  /** Fraction of the load lost per day to boil-off. */
  boilOffPerDay: number;
  /** Cryogenic stages need a separate storable RCS system. */
  separateRcsKg: number;
}> = {
  hypergolic: {
    name: 'MMH / MON-3 (storable)',
    bulkDensity: 1_161,
    tankMassFraction: 0.06,
    pressurizationKg: 200,
    boilOffPerDay: 0,
    separateRcsKg: 0,
    source: 'MMH 880 kg/m³, NTO 1,440 kg/m³ at O/F 1.65; tank fraction is an estimate',
    estimate: true,
  },
  cryogenic: {
    name: 'LOX / LH2 (cryogenic)',
    bulkDensity: 357,
    tankMassFraction: 0.12,
    pressurizationKg: 120,
    boilOffPerDay: 0.008,
    separateRcsKg: 450,
    source: 'LOX 1,141 kg/m³, LH2 70.8 kg/m³ at O/F 5.88; passive boil-off ~0.8%/day is an estimate',
    estimate: true,
  },
};

/** Eight ~490 N auxiliary thrusters (Orion ESM style) that can complete a burn if the main engine fails. */
export const AUX_THRUSTERS = { thrustN: 8 * 490, isp: 309, massKg: 60, costM: 8, source: 'ESA ESM: 8 auxiliary engines (thrust per engine is an estimate)' };

/** Service-module structure, RCS (24 × 222 N), harness, propellant feed: everything not sized by the player. */
export const SERVICE_MODULE_BASE_KG = 4_600;
export const SERVICE_MODULE_DIAMETER = 4.1;
/** With the reference arrays, gimbals, battery, radiators and antenna the module totals ≈ $0.3B (NASA OIG: ESM). */
export const SERVICE_MODULE_BASE_COST_M = 220;

// ------------------------------------------------------------------ power
export type CellId = 'gaas3j' | 'si';
export type GimbalId = 'fixed' | 'oneAxis' | 'twoAxis';

export const SOLAR_CELLS: Record<CellId, Sourced & { name: string; efficiency: number; kgPerM2: number; costPerM2M: number }> = {
  gaas3j: {
    name: 'Triple-junction GaAs',
    efficiency: 0.3,
    kgPerM2: 2.6,
    costPerM2M: 0.35,
    source: 'NASA Small Spacecraft SOA (multi-junction III-V > 30%); areal mass and cost are estimates',
    estimate: true,
  },
  si: {
    name: 'Silicon',
    efficiency: 0.16,
    kgPerM2: 2.2,
    costPerM2M: 0.12,
    source: 'Space-grade Si cells ~14–17%; areal mass and cost are estimates',
    estimate: true,
  },
};

/** Fraction of array area covered by cells. */
export const ARRAY_PACKING = 0.85;
/**
 * Wiring, mismatch, UV and hot-cell-temperature losses. Calibrated so 49 m² of 30% GaAs on 2-axis gimbals
 * gives the ESM's published 11.2 kW (4 wings × 3 panels of 2.13 × 1.92 m).
 */
export const ARRAY_INHERENT_FACTOR = 0.67;

export const GIMBALS: Record<GimbalId, { name: string; pointingFactor: number; massKg: number; costM: number }> = {
  fixed: { name: 'Fixed (body-mounted)', pointingFactor: 0.64, massKg: 0, costM: 0 },
  oneAxis: { name: '1-axis drive', pointingFactor: 0.9, massKg: 100, costM: 10 },
  twoAxis: { name: '2-axis gimbals (Orion)', pointingFactor: 0.98, massKg: 200, costM: 25 },
};

export const BATTERY = { whPerKg: 150, costPerKwhM: 0.5, source: 'Li-ion pack level ~100–150 Wh/kg (cells up to 265 Wh/kg, NASA SOA)' };

// ------------------------------------------------------------------ thermal
export type CoatingId = 'whitePaint' | 'osr';

export const COATINGS: Record<CoatingId, { name: string; emissivity: number; absorptivity: number; costPerM2M: number }> = {
  whitePaint: { name: 'White paint', emissivity: 0.88, absorptivity: 0.2, costPerM2M: 0.02 },
  osr: { name: 'Optical solar reflectors', emissivity: 0.8, absorptivity: 0.08, costPerM2M: 0.2 },
};

export const RADIATOR_KG_PER_M2 = 6;
/** Radiator temperature in the hot case (coolant loop serving a ~20 °C cabin). */
export const RADIATOR_TEMP_K = 280;

// ------------------------------------------------------------------ communications
export type BandId = 'S' | 'X' | 'Ka';
export type GroundNetworkId = 'dsn' | 'commercial' | 'both';

export const BANDS: Record<BandId, { name: string; freqHz: number; capMbps: number; atmLossDb: number; ampEfficiency: number }> = {
  S: { name: 'S-band (2.25 GHz)', freqHz: 2.25e9, capMbps: 6, atmLossDb: 0.3, ampEfficiency: 0.35 },
  X: { name: 'X-band (8.45 GHz)', freqHz: 8.45e9, capMbps: 150, atmLossDb: 0.3, ampEfficiency: 0.35 },
  Ka: { name: 'Ka-band (32 GHz)', freqHz: 32e9, capMbps: 1_200, atmLossDb: 1.5, ampEfficiency: 0.25 },
};

/** Ground station figure of merit G/T (dB/K) per band. */
export const GROUND_NETWORKS: Record<GroundNetworkId, Sourced & { name: string; gt: Record<BandId, number>; costPerDayM: number }> = {
  dsn: {
    name: 'NASA Deep Space Network (34 m)',
    gt: { S: 41.8, X: 54.3, Ka: 64 },
    costPerDayM: 1.0,
    source: 'DSN 810-005 class values for 34 m BWG (gain − 10·log Tsys); daily cost is an estimate',
    estimate: true,
  },
  commercial: {
    name: 'Commercial network (12 m)',
    gt: { S: 28.6, X: 41.4, Ka: 50.3 },
    costPerDayM: 0.3,
    source: 'Typical 12 m commercial ground station; estimates',
    estimate: true,
  },
  both: {
    name: 'DSN + commercial',
    gt: { S: 41.8, X: 54.3, Ka: 64 },
    costPerDayM: 1.2,
    source: 'Best of both networks',
    estimate: true,
  },
};

export const HGA = { baseKg: 5, kgPerM2: 12, txBaseKg: 3, txKgPerW: 0.25, efficiency: 0.55, costM: 12 };

// ------------------------------------------------------------------ GNC and avionics
export type AvionicsId = 'radHard' | 'cots';

export const AVIONICS: Record<AvionicsId, Sourced & {
  name: string;
  massPerStringKg: number;
  powerPerStringW: number;
  /** Failure rate per string per hour. */
  failureRatePerHour: number;
  costPerStringM: number;
}> = {
  radHard: {
    name: 'Radiation-hardened',
    massPerStringKg: 180,
    powerPerStringW: 450,
    failureRatePerHour: 1e-5,
    costPerStringM: 60,
    source: 'RAD750-class flight computers; values are estimates',
    estimate: true,
  },
  cots: {
    name: 'Commercial (COTS)',
    massPerStringKg: 90,
    powerPerStringW: 300,
    failureRatePerHour: 6e-5,
    costPerStringM: 15,
    source: 'Commercial processors with radiation mitigation; values are estimates',
    estimate: true,
  },
};

export const GNC_SENSORS_W = 150;
export const OPTICAL_NAV = { massKg: 25, powerW: 60, costM: 15, tcmFactor: 0.6 };

// ------------------------------------------------------------------ life support
export type Co2RemovalId = 'lioh' | 'amine';
export type ShelterId = 'none' | 'stowage' | 'waterWall';

/** Per crew member per day (NASA BVAD-class planning values, see docs/01 section 5.7). */
export const CONSUMABLES = {
  oxygenKg: 0.84,
  oxygenTankFactor: 1.5,
  waterKg: 3.0,
  waterTankFactor: 1.1,
  foodKg: 1.83,
  /** Cabin leakage (N₂ + O₂) per day, whole vehicle. */
  cabinLeakKgPerDay: 0.2,
  co2Kg: 1.0,
  metabolicW: 137,
  source: 'O₂ 0.84 and CO₂ 1.0 kg/crew-day (NTRS 20100036823); water and food are BVAD-class estimates',
};

export const CO2_REMOVAL: Record<Co2RemovalId, Sourced & {
  name: string;
  hardwareKg: number;
  powerW: number;
  consumableKgPerCrewDay: number;
  waterLossKgPerCrewDay: number;
  reliability: number;
  costM: number;
}> = {
  lioh: {
    name: 'LiOH canisters (Apollo)',
    hardwareKg: 20,
    powerW: 40,
    // 1.0 kg CO₂ / (0.919 kg CO₂ per kg LiOH theoretical × 75% utilization) × 1.35 canister hardware
    consumableKgPerCrewDay: (1.0 / (0.919 * 0.75)) * 1.35,
    waterLossKgPerCrewDay: 0,
    reliability: 0.9999,
    costM: 5,
    source: 'LiOH theoretical 0.919 kg CO₂/kg (DTIC ADA288469); utilization and hardware fraction are estimates',
    estimate: true,
  },
  amine: {
    name: 'Amine swing-bed (Orion CAMRAS)',
    hardwareKg: 110,
    powerW: 350,
    consumableKgPerCrewDay: 0,
    waterLossKgPerCrewDay: 0.2,
    reliability: 0.998,
    costM: 30,
    source: 'Orion baseline CAMRAS (NASA NTRS); mass and power are estimates',
    estimate: true,
  },
};

export const ECLSS_BASE = { hardwareKg: 250, hardwarePerCrewKg: 30, powerW: 400, powerPerCrewW: 60 };
export const CREW_SYSTEMS_W_PER_CREW = 150;
export const THERMAL_PUMPS_W = 250;
/** Minimum habitable volume per crew member for missions up to ~3 weeks (Orion: 8.95 m³ / 4). */
export const MIN_VOLUME_PER_CREW_M3 = 2.2;

export const SHELTERS: Record<ShelterId, { name: string; massKg: number; speFactor: number; costM: number }> = {
  none: { name: 'No shelter', massKg: 0, speFactor: 1, costM: 0 },
  stowage: { name: 'Stowage shelter (Orion)', massKg: 20, speFactor: 0.35, costM: 2 },
  waterWall: { name: 'Dedicated water wall', massKg: 600, speFactor: 0.12, costM: 10 },
};

// ------------------------------------------------------------------ RELAY-1 satellite
export const RELAY = {
  busBaseKg: 180,
  dishBaseKg: 20,
  dishKgPerM2: 2.0,
  txBaseKg: 3,
  txKgPerW: 0.25,
  arrayKgPerM2: 3.0,
  batteryWhPerKg: 120,
  propSystemBaseKg: 15,
  propTankFraction: 0.1,
  isp: 225,
  busPowerW: 120,
  /** Earth-pointing trunk antenna (fixed 0.6 m, X-band). */
  trunkDishM: 0.6,
  deployerBaseKg: 120,
  deployerFraction: 0.12,
  source: 'Calibrated against Queqiao-1 (~425–449 kg, 4.2 m dish, ~800 W)',
};

/** Far-side rover/lander radio terminal that RELAY-1 serves. */
export const SITE_TERMINAL = {
  txW: 10,
  /** Steerable patch array used for the video return link. */
  returnGainDbi: 20,
  /** Low-gain antenna used for commands (works even when the rover is not pointing). */
  forwardGainDbi: 0,
  forwardTsysK: 500,
  lineLossDb: 1,
};

// ------------------------------------------------------------------ program
export type TestCampaignId = 'protoflight' | 'fullQual';

export const TEST_CAMPAIGNS: Record<TestCampaignId, { name: string; costFraction: number; failureMultiplier: number }> = {
  protoflight: { name: 'Protoflight', costFraction: 0, failureMultiplier: 1.6 },
  fullQual: { name: 'Full qualification', costFraction: 0.12, failureMultiplier: 1.0 },
};

/** Mission control + flight operations team, per mission day. */
export const OPS_COST_PER_DAY_M = 2.5;
