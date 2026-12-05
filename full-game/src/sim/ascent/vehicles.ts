/**
 * Launch vehicles for the ascent simulation, built from published data. Every stage carries a source
 * note; `estimate: true` marks numbers that are engineering estimates (no published figure found).
 *
 * Body frame: +x along the vehicle axis (nose up on the pad), origin at the aft end of the core stage.
 * Booster units sit at lateral offsets (body y, z).
 */
import type { LaunchVehicleId } from '../design/catalog';

export type PadId = 'lc39b' | 'lc39a' | 'slc41';

export const PADS: Record<PadId, { name: string; latDeg: number; lonDeg: number; heightM: number; source: string }> = {
  lc39b: { name: 'Launch Complex 39B', latDeg: 28.627_2, lonDeg: -80.620_8, heightM: 14, source: 'NASA KSC (28.6272 N, 80.6208 W)' },
  lc39a: { name: 'Launch Complex 39A', latDeg: 28.608_4, lonDeg: -80.604_3, heightM: 14, source: 'NASA KSC (28.6084 N, 80.6043 W)' },
  slc41: { name: 'Space Launch Complex 41', latDeg: 28.583_5, lonDeg: -80.583_1, heightM: 5, source: 'CCSFS (28.5835 N, 80.5831 W)' },
};

export interface EngineType {
  name: string;
  /** Thrust at maximum throttle in vacuum (N). For solids: the motor's peak vacuum thrust. */
  thrustVacN: number;
  /** Thrust at maximum throttle at sea level (N): sets the nozzle exit area. */
  thrustSlN: number;
  ispVac: number;
  /** Lowest throttle as a fraction of maximum. */
  throttleMin: number;
  /** Gimbal limit (degrees) in each axis; 0 = fixed nozzle. */
  gimbalDeg: number;
  source: string;
}

export interface Tank {
  /** Body x of the tank's aft and forward ends (propellant settles aft under thrust). */
  x0: number;
  x1: number;
  /** Fraction of the stage's propellant held in this tank. */
  share: number;
  /** Fluid, for the slosh model and the displays. */
  fluid: 'LOX' | 'LH2' | 'RP-1' | 'LNG' | 'solid';
}

export type StageRole = 'booster' | 'core' | 'upper';

export interface StageDef {
  id: string;
  name: string;
  role: StageRole;
  kind: 'solid' | 'liquid';
  /** Lateral offsets (body y, z) of each identical unit; one entry for an on-axis stage. */
  units: [number, number][];
  x0: number;
  x1: number;
  radius: number;
  /** Per unit, kg. */
  dryKg: number;
  propKg: number;
  tanks: Tank[];
  engine: EngineType;
  /** Engine gimbal points relative to the unit's axis: [x, y, z]. */
  engineAt: [number, number, number][];
  /** Solid motors: vacuum thrust as a fraction of peak versus burn time (s). Normalised to the total impulse. */
  thrustCurve?: [number, number][];
  /** Torque the stage's reaction control can produce about any axis (N·m), for single-engine stages. */
  rcsTorqueNm?: number;
  /** Liquid stages: throttle while boosters are still attached after this time (s), e.g. Falcon Heavy's centre core. */
  boostPhaseThrottle?: { after: number; level: number };
  /** Stage ignites this long after the previous stage separates (upper stages). */
  ignitionDelay?: number;
  /** Seconds from burnout (or cutoff) to separation. */
  separationDelay: number;
  /** Rendering style. */
  look: 'sls-core' | 'srb' | 'icps' | 'eus' | 'falcon' | 'falcon-s2' | 'vulcan' | 'gem' | 'centaur';
  source: string;
  estimate: boolean;
}

/** Non-propulsive structure (adapters, interstages) that rides with a stage. */
export interface AdapterDef {
  name: string;
  /** Leaves the vehicle with this stage. */
  withStage: string;
  x0: number;
  x1: number;
  r0: number;
  r1: number;
  kg: number;
  look: 'lvsa' | 'osa' | 'interstage' | 'adapter';
  source: string;
}

export interface AeroModel {
  /** Reference area (m²): the maximum frontal area. */
  sRef: number;
  /** Mach → axial force coefficient (power on). */
  ca: [number, number][];
  /** Mach → normal-force slope (per radian). */
  cnAlpha: [number, number][];
  /** Mach → centre of pressure, fraction of the length measured from the nose. */
  xcp: [number, number][];
  source: string;
}

export interface InsertionTarget {
  /** Altitude of engine cutoff (km). */
  cutoffKm: number;
  perigeeKm: number;
  apogeeKm: number;
}

export interface LaunchVehicleDef {
  id: LaunchVehicleId;
  name: string;
  pad: PadId;
  stages: StageDef[];
  adapters: AdapterDef[];
  /** Body x where the spacecraft stack begins. */
  payloadBaseX: number;
  payloadRadius: number;
  aero: AeroModel;
  /** Does the last stage burn during the ascent (Falcon Heavy, Vulcan) or only afterwards (SLS: ICPS/EUS)? */
  upperInAscent: boolean;
  insertion: InsertionTarget;
  /** Structural limit on q·α (Pa·rad). */
  qAlphaLimit: number;
  /** Nominal launch abort system jettison, seconds after the first booster separation. */
  lasJettisonAfterSep: number;
  source: string;
}

const G0 = 9.806_65;

// ------------------------------------------------------------------ engines
const RS25: EngineType = {
  name: 'RS-25',
  thrustVacN: 2_279_000, // 512,300 lbf at 109 %
  thrustSlN: 1_859_000, // 418,000 lbf at 109 %
  ispVac: 452.3,
  throttleMin: 67 / 109,
  gimbalDeg: 8.5,
  source: 'L3Harris RS-25 sheet: 512,300 lbf vac / 418,000 lbf SL at 109 %, Isp 452.3 s, throttle 67–109 %; gimbal is Shuttle heritage (estimate)',
};
const RSRMV: EngineType = {
  name: 'Five-segment booster',
  thrustVacN: 16_000_000,
  thrustSlN: 14_600_000,
  ispVac: 269,
  throttleMin: 1,
  gimbalDeg: 5,
  source: 'NASA/Northrop Grumman: 3.6 M lbf vac, 3.28 M lbf SL, Isp 269 s, 126 s burn; TVC limit is an estimate',
};
const RL10B2: EngineType = {
  name: 'RL10B-2',
  thrustVacN: 110_100,
  thrustSlN: 0,
  ispVac: 465.5,
  throttleMin: 1,
  gimbalDeg: 4,
  source: 'NASA ICPS: 24,750 lbf (110.1 kN), Isp 465.5 s',
};
const RL10C3: EngineType = {
  name: 'RL10C-3',
  thrustVacN: 108_400,
  thrustSlN: 0,
  ispVac: 460.1,
  throttleMin: 1,
  gimbalDeg: 4,
  source: 'Aerojet Rocketdyne RL10C-3 (24,340 lbf, Isp 460.1 s)',
};
const MERLIN: EngineType = {
  name: 'Merlin 1D',
  thrustVacN: 8_200_000 / 9,
  thrustSlN: 7_600_000 / 9,
  ispVac: 311,
  throttleMin: 0.4,
  gimbalDeg: 5,
  source: 'SpaceX: 7,600 kN SL / 8,200 kN vac per 9-engine core, Isp 282/311 s; throttle and gimbal limits are estimates',
};
const MVAC: EngineType = {
  name: 'Merlin 1D Vacuum',
  thrustVacN: 934_000,
  thrustSlN: 0,
  ispVac: 348,
  throttleMin: 0.39,
  gimbalDeg: 5,
  source: 'SpaceX: 934 kN, Isp 348 s; gimbal is an estimate',
};
const BE4: EngineType = {
  name: 'BE-4',
  thrustVacN: (4_893_000 / 2) * (340 / 320),
  thrustSlN: 4_893_000 / 2,
  ispVac: 340,
  throttleMin: 0.5,
  gimbalDeg: 6,
  source: 'ULA: 2 × BE-4, 4,893 kN SL total, Isp 320/340 s; throttle and gimbal limits are estimates',
};
const GEM63XL: EngineType = {
  name: 'GEM 63XL',
  thrustVacN: 2_061_000,
  thrustSlN: 2_061_000 - 101_325 * 1.13,
  ispVac: 280.3,
  throttleMin: 1,
  gimbalDeg: 0,
  source: 'Northrop Grumman: 2,061 kN max, Isp 280.3 s, 87.3 s burn; fixed nozzle; exit area is an estimate',
};
const RL10CX: EngineType = {
  name: 'RL10C-X',
  thrustVacN: 203_600 / 2,
  thrustSlN: 0,
  ispVac: 453.8,
  throttleMin: 1,
  gimbalDeg: 4,
  source: 'ULA Centaur V: 2 × RL10, 203.6 kN total, Isp 453.8 s',
};

/** Five-segment booster vacuum thrust trace (fraction of peak) — shape of the QM-1/QM-2 static tests. */
const RSRMV_CURVE: [number, number][] = [
  [0, 0], [0.4, 0.86], [2, 0.92], [10, 0.97], [20, 1.0], [30, 0.97], [40, 0.88], [50, 0.83], [60, 0.82], [70, 0.86],
  [80, 0.87], [90, 0.86], [100, 0.8], [108, 0.72], [114, 0.5], [119, 0.22], [123, 0.06], [126, 0],
];
const GEM_CURVE: [number, number][] = [
  [0, 0], [0.3, 0.9], [5, 1.0], [30, 0.86], [60, 0.7], [80, 0.55], [85, 0.22], [87.3, 0],
];

// ------------------------------------------------------------------ aerodynamics (generic, estimates)
const CA_TABLE: [number, number][] = [
  [0, 0.3], [0.6, 0.32], [0.8, 0.4], [0.95, 0.62], [1.05, 0.75], [1.2, 0.72], [1.5, 0.62], [2, 0.52],
  [3, 0.4], [4, 0.33], [6, 0.27], [10, 0.24], [30, 0.22],
];
const CNA_TABLE: [number, number][] = [[0, 3.0], [0.9, 3.3], [1.2, 3.6], [2, 3.0], [4, 2.6], [10, 2.4]];
const XCP_TABLE: [number, number][] = [[0, 0.33], [0.9, 0.36], [1.2, 0.4], [2, 0.43], [5, 0.46]];
const AERO_SOURCE = 'Generic power-on launch-vehicle coefficients (estimates shaped on published Saturn/Shuttle data)';

const core = (over: Partial<StageDef> & Pick<StageDef, 'id' | 'name'>): StageDef => ({
  role: 'core', kind: 'liquid', units: [[0, 0]], x0: 0, x1: 0, radius: 1, dryKg: 0, propKg: 0, tanks: [],
  engine: RS25, engineAt: [], separationDelay: 3, look: 'sls-core', source: '', estimate: false, ...over,
});

const SLS_SRB: StageDef = {
  id: 'srb', name: 'Solid rocket boosters', role: 'booster', kind: 'solid',
  units: [[6.45, 0], [-6.45, 0]], x0: -2, x1: 52, radius: 1.855,
  dryKg: 97_500, propKg: 628_200,
  tanks: [{ x0: 2, x1: 46, share: 1, fluid: 'solid' }],
  engine: RSRMV, engineAt: [[-0.6, 0, 0]], thrustCurve: RSRMV_CURVE, separationDelay: 5.5, look: 'srb',
  source: 'NASA: 1.6 M lb loaded; Northrop Grumman: 1,385,000 lb propellant; 54 m × 3.7 m',
  estimate: false,
};

const SLS_CORE = core({
  id: 'core', name: 'Core stage', x0: 0, x1: 64.6, radius: 4.2, dryKg: 97_940, propKg: 984_000,
  tanks: [
    { x0: 6.5, x1: 43, share: 144 / 984, fluid: 'LH2' },
    { x0: 47.5, x1: 61.5, share: 840 / 984, fluid: 'LOX' },
  ],
  engine: RS25, engineAt: [[0.4, 1.6, 1.6], [0.4, -1.6, 1.6], [0.4, -1.6, -1.6], [0.4, 1.6, -1.6]],
  separationDelay: 12, look: 'sls-core',
  source: 'NASA/Wikipedia: 64.6 m × 8.4 m, 97,940 kg empty, 144 t LH2 + 840 t LOX, 4 × RS-25',
});

const ICPS: StageDef = {
  id: 'icps', name: 'Interim Cryogenic Propulsion Stage', role: 'upper', kind: 'liquid', units: [[0, 0]],
  x0: 66, x1: 79.7, radius: 2.55, dryKg: 3_490, propKg: 28_576,
  tanks: [
    { x0: 66.8, x1: 70, share: 0.855, fluid: 'LOX' },
    { x0: 70.5, x1: 78.6, share: 0.145, fluid: 'LH2' },
  ],
  engine: RL10B2, engineAt: [[66.4, 0, 0]], rcsTorqueNm: 1_500, ignitionDelay: 0, separationDelay: 0, look: 'icps',
  source: 'Wikipedia (ICPS): 3,490 kg empty, 32,066 kg gross, 13.7 m, 5.1 m; RCS torque is an estimate',
  estimate: false,
};

const EUS: StageDef = {
  ...ICPS, id: 'eus', name: 'Exploration Upper Stage', x0: 66, x1: 84, radius: 4.2, dryKg: 15_000, propKg: 129_000,
  tanks: [
    { x0: 67, x1: 72, share: 0.85, fluid: 'LOX' },
    { x0: 72.5, x1: 83, share: 0.15, fluid: 'LH2' },
  ],
  engine: RL10C3, engineAt: [[66.4, 1.2, 1.2], [66.4, -1.2, 1.2], [66.4, -1.2, -1.2], [66.4, 1.2, -1.2]], rcsTorqueNm: 0, look: 'eus',
  source: 'NASA: 4 × RL10C-3; propellant and dry mass are estimates (cancelled stage)', estimate: true,
};

const FH_SIDE: StageDef = {
  id: 'side', name: 'Side boosters', role: 'booster', kind: 'liquid', units: [[3.86, 0], [-3.86, 0]],
  x0: 0, x1: 42.6, radius: 1.83, dryKg: 23_200, propKg: 410_900,
  tanks: [
    { x0: 2, x1: 12.5, share: 123.5 / 410.9, fluid: 'RP-1' },
    { x0: 13.5, x1: 37.5, share: 287.4 / 410.9, fluid: 'LOX' },
  ],
  engine: MERLIN,
  engineAt: [[0.5, 0, 0], ...Array.from({ length: 8 }, (_, i) => [0.5, 1.15 * Math.cos((i * Math.PI) / 4), 1.15 * Math.sin((i * Math.PI) / 4)] as [number, number, number])],
  separationDelay: 3, look: 'falcon',
  source: 'SpaceX/Wikipedia: 42.6 m × 3.7 m, 22.2 t dry, 433.1 t fueled (nose cone mass is an estimate)', estimate: false,
};
const FH_CENTER: StageDef = {
  ...FH_SIDE, id: 'center', name: 'Centre core', role: 'core', units: [[0, 0]], x1: 41, dryKg: 25_000,
  boostPhaseThrottle: { after: 45, level: 0.55 }, separationDelay: 3,
  source: 'SpaceX/Wikipedia: Falcon Heavy core (reinforced core dry mass is an estimate)', estimate: true,
};
const FH_S2: StageDef = {
  id: 's2', name: 'Falcon second stage', role: 'upper', kind: 'liquid', units: [[0, 0]],
  x0: 43, x1: 55.6, radius: 1.83, dryKg: 4_000, propKg: 107_500,
  tanks: [
    { x0: 43.6, x1: 47, share: 32.3 / 107.5, fluid: 'RP-1' },
    { x0: 47.5, x1: 54.8, share: 75.2 / 107.5, fluid: 'LOX' },
  ],
  engine: MVAC, engineAt: [[43.4, 0, 0]], rcsTorqueNm: 4_000, ignitionDelay: 7, separationDelay: 0, look: 'falcon-s2',
  source: 'SpaceX/Wikipedia: 12.6 m, 4 t dry, 111.5 t fueled, MVac 934 kN', estimate: false,
};

const GEM_UNITS: [number, number][] = Array.from({ length: 6 }, (_, i) => {
  const a = ((i + 0.5) * Math.PI) / 3;
  return [3.62 * Math.cos(a), 3.62 * Math.sin(a)];
});
const VULCAN_GEM: StageDef = {
  id: 'gem', name: 'GEM 63XL boosters', role: 'booster', kind: 'solid', units: GEM_UNITS,
  x0: -1, x1: 21, radius: 0.81, dryKg: 4_521, propKg: 47_853,
  tanks: [{ x0: 0, x1: 19, share: 1, fluid: 'solid' }],
  engine: GEM63XL, engineAt: [[-0.4, 0, 0]], thrustCurve: GEM_CURVE, separationDelay: 2, look: 'gem',
  source: 'Northrop Grumman: 21.98 m × 1.62 m, 4,521 kg empty, 47,853 kg propellant', estimate: false,
};
const VULCAN_CORE = core({
  id: 'core', name: 'Vulcan booster', x0: 0, x1: 33.3, radius: 2.7, dryKg: 28_600, propKg: 353_400,
  tanks: [
    { x0: 3, x1: 12.5, share: 0.22, fluid: 'LNG' },
    { x0: 13.5, x1: 31.5, share: 0.78, fluid: 'LOX' },
  ],
  engine: BE4, engineAt: [[0.5, 1.15, 0], [0.5, -1.15, 0]], separationDelay: 4, look: 'vulcan',
  source: 'ULA/Wikipedia: 33.3 m × 5.4 m, 28.6 t empty, 382 t gross; tank split is an estimate', estimate: true,
});
const CENTAUR_V: StageDef = {
  id: 'centaur', name: 'Centaur V', role: 'upper', kind: 'liquid', units: [[0, 0]],
  x0: 35.5, x1: 48.1, radius: 2.7, dryKg: 5_500, propKg: 54_000,
  tanks: [
    { x0: 36, x1: 40.5, share: 0.83, fluid: 'LOX' },
    { x0: 41, x1: 47.5, share: 0.17, fluid: 'LH2' },
  ],
  engine: RL10CX, engineAt: [[35.6, 0.8, 0], [35.6, -0.8, 0]], rcsTorqueNm: 3_000, ignitionDelay: 10, separationDelay: 0, look: 'centaur',
  source: 'ULA/Wikipedia: Centaur V HE 12.6 m × 5.4 m, 54 t propellant; dry mass is an estimate', estimate: true,
};

export const VEHICLES: Record<LaunchVehicleId, LaunchVehicleDef> = {
  sls_b1: {
    id: 'sls_b1', name: 'SLS Block 1', pad: 'lc39b', stages: [SLS_SRB, SLS_CORE, ICPS],
    adapters: [
      { name: 'Launch vehicle stage adapter', withStage: 'core', x0: 64.6, x1: 73.5, r0: 4.2, r1: 2.6, kg: 4_100, look: 'lvsa', source: 'Teledyne Brown LVSA; mass is an estimate' },
      { name: 'Orion stage adapter + spacecraft adapter', withStage: 'icps', x0: 79.7, x1: 81.2, r0: 2.6, r1: 2.55, kg: 1_770, look: 'osa', source: 'NASA Orion by the numbers: spacecraft adapter 2,800 lb; OSA ~500 kg (estimate)' },
    ],
    payloadBaseX: 81.2, payloadRadius: 2.55,
    aero: { sRef: Math.PI * 4.2 ** 2 + 2 * Math.PI * 1.855 ** 2, ca: CA_TABLE, cnAlpha: CNA_TABLE, xcp: XCP_TABLE, source: AERO_SOURCE },
    upperInAscent: false,
    insertion: { cutoffKm: 158, perigeeKm: 30, apogeeKm: 1_806 },
    qAlphaLimit: 2_700,
    lasJettisonAfterSep: 64,
    source: 'NASA Artemis I: SRB sep T+2:12, LAS jettison T+3:16, MECO T+8:04 at ~157 km into 30 × 1,806 km',
  },
  sls_b1b: {
    id: 'sls_b1b', name: 'SLS Block 1B (crew)', pad: 'lc39b', stages: [SLS_SRB, SLS_CORE, EUS],
    adapters: [
      { name: 'Core-to-EUS interstage', withStage: 'core', x0: 64.6, x1: 67.6, r0: 4.2, r1: 4.2, kg: 3_000, look: 'interstage', source: 'estimate' },
      { name: 'Orion adapter', withStage: 'eus', x0: 84, x1: 86.5, r0: 4.2, r1: 2.6, kg: 2_500, look: 'lvsa', source: 'estimate' },
    ],
    payloadBaseX: 86.5, payloadRadius: 2.55,
    aero: { sRef: Math.PI * 4.2 ** 2 + 2 * Math.PI * 1.855 ** 2, ca: CA_TABLE, cnAlpha: CNA_TABLE, xcp: XCP_TABLE, source: AERO_SOURCE },
    upperInAscent: false,
    insertion: { cutoffKm: 158, perigeeKm: 30, apogeeKm: 1_806 },
    qAlphaLimit: 2_700,
    lasJettisonAfterSep: 64,
    source: 'NASA SLS Block 1B (crew) configuration; flight events follow Block 1',
  },
  falcon_heavy: {
    id: 'falcon_heavy', name: 'Falcon Heavy (expendable)', pad: 'lc39a', stages: [FH_SIDE, FH_CENTER, FH_S2],
    adapters: [
      { name: 'Interstage', withStage: 'center', x0: 41, x1: 47, r0: 1.83, r1: 1.83, kg: 2_000, look: 'interstage', source: 'estimate' },
      { name: 'Payload adapter', withStage: 's2', x0: 55.6, x1: 56.6, r0: 1.83, r1: 2.55, kg: 1_000, look: 'adapter', source: 'estimate' },
    ],
    payloadBaseX: 56.6, payloadRadius: 2.55,
    aero: { sRef: 3 * Math.PI * 1.83 ** 2, ca: CA_TABLE, cnAlpha: CNA_TABLE, xcp: XCP_TABLE, source: AERO_SOURCE },
    upperInAscent: true,
    insertion: { cutoffKm: 185, perigeeKm: 185, apogeeKm: 185 },
    qAlphaLimit: 2_300,
    lasJettisonAfterSep: 60,
    source: 'SpaceX Falcon Heavy (expendable); a crewed configuration is hypothetical',
  },
  vulcan_vc6: {
    id: 'vulcan_vc6', name: 'Vulcan Centaur VC6', pad: 'slc41', stages: [VULCAN_GEM, VULCAN_CORE, CENTAUR_V],
    adapters: [
      { name: 'Interstage', withStage: 'core', x0: 33.3, x1: 37, r0: 2.7, r1: 2.7, kg: 1_500, look: 'interstage', source: 'estimate' },
      { name: 'Payload adapter', withStage: 'centaur', x0: 48.1, x1: 49.1, r0: 2.7, r1: 2.55, kg: 1_000, look: 'adapter', source: 'estimate' },
    ],
    payloadBaseX: 49.1, payloadRadius: 2.55,
    aero: { sRef: Math.PI * 2.7 ** 2 + 6 * Math.PI * 0.81 ** 2, ca: CA_TABLE, cnAlpha: CNA_TABLE, xcp: XCP_TABLE, source: AERO_SOURCE },
    upperInAscent: true,
    insertion: { cutoffKm: 185, perigeeKm: 185, apogeeKm: 185 },
    qAlphaLimit: 2_300,
    lasJettisonAfterSep: 70,
    source: 'ULA Vulcan Centaur VC6; a crewed configuration is hypothetical',
  },
};

/** Nozzle exit area from the sea-level thrust deficit: F_sl = F_vac − p₀·A_e. */
export const exitArea = (e: EngineType): number => (e.thrustSlN > 0 ? (e.thrustVacN - e.thrustSlN) / 101_325 : 0);

export const massFlow = (e: EngineType, throttle = 1): number => (e.thrustVacN * throttle) / (e.ispVac * G0);

/** Piecewise-linear table lookup. */
export function lookup(table: [number, number][], x: number): number {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (x <= table[i][0]) {
      const [x0, y0] = table[i - 1];
      const [x1, y1] = table[i];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return table[table.length - 1][1];
}

/** Integral of a thrust curve (fraction × s). */
export function curveIntegral(curve: [number, number][]): number {
  let s = 0;
  for (let i = 1; i < curve.length; i++) s += 0.5 * (curve[i][1] + curve[i - 1][1]) * (curve[i][0] - curve[i - 1][0]);
  return s;
}

/**
 * A solid motor's vacuum thrust at burn time t. The curve's shape is published; its scale is set so the
 * total impulse equals propellant × Isp × g₀ (the peak then lands within a few percent of the quoted peak).
 */
export function solidThrustVac(stage: StageDef, t: number): number {
  const curve = stage.thrustCurve!;
  const impulse = stage.propKg * stage.engine.ispVac * G0;
  return (impulse / curveIntegral(curve)) * lookup(curve, t);
}

export const burnTime = (stage: StageDef): number => (stage.thrustCurve ? stage.thrustCurve[stage.thrustCurve.length - 1][0] : stage.propKg / (massFlow(stage.engine) * stage.engineAt.length));
