import { C_LIGHT, G0, SOLAR_FLUX_1AU, STEFAN_BOLTZMANN } from '../core/constants';
import {
  ARRAY_INHERENT_FACTOR,
  ARRAY_PACKING,
  AUX_THRUSTERS,
  AVIONICS,
  BANDS,
  BATTERY,
  CAPSULES,
  CO2_REMOVAL,
  COATINGS,
  CONSUMABLES,
  CREW_MEMBER_KG,
  CREW_SYSTEMS_W_PER_CREW,
  ECLSS_BASE,
  ENGINES,
  GIMBALS,
  GNC_SENSORS_W,
  GROUND_NETWORKS,
  HEAT_SHIELD_AREA_FACTOR,
  HEAT_SHIELD_CARRIER_KG_M2,
  HEAT_SHIELDS,
  HGA,
  HUMAN_RATING_COST_M,
  LAUNCH_VEHICLES,
  OPS_COST_PER_DAY_M,
  OPTICAL_NAV,
  PROPELLANTS,
  RADIATOR_KG_PER_M2,
  RADIATOR_TEMP_K,
  RELAY,
  SERVICE_MODULE_BASE_COST_M,
  SERVICE_MODULE_BASE_KG,
  SHELTERS,
  SITE_TERMINAL,
  SOLAR_CELLS,
  TEST_CAMPAIGNS,
  THERMAL_PUMPS_W,
  type BandId,
} from './catalog';
import type { Design } from './design';
import {
  LUNAR_ORBITS,
  MISSION,
  RADIATION,
  RELAY_ORBITS,
  RELAY_SEPARATION_DV,
  TCM_DV,
  TRAJECTORIES,
} from './mission';

/**
 * Engineering budgets for a design: the systems-engineering "closure" a real mission team runs before
 * every design review. Pure function of the design; see docs/02-game-design.md sections 5–7.
 */

export type MassGroup = 'Crew module' | 'Service module' | 'RELAY-1';

export interface MassItem {
  group: MassGroup;
  name: string;
  kg: number;
  /** Decision ID that drives this line (docs/02 section 5). */
  decision?: string;
}

export interface BurnLine {
  name: string;
  /** Planned ΔV including finite-burn losses (m/s). */
  dv: number;
  /** ΔV actually achievable with the propellant left (m/s). */
  achievedDv: number;
  propellantKg: number;
  massAfterKg: number;
  /** Mission day of the burn. */
  day: number;
  ok: boolean;
}

export interface LoadLine {
  name: string;
  watts: number;
  decision?: string;
}

export interface BudgetReport {
  timeline: { outboundDays: number; opsDays: number; returnDays: number; totalDays: number; suppliedDays: number };
  mass: {
    items: MassItem[];
    crewModuleKg: number;
    serviceModuleDryKg: number;
    propellantKg: number;
    relayKg: number;
    deployerKg: number;
    stackAtTliKg: number;
    lasPenaltyKg: number;
    lvCapacityKg: number;
    marginKg: number;
  };
  dv: {
    isp: number;
    burns: BurnLine[];
    requiredTotal: number;
    availableAtTli: number;
    availableBeforeDeparture: number;
    requiredForReturn: number;
    remainingAfterReturn: number;
    remainingPropellantKg: number;
    boilOffKg: number;
    strandedAt: string | null;
  };
  power: {
    generationW: number;
    loadW: number;
    loads: LoadLine[];
    requiredGenerationW: number;
    eclipseMin: number;
    batteryNeedKwh: number;
    batteryKwh: number;
    depthOfDischargeLimit: number;
    eclipseCycles: number;
  };
  thermal: { heatLoadW: number; capacityW: number; netWm2: number; heaterNeedW: number; heaterW: number };
  comms: {
    earthRateMbps: number;
    earthLimitedBy: 'power' | 'bandwidth';
    earthMarginDb: number;
    earthVisibility: number;
    relayReturnMbps: number;
    relayForwardKbps: number;
    relayTrunkMbps: number;
    coverage: number;
  };
  life: {
    consumablesKg: number;
    perDayKg: number;
    daysSupported: number;
    daysRequired: number;
    volumePerCrewM3: number;
    metabolicW: number;
  };
  radiation: { expectedMSv: number; worstMSv: number; speProbability: number };
  heatShield: { thicknessCm: number; requiredCm: number; margin: number; massKg: number };
  relay: {
    dryKg: number;
    wetKg: number;
    dvRequired: number;
    dvAvailable: number;
    powerGenW: number;
    powerLoadW: number;
    batteryNeedWh: number;
    onStationDay: number;
  };
  cost: { lines: { name: string; costM: number }[]; subtotalM: number; reserveM: number; totalM: number; capM: number };
  risk: {
    lossOfCrew: number;
    lossOfMission: number;
    contributors: { name: string; loc: number; lom: number }[];
  };
}

export const dB = (x: number) => 10 * Math.log10(x);
export const BOLTZMANN_DB = 228.6;
/** Eb/N0 for a turbo/LDPC code at BER 1e-6 (2.5 dB) plus 3 dB link margin. */
export const REQUIRED_EBN0_DB = 5.5;
export const dishGainDbi = (diameterM: number, freqHz: number, efficiency = HGA.efficiency) => {
  const lambda = C_LIGHT / freqHz;
  return dB(efficiency * (Math.PI * diameterM / lambda) ** 2);
};
export const pathLossDb = (distanceM: number, freqHz: number) => 20 * Math.log10((4 * Math.PI * distanceM * freqHz) / C_LIGHT);
export const rateFromCn0 = (cn0: number) => 10 ** ((cn0 - REQUIRED_EBN0_DB) / 10);

export function computeBudgets(d: Design): BudgetReport {
  const orbit = LUNAR_ORBITS[d.lunarOrbit];
  const traj = TRAJECTORIES[d.trajectory];
  const relayOrbit = RELAY_ORBITS[d.relayOrbit];
  const capsule = CAPSULES[d.capsule];
  const engine = ENGINES[d.mainEngine];
  const prop = PROPELLANTS[engine.propellant];
  const lv = LAUNCH_VEHICLES[d.launchVehicle];
  const co2 = CO2_REMOVAL[d.co2Removal];
  const avionics = AVIONICS[d.avionics];
  const cell = SOLAR_CELLS[d.cells];
  const gimbal = GIMBALS[d.gimbal];
  const coating = COATINGS[d.coating];
  const band = BANDS[d.band];
  const network = GROUND_NETWORKS[d.groundNetwork];
  const shelter = SHELTERS[d.shelter];
  const hs = HEAT_SHIELDS[d.heatShield];
  const crew = d.crewSize;

  // ---------------------------------------------------------------- timeline
  const outboundDays = orbit.transferDays + traj.extraDays;
  const returnDays = outboundDays;
  const totalDays = outboundDays + d.opsDays + returnDays;
  const suppliedDays = (totalDays + MISSION.contingencyDays) * (1 + d.consumableMarginPct / 100);

  // ---------------------------------------------------------------- life support
  const perCrewDayKg =
    CONSUMABLES.oxygenKg * CONSUMABLES.oxygenTankFactor +
    (CONSUMABLES.waterKg + co2.waterLossKgPerCrewDay) * CONSUMABLES.waterTankFactor +
    CONSUMABLES.foodKg +
    co2.consumableKgPerCrewDay;
  const perDayKg = perCrewDayKg * crew + CONSUMABLES.cabinLeakKgPerDay * CONSUMABLES.oxygenTankFactor;
  const consumablesKg = perDayKg * suppliedDays;

  // ---------------------------------------------------------------- crew module
  const shieldArea = Math.PI * (capsule.diameter / 2) ** 2 * HEAT_SHIELD_AREA_FACTOR;
  const heatShieldKg = shieldArea * ((d.heatShieldCm / 100) * hs.densityKgM3 + HEAT_SHIELD_CARRIER_KG_M2);
  const avionicsKg = avionics.massPerStringKg * d.redundancy;
  const eclssKg = ECLSS_BASE.hardwareKg + ECLSS_BASE.hardwarePerCrewKg * crew + co2.hardwareKg;
  const cmDry = capsule.baseMassKg + heatShieldKg + avionicsKg + eclssKg + shelter.massKg;
  const cmMga = cmDry * capsule.mga;
  const crewKg = CREW_MEMBER_KG * crew;
  const crewModuleKg = cmDry + cmMga + crewKg + consumablesKg;

  // ---------------------------------------------------------------- service module
  const tanksKg = prop.tankMassFraction * d.propellantKg + prop.pressurizationKg;
  const auxKg = d.auxThrusters ? AUX_THRUSTERS.massKg : 0;
  const arraysKg = d.arrayAreaM2 * cell.kgPerM2 + gimbal.massKg;
  const batteryKg = (d.batteryKwh * 1000) / BATTERY.whPerKg;
  const radiatorsKg = d.radiatorAreaM2 * RADIATOR_KG_PER_M2;
  const commsKg = HGA.baseKg + HGA.kgPerM2 * d.hgaDiameterM ** 2 + HGA.txBaseKg + HGA.txKgPerW * d.txPowerW;
  const optNavKg = d.opticalNav ? OPTICAL_NAV.massKg : 0;
  const smDry =
    SERVICE_MODULE_BASE_KG + engine.massKg + tanksKg + prop.separateRcsKg + auxKg + arraysKg + batteryKg +
    radiatorsKg + commsKg + optNavKg;
  const smMgaFraction = 0.05 + (engine.propellant === 'cryogenic' ? 0.05 : 0) + (d.mainEngine === 'aj10_137' ? 0.03 : 0);
  const smMga = smDry * smMgaFraction;
  const serviceModuleDryKg = smDry + smMga;

  // ---------------------------------------------------------------- RELAY-1
  const relayDishKg = RELAY.dishBaseKg + RELAY.dishKgPerM2 * Math.PI * (d.relayDishM / 2) ** 2;
  const relayTxKg = RELAY.txBaseKg + RELAY.txKgPerW * d.relayTxW;
  const relayArrayKg = d.relayArrayM2 * RELAY.arrayKgPerM2;
  const relayBatteryKg = d.relayBatteryWh / RELAY.batteryWhPerKg;
  const relayPropSysKg = RELAY.propSystemBaseKg + RELAY.propTankFraction * d.relayPropellantKg;
  const relayDryRaw = RELAY.busBaseKg + relayDishKg + relayTxKg + relayArrayKg + relayBatteryKg + relayPropSysKg;
  const relayMga = relayDryRaw * 0.15;
  const relayDry = relayDryRaw + relayMga;
  const relayWet = relayDry + d.relayPropellantKg;
  const deployerKg = RELAY.deployerBaseKg + RELAY.deployerFraction * relayWet;

  // ---------------------------------------------------------------- launch capacity
  const lasPenaltyKg = d.las ? 0.15 * capsule.lasMassKg : 0;
  const stackAtTliKg = crewModuleKg + serviceModuleDryKg + d.propellantKg + relayWet + deployerKg;
  const marginKg = lv.tliKg - (stackAtTliKg + lasPenaltyKg);

  const items: MassItem[] = [
    { group: 'Crew module', name: 'Structure, cabin, seats, parachutes', kg: capsule.baseMassKg, decision: 'C1' },
    { group: 'Crew module', name: `Heat shield (${hs.name.split(' ')[0]}, ${d.heatShieldCm.toFixed(1)} cm)`, kg: heatShieldKg, decision: 'C2' },
    { group: 'Crew module', name: `Avionics (${d.redundancy}× ${avionics.name.toLowerCase()})`, kg: avionicsKg, decision: 'H2' },
    { group: 'Crew module', name: `Life support (${co2.name.split(' (')[0]})`, kg: eclssKg, decision: 'C3' },
    { group: 'Crew module', name: shelter.name, kg: shelter.massKg, decision: 'C4' },
    { group: 'Crew module', name: `Mass growth allowance (${Math.round(capsule.mga * 100)}%)`, kg: cmMga },
    { group: 'Crew module', name: `Crew (${crew})`, kg: crewKg, decision: 'A1' },
    { group: 'Crew module', name: `Consumables (${suppliedDays.toFixed(1)} days)`, kg: consumablesKg, decision: 'C5' },
    { group: 'Service module', name: 'Structure, RCS, feed system', kg: SERVICE_MODULE_BASE_KG },
    { group: 'Service module', name: engine.name, kg: engine.massKg, decision: 'D1' },
    { group: 'Service module', name: 'Tanks and pressurization', kg: tanksKg + prop.separateRcsKg, decision: 'D2' },
    { group: 'Service module', name: 'Auxiliary thrusters', kg: auxKg, decision: 'D3' },
    { group: 'Service module', name: `Solar arrays (${d.arrayAreaM2} m²)`, kg: arraysKg, decision: 'E1' },
    { group: 'Service module', name: `Batteries (${d.batteryKwh} kWh)`, kg: batteryKg, decision: 'E2' },
    { group: 'Service module', name: `Radiators (${d.radiatorAreaM2} m²)`, kg: radiatorsKg, decision: 'F1' },
    { group: 'Service module', name: 'High-gain antenna + transmitter', kg: commsKg, decision: 'G2' },
    { group: 'Service module', name: 'Optical navigation camera', kg: optNavKg, decision: 'H1' },
    { group: 'Service module', name: `Mass growth allowance (${Math.round(smMgaFraction * 100)}%)`, kg: smMga },
    { group: 'Service module', name: 'Propellant', kg: d.propellantKg, decision: 'D2' },
    { group: 'RELAY-1', name: 'Bus (structure, avionics, ADCS, thermal)', kg: RELAY.busBaseKg },
    { group: 'RELAY-1', name: `Deployable dish (${d.relayDishM.toFixed(1)} m)`, kg: relayDishKg, decision: 'I1' },
    { group: 'RELAY-1', name: 'Transmitter, arrays, battery, propulsion', kg: relayTxKg + relayArrayKg + relayBatteryKg + relayPropSysKg, decision: 'I3' },
    { group: 'RELAY-1', name: 'Mass growth allowance (15%)', kg: relayMga },
    { group: 'RELAY-1', name: 'Hydrazine', kg: d.relayPropellantKg, decision: 'I2' },
    { group: 'RELAY-1', name: 'Deployer on the service module', kg: deployerKg },
  ];

  // ---------------------------------------------------------------- ΔV sequence (rocket equation)
  const c = engine.isp * G0;
  const tcm = d.opticalNav ? OPTICAL_NAV.tcmFactor : 1;
  const plan = [
    { name: 'Outbound trajectory corrections', dv: TCM_DV.outbound * tcm, day: 1, big: false, release: false },
    { name: `${orbit.short} insertion`, dv: orbit.insertionDv + traj.extraInsertionDv, day: outboundDays, big: true, release: false },
    { name: 'RELAY-1 release and separation', dv: RELAY_SEPARATION_DV, day: outboundDays + 0.5, big: false, release: true },
    { name: `Station-keeping (${d.opsDays} d)`, dv: orbit.stationKeepingPerDay * d.opsDays, day: outboundDays + d.opsDays, big: false, release: false },
    { name: 'Trans-Earth departure', dv: orbit.departureDv, day: outboundDays + d.opsDays, big: true, release: false },
    { name: 'Return trajectory corrections', dv: TCM_DV.return * tcm, day: totalDays - 1, big: false, release: false },
  ];
  let mass = stackAtTliKg;
  let propLeft = d.propellantKg;
  let lastDay = 0;
  let boilOffKg = 0;
  let strandedAt: string | null = null;
  let availableBeforeDeparture = 0;
  const burns: BurnLine[] = [];
  const dvAvailable = () => (propLeft > 0 ? c * Math.log(mass / (mass - propLeft)) : 0);
  const availableAtTli = dvAvailable();

  for (const step of plan) {
    const elapsed = step.day - lastDay;
    lastDay = step.day;
    const eaten = perDayKg * elapsed;
    mass -= eaten;
    if (prop.boilOffPerDay > 0) {
      const lost = propLeft * (1 - (1 - prop.boilOffPerDay) ** elapsed);
      boilOffKg += lost;
      propLeft -= lost;
      mass -= lost;
    }
    if (step.release) mass -= relayWet;
    if (step.name === 'Trans-Earth departure') availableBeforeDeparture = dvAvailable();

    // finite-burn (gravity) loss grows as thrust-to-mass falls; simulated properly in Step 4
    const accel = engine.thrustN / mass;
    const loss = step.big ? Math.min(0.08, 0.01 / Math.max(accel, 0.05)) : 0;
    const dvPlanned = step.dv * (1 + loss);
    const need = mass * (1 - Math.exp(-dvPlanned / c));
    const ok = strandedAt === null && need <= propLeft;
    const used = strandedAt !== null ? 0 : Math.min(need, propLeft);
    const achieved = used > 0 ? c * Math.log(mass / (mass - used)) : 0;
    propLeft -= used;
    mass -= used;
    if (!ok && strandedAt === null) strandedAt = step.name;
    burns.push({ name: step.name, dv: dvPlanned, achievedDv: achieved, propellantKg: used, massAfterKg: mass, day: step.day, ok });
  }
  const requiredTotal = burns.reduce((s, b) => s + b.dv, 0);
  const requiredForReturn = burns.slice(-2).reduce((s, b) => s + b.dv, 0);

  // ---------------------------------------------------------------- power
  const loads: LoadLine[] = [
    { name: 'Avionics', watts: avionics.powerPerStringW * d.redundancy, decision: 'H2' },
    { name: 'GNC sensors' + (d.opticalNav ? ' + optical nav' : ''), watts: GNC_SENSORS_W + (d.opticalNav ? OPTICAL_NAV.powerW : 0), decision: 'H1' },
    { name: 'Life support', watts: ECLSS_BASE.powerW + ECLSS_BASE.powerPerCrewW * crew + co2.powerW, decision: 'C3' },
    { name: 'Crew systems', watts: CREW_SYSTEMS_W_PER_CREW * crew, decision: 'A1' },
    { name: 'Thermal-control pumps', watts: THERMAL_PUMPS_W },
    { name: 'Heaters', watts: d.heaterW, decision: 'F2' },
    { name: 'Communications', watts: 60 + d.txPowerW / band.ampEfficiency, decision: 'G2' },
  ];
  const loadW = loads.reduce((s, l) => s + l.watts, 0);
  const generationW =
    SOLAR_FLUX_1AU * cell.efficiency * d.arrayAreaM2 * ARRAY_PACKING * ARRAY_INHERENT_FACTOR * gimbal.pointingFactor;
  const eclipseFraction = orbit.eclipseMin / orbit.periodMin;
  // While sunlit the arrays must carry the load AND recharge what the eclipse took (90% charge efficiency).
  const requiredGenerationW = loadW * (1 + eclipseFraction / (1 - eclipseFraction) / 0.9);
  const eclipseMin = Math.max(orbit.eclipseMin, 37); // 185 km parking-orbit eclipse
  const eclipseCycles = Math.round(orbit.eclipsesPerDay * d.opsDays + 2);
  const depthOfDischargeLimit = eclipseCycles > 100 ? 0.4 : eclipseCycles > 20 ? 0.6 : 0.7;
  const batteryNeedKwh = (loadW * (eclipseMin / 60)) / depthOfDischargeLimit / 0.95 / 1000;

  // ---------------------------------------------------------------- thermal
  const metabolicW = CONSUMABLES.metabolicW * crew;
  const emission = coating.emissivity * STEFAN_BOLTZMANN * RADIATOR_TEMP_K ** 4;
  const absorbed = coating.emissivity * orbit.radiatorSinkWm2 + coating.absorptivity * 30;
  const netWm2 = emission - absorbed;
  const heatLoadW = loadW - d.heaterW + metabolicW;
  const capacityW = netWm2 * d.radiatorAreaM2;
  const coldLeak = 0.2 * d.radiatorAreaM2 * coating.emissivity * STEFAN_BOLTZMANN * 263 ** 4;
  const heaterNeedW = Math.max(0, coldLeak - 0.5 * (loadW - d.heaterW) - metabolicW) + 250;

  // ---------------------------------------------------------------- communications
  const cn0Earth =
    dB(d.txPowerW) + dishGainDbi(d.hgaDiameterM, band.freqHz) - 2 - (d.band === 'Ka' ? 1 : 0) -
    pathLossDb(orbit.earthDistanceM, band.freqHz) - band.atmLossDb + network.gt[d.band as BandId] + BOLTZMANN_DB;
  const earthPowerMbps = rateFromCn0(cn0Earth) / 1e6;
  const earthRateMbps = Math.min(earthPowerMbps, band.capMbps);
  const earthMarginDb = cn0Earth - REQUIRED_EBN0_DB + 3 - dB(MISSION.earthDownlinkMbps * 1e6);

  const x = BANDS.X.freqHz;
  const relayGain = dishGainDbi(d.relayDishM, x);
  const siteLoss = pathLossDb(relayOrbit.siteDistanceM, x);
  const relayGT = relayGain - dB(300);
  const returnCn0 = dB(SITE_TERMINAL.txW) + SITE_TERMINAL.returnGainDbi - SITE_TERMINAL.lineLossDb - siteLoss + relayGT + BOLTZMANN_DB;
  const forwardCn0 =
    dB(d.relayTxW) + relayGain - 1 - siteLoss + (SITE_TERMINAL.forwardGainDbi - dB(SITE_TERMINAL.forwardTsysK)) + BOLTZMANN_DB;
  const trunkCn0 =
    dB(d.relayTxW) + dishGainDbi(RELAY.trunkDishM, x) - 1 - pathLossDb(relayOrbit.earthDistanceM, x) - BANDS.X.atmLossDb +
    network.gt.X + BOLTZMANN_DB;

  // ---------------------------------------------------------------- radiation
  const speProbability = 1 - Math.exp((-RADIATION.speRatePerYear * totalDays) / 365);
  const baseDose = 2 * RADIATION.beltTransitMSv + RADIATION.gcrMSvPerDay * totalDays;
  const speDose = RADIATION.speDoseMSv * shelter.speFactor;

  // ---------------------------------------------------------------- RELAY-1 performance
  const relayDvRequired =
    (relayOrbit.transferDv[d.lunarOrbit] + relayOrbit.stationKeepingPerYear * MISSION.relayLifeYears) * 1.1;
  const relayDvAvailable = RELAY.isp * G0 * Math.log(relayWet / relayDry);
  const relayLoadW = RELAY.busPowerW + d.relayTxW / BANDS.X.ampEfficiency;
  const relayGenW = SOLAR_FLUX_1AU * 0.3 * d.relayArrayM2 * ARRAY_PACKING * ARRAY_INHERENT_FACTOR * GIMBALS.oneAxis.pointingFactor;

  // ---------------------------------------------------------------- cost ($M)
  const hardwareCm =
    capsule.costM + avionics.costPerStringM * d.redundancy + co2.costM + shieldArea * hs.costPerM2M + shelter.costM;
  const hardwareSm =
    SERVICE_MODULE_BASE_COST_M + engine.costM + (engine.propellant === 'cryogenic' ? 40 : 0) +
    (d.auxThrusters ? AUX_THRUSTERS.costM : 0) + d.arrayAreaM2 * cell.costPerM2M + gimbal.costM +
    d.batteryKwh * BATTERY.costPerKwhM + d.radiatorAreaM2 * coating.costPerM2M + HGA.costM +
    (d.opticalNav ? OPTICAL_NAV.costM : 0);
  const hardwareRelay = 1.1 * relayDry ** 0.8;
  const testing = TEST_CAMPAIGNS[d.testCampaign].costFraction * (hardwareCm + hardwareSm + hardwareRelay);
  const ops = (OPS_COST_PER_DAY_M + network.costPerDayM) * totalDays;
  const costLines = [
    { name: `Launch: ${lv.name}`, costM: lv.costM },
    ...(lv.crewRated ? [] : [{ name: 'Human-rating the launch vehicle', costM: HUMAN_RATING_COST_M }]),
    { name: 'Crew module', costM: hardwareCm },
    { name: 'Service module', costM: hardwareSm },
    { name: 'RELAY-1 satellite', costM: hardwareRelay },
    { name: `Test campaign (${TEST_CAMPAIGNS[d.testCampaign].name.toLowerCase()})`, costM: testing },
    { name: `Operations + ${network.name.split(' (')[0]} (${totalDays.toFixed(0)} d)`, costM: ops },
  ];
  const subtotalM = costLines.reduce((s, l) => s + l.costM, 0);
  const reserveM = (subtotalM * d.costReservePct) / 100;

  // ---------------------------------------------------------------- risk (simplified probabilistic risk assessment)
  const mult = TEST_CAMPAIGNS[d.testCampaign].failureMultiplier;
  const lvFail = 1 - lv.reliability;
  const burnsCount = burns.length;
  const engineFail = (1 - engine.startReliability ** burnsCount) * mult;
  const hours = totalDays * 24;
  const stringFail = 1 - Math.exp(-avionics.failureRatePerHour * hours * mult);
  const avionicsFail = stringFail ** d.redundancy;
  const co2Fail = (1 - co2.reliability) * mult;
  const shieldMargin = d.heatShieldCm / hs.requiredCm;
  const contributors = [
    { name: 'Launch vehicle', loc: lvFail * (d.las ? 0.1 : 0.9) * (lv.crewRated ? 1 : 1.5), lom: lvFail },
    { name: 'Main engine', loc: engineFail * (d.auxThrusters ? 0.05 : traj.abortSafe ? 0.5 : 1), lom: engineFail },
    { name: 'Avionics', loc: avionicsFail * 0.5, lom: avionicsFail },
    { name: 'Life support', loc: co2Fail * 0.3, lom: co2Fail },
    { name: 'Heat shield', loc: shieldMargin < 1 ? 0.5 : shieldMargin < MISSION.heatShieldMargin ? 0.01 : 0.0005, lom: 0 },
    { name: 'Micrometeoroids and other', loc: 0.0005, lom: 0.002 },
    ...(strandedAt ? [{ name: `Propellant runs out (${strandedAt})`, loc: 1, lom: 1 }] : []),
  ];
  const combine = (ps: number[]) => 1 - ps.reduce((acc, p) => acc * (1 - Math.min(1, p)), 1);

  return {
    timeline: { outboundDays, opsDays: d.opsDays, returnDays, totalDays, suppliedDays },
    mass: {
      items,
      crewModuleKg,
      serviceModuleDryKg,
      propellantKg: d.propellantKg,
      relayKg: relayWet,
      deployerKg,
      stackAtTliKg,
      lasPenaltyKg,
      lvCapacityKg: lv.tliKg,
      marginKg,
    },
    dv: {
      isp: engine.isp,
      burns,
      requiredTotal,
      availableAtTli,
      availableBeforeDeparture,
      requiredForReturn,
      remainingAfterReturn: dvAvailable(),
      remainingPropellantKg: propLeft,
      boilOffKg,
      strandedAt,
    },
    power: {
      generationW,
      loadW,
      loads,
      requiredGenerationW,
      eclipseMin,
      batteryNeedKwh,
      batteryKwh: d.batteryKwh,
      depthOfDischargeLimit,
      eclipseCycles,
    },
    thermal: { heatLoadW, capacityW, netWm2, heaterNeedW, heaterW: d.heaterW },
    comms: {
      earthRateMbps,
      earthLimitedBy: earthPowerMbps > band.capMbps ? 'bandwidth' : 'power',
      earthMarginDb,
      earthVisibility: orbit.earthVisibility,
      relayReturnMbps: rateFromCn0(returnCn0) / 1e6,
      relayForwardKbps: rateFromCn0(forwardCn0) / 1e3,
      relayTrunkMbps: Math.min(rateFromCn0(trunkCn0) / 1e6, BANDS.X.capMbps),
      coverage: relayOrbit.siteCoverage,
    },
    life: {
      consumablesKg,
      perDayKg,
      daysSupported: consumablesKg / perDayKg,
      daysRequired: totalDays + MISSION.contingencyDays,
      volumePerCrewM3: capsule.habitableM3 / crew,
      metabolicW,
    },
    radiation: {
      expectedMSv: baseDose + speProbability * speDose,
      worstMSv: baseDose + speDose,
      speProbability,
    },
    heatShield: { thicknessCm: d.heatShieldCm, requiredCm: hs.requiredCm, margin: shieldMargin, massKg: heatShieldKg },
    relay: {
      dryKg: relayDry,
      wetKg: relayWet,
      dvRequired: relayDvRequired,
      dvAvailable: relayDvAvailable,
      powerGenW: relayGenW,
      powerLoadW: relayLoadW,
      batteryNeedWh: (relayLoadW * (relayOrbit.eclipseMin / 60)) / 0.7 / 0.95,
      onStationDay: outboundDays + 0.5 + relayOrbit.transferDays[d.lunarOrbit],
    },
    cost: { lines: costLines, subtotalM, reserveM, totalM: subtotalM + reserveM, capM: MISSION.budgetCapM },
    risk: {
      lossOfCrew: combine(contributors.map((x) => x.loc)),
      lossOfMission: combine(contributors.map((x) => x.lom)),
      contributors,
    },
  };
}
