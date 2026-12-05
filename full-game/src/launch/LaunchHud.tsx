import { useEffect, useMemo, useState } from 'react';
import { useGame } from '../game/store';
import { fillDraft } from '../game/draft';
import { ABORT_NAMES, type AbortMode } from '../sim/ascent/abort';
import { FAILURE_NAMES, STAGING_GAMMA, type FailureKind } from '../sim/ascent/flight';
import { spacecraftFromDesign } from '../sim/ascent/stack';
import { VEHICLES } from '../sim/ascent/vehicles';
import { LAUNCH_VEHICLES, type LaunchVehicleId } from '../sim/design/catalog';
import { ORION_REFERENCE, type Design } from '../sim/design/design';
import { useUi } from '../state/store';
import { CAMERA_NAMES, launch, setupSpacecraft, useLaunch, weatherNotes, type CameraMode, type LaunchSetup } from './launchState';
import { pathAt, TILT_LIMIT } from './rollout';
import { beginLaunchDay } from './countDriver';
import { CrewDayHud } from './CrewDayHud';

const met = (t: number) => {
  const s = Math.abs(t);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return `T${t < 0 ? '−' : '+'} ${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

function Bar({ value, max, mark, warn }: { value: number; max: number; mark?: number; warn?: number }) {
  const f = Math.max(0, Math.min(1, value / max));
  return (
    <div className="lbar">
      <div className={`lbar-fill ${warn !== undefined && value > warn ? 'hot' : ''}`} style={{ width: `${f * 100}%` }} />
      {mark !== undefined && <div className="lbar-mark" style={{ left: `${Math.min(1, mark / max) * 100}%` }} />}
    </div>
  );
}

// ------------------------------------------------------------------ simulator setup (title → ascent simulator)
function SimulatorSetup() {
  const begin = useLaunch((s) => s.begin);
  const setScreen = useUi((s) => s.setScreen);
  const draft = useGame((s) => s.draft);
  const started = useGame((s) => s.started);
  const mine = useMemo(() => {
    try {
      return started ? fillDraft(draft) : null;
    } catch {
      return null;
    }
  }, [draft, started]);
  const [base, setBase] = useState<'ref' | 'mine'>('ref');
  const [vehicle, setVehicle] = useState<LaunchVehicleId>('sls_b1');
  const [mode, setMode] = useState<'guided' | 'expert'>('guided');
  const [failure, setFailure] = useState<FailureKind | 'none'>('none');
  const [failT, setFailT] = useState(60);
  const [month, setMonth] = useState(1);
  const [hour, setHour] = useState(19);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6));
  const [rollFirst, setRollFirst] = useState(false);
  const go = () => {
    const design: Design = { ...(base === 'mine' && mine ? mine : ORION_REFERENCE), launchVehicle: vehicle };
    const setup: LaunchSetup = {
      source: 'simulator', mode, design, cgOffset: [0, 0], seed, month,
      utcMs: Date.UTC(2027, month - 1, 12, hour, 0, 0),
      failures: failure === 'none' ? [] : [{ kind: failure, t: failT, engine: 1, magnitude: failure === 'underperform' ? 0.07 : failure === 'imuDrift' ? 0.5 : undefined }],
      defects: [],
    };
    begin(setup, rollFirst ? 'rollout' : 'brief');
  };
  const sc = spacecraftFromDesign({ ...(base === 'mine' && mine ? mine : ORION_REFERENCE), launchVehicle: vehicle });
  const stackKg = sc.cmKg + sc.smDryKg + sc.smPropKg;
  return (
    <div className="launch-setup panel">
      <div className="kicker">Ascent simulator · instructor station</div>
      <h2>Configure a training run</h2>
      <label>Spacecraft
        <select value={base} onChange={(e) => setBase(e.target.value as 'ref' | 'mine')}>
          <option value="ref">Orion-class reference</option>
          {mine && <option value="mine">My design (from the integration center)</option>}
        </select>
      </label>
      <label>Launch vehicle
        <select value={vehicle} onChange={(e) => setVehicle(e.target.value as LaunchVehicleId)}>
          {(Object.keys(VEHICLES) as LaunchVehicleId[]).map((id) => <option key={id} value={id}>{LAUNCH_VEHICLES[id].name}</option>)}
        </select>
      </label>
      <p className="muted small">Spacecraft {(stackKg / 1000).toFixed(1)} t{sc.lasKg ? ` + abort system ${(sc.lasKg / 1000).toFixed(1)} t` : ''}. {LAUNCH_VEHICLES[vehicle].name}: {(LAUNCH_VEHICLES[vehicle].leoKg / 1000).toFixed(0)} t to low orbit.</p>
      <label>Mode
        <select value={mode} onChange={(e) => setMode(e.target.value as 'guided' | 'expert')}>
          <option value="guided">Guided (explanations, automatic flight)</option>
          <option value="expert">Expert (manual override: M, then W/S A/D Q/E, Z/X throttle)</option>
        </select>
      </label>
      <label>Inject a failure
        <select value={failure} onChange={(e) => setFailure(e.target.value as FailureKind | 'none')}>
          <option value="none">None</option>
          {(Object.keys(FAILURE_NAMES) as FailureKind[]).map((k) => <option key={k} value={k}>{FAILURE_NAMES[k]}</option>)}
        </select>
      </label>
      {failure !== 'none' && failure !== 'upperIgnition' && (
        <label>At T+ {failT} s
          <input type="range" min={5} max={480} value={failT} onChange={(e) => setFailT(Number(e.target.value))} />
        </label>
      )}
      <label>Month (winds aloft season)
        <input type="range" min={1} max={12} value={month} onChange={(e) => setMonth(Number(e.target.value))} /> <span className="mono">{month}</span>
      </label>
      <label>Launch time (UTC; Cape local = UTC−5)
        <input type="range" min={0} max={23} value={hour} onChange={(e) => setHour(Number(e.target.value))} /> <span className="mono">{String(hour).padStart(2, '0')}:00</span>
      </label>
      <label>Weather seed <input className="mono" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 0)} /></label>
      <label className="check"><input type="checkbox" checked={rollFirst} onChange={(e) => setRollFirst(e.target.checked)} /> Start with the rollout to the pad</label>
      <div className="btn-row">
        <button className="ghost" onClick={() => setScreen('title')}>Back</button>
        <button className="primary" onClick={go}>To the pad</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ career: rolled out, on to the countdown
function RolledOut() {
  const go = () => {
    beginLaunchDay();
    useUi.getState().setScreen('world');
  };
  return (
    <div className="launch-brief panel">
      <div className="kicker">Pad · rollout complete</div>
      <h2>The rocket is on the pad</h2>
      <p className="small">
        Next comes the launch countdown, from call to stations about two days before the window to liftoff. Flight Dynamics designs the
        trajectory against the winds the evening before; the crew rests, is briefed, suits up and rides the Astrovan to the pad on launch
        morning.
      </p>
      <div className="btn-row"><button className="primary" onClick={go}>Call to stations: to the Launch Control Center</button></div>
    </div>
  );
}

// ------------------------------------------------------------------ launch-day briefing and the ascent plan
function Briefing() {
  const s = useLaunch();
  const setup = s.setup!;
  const plan = s.plan!;
  const winds = s.winds!;
  const v = VEHICLES[setup.design.launchVehicle];
  const sc = setupSpacecraft(setup);
  const notes = weatherNotes(winds);
  const expert = setup.mode === 'expert';
  const date = new Date(setup.utcMs);
  const siteIncidents = useGame((g) => g.site.incidents);
  return (
    <div className="launch-brief panel">
      <div className="kicker">Launch day · {v.name} · {date.toISOString().slice(0, 10)} {date.toISOString().slice(11, 16)} UTC</div>
      <h2>Ascent plan</h2>
      <p className="small">
        Spacecraft {(sc.cmKg + sc.smDryKg + sc.smPropKg).toLocaleString('en-US', { maximumFractionDigits: 0 })} kg{sc.lasKg ? `, launch abort system ${sc.lasKg.toLocaleString('en-US')} kg` : ', no abort system'}.
        {' '}Insertion {plan.insertion.perigeeKm} × {plan.insertion.apogeeKm} km at {plan.insertion.cutoffKm} km, then a perigee raise to {plan.parkingPerigeeKm} km.
      </p>
      {setup.loaded && (
        <p className="small">
          Loaded at the launch site: <b>{setup.loaded.propKg.toLocaleString('en-US', { maximumFractionDigits: 0 })} kg</b> of usable propellant
          {setup.loaded.strandedKg > 1 ? <>; <span className="bad">{setup.loaded.strandedKg.toFixed(0)} kg stranded</span> by an off-ratio load rides along as dead mass</> : ''}.
        </p>
      )}
      {setup.source === 'career' && siteIncidents.length > 0 && (
        <>
          <h3>Launch-site record</h3>
          <ul className="checks">{siteIncidents.map((i, k) => <li key={k} className="bad">! {i}</li>)}</ul>
        </>
      )}
      <h3>Weather: this morning&apos;s balloon soundings</h3>
      <ul className="checks">
        {notes.map((n) => <li key={n.text} className={n.ok ? 'ok' : 'bad'}>{n.ok ? '✔' : '!'} {n.text}</li>)}
      </ul>
      <h3>Flight dynamics</h3>
      {s.busy ? <p className="muted">{s.busy}</p> : s.design && (
        <p className="small">
          Pitch-over <b>{plan.kickDeg.toFixed(1)}°</b> after the tower, flown through today&apos;s winds, reaches booster separation at a
          {' '}{s.design.gammaDeg.toFixed(1)}° flight-path angle and {s.design.altitudeKm.toFixed(0)} km (target {STAGING_GAMMA[setup.design.launchVehicle]}°). Predicted max-Q {(s.design.maxQ / 1000).toFixed(1)} kPa.
        </p>
      )}
      {!expert && (
        <p className="muted small">
          A steeper climb wastes propellant fighting gravity; a flatter one spends longer in thick air and reaches booster separation too low,
          where the core stage alone cannot climb out. The team chose the pitch-over angle that threads between the two in today&apos;s winds.
        </p>
      )}
      {expert && (
        <div className="plan-grid">
          <label>Azimuth (°)<input type="number" step={1} value={plan.azimuthDeg} onChange={(e) => s.setPlan({ azimuthDeg: Number(e.target.value) })} /></label>
          <label>Pitch-over (°)<input type="number" step={0.1} value={plan.kickDeg} onChange={(e) => s.setPlan({ kickDeg: Number(e.target.value) })} /></label>
          <label>g limit<input type="number" step={0.1} value={plan.gLimit} onChange={(e) => s.setPlan({ gLimit: Number(e.target.value) })} /></label>
          <label>Load relief<input type="number" step={0.1} min={0} max={1} value={plan.loadRelief} onChange={(e) => s.setPlan({ loadRelief: Number(e.target.value) })} /></label>
          <label>Insertion apogee (km)<input type="number" step={10} value={plan.insertion.apogeeKm} onChange={(e) => s.setPlan({ insertion: { ...plan.insertion, apogeeKm: Number(e.target.value) } })} /></label>
          <label>Parking perigee (km)<input type="number" step={5} value={plan.parkingPerigeeKm} onChange={(e) => s.setPlan({ parkingPerigeeKm: Number(e.target.value) })} /></label>
          <button onClick={() => s.redesign()} disabled={!!s.busy}>Redesign for the winds</button>
        </div>
      )}
      <div className="btn-row">
        <button className="ghost" onClick={() => useUi.getState().setScreen(setup.source === 'career' ? 'world' : 'title')}>Leave</button>
        <button className="primary" disabled={!!s.busy} onClick={() => s.startCount()}>Start the terminal count</button>
      </div>
      <p className="muted small">Keys: 1–7 cameras · Space pause · A abort{expert ? ' · M manual control' : ''} · drag to look/orbit, wheel to zoom.</p>
    </div>
  );
}

// ------------------------------------------------------------------ rollout HUD
const ROLL_CAMS: CameraMode[] = ['chase', 'tracker', 'pad', 'onboard'];
const CARRIER: Record<'crawler' | 'te' | 'rail', string> = {
  crawler: 'Crawler-Transporter 2 carrying Mobile Launcher 1',
  te: 'Transporter-erector from the hangar',
  rail: 'Mobile launch platform on its rails',
};
const hhmm = (t: number) => `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;

function RolloutHud() {
  const roll = useLaunch((s) => s.roll);
  const camera = useLaunch((s) => s.camera);
  const warp = useLaunch((s) => s.warp);
  const paused = useLaunch((s) => s.paused);
  const setup = useLaunch((s) => s.setup)!;
  const { setCamera, setWarp, togglePause } = useLaunch.getState();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const i = Number(e.key);
      if (i >= 1 && i <= ROLL_CAMS.length) setCamera(ROLL_CAMS[i - 1]);
      if (e.code === 'Space') togglePause();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [setCamera, togglePause]);
  if (!roll) return null;
  const p = roll.path;
  const expert = setup.mode === 'expert';
  const toGo = Math.max(0, p.length - roll.s);
  const onRamp = roll.s > p.rampStart && p.kind !== 'rail';
  // grade under the carrier (the ramp eases in and out over its vertical curves)
  const grade = roll.phase === 'drive' ? Math.tan(pathAt(p, roll.s).slope) * 100 : 0;
  const tiltMin = Math.abs(roll.tilt) * 60;
  const phase = roll.hold > 0
    ? `Stopped · ${(roll.hold / 3600).toFixed(1)} h to go on the hold`
    : roll.phase === 'drive' ? (onRamp ? 'Climbing the pad ramp' : roll.v > 0.01 ? 'Rolling to the pad' : 'Ready to roll')
      : roll.phase === 'erect' ? 'Raising the rocket vertical'
        : roll.phase === 'setdown' ? 'Lowering the launcher onto the pad mounts' : 'Hard-down on the pad';
  return (
    <div className="hud launch-hud">
      <div className="lh-top">
        <div className="lh-clock">Rollout {hhmm(roll.t)}</div>
        <div className="lh-phase">{phase}</div>
        <div className="lh-sub">{LAUNCH_VEHICLES[setup.design.launchVehicle].name} · {CARRIER[p.kind]} · {CAMERA_NAMES[camera]}</div>
      </div>
      <div className="lh-left panel">
        <div className="lh-row"><span>SPEED</span><b>{roll.v.toFixed(2)} m/s · {(roll.v * 2.237).toFixed(2)} mph</b></div>
        <Bar value={roll.v} max={p.vmax * 1.1} mark={p.vmax} />
        <div className="lh-row"><span>DISTANCE</span><b>{(roll.s / 1000).toFixed(2)} / {(p.length / 1000).toFixed(2)} km</b></div>
        <div className="lh-row"><span>TO GO</span><b>{toGo < 1000 ? `${toGo.toFixed(0)} m` : `${(toGo / 1000).toFixed(2)} km`}</b></div>
        <div className="lh-row"><span>GRADE</span><b>{grade.toFixed(1)}%</b></div>
        {p.kind === 'crawler' && (
          <>
            <div className="lh-row"><span>STACK TILT</span><b className={tiltMin > 10 ? 'bad' : ''}>{tiltMin.toFixed(1)}′ (limit 10′)</b></div>
            <Bar value={tiltMin} max={TILT_LIMIT * 60 * 3} mark={TILT_LIMIT * 60} warn={TILT_LIMIT * 60} />
            <div className="lh-row"><span>JEL LEVEL</span><b>{roll.level.toFixed(2)}°</b></div>
            <div className="lh-row"><span>OFF CENTRELINE</span><b className={Math.abs(roll.lateral) > 1 ? 'bad' : ''}>{roll.lateral >= 0 ? 'R' : 'L'} {Math.abs(roll.lateral).toFixed(2)} m</b></div>
            <Bar value={Math.abs(roll.lateral)} max={1.5} mark={1} warn={1} />
            {roll.phase !== 'drive' && <div className="lh-row"><span>SET-DOWN</span><b>{(roll.setDown * 100).toFixed(0)}%</b></div>}
          </>
        )}
        {p.kind === 'te' && <div className="lh-row"><span>ERECTOR</span><b>{roll.erect.toFixed(1)}°</b></div>}
      </div>
      <div className="lh-right panel">
        {expert ? (
          <>
            <h3>You are driving</h3>
            <p className="small">
              W / S speed up and slow down{p.kind === 'crawler' ? ' · A / D steer back to the centreline · Q / E level the launcher with the JEL cylinders' : ''}
              {p.kind === 'te' ? ' · hold R at the pad to raise the rocket' : ''}.
            </p>
            {p.kind === 'crawler' && <p className="muted small">The crawlerway drifts you off the line, and on the ramp the crawler pitches up 2.6°: level the launcher as you climb, or the stack tilts past its limit.</p>}
          </>
        ) : (
          <>
            <h3>Guided</h3>
            <p className="small">
              {p.kind === 'crawler'
                ? 'The crawler drives at up to 1 mph, steering on the laser guidance and leveling the launcher with its jacking, equalization and leveling (JEL) cylinders, so the stack stays within ±10 arcminutes of vertical even on the 5% ramp.'
                : p.kind === 'te' ? 'The transporter-erector carries the rocket horizontal up the ramp, docks to the launch mount and raises it vertical.'
                  : 'The platform rides its rails from the Vertical Integration Facility to the pad and locks onto its mounts.'}
            </p>
          </>
        )}
        <h3>Record</h3>
        {roll.incidents.length ? (
          <ul className="checks">{roll.incidents.map((i, k) => <li key={k} className="bad">! {i}</li>)}</ul>
        ) : <p className="muted small">Nominal so far.</p>}
      </div>
      <div className="lh-controls">
        {ROLL_CAMS.map((c, i) => <button key={c} className={camera === c ? 'on' : ''} onClick={() => setCamera(c)}>{i + 1} {CAMERA_NAMES[c].split(':')[0].split(' (')[0]}</button>)}
        <span className="sep" />
        <button onClick={togglePause}>{paused ? 'Resume' : 'Pause'}</button>
        {[1, 10, 50, 200, 1000].map((w) => <button key={w} className={warp === w ? 'on' : ''} onClick={() => setWarp(w)}>{w}×</button>)}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ flight HUD
const CAMS: CameraMode[] = ['auto', 'pad', 'tower', 'tracker', 'chase', 'onboard', 'cockpit'];

function FlightHud() {
  const tel = useLaunch((s) => s.tel);
  const stage = useLaunch((s) => s.stage);
  const count = useLaunch((s) => s.count);
  const camera = useLaunch((s) => s.camera);
  const callouts = useLaunch((s) => s.callouts);
  const events = useLaunch((s) => s.events);
  const warp = useLaunch((s) => s.warp);
  const paused = useLaunch((s) => s.paused);
  const setup = useLaunch((s) => s.setup)!;
  const { setCamera, setWarp, togglePause, abort } = useLaunch.getState();
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const i = Number(e.key);
      if (i >= 1 && i <= 7) setCamera(CAMS[i - 1]);
      if (e.code === 'Space') togglePause();
      if (e.code === 'KeyA' && !launch.sim?.manual.active) setConfirm((c) => !c);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [setCamera, togglePause]);

  const t = stage === 'count' ? count : tel?.t ?? count;
  const coasting = tel && (tel.phase === 'coast' || tel.phase === 'orbit');
  const warps = coasting ? [1, 10, 50, 200] : [1, 2, 4];
  const lastEvent = events[events.length - 1];
  return (
    <div className="hud launch-hud">
      <div className="lh-top">
        <div className="lh-clock">{met(t)}</div>
        <div className="lh-phase">{tel ? tel.guidance.mode : 'Terminal count'}{tel?.manual ? ' · MANUAL' : ''}</div>
        <div className="lh-sub">{LAUNCH_VEHICLES[setup.design.launchVehicle].name} · {CAMERA_NAMES[camera]}</div>
      </div>
      {tel && (
        <div className="lh-left panel">
          <div className="lh-row"><span>ALT</span><b>{(tel.altitude / 1000).toFixed(tel.altitude < 10_000 ? 2 : 1)} km</b></div>
          <div className="lh-row"><span>SPEED</span><b>{tel.groundSpeed.toFixed(0)} m/s</b></div>
          <div className="lh-row"><span>INERTIAL</span><b>{tel.speed.toFixed(0)} m/s</b></div>
          <div className="lh-row"><span>DOWNRANGE</span><b>{(tel.downrange / 1000).toFixed(0)} km</b></div>
          <div className="lh-row"><span>MACH</span><b>{tel.mach.toFixed(2)}</b></div>
          <div className="lh-row"><span>Q</span><b>{(tel.q / 1000).toFixed(1)} kPa</b></div>
          <Bar value={tel.q} max={45_000} mark={tel.maxQ} />
          <div className="lh-row"><span>ACCEL</span><b>{tel.g.toFixed(2)} g</b></div>
          <Bar value={tel.g} max={5} mark={setup.design ? 4 : undefined} warn={4} />
          <div className="lh-row"><span>q·α</span><b>{((tel.qAlpha / tel.qAlphaLimit) * 100).toFixed(0)}%</b></div>
          <Bar value={tel.qAlpha} max={tel.qAlphaLimit * 1.5} mark={tel.qAlphaLimit} warn={tel.qAlphaLimit} />
          <div className="lh-row"><span>THROTTLE</span><b>{(tel.throttle * 109).toFixed(0)}%</b></div>
          <div className="lh-row"><span>PITCH / HDG</span><b>{tel.pitchDeg.toFixed(1)}° / {tel.headingDeg.toFixed(0)}°</b></div>
        </div>
      )}
      {tel && (
        <div className="lh-right panel">
          <h3>Stages</h3>
          {tel.stages.map((s) => (
            <div key={s.name} className="lh-stage">
              <div className="lh-row"><span>{s.name}</span><b className={s.state === 'burning' ? 'pass' : ''}>{s.state}</b></div>
              <Bar value={s.propPct} max={100} />
            </div>
          ))}
          <h3>Guidance</h3>
          <div className="lh-row"><span>Mode</span><b>{tel.guidance.mode}</b></div>
          {tel.guidance.mode === 'Closed loop' && <div className="lh-row"><span>Time to cutoff</span><b>{tel.guidance.tgo.toFixed(0)} s</b></div>}
          {tel.guidance.short && <div className="lh-row bad"><span>Shortfall</span><b>{tel.guidance.shortfall.toFixed(0)} m/s</b></div>}
          {tel.altitude > 60_000 && (
            <div className="lh-row"><span>Orbit</span><b>{tel.orbit.perigeeKm.toFixed(0)} × {Number.isFinite(tel.orbit.apogeeKm) ? tel.orbit.apogeeKm.toFixed(0) : '∞'} km</b></div>
          )}
          <h3>Abort modes</h3>
          {(Object.keys(ABORT_NAMES) as AbortMode[]).map((m) => (
            <div key={m} className={`lh-abort ${tel.abortModes[m] ? 'on' : ''}`}>{tel.abortModes[m] ? '■' : '□'} {ABORT_NAMES[m]}</div>
          ))}
          <div className="lh-row small"><span>Spacecraft Δv / to orbit</span><b>{tel.scDv.toFixed(0)} / {tel.atoDv.toFixed(0)} m/s</b></div>
        </div>
      )}
      <div className="lh-callouts">
        {callouts.slice(-4).map((c, i) => (
          <div key={`${c.t}-${i}`} className="lh-call"><span className="mono">{met(c.t)}</span> <b>{c.who}:</b> {c.text}</div>
        ))}
        {lastEvent?.cause && <div className="lh-call warn">{lastEvent.cause}</div>}
      </div>
      <div className="lh-controls">
        {CAMS.map((c, i) => <button key={c} className={camera === c ? 'on' : ''} onClick={() => setCamera(c)}>{i + 1} {CAMERA_NAMES[c].split(':')[0].split(' (')[0]}</button>)}
        <span className="sep" />
        <button onClick={togglePause}>{paused ? 'Resume' : 'Pause'}</button>
        {warps.map((w) => <button key={w} className={warp === w ? 'on' : ''} onClick={() => setWarp(w)}>{w}×</button>)}
        <span className="sep" />
        <button className="danger" onClick={() => setConfirm(true)} disabled={!tel || !Object.values(tel.abortModes).some(Boolean)}>ABORT (A)</button>
      </div>
      {confirm && tel && (
        <div className="lh-confirm panel">
          <h3>Abort the ascent?</h3>
          {(Object.keys(ABORT_NAMES) as AbortMode[]).filter((m) => tel.abortModes[m]).map((m) => (
            <button key={m} className="danger" onClick={() => { abort(m); setConfirm(false); }}>{ABORT_NAMES[m]}</button>
          ))}
          <button className="ghost" onClick={() => setConfirm(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ after the flight
function Summary() {
  const setup = useLaunch((s) => s.setup)!;
  const sim = launch.sim!;
  const tel = sim.telemetry();
  const a = sim.abort;
  let title: string;
  let verdict: 'go' | 'nogo';
  if (sim.phase === 'orbit') {
    title = `Parking orbit: ${tel.orbit.perigeeKm.toFixed(0)} × ${tel.orbit.apogeeKm.toFixed(0)} km, ${tel.orbit.inclinationDeg.toFixed(2)}°`;
    verdict = 'go';
  } else if (a?.outcome === 'orbit') {
    title = 'Abort to orbit: the crew is safe in a low orbit; the lunar mission is lost';
    verdict = 'nogo';
  } else if (a && (a.outcome === 'safe' || a.outcome === 'land')) {
    title = a.outcome === 'safe' ? 'Abort: crew recovered from the Atlantic' : 'Abort: hard landing on land, crew survived';
    verdict = 'nogo';
  } else if (a?.outcome === 'injured') {
    title = 'Abort: crew recovered, injured by the loads';
    verdict = 'nogo';
  } else {
    title = 'Loss of crew';
    verdict = 'nogo';
  }
  const upper = sim.stages.find((s) => s.def.role === 'upper')!;
  const left = upper.prop.reduce((x, y) => x + y, 0);
  const defects = sim.events.filter((e) => e.kind === 'defect');
  const restart = () => {
    const s = useLaunch.getState();
    s.begin({ ...setup });
  };
  const back = () => {
    const g = useGame.getState();
    if (setup.source === 'career') {
      g.recordFlight({ outcome: sim.phase === 'orbit' ? 'orbit' : a?.outcome ?? 'lost', perigeeKm: tel.orbit.perigeeKm, apogeeKm: tel.orbit.apogeeKm, upperPropKg: left, maxG: tel.maxG, maxQ: tel.maxQ });
      useUi.getState().setScreen('world');
    } else useUi.getState().setScreen('title');
  };
  return (
    <div className="launch-summary panel">
      <div className="kicker">Post-flight</div>
      <h2>{title}</h2>
      <div className={`verdict-big ${verdict}`}>{verdict === 'go' ? 'Ready for translunar injection' : 'Mission not continued'}</div>
      <table className="data">
        <tbody>
          <tr><td>Max-Q</td><td>{(tel.maxQ / 1000).toFixed(1)} kPa at {met(tel.maxQAt)}</td></tr>
          <tr><td>Peak acceleration</td><td>{tel.maxG.toFixed(2)} g (crew limit 4 g)</td></tr>
          {a && <tr><td>Abort peak load</td><td>{a.peakG.toFixed(1)} g</td></tr>}
          {a?.landing && <tr><td>Landing</td><td>{a.landing.latDeg.toFixed(2)}°, {a.landing.lonDeg.toFixed(2)}° · {a.landing.water ? 'ocean' : 'land'} · {a.landing.speed.toFixed(1)} m/s</td></tr>}
          {sim.phase === 'orbit' && <tr><td>{upper.def.name} propellant left for TLI</td><td>{left.toLocaleString('en-US', { maximumFractionDigits: 0 })} kg</td></tr>}
        </tbody>
      </table>
      {defects.length > 0 && (
        <>
          <h3>Workmanship that flew</h3>
          <ul className="checks">{defects.map((d, i) => <li key={i} className="bad">! {d.text}<br /><small className="muted">{d.cause}</small></li>)}</ul>
        </>
      )}
      <h3>Flight log</h3>
      <div className="lh-log">
        {sim.events.map((e, i) => <div key={i} className={e.severity}><span className="mono">{met(e.t)}</span> {e.text}</div>)}
      </div>
      <div className="btn-row">
        <button onClick={restart}>Fly it again</button>
        <button className="primary" onClick={back}>{setup.source === 'career' ? 'Back to the integration center' : 'Back to the title'}</button>
      </div>
    </div>
  );
}

export function LaunchHud() {
  const setup = useLaunch((s) => s.setup);
  const stage = useLaunch((s) => s.stage);
  if (!setup) return <div className="hud"><SimulatorSetup /></div>;
  return (
    <div className="hud">
      {stage === 'rollout' && <RolloutHud />}
      {(stage === 'ride' || stage === 'pad' || stage === 'cabin') && <CrewDayHud />}
      {stage === 'brief' && (setup.source === 'career' && !setup.countdown ? <RolledOut /> : <Briefing />)}
      {(stage === 'count' || stage === 'flight') && <FlightHud />}
      {stage === 'done' && <Summary />}
    </div>
  );
}

export type { Design };
