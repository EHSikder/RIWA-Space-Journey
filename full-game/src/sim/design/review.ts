import { CAPSULES, ENGINES, LAUNCH_VEHICLES, MIN_VOLUME_PER_CREW_M3, PROPELLANTS } from './catalog';
import type { BudgetReport } from './budgets';
import type { Design } from './design';
import { LUNAR_ORBITS, MISSION, TRAJECTORIES } from './mission';

/**
 * Design review: checks every budget against the mission requirements, like a NASA PDR/CDR board.
 * Guided mode shows `explain` and `fixes`; Expert mode shows only the title and the numbers.
 */

export type Severity = 'pass' | 'warn' | 'fail';

export interface Finding {
  id: string;
  area: string;
  severity: Severity;
  title: string;
  /** The numbers behind the verdict. */
  metric: string;
  /** Guided mode: why this matters in the real world. */
  explain: string;
  /** Guided mode: what to change. */
  fixes: string[];
  /** Decision IDs that drive this finding (docs/02 section 5). */
  decisions: string[];
  requirement?: string;
}

const t = (kg: number) => `${(kg / 1000).toFixed(2)} t`;
const ms = (v: number) => `${Math.round(v).toLocaleString('en-US')} m/s`;
const kw = (w: number) => `${(w / 1000).toFixed(1)} kW`;
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function reviewDesign(d: Design, r: BudgetReport): Finding[] {
  const out: Finding[] = [];
  const lv = LAUNCH_VEHICLES[d.launchVehicle];
  const capsule = CAPSULES[d.capsule];
  const orbit = LUNAR_ORBITS[d.lunarOrbit];
  const engine = ENGINES[d.mainEngine];

  // ---------------------------------------------------------------- launch
  const need = r.mass.stackAtTliKg + r.mass.lasPenaltyKg;
  out.push({
    id: 'lv-capacity',
    area: 'Launch',
    severity: r.mass.marginKg < 0 ? 'fail' : r.mass.marginKg < 500 ? 'warn' : 'pass',
    title: r.mass.marginKg < 0 ? `${lv.name} cannot lift this stack to the Moon` : 'Stack fits the rocket',
    metric: `Needs ${t(need)} to TLI · rocket delivers ${t(lv.tliKg)} · margin ${t(r.mass.marginKg)}`,
    explain:
      'Every kilogram must be pushed to trans-lunar injection by the rocket. If the stack is too heavy the upper stage runs out of propellant before reaching lunar speed, and the mission ends in Earth orbit.',
    fixes: [
      'Cut propellant you do not need (check the ΔV budget margin)',
      'Shrink arrays, radiators or batteries if their budgets have margin',
      'Choose a lighter RELAY-1 (smaller dish, less hydrazine)',
      'Pick a more capable rocket (at a cost)',
    ],
    decisions: ['B1', 'D2', 'E1', 'I1', 'I2', 'A1'],
  });
  if (!lv.crewRated)
    out.push({
      id: 'lv-crew',
      area: 'Launch',
      severity: 'warn',
      title: `${lv.name} is not human-rated`,
      metric: `+$${(1000).toLocaleString()}M human-rating campaign · higher crew risk`,
      explain:
        'NASA requires crewed rockets to meet human-rating standards (fault tolerance, abort coverage, loss-of-crew targets). Certifying a cargo rocket takes years and money, and its failure modes are less well covered by the abort system.',
      fixes: ['Use SLS (crew-rated) or accept the cost and risk'],
      decisions: ['B1'],
    });
  if (!d.las)
    out.push({
      id: 'las',
      area: 'Launch',
      severity: 'fail',
      title: 'No launch abort system',
      metric: `A launch failure would be fatal (${Math.round((1 - lv.reliability) * 1000) / 10}% chance of a launch failure)`,
      explain:
        'Every crewed spacecraft since Mercury (except the Space Shuttle) has carried an escape system to pull the capsule away from an exploding rocket. Without it, any launch failure kills the crew.',
      fixes: ['Add the launch abort system (its mass is jettisoned ~3 minutes into flight)'],
      decisions: ['B2'],
      requirement: 'R1',
    });

  // ---------------------------------------------------------------- crew accommodation
  if (d.crewSize > capsule.seats)
    out.push({
      id: 'seats',
      area: 'Crew',
      severity: 'fail',
      title: `${capsule.name} has only ${capsule.seats} seats`,
      metric: `${d.crewSize} crew assigned`,
      explain: 'Each astronaut needs a seat that is certified for launch and entry loads.',
      fixes: ['Reduce crew size or choose a larger capsule'],
      decisions: ['A1', 'C1'],
      requirement: 'R1',
    });
  out.push({
    id: 'volume',
    area: 'Crew',
    severity: r.life.volumePerCrewM3 < MIN_VOLUME_PER_CREW_M3 ? 'warn' : 'pass',
    title: r.life.volumePerCrewM3 < MIN_VOLUME_PER_CREW_M3 ? 'Cabin is cramped for this crew' : 'Habitable volume is adequate',
    metric: `${r.life.volumePerCrewM3.toFixed(2)} m³ per person (Orion: 2.24 m³)`,
    explain:
      'Crew performance drops when living space is too small for the mission length: sleep, exercise and hygiene all need room. Apollo crews of three lived in 6.2 m³ for up to 12 days.',
    fixes: ['Fly fewer crew, a shorter mission, or a larger capsule'],
    decisions: ['A1', 'A2', 'C1'],
  });

  // ---------------------------------------------------------------- ΔV
  const marginReturn = r.dv.availableBeforeDeparture - r.dv.requiredForReturn * (1 + MISSION.returnDvMargin);
  out.push({
    id: 'dv',
    area: 'Propulsion',
    severity: r.dv.strandedAt ? 'fail' : marginReturn < 0 ? 'warn' : 'pass',
    title: r.dv.strandedAt
      ? `Out of propellant at: ${r.dv.strandedAt}`
      : marginReturn < 0
        ? 'Return ΔV margin below 10%'
        : 'ΔV budget closes with margin',
    metric: `Needs ${ms(r.dv.requiredTotal)} · ship has ${ms(r.dv.availableAtTli)} at TLI · before going home: ${ms(r.dv.availableBeforeDeparture)} vs ${ms(r.dv.requiredForReturn)} needed`,
    explain:
      d.lunarOrbit === 'llo'
        ? 'Low lunar orbit costs ~0.9 km/s to enter and ~1.0 km/s to leave. That is why Artemis uses NRHO: an Orion-class service module (~1.2–1.3 km/s) cannot do an LLO round trip.'
        : 'The rocket equation: every burn needs propellant in proportion to the mass being pushed. The crew must keep enough to get home, plus a 10% reserve for dispersions.',
    fixes: [
      'Choose a cheaper lunar orbit (NRHO or ELFO)',
      'Add propellant (if the rocket can lift it)',
      'Use a higher-Isp engine (cryogenic engines boil off, though)',
      'Shorten operations if station-keeping is expensive',
    ],
    decisions: ['A3', 'A4', 'D1', 'D2'],
    requirement: 'R4',
  });
  if (r.dv.boilOffKg > 50)
    out.push({
      id: 'boiloff',
      area: 'Propulsion',
      severity: 'warn',
      title: `${Math.round(r.dv.boilOffKg).toLocaleString()} kg of propellant boils away`,
      metric: `${PROPELLANTS[engine.propellant].name}: ~${(PROPELLANTS[engine.propellant].boilOffPerDay * 100).toFixed(1)}% per day`,
      explain:
        'Liquid hydrogen (−253 °C) slowly boils in its tanks no matter how well insulated. Over a multi-week mission that lost propellant is ΔV you planned to use to come home.',
      fixes: ['Use storable hypergolic propellant for long missions', 'Shorten the mission'],
      decisions: ['D1', 'A2'],
    });
  if (!d.auxThrusters && !TRAJECTORIES[d.trajectory].abortSafe)
    out.push({
      id: 'engine-out',
      area: 'Propulsion',
      severity: 'warn',
      title: 'Single main engine with no backup and no free return',
      metric: 'One engine failure before lunar insertion strands the crew',
      explain:
        'Orion carries eight auxiliary thrusters that can finish a burn if the main engine fails; Apollo relied on a free-return trajectory. This design has neither.',
      fixes: ['Add auxiliary thrusters', 'Fly a free-return trajectory'],
      decisions: ['D3', 'A4'],
      requirement: 'R1',
    });

  // ---------------------------------------------------------------- power
  const genOk = r.power.generationW >= r.power.requiredGenerationW * (1 + MISSION.powerMargin);
  out.push({
    id: 'power',
    area: 'Power',
    severity: r.power.generationW < r.power.requiredGenerationW ? 'fail' : genOk ? 'pass' : 'warn',
    title:
      r.power.generationW < r.power.requiredGenerationW
        ? 'Arrays cannot power the ship and recharge the batteries'
        : genOk
          ? 'Power generation has margin'
          : 'Power margin below 20%',
    metric: `Arrays ${kw(r.power.generationW)} · loads ${kw(r.power.loadW)} · needed incl. battery recharge ${kw(r.power.requiredGenerationW)}`,
    explain:
      orbit.eclipseMin > 0
        ? `In ${orbit.short} the ship spends up to ${orbit.eclipseMin} min of every ${orbit.periodMin >= 1000 ? `${Math.round(orbit.periodMin / 60)} h` : `${orbit.periodMin} min`} orbit in shadow. While sunlit, the arrays must run the ship and refill the batteries.`
        : 'Solar output must cover every load with margin for degradation, pointing errors and growth.',
    fixes: ['Larger arrays or better cells', 'Gimbals to keep arrays pointed at the Sun', 'Cut heater or avionics power'],
    decisions: ['E1', 'E3', 'F2', 'H2'],
  });
  out.push({
    id: 'battery',
    area: 'Power',
    severity: r.power.batteryKwh < r.power.batteryNeedKwh ? 'fail' : 'pass',
    title: r.power.batteryKwh < r.power.batteryNeedKwh ? 'Batteries go flat in eclipse' : 'Batteries ride through the longest eclipse',
    metric: `Need ${r.power.batteryNeedKwh.toFixed(1)} kWh for a ${r.power.eclipseMin}-min eclipse at ≤${pct(r.power.depthOfDischargeLimit)} depth of discharge (${r.power.eclipseCycles} cycles) · have ${r.power.batteryKwh} kWh`,
    explain:
      'Li-ion cells wear out faster the deeper they are discharged; many cycles force a shallower limit. A flat battery means load shedding: heaters, communications, even life support.',
    fixes: ['Add battery capacity', 'Reduce eclipse loads', 'Pick an orbit with fewer/shorter eclipses (NRHO has none)'],
    decisions: ['E2', 'A3'],
  });

  // ---------------------------------------------------------------- thermal
  out.push({
    id: 'thermal-hot',
    area: 'Thermal',
    severity: r.thermal.capacityW < r.thermal.heatLoadW ? 'fail' : r.thermal.capacityW < r.thermal.heatLoadW * 1.15 ? 'warn' : 'pass',
    title: r.thermal.capacityW < r.thermal.heatLoadW ? 'Radiators cannot reject the heat: cabin overheats' : 'Radiators reject the hot-case heat',
    metric: `Heat ${kw(r.thermal.heatLoadW)} (electronics + ${Math.round(r.life.metabolicW)} W crew) · radiators ${kw(r.thermal.capacityW)} (${Math.round(r.thermal.netWm2)} W/m² in ${orbit.short})`,
    explain:
      'All electrical power ends up as heat, and every astronaut adds ~137 W. Radiators dump it to space, but near the Moon its sunlit surface (up to ~390 K) radiates back at them.',
    fixes: ['Larger radiators', 'Optical solar reflectors (lower solar absorption)', 'Reduce power draw'],
    decisions: ['F1', 'A3'],
  });
  out.push({
    id: 'thermal-cold',
    area: 'Thermal',
    severity: d.heaterW < r.thermal.heaterNeedW ? 'warn' : 'pass',
    title: d.heaterW < r.thermal.heaterNeedW ? 'Heaters undersized for the cold case' : 'Heaters cover the cold case',
    metric: `Need ${Math.round(r.thermal.heaterNeedW)} W · budgeted ${d.heaterW} W`,
    explain:
      'Big radiators that handle the hot case leak heat in shadow. Propellant lines must stay above freezing (hydrazine freezes at +2 °C), so heaters make up the difference.',
    fixes: ['Raise the heater budget', 'Avoid oversizing radiators'],
    decisions: ['F2', 'F1'],
  });

  // ---------------------------------------------------------------- communications
  const downOk = r.comms.earthRateMbps >= MISSION.earthDownlinkMbps;
  out.push({
    id: 'comms-earth',
    area: 'Comms',
    severity: downOk ? 'pass' : 'warn',
    title: downOk ? 'Earth link supports HD video and telemetry' : 'Earth downlink too slow for HD video',
    metric: `${r.comms.earthRateMbps.toFixed(1)} Mbps (${r.comms.earthLimitedBy}-limited) · need ${MISSION.earthDownlinkMbps} Mbps · Earth in view ${pct(r.comms.earthVisibility)} of the time`,
    explain:
      'Link budget: transmitter power and antenna gain against ~211–234 dB of path loss over 400,000 km. S-band spectrum is narrow; X and Ka carry far more data but need precise pointing.',
    fixes: ['Bigger high-gain antenna or more transmitter power', 'Move to X- or Ka-band', 'Use the DSN 34 m dishes'],
    decisions: ['G1', 'G2', 'G3'],
  });
  const returnOk = r.comms.relayReturnMbps >= MISSION.relayReturnMbps;
  const forwardOk = r.comms.relayForwardKbps >= MISSION.relayForwardKbps;
  const coverageOk = r.comms.coverage >= MISSION.relayCoverage;
  out.push({
    id: 'relay-link',
    area: 'RELAY-1',
    severity: returnOk && forwardOk ? 'pass' : 'fail',
    title: returnOk && forwardOk ? 'Relay ↔ rover link closes' : 'Relay ↔ rover link does not close',
    metric: `Video return ${r.comms.relayReturnMbps.toFixed(2)} Mbps (need ${MISSION.relayReturnMbps}) · commands ${Math.round(r.comms.relayForwardKbps)} kbps (need ${MISSION.relayForwardKbps})`,
    explain:
      'The rover has a 10 W radio. Its video must cross up to ~85,000 km to an L2 relay; the relay dish gain (∝ diameter²) decides the data rate. Commands go to the rover’s low-gain antenna, so relay transmitter power matters too.',
    fixes: ['Larger relay dish', 'More relay transmitter power', 'Closer relay orbit (ELFO), at a coverage cost'],
    decisions: ['I1', 'A6'],
    requirement: 'R3',
  });
  out.push({
    id: 'relay-coverage',
    area: 'RELAY-1',
    severity: coverageOk ? 'pass' : 'fail',
    title: coverageOk ? 'Relay sees the far-side site almost continuously' : 'One relay in this orbit cannot cover the site 80% of the time',
    metric: `Coverage ${pct(r.comms.coverage)} (need ${pct(MISSION.relayCoverage)}) at ${MISSION.site.name}`,
    explain:
      'An L2 halo orbit hangs behind the Moon and sees the whole far side and Earth at once. An elliptical orbit swings close (strong signal) but drops below the horizon for a third of each orbit.',
    fixes: ['Use an L2 halo orbit for continuous coverage'],
    decisions: ['A6'],
    requirement: 'R3',
  });
  out.push({
    id: 'relay-dv',
    area: 'RELAY-1',
    severity: r.relay.dvAvailable >= r.relay.dvRequired ? 'pass' : 'fail',
    title: r.relay.dvAvailable >= r.relay.dvRequired ? 'RELAY-1 can reach and hold its orbit for 2 years' : 'RELAY-1 runs out of hydrazine',
    metric: `Needs ${ms(r.relay.dvRequired)} (transfer + 2 years station-keeping + 10%) · has ${ms(r.relay.dvAvailable)}`,
    explain:
      'Halo orbits are unstable: Queqiao-1 fires small corrections every ~9 days. RELAY-1 also has to fly from the crew ship’s orbit to its own.',
    fixes: ['Load more hydrazine', 'Release RELAY-1 from a nearby orbit (NRHO is next to L2)'],
    decisions: ['I2', 'A3', 'A6'],
    requirement: 'R2',
  });
  out.push({
    id: 'relay-power',
    area: 'RELAY-1',
    severity:
      r.relay.powerGenW < r.relay.powerLoadW * 1.2 || d.relayBatteryWh < r.relay.batteryNeedWh ? 'fail' : 'pass',
    title:
      r.relay.powerGenW < r.relay.powerLoadW * 1.2 || d.relayBatteryWh < r.relay.batteryNeedWh
        ? 'RELAY-1 power system undersized'
        : 'RELAY-1 power closes',
    metric: `Arrays ${Math.round(r.relay.powerGenW)} W vs load ${Math.round(r.relay.powerLoadW)} W · battery ${d.relayBatteryWh} Wh vs ${Math.round(r.relay.batteryNeedWh)} Wh needed`,
    explain: 'The relay must power its transmitters continuously and survive eclipses on battery.',
    fixes: ['Larger relay arrays or battery', 'Lower relay transmitter power'],
    decisions: ['I3'],
    requirement: 'R2',
  });

  // ---------------------------------------------------------------- life support
  out.push({
    id: 'consumables',
    area: 'Life support',
    severity: r.life.daysSupported < r.life.daysRequired ? 'fail' : 'pass',
    title: r.life.daysSupported < r.life.daysRequired ? 'Not enough oxygen, water and food' : 'Consumables cover the mission + 2 days',
    metric: `${r.life.daysSupported.toFixed(1)} days supplied · ${r.life.daysRequired.toFixed(1)} needed · ${Math.round(r.life.perDayKg)} kg/day for ${d.crewSize} crew`,
    explain:
      'Each astronaut uses ~0.84 kg of oxygen, ~3 kg of water and ~1.8 kg of packaged food per day. Apollo 13 survived because the lunar module had spare consumables.',
    fixes: ['Increase the consumables margin', 'Shorten operations'],
    decisions: ['C5', 'A1', 'A2'],
    requirement: 'R4',
  });

  // ---------------------------------------------------------------- radiation
  out.push({
    id: 'radiation',
    area: 'Crew',
    severity: r.radiation.worstMSv > MISSION.doseLimitMSv ? 'fail' : r.radiation.worstMSv > MISSION.doseLimitMSv * 0.8 ? 'warn' : 'pass',
    title: r.radiation.worstMSv > MISSION.doseLimitMSv ? 'A solar storm would exceed the crew dose limit' : 'Crew dose within limits, even in a solar storm',
    metric: `Expected ${Math.round(r.radiation.expectedMSv)} mSv · worst case ${Math.round(r.radiation.worstMSv)} mSv (limit ${MISSION.doseLimitMSv}) · solar storm chance ${pct(r.radiation.speProbability)}`,
    explain:
      'Beyond the Van Allen belts there is no magnetic shield. Cosmic rays add ~1 mSv/day; a large solar particle event can deliver hundreds of mSv in hours unless the crew shelters behind mass.',
    fixes: ['Build a storm shelter (Orion crews stack stowage bags around themselves)', 'Shorten the mission'],
    decisions: ['C4', 'A2'],
    requirement: 'R1',
  });

  // ---------------------------------------------------------------- heat shield
  out.push({
    id: 'heat-shield',
    area: 'Crew',
    severity: r.heatShield.margin < 1 ? 'fail' : r.heatShield.margin < MISSION.heatShieldMargin ? 'warn' : 'pass',
    title: r.heatShield.margin < 1 ? 'Heat shield would burn through on return' : r.heatShield.margin < MISSION.heatShieldMargin ? 'Heat shield margin below 20%' : 'Heat shield rated for lunar return',
    metric: `${r.heatShield.thicknessCm.toFixed(1)} cm vs ${r.heatShield.requiredCm.toFixed(1)} cm needed (×${r.heatShield.margin.toFixed(2)}) · ${Math.round(r.heatShield.massKg)} kg`,
    explain:
      'Coming home from the Moon the capsule hits the atmosphere at ~11 km/s, about 40% faster than from Earth orbit. The ablator chars and erodes; Artemis I lost more char than predicted, so margin matters.',
    fixes: ['Thicker ablator', 'PICA is lighter for the same protection'],
    decisions: ['C2'],
    requirement: 'R4',
  });

  // ---------------------------------------------------------------- cost and risk
  out.push({
    id: 'cost',
    area: 'Program',
    severity: r.cost.totalM > r.cost.capM ? 'fail' : r.cost.totalM > r.cost.capM * 0.95 ? 'warn' : 'pass',
    title: r.cost.totalM > r.cost.capM ? 'Over budget' : 'Within budget',
    metric: `$${(r.cost.totalM / 1000).toFixed(2)}B incl. ${d.costReservePct}% reserve · cap $${(r.cost.capM / 1000).toFixed(1)}B`,
    explain:
      'NASA’s Inspector General put each SLS/Orion launch at ~$4.1B. Reserves pay for the surprises every program meets; cutting them saves money now and risks overruns later.',
    fixes: ['Cheaper launch vehicle (if it can lift the stack)', 'Commercial ground network', 'Fewer redundant strings', 'Lower reserve (riskier)'],
    decisions: ['B1', 'G3', 'H3', 'J1', 'J3'],
    requirement: 'R5',
  });
  const locOneIn = 1 / Math.max(r.risk.lossOfCrew, 1e-9);
  out.push({
    id: 'risk',
    area: 'Program',
    severity: locOneIn < 100 ? 'fail' : locOneIn < 270 ? 'warn' : 'pass',
    title: locOneIn < 100 ? 'Loss-of-crew risk is unacceptable' : locOneIn < 270 ? 'Loss-of-crew risk above NASA’s target' : 'Loss-of-crew risk meets the target',
    metric: `Loss of crew 1 in ${Math.round(locOneIn).toLocaleString()} · mission success ${(100 * (1 - r.risk.lossOfMission)).toFixed(1)}% (target ≥ 1 in 270)`,
    explain:
      'NASA’s Commercial Crew program set a loss-of-crew target of 1 in 270 for a whole mission. Risk comes from the rocket, engines, avionics, life support and entry; redundancy and testing buy it down.',
    fixes: ['Add redundancy, auxiliary thrusters, free return', 'Full qualification testing', 'Crew-rated rocket and abort system'],
    decisions: ['B1', 'B2', 'D3', 'H3', 'J1', 'A4'],
    requirement: 'R1',
  });

  return out;
}

export function summarize(findings: Finding[]) {
  return {
    fail: findings.filter((f) => f.severity === 'fail').length,
    warn: findings.filter((f) => f.severity === 'warn').length,
    pass: findings.filter((f) => f.severity === 'pass').length,
  };
}

export const severityRank: Record<Severity, number> = { fail: 0, warn: 1, pass: 2 };
