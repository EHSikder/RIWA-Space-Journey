/**
 * The default scenario ("Far-Side Relay") and the mission-design tables the design bay uses. Where the
 * flight solvers (src/sim/fdo) now fly a leg in the full Earth–Moon–Sun ephemeris, the table carries
 * their result over several May 2027 geometries, rounded up, so what the player budgets is what flight
 * needs. Values marked estimate: true carry ⚠ in the UI. See docs/01 sections 2.3–2.5 and docs/02 section 3.
 */

export type LunarOrbitId = 'llo' | 'elfo' | 'nrho';
export type RelayOrbitId = 'l2halo' | 'elfo';
export type TrajectoryId = 'fast' | 'freeReturn';

export interface LunarOrbit {
  name: string;
  short: string;
  /** ΔV from the translunar coast into this orbit (m/s), including typical plane/finite-burn costs. */
  insertionDv: number;
  /** ΔV to leave for Earth (m/s). */
  departureDv: number;
  stationKeepingPerDay: number;
  /** Earth→orbit transfer time (days). */
  transferDays: number;
  /** Longest eclipse the crew ship must ride through (minutes). */
  eclipseMin: number;
  /** Orbital period (minutes), for the sunlit/eclipse duty cycle. */
  periodMin: number;
  /** Eclipses per day (battery cycling). */
  eclipsesPerDay: number;
  /** Fraction of time the crew ship has a direct line of sight to Earth. */
  earthVisibility: number;
  /** Orbit-average environmental heat absorbed by a radiator (W/m² per unit emissivity) in the hot case. */
  radiatorSinkWm2: number;
  /** Worst-case distance from Earth (m) for the link budget. */
  earthDistanceM: number;
  note: string;
  source: string;
  estimate: boolean;
}

export const LUNAR_ORBITS: Record<LunarOrbitId, LunarOrbit> = {
  llo: {
    name: 'Low lunar orbit (100 km)',
    short: 'LLO',
    insertionDv: 900,
    departureDv: 1_000,
    stationKeepingPerDay: 0.5,
    transferDays: 3.5,
    eclipseMin: 47,
    periodMin: 118,
    eclipsesPerDay: 12.2,
    earthVisibility: 0.6,
    radiatorSinkWm2: 160,
    earthDistanceM: 4.06e8,
    note: 'Closest to the surface, but expensive to enter and leave, hot, and behind the Moon 40% of every 2-hour orbit.',
    source: 'Apollo 11 LOI ≈ 889 m/s, TEI ≈ 1,000 m/s; 118 min period; mascon station-keeping is an estimate',
    estimate: true,
  },
  elfo: {
    name: 'Elliptical frozen orbit (12 h)',
    short: 'ELFO',
    insertionDv: 450,
    departureDv: 450,
    stationKeepingPerDay: 0.02,
    transferDays: 3.5,
    eclipseMin: 90,
    periodMin: 720,
    eclipsesPerDay: 0.6,
    earthVisibility: 0.9,
    radiatorSinkWm2: 40,
    earthDistanceM: 4.1e8,
    note: 'Cheap and stable (Queqiao-2 uses one), with long dwell over one hemisphere.',
    source: 'Computed: v∞ 0.9 km/s → 300 × 8,500 km, 12 h orbit ≈ 0.37 km/s + plane/finite-burn allowance',
    estimate: true,
  },
  nrho: {
    name: 'NRHO 9:2 (Artemis / Gateway)',
    short: 'NRHO',
    insertionDv: 560,
    departureDv: 420,
    stationKeepingPerDay: 0.01,
    transferDays: 5.5,
    eclipseMin: 0,
    periodMin: 9_400,
    eclipsesPerDay: 0,
    earthVisibility: 0.98,
    radiatorSinkWm2: 5,
    earthDistanceM: 4.5e8,
    note: 'The Artemis orbit: cheap to reach and leave, no eclipses, almost always in view of Earth. Far from the surface.',
    source: 'Flown by the FDO solver: powered lunar flyby ≈ 290 m/s + NRHO insertion ≈ 265 m/s (Artemis analyses with longer optimisation quote ≈ 430); 6.5 d period, eclipse-avoiding (NASA nrho-artemis-orbit.pdf)',
    estimate: true,
  },
};

export const TRAJECTORIES: Record<TrajectoryId, {
  name: string;
  extraInsertionDv: number;
  extraDays: number;
  abortSafe: boolean;
  note: string;
}> = {
  fast: {
    name: 'Direct transfer',
    extraInsertionDv: 0,
    extraDays: 0,
    abortSafe: false,
    note: 'Cheapest, but if the main engine fails before lunar insertion the crew is not on a path home.',
  },
  freeReturn: {
    name: 'Free-return',
    extraInsertionDv: 80,
    extraDays: 0.5,
    abortSafe: true,
    note: 'Figure-8 path that swings around the Moon and returns to Earth with no burns, like Apollo 13. Costs extra ΔV at insertion.',
  },
};

export interface RelayOrbit {
  name: string;
  /** ΔV for RELAY-1 to reach this orbit from each crew-ship orbit (m/s). */
  transferDv: Record<LunarOrbitId, number>;
  transferDays: Record<LunarOrbitId, number>;
  stationKeepingPerYear: number;
  /** Fraction of time the far-side site can see the relay. */
  siteCoverage: number;
  /** Worst-case relay ↔ site distance (m). */
  siteDistanceM: number;
  earthDistanceM: number;
  eclipseMin: number;
  note: string;
  estimate: boolean;
}

/**
 * Relay transfer ΔV and time from each crew orbit, flown by the FDO solver (src/sim/fdo/relay.ts) in the
 * full ephemeris on four May 2027 dates, worst case rounded up. To the halo: direct from the NRHO (≈ 620–660
 * m/s, 4 d); from the ELFO and LLO a tangential kick to a 40 000 km staging orbit, then the plane change
 * and transfer near its apolune (ELFO ≈ 360–620, LLO ≈ 850–1 010 m/s, 4–9.5 d). To the relay ELFO: two
 * apse burns (LLO ≈ 570, crew ELFO ≈ 80, NRHO ≈ 160 m/s), up to one release-orbit revolution of waiting.
 */
export const RELAY_ORBITS: Record<RelayOrbitId, RelayOrbit> = {
  l2halo: {
    name: 'Earth–Moon L2 halo (Queqiao-1 style)',
    transferDv: { nrho: 660, elfo: 630, llo: 1_010 },
    transferDays: { nrho: 4.5, elfo: 9.5, llo: 9.5 },
    stationKeepingPerYear: 15,
    siteCoverage: 0.97,
    siteDistanceM: 8.5e7,
    earthDistanceM: 4.5e8,
    eclipseMin: 60,
    note: 'Sees the whole far side and Earth at the same time, but is ~85,000 km from the site: needs a big dish.',
    estimate: false,
  },
  elfo: {
    name: 'Elliptical frozen orbit (Queqiao-2 style)',
    transferDv: { nrho: 170, elfo: 85, llo: 600 },
    transferDays: { nrho: 3.5, elfo: 1, llo: 1 },
    stationKeepingPerYear: 5,
    siteCoverage: 0.67,
    siteDistanceM: 1.05e7,
    earthDistanceM: 4.1e8,
    eclipseMin: 90,
    note: 'Close to the surface (small dish is enough), but a single satellite sees the site only ~8 of every 12 hours.',
    estimate: false,
  },
};

/** Outbound and return trajectory-correction allowances (m/s), before the optical-navigation factor. */
export const TCM_DV = { outbound: 20, return: 20 };
/** ΔV for the crew ship to separate from RELAY-1 and back away. */
export const RELAY_SEPARATION_DV = 5;

/** Radiation environment (see docs/01 section 5.8). */
export const RADIATION = {
  /** Effective dose per Van Allen belt crossing on a fast trajectory (mSv). */
  beltTransitMSv: 2,
  /** Galactic cosmic rays inside the crew module, post-solar-max 2026 (mSv/day). */
  gcrMSvPerDay: 1.0,
  /** Significant solar particle events per year in the declining phase of solar cycle 25. */
  speRatePerYear: 3,
  /** Effective dose from a large SPE behind crew-module walls alone (mSv). */
  speDoseMSv: 250,
  estimate: true,
};

export interface Requirement {
  id: string;
  title: string;
  text: string;
}

export const MISSION = {
  name: 'Far-Side Relay',
  site: { name: 'Schrödinger basin', latDeg: -75, lonDeg: 132 },
  /** NASA OIG: ~$4.1B per SLS/Orion launch; plus relay, operations and reserve. */
  budgetCapM: 5_500,
  doseLimitMSv: 150,
  relayLifeYears: 2,
  /** Rover teleoperation needs live compressed video back through the relay. */
  relayReturnMbps: 2,
  relayForwardKbps: 64,
  relayCoverage: 0.8,
  earthDownlinkMbps: 6,
  contingencyDays: 2,
  returnDvMargin: 0.1,
  heatShieldMargin: 1.2,
  powerMargin: 0.2,
  requirements: [
    { id: 'R1', title: 'Crew safety', text: 'No loss of crew. Ascent ≤ 4 g. Worst-case radiation dose ≤ 150 mSv. Cabin CO₂ and temperature within limits.' },
    { id: 'R2', title: 'Deliver RELAY-1', text: 'RELAY-1 reaches its operational orbit and lasts at least 2 years.' },
    { id: 'R3', title: 'Far-side link', text: '≥ 80% availability to the Schrödinger rover at ≥ 2 Mbps video (return) and ≥ 64 kbps commands (forward).' },
    { id: 'R4', title: 'Return readiness', text: 'After operations: ΔV for the trip home + 10%, consumables for the return + 2 days, heat shield rated for ~11 km/s entry.' },
    { id: 'R5', title: 'Budget', text: 'Total program cost ≤ $5.5B including reserve.' },
    { id: 'R6', title: 'Schedule', text: 'Launch inside the assigned launch window.' },
  ] satisfies Requirement[],
};
