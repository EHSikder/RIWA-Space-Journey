import type { ReactNode } from 'react';
import { computeBudgets } from '../../sim/design/budgets';
import {
  AVIONICS, BANDS, CAPSULES, CO2_REMOVAL, COATINGS, ENGINES, GIMBALS, GROUND_NETWORKS, HEAT_SHIELDS,
  LAUNCH_VEHICLES, PROPELLANTS, SHELTERS, SOLAR_CELLS, TEST_CAMPAIGNS, type LaunchVehicleId,
} from '../../sim/design/catalog';
import { ORION_REFERENCE, RANGES, type Design } from '../../sim/design/design';
import { LUNAR_ORBITS, MISSION, RELAY_ORBITS, TRAJECTORIES } from '../../sim/design/mission';
import { fillDraft, GROUP_INFO, groupOfField, type GroupKey } from '../../game/draft';
import { useGame } from '../../game/store';
import { Choice, Slider, YesNo } from './controls';

const kg = (v: number) => `${Math.round(v).toLocaleString('en-US')} kg`;
const t1 = (v: number) => `${(v / 1000).toFixed(1)} t`;
const keysOf = <T extends object>(o: T) => Object.keys(o) as (keyof T & string)[];

/** The decision controls for one subsystem, bound to the shared draft. */
export function GroupForm({ g, locked }: { g: GroupKey; locked: boolean }) {
  const d = useGame((s) => s.draft);
  const set = useGame((s) => s.setField);
  const dis = locked;
  switch (g) {
    case 'A':
      return (
        <>
          <Slider id="A1" label="Crew size" value={d.crewSize} range={RANGES.crewSize} onChange={(v) => set('crewSize', v)} disabled={dis}
            hint="More crew means more teleoperation shifts, but also more oxygen, water, food, heat and seats." />
          <Choice id="A3" label="Crew-ship lunar orbit" value={d.lunarOrbit} cards estimate disabled={dis}
            options={keysOf(LUNAR_ORBITS).map((o) => ({ value: o, label: LUNAR_ORBITS[o].name,
              sub: `in ${LUNAR_ORBITS[o].insertionDv} + out ${LUNAR_ORBITS[o].departureDv} m/s · eclipse ${LUNAR_ORBITS[o].eclipseMin} min` }))}
            onChange={(v) => set('lunarOrbit', v)} hint={d.lunarOrbit ? LUNAR_ORBITS[d.lunarOrbit].note : 'Where the crew ship parks while operating. Compare the ΔV to enter and leave.'} />
          <Choice id="A4" label="Translunar trajectory" value={d.trajectory} disabled={dis}
            options={keysOf(TRAJECTORIES).map((o) => ({ value: o, label: TRAJECTORIES[o].name }))}
            onChange={(v) => set('trajectory', v)} hint={d.trajectory ? TRAJECTORIES[d.trajectory].note : 'Direct is cheaper; free-return brings the crew home even if the engine fails.'} />
          <Slider id="A2" label="Lunar operations" value={d.opsDays} range={RANGES.opsDays} onChange={(v) => set('opsDays', v)} disabled={dis}
            hint="Days of rover teleoperation in lunar orbit. Every day costs consumables, radiation dose and station-keeping." />
          <Choice id="A6" label="RELAY-1 orbit" value={d.relayOrbit} cards estimate disabled={dis}
            options={keysOf(RELAY_ORBITS).map((o) => ({ value: o, label: RELAY_ORBITS[o].name,
              sub: `coverage ${Math.round(RELAY_ORBITS[o].siteCoverage * 100)}% · ${(RELAY_ORBITS[o].siteDistanceM / 1e6).toFixed(0)}k km to the site` }))}
            onChange={(v) => set('relayOrbit', v)} hint={d.relayOrbit ? RELAY_ORBITS[d.relayOrbit].note : 'The relay must see both the far-side site and Earth.'} />
        </>
      );
    case 'B':
      return (
        <>
          <Choice<LaunchVehicleId> id="B1" label="Rocket" value={d.launchVehicle} cards estimate disabled={dis}
            options={keysOf(LAUNCH_VEHICLES).map((o) => {
              const lv = LAUNCH_VEHICLES[o];
              return { value: o, label: lv.name, warn: !lv.crewRated,
                sub: `${t1(lv.tliKg)} to TLI · $${lv.costM >= 1000 ? `${(lv.costM / 1000).toFixed(1)}B` : `${lv.costM}M`} · ${lv.crewRated ? 'crew-rated' : 'not crew-rated'}${lv.flightProven ? '' : ' · unflown'}` };
            })}
            onChange={(v) => set('launchVehicle', v)} hint={d.launchVehicle ? LAUNCH_VEHICLES[d.launchVehicle].note : 'The rocket must throw the whole stack to trans-lunar injection.'} />
          <YesNo id="B2" label="Launch abort system" value={d.las} onChange={(v) => set('las', v)} disabled={dis}
            hint="A tower that pulls the capsule off a failing rocket (~7 t for Orion), jettisoned ~3 minutes after launch." />
        </>
      );
    case 'C':
      return (
        <>
          <Choice id="C1" label="Capsule" value={d.capsule} cards estimate disabled={dis}
            options={keysOf(CAPSULES).map((o) => ({ value: o, label: CAPSULES[o].name, sub: `${CAPSULES[o].diameter} m · ${CAPSULES[o].habitableM3} m³ · ${CAPSULES[o].heritage}` }))}
            onChange={(v) => set('capsule', v)} />
          <Choice id="C2" label="Heat-shield ablator" value={d.heatShield} disabled={dis}
            options={keysOf(HEAT_SHIELDS).map((o) => ({ value: o, label: HEAT_SHIELDS[o].name }))} onChange={(v) => set('heatShield', v)} />
          <Slider id="C2" label="Ablator thickness" value={d.heatShieldCm} range={RANGES.heatShieldCm} format={(v) => `${v.toFixed(1)} cm`}
            onChange={(v) => set('heatShieldCm', v)} disabled={dis}
            hint={`Lunar return needs ~${HEAT_SHIELDS[d.heatShield ?? 'avcoat'].requiredCm} cm of ${d.heatShield === 'pica' ? 'PICA' : 'Avcoat'} plus ~20% margin. Orion: up to 4.06 cm.`} />
          <Choice id="C3" label="CO₂ removal" value={d.co2Removal} disabled={dis}
            options={keysOf(CO2_REMOVAL).map((o) => ({ value: o, label: CO2_REMOVAL[o].name }))} onChange={(v) => set('co2Removal', v)}
            hint="LiOH canisters are simple but consumed every day; the amine swing-bed regenerates in vacuum but needs ~350 W." />
          <Choice id="C4" label="Radiation storm shelter" value={d.shelter} disabled={dis}
            options={keysOf(SHELTERS).map((o) => ({ value: o, label: SHELTERS[o].name }))} onChange={(v) => set('shelter', v)} />
          <Slider id="C5" label="Consumables margin" value={d.consumableMarginPct} range={RANGES.consumableMarginPct}
            onChange={(v) => set('consumableMarginPct', v)} disabled={dis} hint="Extra oxygen, water and food beyond the mission + 2 contingency days." />
        </>
      );
    case 'D': {
      const e = d.mainEngine ? ENGINES[d.mainEngine] : null;
      return (
        <>
          <Choice id="D1" label="Main engine" value={d.mainEngine} cards estimate disabled={dis}
            options={keysOf(ENGINES).map((o) => ({ value: o, label: ENGINES[o].name, sub: `${(ENGINES[o].thrustN / 1000).toFixed(1)} kN · Isp ${ENGINES[o].isp} s · ${ENGINES[o].propellant}` }))}
            onChange={(v) => set('mainEngine', v)} hint={e?.note ?? 'Thrust sets burn duration; Isp sets how much ΔV each kilogram of propellant buys.'} />
          <Slider id="D2" label="Propellant load" value={d.propellantKg} range={RANGES.propellantKg} format={kg} onChange={(v) => set('propellantKg', v)} disabled={dis}
            hint={e && d.propellantKg ? `${PROPELLANTS[e.propellant].name}: ${((d.propellantKg / PROPELLANTS[e.propellant].bulkDensity) * 1.05).toFixed(1)} m³ of tanks. The ESM carries ~8,600 kg.` : 'The ESA service module carries ~8,600 kg.'} />
          <YesNo id="D3" label="Auxiliary thrusters (engine-out backup)" value={d.auxThrusters} onChange={(v) => set('auxThrusters', v)} disabled={dis}
            hint="Eight ~490 N thrusters that can finish a burn if the main engine fails (Orion carries them)." />
        </>
      );
    }
    case 'E':
      return (
        <>
          <Slider id="E1" label="Solar array area" value={d.arrayAreaM2} range={RANGES.arrayAreaM2} onChange={(v) => set('arrayAreaM2', v)} disabled={dis}
            hint="Orion's four wings total ~49 m² and make 11.2 kW." />
          <Choice id="E1" label="Solar cells" value={d.cells} disabled={dis}
            options={keysOf(SOLAR_CELLS).map((o) => ({ value: o, label: `${SOLAR_CELLS[o].name} (${Math.round(SOLAR_CELLS[o].efficiency * 100)}%)` }))} onChange={(v) => set('cells', v)} />
          <Choice id="E3" label="Array pointing" value={d.gimbal} disabled={dis}
            options={keysOf(GIMBALS).map((o) => ({ value: o, label: GIMBALS[o].name }))} onChange={(v) => set('gimbal', v)}
            hint="Fixed arrays only see the Sun at an angle most of the time (~64% average output)." />
          <Slider id="E2" label="Battery capacity" value={d.batteryKwh} range={RANGES.batteryKwh} onChange={(v) => set('batteryKwh', v)} disabled={dis} />
        </>
      );
    case 'F':
      return (
        <>
          <Slider id="F1" label="Radiator area" value={d.radiatorAreaM2} range={RANGES.radiatorAreaM2} onChange={(v) => set('radiatorAreaM2', v)} disabled={dis}
            hint="More area rejects more heat, but leaks heat in the cold and adds mass." />
          <Choice id="F1" label="Radiator coating" value={d.coating} disabled={dis}
            options={keysOf(COATINGS).map((o) => ({ value: o, label: `${COATINGS[o].name} (α ${COATINGS[o].absorptivity}, ε ${COATINGS[o].emissivity})` }))}
            onChange={(v) => set('coating', v)} />
          <Slider id="F2" label="Heater power budget" value={d.heaterW} range={RANGES.heaterW} onChange={(v) => set('heaterW', v)} disabled={dis} />
        </>
      );
    case 'G':
      return (
        <>
          <Choice id="G1" label="Band" value={d.band} disabled={dis}
            options={keysOf(BANDS).map((o) => ({ value: o, label: BANDS[o].name }))} onChange={(v) => set('band', v)}
            hint="Higher frequency: more gain and bandwidth, tighter pointing, more rain fade (Ka)." />
          <Slider id="G2" label="High-gain antenna" value={d.hgaDiameterM} range={RANGES.hgaDiameterM} format={(v) => `${v.toFixed(1)} m`} onChange={(v) => set('hgaDiameterM', v)} disabled={dis} />
          <Slider id="G2" label="Transmitter power" value={d.txPowerW} range={RANGES.txPowerW} onChange={(v) => set('txPowerW', v)} disabled={dis} />
          <Choice id="G3" label="Ground network" value={d.groundNetwork} disabled={dis}
            options={keysOf(GROUND_NETWORKS).map((o) => ({ value: o, label: GROUND_NETWORKS[o].name }))} onChange={(v) => set('groundNetwork', v)} />
        </>
      );
    case 'H':
      return (
        <>
          <YesNo id="H1" label="Optical navigation camera" value={d.opticalNav} onChange={(v) => set('opticalNav', v)} disabled={dis}
            hint="Navigates by imaging the Earth and Moon: smaller dispersions, 40% less correction ΔV, works behind the Moon." />
          <Choice id="H2" label="Flight computers" value={d.avionics} disabled={dis}
            options={keysOf(AVIONICS).map((o) => ({ value: o, label: AVIONICS[o].name }))} onChange={(v) => set('avionics', v)}
            hint="Rad-hard parts survive cosmic rays; commercial parts are faster, lighter, cheaper and fail more often." />
          <Slider id="H3" label="Redundant strings" value={d.redundancy} range={RANGES.redundancy} onChange={(v) => set('redundancy', v)} disabled={dis} />
        </>
      );
    case 'I':
      return (
        <>
          <Slider id="I1" label="Relay dish diameter" value={d.relayDishM} range={RANGES.relayDishM} format={(v) => `${v.toFixed(1)} m`} onChange={(v) => set('relayDishM', v)} disabled={dis}
            hint="Queqiao-1 and -2 carry a 4.2 m deployable dish." />
          <Slider id="I1" label="Relay transmitter" value={d.relayTxW} range={RANGES.relayTxW} onChange={(v) => set('relayTxW', v)} disabled={dis} />
          <Slider id="I2" label="Hydrazine" value={d.relayPropellantKg} range={RANGES.relayPropellantKg} format={kg} onChange={(v) => set('relayPropellantKg', v)} disabled={dis} />
          <Slider id="I3" label="Relay solar arrays" value={d.relayArrayM2} range={RANGES.relayArrayM2} onChange={(v) => set('relayArrayM2', v)} disabled={dis} />
          <Slider id="I3" label="Relay battery" value={d.relayBatteryWh} range={RANGES.relayBatteryWh} onChange={(v) => set('relayBatteryWh', v)} disabled={dis} />
        </>
      );
    case 'J':
      return (
        <>
          <Choice id="J1" label="Test campaign" value={d.testCampaign} disabled={dis}
            options={keysOf(TEST_CAMPAIGNS).map((o) => ({ value: o, label: TEST_CAMPAIGNS[o].name }))} onChange={(v) => set('testCampaign', v)}
            hint="Full qualification tests a dedicated unit beyond flight levels: +12% hardware cost, fewer early failures." />
          <Slider id="J3" label="Cost reserve" value={d.costReservePct} range={RANGES.costReservePct} onChange={(v) => set('costReservePct', v)} disabled={dis} />
        </>
      );
  }
}

// ------------------------------------------------------------------ live readouts
interface Readout {
  label: string;
  needs: (keyof Design)[];
  value: (r: ReturnType<typeof computeBudgets>, d: Design) => ReactNode;
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
/** Readouts that depend on the whole stack (mass, ΔV, cost) need every decision made. */
const ALL_FIELDS = Object.keys(ORION_REFERENCE) as (keyof Design)[];

const READOUTS: Record<GroupKey, Readout[]> = {
  A: [
    { label: 'Mission duration', needs: ['lunarOrbit', 'trajectory', 'opsDays'], value: (r) => `${r.timeline.totalDays.toFixed(1)} days (${r.timeline.outboundDays.toFixed(1)} out · ${r.timeline.opsDays} ops · ${r.timeline.returnDays.toFixed(1)} back)` },
    { label: 'Crew-ship ΔV in + out', needs: ['lunarOrbit', 'trajectory'], value: (_r, d) => `${n0(LUNAR_ORBITS[d.lunarOrbit].insertionDv + TRAJECTORIES[d.trajectory].extraInsertionDv)} + ${n0(LUNAR_ORBITS[d.lunarOrbit].departureDv)} m/s` },
    { label: 'Longest eclipse', needs: ['lunarOrbit'], value: (_r, d) => `${LUNAR_ORBITS[d.lunarOrbit].eclipseMin} min` },
    { label: 'RELAY-1 transfer ΔV', needs: ['lunarOrbit', 'relayOrbit'], value: (_r, d) => `${RELAY_ORBITS[d.relayOrbit].transferDv[d.lunarOrbit]} m/s` },
    { label: 'Far-side coverage', needs: ['relayOrbit'], value: (_r, d) => `${Math.round(RELAY_ORBITS[d.relayOrbit].siteCoverage * 100)}% (need ${MISSION.relayCoverage * 100}%)` },
  ],
  B: [
    { label: 'Payload to TLI', needs: ['launchVehicle'], value: (_r, d) => t1(LAUNCH_VEHICLES[d.launchVehicle].tliKg) },
    { label: 'Launch price', needs: ['launchVehicle'], value: (_r, d) => `$${n0(LAUNCH_VEHICLES[d.launchVehicle].costM)}M` },
    { label: 'Abort-system TLI penalty', needs: ['las', 'capsule'], value: (r) => kg(r.mass.lasPenaltyKg) },
  ],
  C: [
    { label: 'Heat shield', needs: ['capsule', 'heatShield', 'heatShieldCm'], value: (r) => `${kg(r.heatShield.massKg)} · margin ×${r.heatShield.margin.toFixed(2)}` },
    { label: 'Crew module (with crew + consumables)', needs: ['capsule', 'heatShield', 'heatShieldCm', 'co2Removal', 'shelter', 'consumableMarginPct', 'crewSize', 'lunarOrbit', 'trajectory', 'opsDays', 'avionics', 'redundancy'], value: (r) => t1(r.mass.crewModuleKg) },
    { label: 'Consumables', needs: ['co2Removal', 'consumableMarginPct', 'crewSize', 'lunarOrbit', 'trajectory', 'opsDays'], value: (r) => `${kg(r.life.consumablesKg)} for ${r.life.daysSupported.toFixed(1)} days` },
    { label: 'Volume per crew member', needs: ['capsule', 'crewSize'], value: (r) => `${r.life.volumePerCrewM3.toFixed(2)} m³ (Orion 2.24)` },
  ],
  D: [
    { label: 'Thrust / Isp', needs: ['mainEngine'], value: (_r, d) => `${(ENGINES[d.mainEngine].thrustN / 1000).toFixed(1)} kN / ${ENGINES[d.mainEngine].isp} s` },
    { label: 'Tank volume', needs: ['mainEngine', 'propellantKg'], value: (_r, d) => `${((d.propellantKg / PROPELLANTS[ENGINES[d.mainEngine].propellant].bulkDensity) * 1.05).toFixed(1)} m³` },
    { label: 'Ship ΔV at TLI', needs: ALL_FIELDS, value: (r) => `${n0(r.dv.availableAtTli)} m/s` },
  ],
  E: [
    { label: 'Solar generation', needs: ['arrayAreaM2', 'cells', 'gimbal'], value: (r) => `${(r.power.generationW / 1000).toFixed(1)} kW` },
    { label: 'Battery for longest eclipse', needs: ['batteryKwh', 'lunarOrbit', 'crewSize', 'heaterW', 'avionics', 'redundancy', 'co2Removal', 'txPowerW', 'band', 'opticalNav'], value: (r) => `${r.power.batteryKwh} / ${r.power.batteryNeedKwh.toFixed(1)} kWh needed` },
    { label: 'Ship loads', needs: ['crewSize', 'heaterW', 'avionics', 'redundancy', 'co2Removal', 'txPowerW', 'band', 'opticalNav'], value: (r) => `${(r.power.loadW / 1000).toFixed(2)} kW (need ${(r.power.requiredGenerationW / 1000).toFixed(1)} kW incl. recharge)` },
  ],
  F: [
    { label: 'Radiator capacity (hot case)', needs: ['radiatorAreaM2', 'coating', 'lunarOrbit'], value: (r) => `${(r.thermal.capacityW / 1000).toFixed(1)} kW` },
    { label: 'Heat to reject', needs: ['crewSize', 'heaterW', 'avionics', 'redundancy', 'co2Removal', 'txPowerW', 'band', 'opticalNav'], value: (r) => `${(r.thermal.heatLoadW / 1000).toFixed(1)} kW` },
    { label: 'Cold-case heater need', needs: ['radiatorAreaM2', 'coating', 'crewSize', 'heaterW', 'avionics', 'redundancy', 'co2Removal', 'txPowerW', 'band', 'opticalNav'], value: (r) => `${n0(r.thermal.heaterNeedW)} W` },
  ],
  G: [
    { label: 'Earth downlink', needs: ['band', 'hgaDiameterM', 'txPowerW', 'groundNetwork', 'lunarOrbit'], value: (r) => `${r.comms.earthRateMbps.toFixed(1)} Mbps (${r.comms.earthLimitedBy}-limited; need ${MISSION.earthDownlinkMbps})` },
    { label: 'Earth in view', needs: ['lunarOrbit'], value: (r) => `${Math.round(r.comms.earthVisibility * 100)}% of the time` },
  ],
  H: [
    { label: 'Avionics mass / power', needs: ['avionics', 'redundancy'], value: (_r, d) => `${kg(AVIONICS[d.avionics].massPerStringKg * d.redundancy)} / ${n0(AVIONICS[d.avionics].powerPerStringW * d.redundancy)} W` },
  ],
  I: [
    { label: 'RELAY-1 mass (wet)', needs: ['relayDishM', 'relayTxW', 'relayPropellantKg', 'relayArrayM2', 'relayBatteryWh'], value: (r) => kg(r.relay.wetKg) },
    { label: 'RELAY-1 ΔV', needs: ['relayDishM', 'relayTxW', 'relayPropellantKg', 'relayArrayM2', 'relayBatteryWh', 'relayOrbit', 'lunarOrbit'], value: (r) => `${n0(r.relay.dvAvailable)} / ${n0(r.relay.dvRequired)} m/s needed` },
    { label: 'Rover video / commands', needs: ['relayDishM', 'relayTxW', 'relayOrbit'], value: (r) => `${r.comms.relayReturnMbps.toFixed(2)} Mbps / ${n0(r.comms.relayForwardKbps)} kbps (need ${MISSION.relayReturnMbps} / ${MISSION.relayForwardKbps})` },
    { label: 'Relay power', needs: ['relayArrayM2', 'relayTxW'], value: (r) => `${n0(r.relay.powerGenW)} W generated / ${n0(r.relay.powerLoadW)} W load` },
  ],
  J: [
    { label: 'Program cost so far', needs: ALL_FIELDS, value: (r) => `$${(r.cost.totalM / 1000).toFixed(2)}B of $${(r.cost.capM / 1000).toFixed(1)}B` },
  ],
};

export function Readouts({ g }: { g: GroupKey }) {
  const d = useGame((s) => s.draft);
  const report = computeBudgets(fillDraft(d));
  const filled = fillDraft(d);
  return (
    <table className="readouts">
      <tbody>
        {READOUTS[g].map((ro) => {
          const missing = ro.needs.filter((k) => d[k] === null);
          const stations = [...new Set(missing.map((k) => groupOfField(k)))];
          return (
            <tr key={ro.label}>
              <td>{ro.label}</td>
              <td>
                {missing.length === 0 ? (
                  ro.value(report, filled)
                ) : (
                  <span className="needs">
                    {stations.length > 3
                      ? 'needs every subsystem designed'
                      : `needs ${stations.map((x) => (x === g ? 'this station' : GROUP_INFO[x].station)).join(', ')}`}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
