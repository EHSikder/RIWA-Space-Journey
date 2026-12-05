/**
 * Launch-site consoles: ground operations (travel, convoys, rollout), the servicing bay's configuration,
 * the propellant carts (loading by mass, purging), the servicing console (helium, ammonia, water, oxygen,
 * hydrazine), the crane or integration cart that puts the spacecraft on its rocket, and the launch
 * readiness review.
 */
import { useEffect, useRef, useState } from 'react';
import { currentTask, isComplete } from '../../game/ait/engine';
import type { ConsoleOp } from '../../game/ait/types';
import { fillDraft } from '../../game/draft';
import { sfx } from '../../game/sfx';
import { clockLabel, planOf, useGame, type Overlay } from '../../game/store';
import { HE_AMBIENT_C, LOAD_TOL, loadChecks, loadTargets, settledPressure, stepHe, type HeFill } from '../../game/site/loads';
import { LV_SITE, SITE_NAMES, type StackLoc } from '../../game/site/sitePlan';
import { BUILDING_NAMES, cartRule, hazard, leakIsFire, plannedLeak, PURGE_MIN_OK, shipBlock, type Building, type Propellant } from '../../game/site/siteRules';
import { siteName } from '../../game/ait/campaign';
import { setupFromCareer } from '../../launch/fromCareer';
import { beginLaunchDay } from '../../launch/countDriver';
import { clock } from '../../game/launchday/countdown';
import { useLaunch } from '../../launch/launchState';
import { useUi } from '../../state/store';
import { player } from '../../world/playerState';
import { buildingAt } from '../../world/siteLayout';
import { Frame } from './Frame';

/** The site order and its current console step, if the step is `op`. */
function useConsoleStep(id: string, op: ConsoleOp | ConsoleOp[]) {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const plan = planOf(draft);
  const d = plan.byId[id];
  const st = d && ait.items[id];
  const t = st && currentTask(d, st);
  const ops = Array.isArray(op) ? op : [op];
  const active = !!t && t.step.kind === 'console' && !t.rework && ops.includes(t.step.console!);
  return { d, st, t, active, op: active ? t!.step.console! : null };
}

const fmtKg = (x: number) => (x < 100 ? x.toFixed(2) : x.toFixed(1));

// ------------------------------------------------------------------ ground operations
function GroundOps({ close }: { close: () => void }) {
  const g = useGame();
  const plan = planOf(g.draft);
  const design = fillDraft(g.draft);
  const lv = LV_SITE[design.launchVehicle];
  const here = buildingAt(player.x) ?? 'oc';
  const at = g.campaign.stackAt;
  const mateDone = plan.byId['site.mate'] && isComplete(plan.byId['site.mate'], g.ait.items['site.mate']);
  const shipTargets: StackLoc[] = ['mppf', lv];
  const rollout = () => {
    useLaunch.getState().begin(setupFromCareer(useGame.getState()), 'rollout');
    g.setOverlay(null);
    document.exitPointerLock?.();
    useUi.getState().setScreen('launch');
  };
  const buildings: Building[] = ['oc', 'mppf', 'vab', 'hif', 'vif', 'crew', 'lcc'];
  const count = g.count;
  return (
    <Frame kicker={`Ground operations · ${clockLabel(g.ait.clock)}`} title="Ground operations" onClose={close}>
      <p>You are at the <b>{BUILDING_NAMES[here]}</b>. The spacecraft is at the <b>{siteName(at)}</b>.</p>
      <h3>Travel (van)</h3>
      <div className="btn-row wrap">
        {buildings.filter((b) => b !== here).map((b) => (
          <button key={b} onClick={() => g.travel(b)}>{BUILDING_NAMES[b]}{b === lv ? ' · your rocket' : ''}</button>
        ))}
      </div>
      <h3>Spacecraft convoy</h3>
      <table className="data">
        <tbody>
          {shipTargets.map((to) => {
            const why = shipBlock(plan, g.ait, at, g.flags.reviewGo, design.launchVehicle, to);
            return (
              <tr key={to}>
                <td>To the {SITE_NAMES[to === 'mppf' ? 'mppf' : lv]}<br /><small className="muted">{to === 'mppf' ? 'Fueling and servicing in SCAPE suits' : 'Integration with the rocket'}</small></td>
                <td className={`st ${why ? 'none' : 'ready'}`}>{why ?? 'ready to move'}</td>
                <td><button disabled={!!why} onClick={() => g.shipTo(to)}>Ship it</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {mateDone && !count && (
        <>
          <h3>Launch</h3>
          <div className="btn-row">
            <button onClick={() => g.setOverlay({ kind: 'readiness' })}>Launch readiness review</button>
            {g.site.rolledOut
              ? <button className="primary" onClick={() => { beginLaunchDay(); g.setOverlay(null); }}>Call to stations: start the countdown →</button>
              : <button className="primary" disabled={!g.site.ready} onClick={rollout}>Roll out to the pad →</button>}
          </div>
          {!g.site.ready && <p className="muted">The rollout needs a GO from the launch readiness review.</p>}
        </>
      )}
      {count && (
        <>
          <h3>Countdown</h3>
          <p>T-{clock(-count.t)}{count.hold ? ` · ${count.hold.reason}` : ''}. The Launch Control Center runs the count; the crew lives in the O&amp;C crew quarters.</p>
        </>
      )}
    </Frame>
  );
}

// ------------------------------------------------------------------ bay configuration
function BayConfig({ close }: { close: () => void }) {
  const g = useGame();
  const site = g.site;
  const fuelStep = useConsoleStep('site.fuel', 'bay-fuel');
  const oxStep = useConsoleStep('site.ox', 'bay-ox');
  const plan = planOf(g.draft);
  const fuelDone = plan.byId['site.fuel'] && isComplete(plan.byId['site.fuel'], g.ait.items['site.fuel']);
  const warnFor = (fuel: boolean, ox: boolean) => cartRule(site, fuel, ox).warn;
  const fuelCfgOk = site.carts.fuel && !site.carts.ox && site.scrubber;
  const oxCfgOk = site.carts.ox && !site.carts.fuel && site.decon && site.scrubber;
  const h = site.hazard;
  const ppm = h ? (h.kind === 'fire' ? 99 : h.prop === 'fuel' ? 0.42 : 3.1) : 0.002;
  return (
    <Frame kicker="Multi-Payload Processing Facility" title="Bay configuration" onClose={close}>
      {h && (
        <div className="banner bad">
          <b>{h.kind === 'fire' ? 'FIRE' : 'VAPOR ALARM'}</b> · {h.cause}
          {h.evacuated && <div className="btn-row"><button className="primary" onClick={() => g.allClear()}>Vapor survey and all-clear</button></div>}
        </div>
      )}
      <table className="data">
        <tbody>
          <tr>
            <td>Fuel cart</td><td>{site.carts.fuel ? 'in the bay' : 'outside'}</td>
            <td><button disabled={!!h} onClick={() => g.setCarts(!site.carts.fuel, site.carts.ox)}>{site.carts.fuel ? 'Take it out' : 'Bring it in'}</button></td>
          </tr>
          <tr>
            <td>Oxidizer cart</td><td>{site.carts.ox ? 'in the bay' : 'outside'}</td>
            <td><button disabled={!!h} onClick={() => g.setCarts(site.carts.fuel, !site.carts.ox)}>{site.carts.ox ? 'Take it out' : 'Bring it in'}</button>
              {!site.carts.ox && warnFor(site.carts.fuel, true) && <small className="warnc"> ⚠ {warnFor(site.carts.fuel, true)}</small>}</td>
          </tr>
          <tr>
            <td>Vapor scrubber</td><td>{site.scrubber ? 'running' : 'off'}</td>
            <td><button onClick={() => g.setScrubber(!site.scrubber)}>{site.scrubber ? 'Stop' : 'Start'}</button></td>
          </tr>
          <tr>
            <td>Decontamination</td><td>{site.decon ? 'bay clean' : 'fuel residue possible'}</td>
            <td><button disabled={site.decon || site.carts.fuel || !fuelDone} onClick={() => g.decontaminate()}>Decontaminate (4 h)</button></td>
          </tr>
          <tr>
            <td>Vapor sensors</td><td className="mono">{ppm < 0.01 ? ppm.toFixed(3) : ppm.toFixed(2)} ppm</td><td className={h ? 'bad' : 'ok'}>{h ? 'ALARM' : 'normal'}</td>
          </tr>
        </tbody>
      </table>
      {fuelStep.active && (
        <div className="btn-row">
          <button className="primary" disabled={!fuelCfgOk} onClick={() => g.consoleDone('site.fuel', 'bay-fuel', {})}>Confirm: configured for fuel operations</button>
        </div>
      )}
      {oxStep.active && (
        <div className="btn-row">
          <button className="primary" disabled={!oxCfgOk} onClick={() => g.consoleDone('site.ox', 'bay-ox', {})}>Confirm: configured for oxidizer operations</button>
        </div>
      )}
      {(fuelStep.active || oxStep.active) && (
        <p className="muted">
          {fuelStep.active ? 'Fuel operations need the fuel cart in, the oxidizer cart out and the scrubber running.' : 'Oxidizer operations need the oxidizer cart in, the fuel cart out, the bay decontaminated after fuel work and the scrubber running.'}
        </p>
      )}
    </Frame>
  );
}

// ------------------------------------------------------------------ propellant cart: load by mass, purge
/** Game seconds per real second while a load runs. */
const LOAD_SPEED = 60;

function CartConsole({ prop, close }: { prop: Propellant; close: () => void }) {
  const g = useGame();
  const design = fillDraft(g.draft);
  const t = loadTargets(design);
  const id = prop === 'fuel' ? 'site.fuel' : 'site.ox';
  const load = useConsoleStep(id, prop === 'fuel' ? 'load-fuel' : 'load-ox');
  const purge = useConsoleStep(id, prop === 'fuel' ? 'purge-fuel' : 'purge-ox');
  const name = prop === 'fuel' ? t.fuelName : t.oxName;
  const target = prop === 'fuel' ? t.fuelKg : t.oxKg;
  if (load.active) return <Loader key={id} prop={prop} name={name} target={target} id={id} close={close} />;
  return (
    <Frame kicker={`Propellant servicing cart · ${name}`} title={`${prop === 'fuel' ? 'Fuel' : 'Oxidizer'} cart`} onClose={close}>
      {purge.active ? (
        <>
          <p>Drain the ground line back to the cart, then purge it with dry nitrogen before the quick-disconnect comes off. At least {PURGE_MIN_OK} minutes clears the residue.</p>
          <div className="btn-row">
            {[10, 20, 30].map((m) => (
              <button key={m} className={m >= PURGE_MIN_OK ? 'primary' : ''} onClick={() => g.consoleDone(id, prop === 'fuel' ? 'purge-fuel' : 'purge-ox', { purgeMin: m })}>Purge {m} min</button>
            ))}
          </div>
        </>
      ) : (
        <p className="muted">Nothing to run on this cart now. Loaded: {g.site.loads[prop === 'fuel' ? 'fuelKg' : 'oxKg']?.toFixed(1) ?? '—'} kg of {name}.</p>
      )}
    </Frame>
  );
}

function Loader({ prop, name, target, id, close }: { prop: Propellant; name: string; target: number; id: string; close: () => void }) {
  const g = useGame();
  const [valve, setValve] = useState(0);
  const [fast, setFast] = useState(false);
  const [view, setView] = useState({ m: 0, flow: 0, p: 0.17, T: 19.5 });
  const sim = useRef({ m: 0, flow: 0, leakAt: undefined as number | null | undefined, attempts: 0, alarmed: false });
  const valveRef = useRef(0);
  valveRef.current = valve;
  const QMAX = prop === 'fuel' ? 0.35 : 0.55; // kg/s
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000) * LOAD_SPEED * (fast ? 4 : 1);
      last = now;
      const s = sim.current;
      const gs = useGame.getState();
      // the valve follows its command over a couple of seconds; flow follows the valve
      s.flow += (valveRef.current * QMAX - s.flow) * Math.min(1, dt / 3);
      if (gs.site.hazard) s.flow = 0;
      if (s.flow > 0.001 && s.leakAt === undefined) {
        s.attempts++;
        s.leakAt = plannedLeak(planOf(gs.draft), gs.ait, prop, s.attempts);
      }
      s.m += s.flow * dt;
      if (s.leakAt != null && !s.alarmed && s.m >= s.leakAt * target) {
        s.alarmed = true;
        const fire = leakIsFire(gs.site, prop);
        gs.raiseHazard(hazard(fire ? 'fire' : 'vapor', prop, `${name} vapor at the servicing panel during the transfer (a joint was not right)`, Date.now()));
      }
      const fill = s.m / target;
      setView({ m: s.m, flow: s.flow, p: 0.17 + 0.25 * fill + s.flow * 0.3, T: 19.5 + s.flow * 2 });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [fast, prop, target, name, QMAX]);
  const err = (view.m - target) / target;
  const alarm = g.site.hazard;
  const status = Math.abs(err) <= LOAD_TOL.good ? 'nominal' : Math.abs(err) <= LOAD_TOL.ok ? 'waiver' : err < 0 ? 'short' : 'over';
  const accept = () => {
    g.consoleDone(id, prop === 'fuel' ? 'load-fuel' : 'load-ox', prop === 'fuel' ? { fuelKg: view.m } : { oxKg: view.m });
    close();
  };
  const offload = () => {
    sim.current.m = Math.max(0, sim.current.m - target * 0.005);
    sfx('beep');
  };
  return (
    <Frame kicker={`Propellant servicing cart · ${name}`} title={`Load ${name} by mass`} onClose={close}>
      {alarm && <div className="banner bad"><b>{alarm.kind === 'fire' ? 'FIRE' : 'VAPOR ALARM'}</b> · {alarm.cause}. Close this console and leave the bay.</div>}
      <table className="data">
        <tbody>
          <tr><td>Target</td><td className="mono">{fmtKg(target)} kg</td></tr>
          <tr><td>Loaded (cart scale)</td><td className="mono">{fmtKg(view.m)} kg · {(err * 100).toFixed(2)}% <span className={status === 'nominal' ? 'ok' : status === 'waiver' ? 'warnc' : 'bad'}>{status}</span></td></tr>
          <tr><td>Flowmeter</td><td className="mono">{view.flow.toFixed(3)} kg/s</td></tr>
          <tr><td>Tank ullage (vented)</td><td className="mono">{view.p.toFixed(2)} MPa · {view.T.toFixed(1)} °C</td></tr>
        </tbody>
      </table>
      <label className="slider">Fill valve {Math.round(valve * 100)}%
        <input type="range" min={0} max={1} step={0.01} value={valve} disabled={!!alarm} onChange={(e) => setValve(Number(e.target.value))} />
      </label>
      <div className="btn-row">
        <button onClick={() => setValve(0)}>Close the valve</button>
        <button onClick={() => setValve(0.1)}>Top-off (10%)</button>
        <button className={fast ? 'on' : ''} onClick={() => setFast(!fast)}>{fast ? 'Speed 4×' : 'Speed 1×'}</button>
        <button disabled={view.m <= 0 || valve > 0} onClick={offload}>Drain back 0.5%</button>
        <button className="primary" disabled={valve > 0 || view.flow > 0.002 || view.m <= 0 || !!alarm} onClick={accept}>Accept the load</button>
      </div>
      <p className="muted">One second here is a minute of transfer. Slow to a top-off as you near the target: the valve takes seconds to close and the flow lags. Within ±{LOAD_TOL.good * 100}% is nominal, ±{LOAD_TOL.ok * 100}% needs a waiver.</p>
    </Frame>
  );
}

// ------------------------------------------------------------------ servicing console
const SVC_OPS: ConsoleOp[] = ['he', 'nh3', 'water', 'o2n2', 'n2h4'];

function Servicing({ close }: { close: () => void }) {
  const g = useGame();
  const design = fillDraft(g.draft);
  const t = loadTargets(design);
  const step = useConsoleStep('site.svc', SVC_OPS);
  const l = g.site.loads;
  const rows: [ConsoleOp, string, string][] = [
    ['he', 'Helium pressurant', l.heMpa !== undefined ? `${l.heMpa.toFixed(1)} MPa (target ${t.heMpa})` : `target ${t.heMpa} MPa`],
    ['nh3', 'Ammonia (boiler)', l.nh3Kg !== undefined ? `${fmtKg(l.nh3Kg)} kg` : `target ${t.nh3Kg} kg`],
    ['water', 'Potable water', l.waterKg !== undefined ? `${fmtKg(l.waterKg)} kg` : `target ${t.waterKg.toFixed(0)} kg`],
    ['o2n2', 'Oxygen and nitrogen', l.o2Kg !== undefined ? `O₂ ${fmtKg(l.o2Kg)} kg · N₂ ${fmtKg(l.n2Kg ?? 0)} kg` : `target O₂ ${t.o2Kg.toFixed(0)} kg, N₂ ${t.n2Kg} kg`],
    ['n2h4', 'Hydrazine (crew-module thrusters)', l.n2h4Kg !== undefined ? `${fmtKg(l.n2h4Kg)} kg` : `target ${t.n2h4Kg} kg`],
  ];
  const op = step.op;
  return (
    <Frame kicker="Multi-Payload Processing Facility · control room" title="Servicing console" onClose={close} wide>
      <table className="data">
        <tbody>
          {rows.map(([k, label, v]) => (
            <tr key={k} className={op === k ? 'active' : ''}><td>{label}</td><td className="mono">{v}</td><td>{op === k ? 'in work' : ''}</td></tr>
          ))}
        </tbody>
      </table>
      {!op && <p className="muted">{step.d && g.ait.items['site.svc'] && isComplete(step.d, g.ait.items['site.svc']) ? 'Servicing complete.' : 'Nothing to service from here yet (the hypergol loads come first).'}</p>}
      {op === 'he' && <HeliumFill key="he" target={t.heMpa} meop={t.heMeopMpa} onAccept={(mpa, peak) => g.consoleDone('site.svc', 'he', { heMpa: mpa, hePeakC: peak })} />}
      {op === 'nh3' && <SimpleFill key="nh3" label="ammonia" target={t.nh3Kg} qmax={0.02} onAccept={(kg) => g.consoleDone('site.svc', 'nh3', { nh3Kg: kg })} />}
      {op === 'water' && <SimpleFill key="water" label="potable water" target={t.waterKg} qmax={0.05} onAccept={(kg) => g.consoleDone('site.svc', 'water', { waterKg: kg })} />}
      {op === 'o2n2' && <SimpleFill key="o2" label="oxygen (nitrogen follows to its fixed charge)" target={t.o2Kg} qmax={0.03} onAccept={(kg) => g.consoleDone('site.svc', 'o2n2', { o2Kg: kg, n2Kg: t.n2Kg * (1 + (kg / t.o2Kg - 1) * 0.3) })} />}
      {op === 'n2h4' && <SimpleFill key="n2h4" label="hydrazine" target={t.n2h4Kg} qmax={0.04} onAccept={(kg) => g.consoleDone('site.svc', 'n2h4', { n2h4Kg: kg })} />}
    </Frame>
  );
}

function SimpleFill({ label, target, qmax, onAccept }: { label: string; target: number; qmax: number; onAccept: (kg: number) => void }) {
  const [valve, setValve] = useState(0);
  const [m, setM] = useState(0);
  const st = useRef({ m: 0, flow: 0 });
  const valveRef = useRef(0);
  valveRef.current = valve;
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000) * LOAD_SPEED;
      last = now;
      const s = st.current;
      s.flow += (valveRef.current * qmax - s.flow) * Math.min(1, dt / 3);
      s.m += s.flow * dt;
      setM(s.m);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [qmax]);
  const err = (m - target) / target;
  return (
    <div className="svc-op">
      <p>Load <b>{fmtKg(target)} kg</b> of {label}. Loaded <span className="mono">{fmtKg(m)} kg</span> ({(err * 100).toFixed(2)}%)</p>
      <label className="slider">Valve {Math.round(valve * 100)}%<input type="range" min={0} max={1} step={0.01} value={valve} onChange={(e) => setValve(Number(e.target.value))} /></label>
      <div className="btn-row">
        <button onClick={() => setValve(0)}>Close</button>
        <button onClick={() => setValve(0.1)}>Top-off</button>
        <button className="primary" disabled={valve > 0 || m <= 0} onClick={() => onAccept(st.current.m)}>Accept</button>
      </div>
    </div>
  );
}

function HeliumFill({ target, meop, onAccept }: { target: number; meop: number; onAccept: (mpa: number, peak: number) => void }) {
  const [rate, setRate] = useState(0);
  const [s, setS] = useState<HeFill>({ p: 0.1, T: HE_AMBIENT_C, peak: HE_AMBIENT_C });
  const [settled, setSettled] = useState<number | null>(null);
  const ref = useRef<HeFill>({ p: 0.1, T: HE_AMBIENT_C, peak: HE_AMBIENT_C });
  const rateRef = useRef(0);
  rateRef.current = rate;
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000) * LOAD_SPEED;
      last = now;
      let r = rateRef.current;
      // the liner limit: the console holds the fill at 65 °C
      if (ref.current.T >= 65 && r > 0) {
        r = 0;
        rateRef.current = 0;
        setRate(0);
        sfx('fail');
      }
      ref.current = stepHe(ref.current, r, dt);
      setS({ ...ref.current });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const settle = () => {
    const p = settledPressure(ref.current);
    ref.current = { p, T: HE_AMBIENT_C, peak: ref.current.peak };
    setSettled(p);
    sfx('beep');
  };
  return (
    <div className="svc-op">
      <p>Pressurize both helium bottles to <b>{target} MPa</b> settled at {HE_AMBIENT_C} °C. Rated {meop} MPa. Composite liners must stay below 65 °C: a fast fill heats the gas, and the pressure drops as it cools.</p>
      <table className="data">
        <tbody>
          <tr><td>Pressure</td><td className="mono">{s.p.toFixed(2)} MPa</td></tr>
          <tr><td>Gas temperature</td><td className="mono">{s.T.toFixed(1)} °C (peak {s.peak.toFixed(1)} °C)</td></tr>
          {settled !== null && <tr><td>Settled pressure</td><td className="mono">{settled.toFixed(2)} MPa</td></tr>}
        </tbody>
      </table>
      <label className="slider">Fill rate {rate.toFixed(2)} MPa/min<input type="range" min={0} max={2} step={0.05} value={rate} onChange={(e) => { setRate(Number(e.target.value)); setSettled(null); }} /></label>
      <div className="btn-row">
        <button onClick={() => setRate(0)}>Stop</button>
        <button disabled={rate > 0} onClick={settle}>Let it cool (2 h) and read it</button>
        <button className="primary" disabled={settled === null || rate > 0} onClick={() => onAccept(settled!, s.peak)}>Accept</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ crane / integration cart
function LvCrane({ close }: { close: () => void }) {
  const g = useGame();
  const design = fillDraft(g.draft);
  const lv = LV_SITE[design.launchVehicle];
  const plan = planOf(g.draft);
  const d = plan.byId['site.mate'];
  const st = g.ait.items['site.mate'];
  const t = d && st && currentTask(d, st);
  const ready = t?.step.kind === 'crane' && g.campaign.stackAt === lv;
  const job = g.site.lvJob;
  const cart = lv === 'hif';
  return (
    <Frame kicker={SITE_NAMES[lv]} title={cart ? 'Integration cart' : 'Crane console'} onClose={close}>
      {job ? (
        <div className="banner ok">
          {cart ? 'The cart is moving.' : 'Lift in progress.'} {job.manual ? (cart ? 'W/S drive the cart, A/D and R/F trim the cradle. Line up with the payload adapter and roll on slowly.' : 'Arrows: bridge and trolley. R/F: hoist. Over the stage adapter, lower slowly onto the guide pins.') : 'Automatic sequence: stand clear.'}
          <div className="btn-row"><button onClick={() => { g.cancelLvJob(); close(); }}>Abort the {cart ? 'move' : 'lift'}</button></div>
        </div>
      ) : ready ? (
        <>
          <p>{t!.step.text}.</p>
          <div className="btn-row">
            <button className="primary" onClick={() => { g.startLvJob(g.mode === 'expert'); close(); }}>{g.mode === 'expert' ? (cart ? 'Drive it yourself' : 'Take the pendant') : (cart ? 'Run the cart' : 'Run the lift')}</button>
          </div>
        </>
      ) : (
        <p className="muted">{g.campaign.stackAt.endsWith('Lv') ? 'The spacecraft is on the rocket.' : 'Nothing to lift: the spacecraft is not in this building yet.'}</p>
      )}
    </Frame>
  );
}

// ------------------------------------------------------------------ launch readiness review
function Readiness({ close }: { close: () => void }) {
  const g = useGame();
  const design = fillDraft(g.draft);
  const t = loadTargets(design);
  const checks = loadChecks(t, g.site.loads);
  const bad = checks.filter((c) => c.status === 'bad' || c.status === 'missing');
  const go = bad.length === 0;
  return (
    <Frame kicker="Launch readiness review" title={go ? 'GO for rollout' : 'NO-GO'} onClose={close}>
      <table className="data">
        <tbody>
          {checks.map((c) => (
            <tr key={c.key}><td>{c.label}</td><td className="mono">{c.value}</td><td className={c.status === 'good' ? 'ok' : c.status === 'waiver' ? 'warnc' : 'bad'}>{c.status === 'good' ? 'nominal' : c.status}</td></tr>
          ))}
        </tbody>
      </table>
      {t.rcsOnly && <p className="muted">The main LOX/LH2 load happens at the pad on launch day; these hypergols feed the reaction-control thrusters.</p>}
      {g.site.incidents.length > 0 && (
        <>
          <h3>Incidents</h3>
          <ul className="checks">{g.site.incidents.map((x, i) => <li key={i} className="bad">! {x}</li>)}</ul>
        </>
      )}
      {go ? <div className="verdict-big go">GO for rollout</div> : <div className="verdict-big nogo">NO-GO · {bad.map((b) => b.label).join(', ')}</div>}
      <div className="ov-actions">
        <button className="primary big" disabled={!go || g.site.ready} onClick={() => { g.setReady(); sfx('stamp'); }}>{g.site.ready ? 'Signed' : 'Sign the GO'}</button>
      </div>
    </Frame>
  );
}

export function SiteOverlay({ o, close }: { o: Overlay; close: () => void }) {
  switch (o.kind) {
    case 'groundops': return <GroundOps close={close} />;
    case 'baycfg': return <BayConfig close={close} />;
    case 'cart': return <CartConsole prop={o.prop} close={close} />;
    case 'svc': return <Servicing close={close} />;
    case 'lvcrane': return <LvCrane close={close} />;
    case 'readiness': return <Readiness close={close} />;
    default: return null;
  }
}
