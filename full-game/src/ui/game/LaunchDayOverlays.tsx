/**
 * Launch-day consoles in the world: the Flight Dynamics desk and the Launch Director's count console in
 * Firing Room 1, the crew briefing and the suit-up room (with its suit leak check) in the crew quarters.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  BUILT_INS, blockers, clock, GATES, gateDone, gateOpen, lccNow, upperWindsGo, weatherNow, WHO_NAME, type CountState, type FdResult,
} from '../../game/launchday/countdown';
import { forecast, LCC_RULES, violations, type RuleId } from '../../game/launchday/weather';
import { sfx } from '../../game/sfx';
import { useGame, type Overlay } from '../../game/store';
import { dayWinds, runFlightDynamics } from '../../launch/flightDynamics';
import { setupFromCareer } from '../../launch/fromCareer';
import { STAGING_GAMMA, type AscentPlan } from '../../sim/ascent/flight';
import { windAt, type WindProfile } from '../../sim/ascent/winds';
import { LAUNCH_VEHICLES } from '../../sim/design/catalog';
import { Frame } from './Frame';

const hhmm = (utc: number) => new Date(utc).toISOString().slice(11, 16);
const local = (utc: number) => new Date(utc - 5 * 3_600_000).toISOString().slice(11, 16);

/** T-minus with the hold state, for headers. */
export function countLine(c: CountState): string {
  const t = `T-${clock(-c.t)}`;
  if (c.phase === 'scrubbed') return `${t} · SCRUBBED`;
  if (c.hold) return `${t} · HOLDING (${c.hold.kind === 'builtin' ? 'built-in' : c.hold.kind})`;
  return `${t} · counting`;
}

// ------------------------------------------------------------------ winds chart
function WindChart({ profiles }: { profiles: { w: WindProfile; color: string; label: string }[] }) {
  const W = 520, Hh = 220, maxKm = 30, maxV = 90;
  const x = (v: number) => 40 + (v / maxV) * (W - 60);
  const y = (km: number) => Hh - 24 - (km / maxKm) * (Hh - 40);
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} className="windchart" width="100%">
      <rect x={40} y={16} width={W - 60} height={Hh - 40} fill="none" stroke="#2a4258" />
      {[0, 10, 20, 30].map((km) => (
        <g key={km}>
          <line x1={40} x2={W - 20} y1={y(km)} y2={y(km)} stroke="#1b2c3c" />
          <text x={34} y={y(km) + 4} fill="#8592a8" fontSize="11" textAnchor="end">{km} km</text>
        </g>
      ))}
      {[0, 30, 60, 90].map((v) => (
        <text key={v} x={x(v)} y={Hh - 8} fill="#8592a8" fontSize="11" textAnchor="middle">{v} m/s</text>
      ))}
      {profiles.map((p) => {
        const pts: string[] = [];
        for (let km = 0; km <= maxKm; km += 0.25) {
          const [e, n] = windAt(p.w, km * 1000);
          pts.push(`${x(Math.min(maxV, Math.hypot(e, n))).toFixed(1)},${y(km).toFixed(1)}`);
        }
        return <polyline key={p.label} points={pts.join(' ')} fill="none" stroke={p.color} strokeWidth={2} />;
      })}
      {profiles.map((p, i) => (
        <text key={`l${p.label}`} x={W - 24} y={30 + i * 16} fill={p.color} fontSize="12" textAnchor="end">{p.label}</text>
      ))}
    </svg>
  );
}

// ------------------------------------------------------------------ Flight Dynamics desk
function FdDesk({ close }: { close: () => void }) {
  const g = useGame();
  const c = g.count;
  const setup = useMemo(() => setupFromCareer(useGame.getState()), []);
  const lv = setup.design.launchVehicle;
  const winds = useMemo(() => (c ? dayWinds(c.seed, c.attempt, c.month, 'forecast') : null), [c?.seed, c?.attempt, c?.month]);
  const late = useMemo(() => (c?.late ? dayWinds(c.seed, c.attempt, c.month, 'late') : null), [c?.late, c?.seed, c?.attempt, c?.month]);
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<{ plan: AscentPlan; result: FdResult } | null>(null);
  const [kick, setKick] = useState<number | null>(null);
  const [relief, setRelief] = useState<number | null>(null);
  if (!c || !winds) {
    return <Frame kicker="Firing Room 1" title="Flight Dynamics" onClose={close}><p className="muted">No countdown is running. The desk opens at call to stations.</p></Frame>;
  }
  const signed = gateDone(c, 'fd');
  const open = gateOpen(c, 'fd');
  const run = (manual: boolean) => {
    setBusy(manual ? 'Flying the check case through max-Q…' : 'Designing the pitch program: flying the 6-DOF model through the winds…');
    setTimeout(() => {
      const base = res?.plan ?? g.fdPlan ?? undefined;
      const plan = manual && base ? { ...base, kickDeg: kick ?? base.kickDeg, loadRelief: relief ?? base.loadRelief } : base;
      const r = runFlightDynamics(setup, winds, plan, manual);
      setRes(r);
      setKick(r.plan.kickDeg);
      setRelief(r.plan.loadRelief);
      setBusy(null);
    }, 40);
  };
  const shown = res?.result ?? (signed ? c.fd : null);
  const expert = g.mode === 'expert';
  return (
    <Frame kicker={`Firing Room 1 · Flight Dynamics · ${countLine(c)}`} title="Day-of-launch trajectory" wide onClose={close}>
      <p className="small">
        Window opens {hhmm(c.windowOpen)} UTC ({local(c.windowOpen)} local). {LAUNCH_VEHICLES[lv].name}. Last evening&apos;s balloon sounding is in:
        jet stream {winds.jetSpeed.toFixed(0)} m/s at {winds.jetKm.toFixed(1)} km.
      </p>
      <WindChart profiles={[{ w: winds, color: '#5ad1ff', label: 'Evening balloon' }, ...(late ? [{ w: late, color: '#ffb547', label: 'Late balloon' }] : [])]} />
      {!expert && (
        <p className="muted small">
          The rocket turns over after it clears the tower. Too steep a turn and it reaches booster separation too low; too gentle and it
          wastes propellant climbing. Winds push on it sideways: the desk designs the turn for today&apos;s winds, then flies a check case
          and compares the aerodynamic load (q·α, dynamic pressure times angle of attack) with what the structure can take.
        </p>
      )}
      <div className="btn-row">
        <button className="primary" disabled={!!busy} onClick={() => run(false)}>Design the pitch program for these winds</button>
      </div>
      {busy && <p className="muted">{busy}</p>}
      {shown && (
        <table className="data">
          <tbody>
            <tr><td>Pitch-over after the tower</td><td className="mono">{shown.kickDeg.toFixed(1)}°</td></tr>
            {Number.isFinite(shown.gammaDeg) && <tr><td>Flight-path angle at booster separation</td><td className="mono">{shown.gammaDeg.toFixed(1)}° (target {STAGING_GAMMA[lv]}°)</td></tr>}
            <tr><td>Max-Q</td><td className="mono">{(shown.maxQ / 1000).toFixed(1)} kPa</td></tr>
            <tr><td>Peak q·α</td><td className="mono">{(shown.peakQAlpha / 1000).toFixed(1)} kPa·rad (limit {(shown.qAlphaLimit / 1000).toFixed(1)})</td></tr>
            <tr><td>Structural margin</td><td className={`mono ${shown.go ? 'ok' : 'bad'}`}>{(shown.margin * 100).toFixed(0)}% · {shown.go ? 'GO' : 'NO-GO'}</td></tr>
          </tbody>
        </table>
      )}
      {res && (
        <div className="plan-grid">
          <label>Pitch-over (°)<input type="number" step={0.1} value={kick ?? res.plan.kickDeg} onChange={(e) => setKick(Number(e.target.value))} /></label>
          <label>Load relief (0–1)<input type="number" step={0.05} min={0} max={1} value={relief ?? res.plan.loadRelief} onChange={(e) => setRelief(Number(e.target.value))} /></label>
          <button disabled={!!busy} onClick={() => run(true)}>Check loads with these values</button>
        </div>
      )}
      {res && !res.result.go && <p className="bad small">NO-GO: the loads exceed the limit. Try more load relief (steering into the wind) or a gentler pitch-over; or sign it and hope the morning balloon is kinder.</p>}
      <div className="ov-actions">
        {signed ? (
          <span className="ok">Trajectory signed · upper-level winds {upperWindsGo(c) ? 'GO' : 'NO-GO'}{c.late ? ' (late balloon)' : ''}</span>
        ) : (
          <button className="primary big" disabled={!res || !!busy || !open} onClick={() => { g.signTrajectory(res!.plan, res!.result); sfx('stamp'); }}>
            {open ? 'Sign the trajectory (I-load update)' : 'Opens at T-30:00:00'}
          </button>
        )}
      </div>
    </Frame>
  );
}

// ------------------------------------------------------------------ the count
function WeatherTable({ c }: { c: CountState }) {
  const w = weatherNow(c);
  const v = violations(w, upperWindsGo(c));
  const bad = new Set<RuleId>(v.map((x) => x.rule));
  const val: Record<RuleId, string> = {
    cumulus: Number.isFinite(w.cumulusNmi) ? `${w.cumulusNmi.toFixed(0)} nmi` : 'none',
    anvil: Number.isFinite(w.anvilNmi) ? `${w.anvilNmi.toFixed(0)} nmi` : 'none',
    lightning: Number.isFinite(w.lightningMin) ? `${w.lightningMin.toFixed(0)} min ago` : 'none',
    fieldMill: `${w.fieldKvm.toFixed(1)} kV/m`,
    thickCloud: w.thickCloud ? 'present' : 'none',
    groundWinds: `${w.windKn.toFixed(0)} kn, peak ${w.peakKn.toFixed(0)}`,
    temperature: `${w.tempF.toFixed(0)} °F`,
    seaState: `${w.seaFt.toFixed(1)} ft`,
    upperWinds: (c.late ?? c.fd) ? `${(((c.late ?? c.fd)!.margin) * 100).toFixed(0)}% margin` : 'not yet assessed',
  };
  return (
    <table className="data">
      <tbody>
        {LCC_RULES.map((r) => (
          <tr key={r.id}><td>{r.name}<br /><small className="muted">{r.limit}</small></td><td className="mono">{val[r.id]}</td><td className={bad.has(r.id) ? 'bad' : 'ok'}>{bad.has(r.id) ? 'NO-GO' : 'GO'}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

export function CountPanel({ c }: { c: CountState }) {
  const next = BUILT_INS.find((b) => !c.holdsDone.includes(b.id));
  const f = forecast(c.seed, c.attempt, c.month, c.windowOpen, c.windowClose, c.utc);
  return (
    <>
      <div className="count-big">
        <div className="mono">{`T-${clock(-c.t)}`}</div>
        <div className={c.hold ? 'warnc' : 'ok'}>{c.phase === 'scrubbed' ? 'SCRUBBED' : c.hold ? c.hold.reason : 'Counting'}</div>
      </div>
      <p className="small">
        Window {hhmm(c.windowOpen)}–{hhmm(c.windowClose)} UTC ({local(c.windowOpen)}–{local(c.windowClose)} local) · now {hhmm(c.utc)} UTC · attempt {c.attempt}
        {next ? ` · next planned hold at T-${clock(-next.t)}` : ''} · LWO forecast {f.goPct}% GO
        {c.costM > 0 ? ` · scrubs so far $${c.costM.toFixed(1)}M` : ''}
      </p>
      <h3>Crew</h3>
      <ul className="checks">
        {GATES.map((g) => {
          const done = gateDone(c, g.id);
          const open = gateOpen(c, g.id);
          return <li key={g.id} className={done ? 'ok' : open ? 'warnc' : 'muted'}>{done ? '✔' : open ? '▶' : '·'} {g.label} <small className="muted">(due T-{clock(-g.due)})</small></li>;
        })}
      </ul>
      <h3>Launch commit criteria: weather now</h3>
      <WeatherTable c={c} />
      {c.hold?.id === 'h10' && blockers(c).length > 0 && <p className="bad small">Holding for: {blockers(c).join('; ')}</p>}
      <h3>Voice loop</h3>
      <div className="lh-log">
        {c.log.slice(-14).map((l, i) => <div key={i}><span className="mono">T-{clock(-l.t)}</span> <b>{WHO_NAME[l.who]}:</b> {l.text}</div>)}
      </div>
    </>
  );
}

function CountConsole({ close }: { close: () => void }) {
  const c = useGame((s) => s.count);
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((x) => x + 1), 500);
    return () => clearInterval(id);
  }, []);
  return (
    <Frame kicker="Firing Room 1 · Launch Director" title="Countdown status" wide onClose={close}>
      {c ? <CountPanel c={c} /> : <p className="muted">No countdown is running.</p>}
    </Frame>
  );
}

// ------------------------------------------------------------------ crew briefing
function CrewBrief({ close }: { close: () => void }) {
  const g = useGame();
  const c = g.count;
  if (!c) return <Frame kicker="Crew quarters" title="Crew briefing" onClose={close}><p className="muted">No countdown is running.</p></Frame>;
  const f = forecast(c.seed, c.attempt, c.month, c.windowOpen, c.windowClose, c.utc);
  const open = gateOpen(c, 'brief');
  const v = lccNow(c);
  return (
    <Frame kicker={`Crew quarters · ${countLine(c)}`} title="Launch-morning briefing" wide onClose={close}>
      <h3>Weather (Launch Weather Officer)</h3>
      <p>{f.goPct}% chance of acceptable weather for the {hhmm(c.windowOpen)}–{hhmm(c.windowClose)} UTC window. {f.concerns.length ? `Watching: ${f.concerns.map((x) => LCC_RULES.find((r) => r.id === x)!.name.toLowerCase()).join(', ')}.` : 'No concerns.'} Right now: {weatherNow(c).sky}{v.length ? `; ${v.map((x) => x.text).join(', ')}` : ''}.</p>
      <h3>Trajectory (Flight Dynamics)</h3>
      <p>{c.fd ? `Pitch-over ${c.fd.kickDeg.toFixed(1)}°, structural margin ${(c.fd.margin * 100).toFixed(0)}%. A late balloon goes up at T-4:45 and the desk re-runs the loads.` : 'Not signed yet.'}</p>
      <h3>Your day</h3>
      <ul className="checks">
        {GATES.filter((x) => !gateDone(c, x.id)).map((x) => <li key={x.id}>{x.label} <small className="muted">by T-{clock(-x.due)}</small></li>)}
      </ul>
      <h3>Abort modes</h3>
      <ul>
        <li><b>On the pad and through the first minutes:</b> the launch abort system pulls the crew module away; parachutes into the Atlantic.</li>
        <li><b>After the abort tower is jettisoned:</b> the service module separates the spacecraft for entry, or burns to orbit when there is enough energy.</li>
        <li><b>Late in the ascent:</b> abort to orbit on the service-module engine.</li>
      </ul>
      <div className="ov-actions">
        {gateDone(c, 'brief')
          ? <span className="ok">Briefing done.</span>
          : <button className="primary big" disabled={!open} onClick={() => { g.doGate('brief'); sfx('ok'); close(); }}>{open ? 'Briefing complete' : 'The briefing is at T-7:45:00'}</button>}
      </div>
    </Frame>
  );
}

// ------------------------------------------------------------------ suit leak check (also used in the seat)
const LEAK_LIMIT = 0.07;

/**
 * Close the visor, pressurize to 4.3 psid, hold, read the decay. Any seal left open (visor, wrist rings,
 * the neck ring) leaks: the check fails and points at the seals to look at.
 */
export function SuitLeakCheck({ seals, onPass, onFail }: { seals: { id: string; label: string; ok: boolean }[]; onPass: () => void; onFail?: (why: string) => void }) {
  const [visor, setVisor] = useState(false);
  const [p, setP] = useState(0);
  const [phase, setPhase] = useState<'prep' | 'press' | 'hold' | 'pass' | 'fail'>('prep');
  const [decay, setDecay] = useState(0);
  const leaks = [...seals.filter((s) => !s.ok).map((s) => s.label), ...(visor ? [] : ['visor'])];
  useEffect(() => {
    if (phase !== 'press') return;
    const id = setInterval(() => setP((x) => Math.min(4.6, x + 0.15)), 80);
    return () => clearInterval(id);
  }, [phase]);
  useEffect(() => {
    if (phase !== 'hold') return;
    let t = 0;
    const rate = leaks.length ? 0.3 + 0.25 * leaks.length : 0.02 + Math.random() * 0.03;
    const id = setInterval(() => {
      t += 1;
      setP((x) => Math.max(0, x - rate / 6));
      setDecay(rate);
      if (t >= 6) {
        clearInterval(id);
        if (rate <= LEAK_LIMIT) {
          setPhase('pass');
          sfx('ok');
          onPass();
        } else {
          setPhase('fail');
          sfx('fail');
          onFail?.(`decay ${rate.toFixed(2)} psi/min (limit ${LEAK_LIMIT})`);
        }
      }
    }, 300);
    return () => clearInterval(id);
  }, [phase]);
  return (
    <div className="leakcheck">
      <div className="mono gauge">Suit {p.toFixed(2)} psid {phase === 'hold' || phase === 'pass' || phase === 'fail' ? `· decay ${decay.toFixed(2)} psi/min` : ''}</div>
      <div className="btn-row wrap">
        <button className={visor ? 'on' : ''} disabled={phase !== 'prep'} onClick={() => { setVisor(!visor); sfx('snap'); }}>{visor ? 'Visor closed and locked' : 'Close and lock the visor'}</button>
        <button disabled={phase !== 'prep'} onMouseDown={() => setPhase('press')}>Pressurize (to 4.3 psid)</button>
        <button disabled={phase !== 'press' || p < 4.2} onClick={() => setPhase('hold')}>Valve closed: hold and read the decay</button>
      </div>
      {phase === 'press' && p >= 4.6 && <p className="warnc small">Over 4.5 psid: the relief valve cracks. Hold at 4.3.</p>}
      {phase === 'fail' && (
        <div className="bad small">
          FAIL: the suit is leaking. Check {leaks.join(', ')}.
          <div className="btn-row"><button onClick={() => { setPhase('prep'); setP(0); setVisor(false); }}>Vent and try again</button></div>
        </div>
      )}
      {phase === 'pass' && <p className="ok small">PASS: decay {decay.toFixed(2)} psi/min, under the {LEAK_LIMIT} limit.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ suit-up room
const DON = [
  { id: 'lcvg', label: 'Liquid cooling and ventilation garment', seal: false },
  { id: 'suit', label: 'Pressure suit: legs, torso, zip the entry', seal: false },
  { id: 'cap', label: 'Comm cap and biomedical sensors', seal: false },
  { id: 'neck', label: 'Helmet on: lock the neck ring', seal: true },
  { id: 'gloves', label: 'Gloves on: lock both wrist rings', seal: true },
  { id: 'boots', label: 'Boots laced, suit straps adjusted', seal: false },
];

function SuitUp({ close }: { close: () => void }) {
  const g = useGame();
  const c = g.count;
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (!c) return <Frame kicker="Crew quarters" title="Suit-up room" onClose={close}><p className="muted">No countdown is running.</p></Frame>;
  const open = gateOpen(c, 'suit');
  const allOn = DON.filter((d) => !d.seal).every((d) => done[d.id]);
  const guided = g.mode === 'guided';
  const doStep = (id: string) => {
    setBusy(id);
    setTimeout(() => {
      setDone((x) => ({ ...x, [id]: true }));
      setBusy(null);
      sfx(DON.find((d) => d.id === id)!.seal ? 'snap' : 'tape');
    }, 900);
  };
  return (
    <Frame kicker={`Suit-up room · ${countLine(c)}`} title="Suit up" onClose={close}>
      {gateDone(c, 'suit') ? <p className="ok">Suited and leak-checked. Walk out to the Astrovan.</p> : !open ? <p className="muted">The suit technicians start at T-5:45:00, after the crew briefing.</p> : (
        <>
          <p className="small">The suit technicians help you in. {guided ? 'Lock every seal: the leak check finds any you miss.' : ''}</p>
          <ul className="checks">
            {DON.map((d) => (
              <li key={d.id} className={done[d.id] ? 'ok' : ''}>
                {done[d.id] ? '✔' : '·'} {d.label}{' '}
                {!done[d.id] && <button disabled={!!busy} onClick={() => doStep(d.id)}>{busy === d.id ? '…' : d.seal ? 'Lock' : 'Done'}</button>}
              </li>
            ))}
          </ul>
          {allOn && (
            <>
              <h3>Suit leak check</h3>
              <SuitLeakCheck
                seals={DON.filter((d) => d.seal).map((d) => ({ id: d.id, label: d.id === 'neck' ? 'the neck ring' : 'the wrist rings', ok: !!done[d.id] }))}
                onPass={() => { useGame.setState({ outfit: 'ocss' }); g.doGate('suit'); }}
              />
            </>
          )}
        </>
      )}
    </Frame>
  );
}

export function LaunchDayOverlay({ o, close }: { o: Overlay; close: () => void }) {
  switch (o.kind) {
    case 'fd': return <FdDesk close={close} />;
    case 'count': return <CountConsole close={close} />;
    case 'crewbrief': return <CrewBrief close={close} />;
    case 'suitup': return <SuitUp close={close} />;
    default: return null;
  }
}
