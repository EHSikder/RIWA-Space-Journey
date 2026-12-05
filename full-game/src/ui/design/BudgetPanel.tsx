import { useState } from 'react';
import type { BudgetReport } from '../../sim/design/budgets';
import type { Design } from '../../sim/design/design';
import { MISSION } from '../../sim/design/mission';
import type { Finding, Severity } from '../../sim/design/review';

const n0 = (v: number) => Math.round(v).toLocaleString('en-US');

/** A budget line: value against a requirement. "atLeast" = more is better; "atMost" = less is better. */
function Meter(props: {
  label: string;
  value: number;
  target: number;
  mode: 'atLeast' | 'atMost';
  text: string;
  warnBand?: number;
  /** Verdict from the design review, so meters and findings always agree. */
  severity?: Severity;
  children?: React.ReactNode;
}) {
  const { value, target, mode } = props;
  const ok = mode === 'atLeast' ? value >= target : value <= target;
  const band = props.warnBand ?? 0.1;
  const close = mode === 'atLeast' ? value < target * (1 + band) : value > target * (1 - band);
  const sev: Severity = props.severity ?? (!ok ? 'fail' : close ? 'warn' : 'pass');
  const max = Math.max(value, target) * 1.18 || 1;
  return (
    <div className={`meter ${sev}`}>
      <div className="meter-row">
        <span className="meter-label">{props.label}</span>
        <span className="meter-text">{props.text}</span>
      </div>
      <div className="meter-bar">
        <div className="meter-fill" style={{ width: `${(Math.max(0, value) / max) * 100}%` }} />
        <div className="meter-target" style={{ left: `${(target / max) * 100}%` }} />
      </div>
      {props.children}
    </div>
  );
}

export function BudgetPanel({ r, d, findings }: { r: BudgetReport; d: Design; findings: Finding[] }) {
  const sev = (id: string) => findings.find((f) => f.id === id)?.severity;
  const [showBurns, setShowBurns] = useState(false);
  const [showCost, setShowCost] = useState(false);
  const [showLoads, setShowLoads] = useState(false);
  const need = r.mass.stackAtTliKg + r.mass.lasPenaltyKg;
  const returnNeed = r.dv.requiredForReturn * (1 + MISSION.returnDvMargin);
  const loc = 1 / Math.max(r.risk.lossOfCrew, 1e-9);

  return (
    <div className="budgets">
      <h4>Mass & propulsion</h4>
      <Meter severity={sev('lv-capacity')} label="Stack to TLI vs rocket" value={need} target={r.mass.lvCapacityKg} mode="atMost" warnBand={0.02}
        text={`${(need / 1000).toFixed(2)} / ${(r.mass.lvCapacityKg / 1000).toFixed(1)} t`} />
      <Meter severity={sev('dv')} label="ΔV before going home" value={r.dv.availableBeforeDeparture} target={returnNeed} mode="atLeast"
        text={r.dv.strandedAt ? 'stranded' : `${n0(r.dv.availableBeforeDeparture)} / ${n0(returnNeed)} m/s`}>
        <button className="link" onClick={() => setShowBurns(!showBurns)}>{showBurns ? 'Hide' : 'Show'} burn plan ({n0(r.dv.requiredTotal)} m/s, Isp {r.dv.isp} s)</button>
        {showBurns && (
          <table className="mini">
            <thead><tr><th>Burn</th><th>Day</th><th>ΔV</th><th>Prop.</th></tr></thead>
            <tbody>
              {r.dv.burns.map((b) => (
                <tr key={b.name} className={b.ok ? '' : 'bad'}>
                  <td>{b.name}</td>
                  <td>{b.day.toFixed(1)}</td>
                  <td>{n0(b.ok ? b.dv : b.achievedDv)}{b.ok ? '' : ` / ${n0(b.dv)}`}</td>
                  <td>{n0(b.propellantKg)} kg</td>
                </tr>
              ))}
              <tr><td>Left after return</td><td /><td>{n0(r.dv.remainingAfterReturn)}</td><td>{n0(r.dv.remainingPropellantKg)} kg</td></tr>
              {r.dv.boilOffKg > 1 && <tr className="bad"><td>Boil-off losses</td><td /><td /><td>{n0(r.dv.boilOffKg)} kg</td></tr>}
            </tbody>
          </table>
        )}
      </Meter>

      <h4>Power & thermal</h4>
      <Meter severity={sev('power')} label="Solar generation" value={r.power.generationW} target={r.power.requiredGenerationW * (1 + MISSION.powerMargin)} mode="atLeast"
        text={`${(r.power.generationW / 1000).toFixed(1)} / ${(r.power.requiredGenerationW / 1000).toFixed(1)} kW`}>
        <button className="link" onClick={() => setShowLoads(!showLoads)}>{showLoads ? 'Hide' : 'Show'} power loads ({(r.power.loadW / 1000).toFixed(2)} kW)</button>
        {showLoads && (
          <table className="mini">
            <tbody>{r.power.loads.map((l) => <tr key={l.name}><td>{l.name}</td><td>{n0(l.watts)} W</td></tr>)}</tbody>
          </table>
        )}
      </Meter>
      <Meter severity={sev('battery')} label={`Battery (${r.power.eclipseMin}-min eclipse)`} value={r.power.batteryKwh} target={r.power.batteryNeedKwh} mode="atLeast"
        text={`${r.power.batteryKwh} / ${r.power.batteryNeedKwh.toFixed(1)} kWh`} />
      <Meter severity={sev('thermal-hot')} label="Radiator capacity (hot case)" value={r.thermal.capacityW} target={r.thermal.heatLoadW} mode="atLeast" warnBand={0.15}
        text={`${(r.thermal.capacityW / 1000).toFixed(1)} / ${(r.thermal.heatLoadW / 1000).toFixed(1)} kW`} />
      <Meter severity={sev('thermal-cold')} label="Heaters (cold case)" value={d.heaterW} target={r.thermal.heaterNeedW} mode="atLeast" warnBand={0}
        text={`${n0(d.heaterW)} / ${n0(r.thermal.heaterNeedW)} W`} />

      <h4>Communications</h4>
      <Meter severity={sev('comms-earth')} label={`Earth downlink (${r.comms.earthLimitedBy}-limited)`} value={r.comms.earthRateMbps} target={MISSION.earthDownlinkMbps} mode="atLeast" warnBand={0}
        text={`${r.comms.earthRateMbps.toFixed(1)} / ${MISSION.earthDownlinkMbps} Mbps`} />
      <Meter label="Rover video via RELAY-1" value={r.comms.relayReturnMbps} target={MISSION.relayReturnMbps} mode="atLeast"
        text={`${r.comms.relayReturnMbps.toFixed(2)} / ${MISSION.relayReturnMbps} Mbps`} />
      <Meter label="Commands to rover" value={r.comms.relayForwardKbps} target={MISSION.relayForwardKbps} mode="atLeast"
        text={`${n0(r.comms.relayForwardKbps)} / ${MISSION.relayForwardKbps} kbps`} />
      <Meter severity={sev('relay-coverage')} label="Far-side coverage" value={r.comms.coverage * 100} target={MISSION.relayCoverage * 100} mode="atLeast" warnBand={0}
        text={`${Math.round(r.comms.coverage * 100)} / ${MISSION.relayCoverage * 100}%`} />
      <Meter severity={sev('relay-dv')} label="RELAY-1 ΔV" value={r.relay.dvAvailable} target={r.relay.dvRequired} mode="atLeast"
        text={`${n0(r.relay.dvAvailable)} / ${n0(r.relay.dvRequired)} m/s`} />

      <h4>Crew</h4>
      <Meter severity={sev('consumables')} label="Consumables" value={r.life.daysSupported} target={r.life.daysRequired} mode="atLeast" warnBand={0.05}
        text={`${r.life.daysSupported.toFixed(1)} / ${r.life.daysRequired.toFixed(1)} days`} />
      <Meter severity={sev('radiation')} label="Worst-case radiation dose" value={r.radiation.worstMSv} target={MISSION.doseLimitMSv} mode="atMost" warnBand={0.2}
        text={`${n0(r.radiation.worstMSv)} / ${MISSION.doseLimitMSv} mSv`} />
      <Meter severity={sev('heat-shield')} label="Heat-shield thickness" value={r.heatShield.thicknessCm} target={r.heatShield.requiredCm * MISSION.heatShieldMargin} mode="atLeast" warnBand={0.05}
        text={`${r.heatShield.thicknessCm.toFixed(1)} / ${(r.heatShield.requiredCm * MISSION.heatShieldMargin).toFixed(1)} cm`} />

      <h4>Program</h4>
      <Meter severity={sev('cost')} label="Total cost" value={r.cost.totalM} target={r.cost.capM} mode="atMost" warnBand={0.05}
        text={`$${(r.cost.totalM / 1000).toFixed(2)} / $${(r.cost.capM / 1000).toFixed(1)}B`}>
        <button className="link" onClick={() => setShowCost(!showCost)}>{showCost ? 'Hide' : 'Show'} cost breakdown</button>
        {showCost && (
          <table className="mini">
            <tbody>
              {r.cost.lines.map((l) => <tr key={l.name}><td>{l.name}</td><td>${n0(l.costM)}M</td></tr>)}
              <tr><td>Reserve ({d.costReservePct}%)</td><td>${n0(r.cost.reserveM)}M</td></tr>
            </tbody>
          </table>
        )}
      </Meter>
      <Meter severity={sev('risk')} label="Loss-of-crew risk (1 in N)" value={loc} target={270} mode="atLeast" warnBand={0}
        text={`1 in ${n0(loc)} · success ${(100 * (1 - r.risk.lossOfMission)).toFixed(1)}%`} />
    </div>
  );
}
