import { useEffect, useMemo, useState } from 'react';
import { asBuiltFindings, bayHeat, blockReason, currentTask, freeMounts, HOURS_PER_DAY, isComplete, massProps, rand, rfCableLossDb, trackerSeparationDeg, woHours, woState, type WoState } from '../../game/ait/engine';
import { campaignDone, campaignReady, moveBlock, siteName, testBlock, TESTS, type Site } from '../../game/ait/campaign';
import type { ItemDef } from '../../game/ait/types';
import { fillDraft, GROUP_INFO, GROUP_KEYS, groupComplete, groupProgress, toDesign, type GroupKey } from '../../game/draft';
import { clockLabel, groupLocked, LAUNCH_DAY, planOf, STANDING_ARMY_M_PER_DAY, useGame, WINDOW_SPACING_DAYS, type Overlay } from '../../game/store';
import { sfx } from '../../game/sfx';
import { computeBudgets } from '../../sim/design/budgets';
import { MISSION } from '../../sim/design/mission';
import { reviewDesign, summarize } from '../../sim/design/review';
import { crane } from '../../world/build/CraneRig';
import { ROOMS, STATIONS, WORKSTATIONS } from '../../world/layout';
import { player } from '../../world/playerState';
import { BudgetPanel } from '../design/BudgetPanel';
import { ReviewPanel } from '../design/ReviewPanel';
import { GroupForm, Readouts } from '../design/SubsystemForms';
import { ManualBook } from './Manual';
import { setupFromCareer } from '../../launch/fromCareer';
import { useLaunch } from '../../launch/launchState';
import { useUi } from '../../state/store';
import { Frame } from './Frame';
import { SiteOverlay } from './SiteOverlays';
import { LaunchDayOverlay } from './LaunchDayOverlays';

const STATE_LABEL: Record<WoState, string> = { none: 'not released', fab: 'in fabrication', blocked: 'blocked', ready: 'ready', inwork: 'in work', qa: 'awaiting QA', done: 'bought off' };

// ------------------------------------------------------------------ workstation terminal
function Terminal({ g, close }: { g: GroupKey; close: () => void }) {
  const draft = useGame((s) => s.draft);
  const released = useGame((s) => s.released[g]);
  const ait = useGame((s) => s.ait);
  const release = useGame((s) => s.release);
  const eco = useGame((s) => s.engineeringChange);
  const mode = useGame((s) => s.mode);
  const plan = planOf(draft);
  const own = plan.items.filter((d) => d.group === g && d.carry !== 'none');
  const locked = groupLocked({ ait, draft }, g);
  const complete = groupComplete(draft, g);
  const [done, total] = groupProgress(draft, g);
  const count = (k: WoState[]) => own.filter((d) => k.includes(woState(plan, ait, d.id))).length;
  return (
    <Frame kicker={`Workstation ${g} · ${GROUP_INFO[g].station}`} title={GROUP_INFO[g].title} wide onClose={close}>
      <div className="term">
        <section className="term-form">
          {locked && (
            <div className="banner warn">
              Hardware from this subsystem is on the spacecraft. To change the design, issue an engineering change order: its parts, and every
              order that depends on them, come off and must be done again.
            </div>
          )}
          <GroupForm g={g} locked={locked} />
        </section>
        <section className="term-side">
          <h4>Live engineering readouts</h4>
          <Readouts g={g} />
          <h4>Flight hardware ({own.length} items)</h4>
          {own.length === 0 ? (
            <p className="muted">This subsystem produces no flight hardware of its own: its decisions shape the rest of the design.</p>
          ) : !released ? (
            <p className="muted">Release the design and {own.length} items go into fabrication, from {own.slice(0, 3).map((d) => d.name.toLowerCase()).join(', ')}{own.length > 3 ? '…' : ''}</p>
          ) : (
            <ul className="hw">
              <li><span>In fabrication</span><span className="st fabricating">{count(['fab'])}</span></li>
              <li><span>Delivered, not yet installed</span><span className="st ready">{count(['ready', 'blocked'])}</span></li>
              <li><span>Being installed</span><span className="st moving">{count(['inwork', 'qa'])}</span></li>
              <li><span>Bought off</span><span className="st installed">{count(['done'])}</span></li>
            </ul>
          )}
          <div className="term-actions">
            <div className="progress">{done}/{total} decisions made</div>
            {locked ? (
              <button className="danger" onClick={() => eco(g)}>Issue engineering change order</button>
            ) : released ? (
              <div className="banner ok">Released to fabrication{own.length ? '. Parts deliver to the high bay.' : '.'}</div>
            ) : (
              <button className="primary big" disabled={!complete} onClick={() => release(g)}>
                {complete ? 'Release design to fabrication' : 'Make every decision to release'}
              </button>
            )}
            {mode === 'guided' && !complete && <p className="muted">Each decision marked "not decided" needs a choice. Hints under each control explain the trade-offs.</p>}
          </div>
        </section>
      </div>
    </Frame>
  );
}

// ------------------------------------------------------------------ as-built read-outs
function AsBuilt() {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const plan = planOf(draft);
  const design = fillDraft(draft);
  const mp = massProps(plan, ait, design);
  const heat = bayHeat(plan, ait, design);
  const rf = rfCableLossDb(plan, ait);
  const st = trackerSeparationDeg(plan, ait);
  const known = ait.defects.filter((d) => d.found && !d.fixed);
  return (
    <div className="asbuilt">
      <p className="muted">From where every part actually sits. Parts not installed yet are counted at their first mount option. Flight configuration: propellant, crew and consumables on board.</p>
      <table className="data">
        <tbody>
          <tr><td>Stack mass (flight)</td><td>{(mp.massKg / 1000).toFixed(2)} t</td><td /></tr>
          <tr><td>Lateral centre of mass</td><td>{mp.lateralMm.toFixed(0)} mm (x {(mp.cg[0] * 1000).toFixed(0)}, z {(mp.cg[2] * 1000).toFixed(0)})</td><td className={mp.lateralMm <= mp.limitMm ? 'ok' : 'bad'}>limit {mp.limitMm.toFixed(0)} mm (0.5° gimbal trim)</td></tr>
          {heat.map((h) => (
            <tr key={h.bay}><td>{h.label} heat load</td><td>{h.loadW.toFixed(0)} W</td><td className={h.loadW <= h.limitW ? 'ok' : 'bad'}>cold-plate limit {h.limitW.toFixed(0)} W</td></tr>
          ))}
          {rf !== null && <tr><td>RF cable loss, amplifier → antenna</td><td>{rf.toFixed(1)} dB</td><td className="muted">same side 0.3 · adjacent 0.8 · opposite 1.5 dB</td></tr>}
          {st !== null && <tr><td>Star trackers apart</td><td>{st.toFixed(0)}°</td><td className={st >= 60 ? 'ok' : 'bad'}>≥ 60°, best 90°</td></tr>}
          <tr><td>Known discrepancies open</td><td>{known.length}</td><td className={known.length ? 'bad' : 'ok'}>{known.length ? 'rework before review' : 'none'}</td></tr>
          <tr><td>Nonconformance reports</td><td>{ait.ncr.length}</td><td className="muted">{ait.ncr.length ? 'out-of-calibration tool use traced' : ''}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ systems engineering
function Systems({ close }: { close: () => void }) {
  const draft = useGame((s) => s.draft);
  const released = useGame((s) => s.released);
  const setFlag = useGame((s) => s.setFlag);
  const setOverlay = useGame((s) => s.setOverlay);
  const design = toDesign(draft);
  const report = useMemo(() => (design ? computeBudgets(design) : null), [design]);
  const findings = useMemo(() => (design && report ? reviewDesign(design, report) : []), [design, report]);
  const [tab, setTab] = useState<'review' | 'budgets' | 'built'>('review');
  const allReleased = Object.values(released).every(Boolean);
  useEffect(() => {
    if (design && allReleased) setFlag('systemsChecked');
  }, [design, allReleased, setFlag]);
  return (
    <Frame kicker="Systems Engineering" title="Mission budget closure" wide onClose={close}>
      {!design ? (
        <div className="sys-wait">
          <p>Budget closure needs every subsystem designed. Status:</p>
          <table className="data">
            <tbody>
              {GROUP_KEYS.map((g) => {
                const [d, t] = groupProgress(draft, g);
                return (
                  <tr key={g}>
                    <td><span className="dec-id">{g}</span> {GROUP_INFO[g].station}</td>
                    <td>{d}/{t} decisions</td>
                    <td className={released[g] ? 'ok' : 'muted'}>{released[g] ? 'released' : groupComplete(draft, g) ? 'ready to release' : 'open'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="sys">
          <div className="tabs">
            <button className={tab === 'review' ? 'on' : ''} onClick={() => setTab('review')}>Design review</button>
            <button className={tab === 'budgets' ? 'on' : ''} onClick={() => setTab('budgets')}>Budgets</button>
            <button className={tab === 'built' ? 'on' : ''} onClick={() => setTab('built')}>As built</button>
          </div>
          {!allReleased && <div className="banner warn">Some subsystems are designed but not released to fabrication yet.</div>}
          {tab === 'review' ? (
            <ReviewPanel findings={findings} onDecision={(id) => { const g = id[0] as GroupKey; if (GROUP_KEYS.includes(g)) setOverlay({ kind: 'terminal', group: g }); }} />
          ) : tab === 'budgets' ? (
            report && <BudgetPanel r={report} d={design} findings={findings} />
          ) : (
            <AsBuilt />
          )}
        </div>
      )}
    </Frame>
  );
}

// ------------------------------------------------------------------ flight readiness review
function Review({ close }: { close: () => void }) {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const reviewGo = useGame((s) => s.flags.reviewGo);
  const setFlag = useGame((s) => s.setFlag);
  const campaign = useGame((s) => s.campaign);
  const [convened, setConvened] = useState(false);
  const design = toDesign(draft);
  const plan = planOf(draft);
  const report = design ? computeBudgets(design) : null;
  const findings = design && report ? reviewDesign(design, report) : [];
  const s = summarize(findings);
  const required = plan.items.filter((d) => !d.optional && !d.site);
  const done = required.filter((d) => woState(plan, ait, d.id) === 'done');
  const built = design ? asBuiltFindings(plan, ait, design) : [];
  const known = ait.defects.filter((d) => d.found && !d.fixed);
  const day = ait.clock / HOURS_PER_DAY;
  const slips = Math.max(0, Math.ceil((day - LAUNCH_DAY) / WINDOW_SPACING_DAYS));
  const checks = [
    { ok: !!design, text: 'Design complete (all decisions made)' },
    { ok: !!design && done.length === required.length, text: `Every work order bought off (${done.length}/${required.length})` },
    { ok: !!design && s.fail === 0, text: design ? `No failed design requirements (${s.fail} fail, ${s.warn} waivers)` : 'Budget review' },
    ...built.map((b) => ({ ok: b.ok, text: `As built: ${b.text}` })),
    { ok: known.length === 0, text: `Open discrepancies: ${known.length}` },
    { ok: campaignDone(campaign), text: `Test campaign passed (${TESTS.filter((t) => campaign.tests[t.id].status === 'passed').length}/${TESTS.length})` },
  ];
  const go = checks.every((c) => c.ok);
  return (
    <Frame kicker="Review Board" title="Flight Readiness Review" onClose={close}>
      <p>The board checks the spacecraft as built against the mission requirements before it leaves for the launch site.</p>
      <ul className="checks">
        {checks.map((c) => (
          <li key={c.text} className={c.ok ? 'ok' : 'bad'}>{c.ok ? '✔' : '✖'} {c.text}</li>
        ))}
      </ul>
      <p className="muted">
        Program day {day.toFixed(0)} of a {LAUNCH_DAY}-day campaign.{' '}
        {slips ? `The first launch window is gone: next opportunity is ${slips} lunar month${slips > 1 ? 's' : ''} later (standing army ≈ $${(STANDING_ARMY_M_PER_DAY * WINDOW_SPACING_DAYS * slips).toFixed(0)}M).` : `${(LAUNCH_DAY - day).toFixed(0)} days of margin to the launch window.`}
      </p>
      {findings.filter((f) => f.severity === 'fail').map((f) => (
        <div key={f.id} className="banner bad"><b>{f.title}</b> · {f.metric}</div>
      ))}
      {reviewGo ? <div className="verdict-big go">GO for test and launch processing</div> : convened ? <div className="verdict-big nogo">NO-GO · fix the open items and request the review again</div> : null}
      <div className="ov-actions">
        <button className="primary big" onClick={() => { setConvened(true); if (go) { setFlag('reviewGo'); sfx('stamp'); } else sfx('fail'); }}>
          Convene the board
        </button>
      </div>
      {reviewGo && (
        <div className="ov-actions">
          <button className="primary big" onClick={() => { const g = useGame.getState(); useLaunch.getState().begin(setupFromCareer(g)); g.setOverlay(null); document.exitPointerLock?.(); useUi.getState().setScreen('launch'); }}>
            Ship to the launch site →
          </button>
          <p className="muted">The spacecraft goes to the pad and on top of its rocket. (Fueling, stacking in the VAB and rollout are the next build steps; for now the flight starts at the pad.)</p>
        </div>
      )}
    </Frame>
  );
}

// ------------------------------------------------------------------ crane console
function Crane({ close }: { close: () => void }) {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const craneJob = useGame((s) => s.craneJob);
  const startCrane = useGame((s) => s.startCrane);
  const mode = useGame((s) => s.mode);
  const plan = planOf(draft);
  const lifts = plan.items.filter((d) => d.carry === 'crane' && ait.items[d.id] && ait.items[d.id].status !== 'installed');
  const ops = plan.items.filter((d) => {
    const s = ait.items[d.id];
    const t = s && currentTask(d, s);
    return t?.step.kind === 'crane' && woState(plan, ait, d.id) !== 'blocked';
  });
  const run = (job: Parameters<typeof startCrane>[0]) => {
    crane.manual = mode === 'expert';
    startCrane(job);
    close();
  };
  const verb = mode === 'expert' ? 'Take the pendant' : 'Run the lift';
  return (
    <Frame kicker="Bridge crane · SWL 20 t" title="Crane control console" onClose={close}>
      {craneJob && (
        <div className="banner ok">
          Crane busy.{' '}
          {crane.manual && !crane.attached && <button onClick={() => { useGame.getState().cancelCrane(); close(); }}>Hang the pendant back up</button>}
        </div>
      )}
      <p className="muted">{mode === 'expert' ? 'You drive the crane yourself with the hand pendant: arrows for the bridge and trolley, R/F for the hoist. Latch the rigging over the load (E), fly it, and lower it straight onto its guide pins.' : 'Lifts run automatically. Stand clear of the load path.'}</p>
      <table className="data crane">
        <tbody>
          {ops.map((d) => {
            const t = currentTask(d, ait.items[d.id])!;
            return (
              <tr key={d.id}>
                <td>{t.step.text}<br /><small className="muted">{d.pn} · {d.name}</small></td>
                <td>crane operation</td>
                <td><button disabled={!!craneJob} onClick={() => run({ kind: 'op', item: d.id, op: t.step.op! })}>{verb}</button></td>
              </tr>
            );
          })}
          {lifts.map((d) => {
            const s = ait.items[d.id];
            const t = currentTask(d, s);
            const st = woState(plan, ait, d.id);
            const why = s.status === 'fab' ? `in fabrication (day ${Math.floor(s.readyAt / HOURS_PER_DAY) + 1})` : !ait.pallets[d.id] ? 'staged outside: Receiving full' : st === 'blocked' ? blockReason(plan, ait, d.id) : t?.step.kind !== 'place' ? `finish first: ${t?.step.text}` : null;
            const mounts = freeMounts(plan, ait, d.id);
            return (
              <tr key={d.id}>
                <td>{d.name}<br /><small className="muted">{d.pn} · {(d.massKg / 1000).toFixed(2)} t</small></td>
                <td className={`st ${why ? 'none' : 'ready'}`}>{why ?? 'on its pallet'}</td>
                <td>
                  {!why && mounts.map((m) => (
                    <button key={m.id} disabled={!!craneJob} onClick={() => run({ kind: 'place', item: d.id, mount: m.id })}>
                      {verb}{mounts.length > 1 ? ` → ${m.label}` : ''}
                    </button>
                  ))}
                </td>
              </tr>
            );
          })}
          {!lifts.length && !ops.length && <tr><td className="muted">No crane work waiting.</td></tr>}
        </tbody>
      </table>
    </Frame>
  );
}

// ------------------------------------------------------------------ work-order board
function WoBoard({ close }: { close: () => void }) {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const techs = useGame((s) => s.techs);
  const activate = useGame((s) => s.activate);
  const assign = useGame((s) => s.assignTech);
  const skip = useGame((s) => s.skipToDelivery);
  const mode = useGame((s) => s.mode);
  const plan = planOf(draft);
  const [filter, setFilter] = useState<'open' | 'all' | 'done'>('open');
  const rows = plan.items.filter((d) => ait.items[d.id]).map((d) => ({ d, st: woState(plan, ait, d.id) }));
  const shown = rows.filter((r) => (filter === 'all' ? true : filter === 'done' ? r.st === 'done' : r.st !== 'done'));
  const day = ait.clock / HOURS_PER_DAY;
  const anyFab = rows.some((r) => r.st === 'fab');
  const known = ait.defects.filter((x) => x.found && !x.fixed).length;
  const doneN = rows.filter((r) => r.st === 'done').length;
  const row = (d: ItemDef, st: WoState) => {
    const s = ait.items[d.id];
    const tech = techs.find((t) => t.wo === d.id);
    const canTech = d.carry === 'hand' && (st === 'ready' || st === 'inwork') && !tech;
    return (
      <tr key={d.id} className={d.id === ait.activeWo ? 'active' : ''}>
        <td><code>{d.pn}</code></td>
        <td>{d.name}{d.optional && <small className="muted"> (optional)</small>}{d.routine && <small className="muted"> · routine</small>}</td>
        <td className={`st ${st}`}>{STATE_LABEL[st]}{st === 'fab' ? ` · day ${Math.floor(s.readyAt / HOURS_PER_DAY) + 1}` : ''}{st === 'blocked' ? <small className="muted"> · {blockReason(plan, ait, d.id)}</small> : null}</td>
        <td className="muted">{woHours(d).toFixed(1)} h</td>
        <td>
          {tech ? <span className="muted">{tech.name.split(' ')[0]}</span> : st !== 'done' && st !== 'fab' && st !== 'blocked' && (
            <>
              <button onClick={() => { activate(d.id); close(); }}>{d.id === ait.activeWo ? 'Active' : 'Work it'}</button>
              {canTech && (
                <select defaultValue="" onChange={(e) => e.target.value && assign(e.target.value, d.id)}>
                  <option value="">Assign…</option>
                  {techs.filter((t) => !t.wo).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              )}
            </>
          )}
        </td>
      </tr>
    );
  };
  return (
    <Frame kicker={`Work-order board · ${clockLabel(ait.clock)}`} title="Assembly, integration and test" wide onClose={close}>
      <div className="wob-head">
        <div><b>{doneN}</b>/{rows.length} orders bought off</div>
        <div>Launch window: day {LAUNCH_DAY} · <b className={day > LAUNCH_DAY - 10 ? 'bad' : ''}>{(LAUNCH_DAY - day).toFixed(0)} days left</b></div>
        <div>Known discrepancies: <b className={known ? 'bad' : ''}>{known}</b></div>
        <div className="tabs">
          {(['open', 'all', 'done'] as const).map((f) => <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f}</button>)}
        </div>
        {anyFab && <button onClick={skip}>Work other tasks until the next delivery</button>}
      </div>
      <div className="wob-techs">
        {techs.map((t) => (
          <span key={t.id} className="tech">
            <b>{t.name}</b> {t.wo ? `· ${plan.byId[t.wo]?.pn} (done ≈ day ${Math.floor(t.doneAt / HOURS_PER_DAY) + 1})` : '· free'}
            {t.wo && <button className="ghost" onClick={() => assign(t.id, null)}>recall</button>}
          </span>
        ))}
      </div>
      {mode === 'guided' && <p className="muted">Guided: the next order in build sequence is handed to you automatically. Routine jobs (stowage, blankets, panels, struts) can go to the technicians: they work in parallel while you build.</p>}
      <div className="wob-table">
        <table className="data">
          <tbody>
            {(['sm', 'cm'] as const).map((m) => [
              <tr key={`h${m}`} className="group-row"><td colSpan={5}>{m === 'sm' ? 'Service module stack (SM stand)' : 'Crew module (CM stand)'}</td></tr>,
              ...shown.filter((r) => r.d.module === m).map((r) => row(r.d, r.st)),
            ])}
          </tbody>
        </table>
      </div>
    </Frame>
  );
}

// ------------------------------------------------------------------ laser tracker alignment
function Tracker({ item, close }: { item: string; close: () => void }) {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const mode = useGame((s) => s.mode);
  const finish = useGame((s) => s.finishAlign);
  const plan = planOf(draft);
  const d = plan.byId[item];
  const s = ait.items[item];
  const engine = d.kind === 'engine';
  const r = engine ? 0.42 : 0.07;
  const step = engine ? 0.05 : 0.01;
  const max = engine ? 2.0 : 0.5;
  // as-installed tilt of the mount (deg), from tolerances stacking up
  const tilt = useMemo(() => {
    const k = `${item}${s.sn}`;
    const mag = 0.1 + rand(ait.seed, `al${k}`) * 0.25;
    const ang = rand(ait.seed, `aa${k}`) * Math.PI * 2;
    return [mag * Math.cos(ang), mag * Math.sin(ang)];
  }, [ait.seed, item, s.sn]);
  const [shims, setShims] = useState([0, 0, 0]);
  const [measured, setMeasured] = useState<number[] | null>(null);
  const [shots, setShots] = useState(0);
  const pads = [90, 210, 330].map((a) => (a * Math.PI) / 180);
  const error = () => {
    // plane through the three pad heights: h = a·x + b·z + c
    const p = pads.map((a, i) => [r * Math.cos(a), shims[i] / 1000, r * Math.sin(a)]);
    const [x1, h1, z1] = p[0], [x2, h2, z2] = p[1], [x3, h3, z3] = p[2];
    const det = (x2 - x1) * (z3 - z1) - (x3 - x1) * (z2 - z1);
    const a = ((h2 - h1) * (z3 - z1) - (h3 - h1) * (z2 - z1)) / det;
    const b = ((x2 - x1) * (h3 - h1) - (x3 - x1) * (h2 - h1)) / det;
    const ex = tilt[0] + (a * 180) / Math.PI, ez = tilt[1] + (b * 180) / Math.PI;
    return [ex, ez, Math.hypot(ex, ez)];
  };
  const measure = () => {
    const [ex, ez, e] = error();
    const noise = 0.004;
    setMeasured([ex + (Math.random() - 0.5) * noise, ez + (Math.random() - 0.5) * noise, e]);
    setShots((n) => n + 1);
    sfx('beep');
  };
  const total = measured ? measured[2] : null;
  return (
    <Frame kicker={`Laser tracker · ${d.pn}`} title={`Align: ${d.name}`} onClose={close}>
      <p>
        The tracker measures the {engine ? 'thrust axis' : 'sensor boresight'} against the vehicle reference. Add shims under the three
        mounting pads (A, B, C) to tilt it. A shim of <i>t</i> under one pad, {r * 1000} mm from the centre, tilts the axis by about <i>t</i>/{r * 1000} rad. Tolerance 0.050°.
      </p>
      <div className="shims">
        {['A (+Z)', 'B', 'C'].map((label, i) => (
          <label key={label}>
            Pad {label}
            <input type="range" min={0} max={max} step={step} value={shims[i]} onChange={(e) => setShims(shims.map((v, k) => (k === i ? Number(e.target.value) : v)))} />
            <span>{shims[i].toFixed(engine ? 2 : 2)} mm</span>
          </label>
        ))}
      </div>
      <div className="ov-actions">
        <button onClick={measure}>Shoot the targets</button>
        <button className="primary" disabled={!measured} onClick={() => { finish(item, total ?? 1); close(); }}>File the alignment report</button>
      </div>
      {measured ? (
        <table className="data">
          <tbody>
            <tr><td>Tilt about X</td><td>{measured[0].toFixed(3)}°</td></tr>
            <tr><td>Tilt about Z</td><td>{measured[1].toFixed(3)}°</td></tr>
            <tr><td>Total error</td><td className={measured[2] <= 0.05 ? 'ok' : 'bad'}>{measured[2].toFixed(3)}°</td></tr>
          </tbody>
        </table>
      ) : <p className="muted">Shoot the targets to see where the axis points now.</p>}
      {mode === 'guided' && measured && measured[2] > 0.05 && (
        <p className="muted">Hint: the error vector points along ({measured[0].toFixed(2)}, {measured[1].toFixed(2)}). Shim the pad on the side the axis leans away from; pads sit at 90°, 210° and 330° around the mount.</p>
      )}
      <p className="muted">{shots} measurement{shots === 1 ? '' : 's'} · each takes about 15 minutes of tracker time.</p>
    </Frame>
  );
}

// ------------------------------------------------------------------ test conductor console
function Tests({ close }: { close: () => void }) {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const c = useGame((s) => s.campaign);
  const move = useGame((s) => s.stackMove);
  const moveStack = useGame((s) => s.moveStack);
  const runTest = useGame((s) => s.runTest);
  const skip = useGame((s) => s.skipToDelivery);
  const plan = planOf(draft);
  const ready = campaignReady(plan, ait);
  const running = TESTS.find((t) => c.tests[t.id].status === 'running');
  const sites: Site[] = ['stand', 'acoustic', 'vibe', 'tvac', 'emc'];
  const openDrs = c.drs.filter((dr) => {
    const st = ait.items[dr.item];
    return st && st.rework.some((r) => r.reason.startsWith(dr.id)) || (st && !isComplete(plan.byId[dr.item], st));
  });
  return (
    <Frame kicker={`Test conductor · ${clockLabel(ait.clock)}`} title="Test campaign" wide onClose={close}>
      {!ready && <div className="banner warn">The campaign starts when the crew module is mated to the service module and every work order (except the abort system) is bought off.</div>}
      <div className="wob-head">
        <div>Stack: <b>{move ? `moving to the ${siteName(move.to)}…` : siteName(c.stackAt)}</b></div>
        <div className="tabs">
          {sites.map((s) => (
            <button key={s} className={c.stackAt === s ? 'on' : ''} disabled={!!moveBlock(plan, ait, c, s) || !!move} onClick={() => moveStack(s)}>
              {s === 'stand' ? 'SM stand' : siteName(s).replace(/^(reverberant |anechoic )/, '')}
            </button>
          ))}
        </div>
        {running && <button onClick={skip}>Work other tasks until it finishes</button>}
      </div>
      <table className="data">
        <tbody>
          {TESTS.map((t) => {
            const r = c.tests[t.id];
            const why = testBlock(plan, ait, c, t.id);
            return (
              <tr key={t.id}>
                <td><b>{t.name}</b><br /><small className="muted">{t.what}</small>{r.result && <><br /><small>{r.result}</small></>}</td>
                <td className="muted">{t.site === 'stand' ? 'SM stand' : siteName(t.site)}<br />{t.days} d</td>
                <td className={`st ${r.status === 'passed' ? 'done' : r.status === 'failed' ? 'blocked' : r.status === 'running' ? 'qa' : ''}`}>
                  {r.status === 'running' ? `running · ends day ${Math.floor(r.endsAt / HOURS_PER_DAY) + 1}` : r.status}{r.runs > 1 ? ` (run ${r.runs})` : ''}
                </td>
                <td>{r.status !== 'running' && r.status !== 'passed' && <button disabled={!!why} title={why ?? ''} onClick={() => { runTest(t.id); }}>{r.runs ? 'Run again' : 'Run'}</button>}{why && r.status !== 'passed' && r.status !== 'running' && <small className="muted"><br />{why}</small>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h4>Discrepancy reports ({c.drs.length})</h4>
      {c.drs.length === 0 ? <p className="muted">None yet. Every DR is a defect that would otherwise have flown.</p> : (
        <table className="data">
          <tbody>
            {c.drs.map((dr) => {
              const open = openDrs.includes(dr);
              return (
                <tr key={dr.id}>
                  <td><code>{dr.id}</code></td>
                  <td>{dr.text}{dr.accessHours > 0 && <small className="muted"> · access: {dr.accessHours.toFixed(0)} h of de-integration</small>}</td>
                  <td className={open ? 'st qa' : 'st done'}>{open ? 'open' : 'closed'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="muted">A test passes when a run finds nothing. Fix what it found (the orders reopen with rework), bring the stack back, and run it again.</p>
    </Frame>
  );
}

// ------------------------------------------------------------------ facility directory
function Directory({ close }: { close: () => void }) {
  const released = useGame((s) => s.released);
  const scale = 7.2;
  const X0 = -31, Z0 = -23;
  const px = (x: number) => (x - X0) * scale;
  const pz = (z: number) => (z - Z0) * scale;
  const stationGroup = (id: string) => WORKSTATIONS.find((w) => `ws-${w.group}` === id)?.group;
  return (
    <Frame kicker="RIWA Mission Integration Center" title="Facility directory" wide onClose={close}>
      <div className="dir">
        <svg viewBox={`0 0 ${87 * scale} ${46 * scale}`} className="map">
          {ROOMS.map((r) => (
            <g key={r.id}>
              <rect x={px(r.x0)} y={pz(r.z0)} width={(r.x1 - r.x0) * scale} height={(r.z1 - r.z0) * scale} className={`room ${r.id}`} />
              <text x={px(r.x0) + 6} y={pz(r.z0) + 16} className="room-label">{r.name}</text>
            </g>
          ))}
          {STATIONS.map((s) => {
            const g = stationGroup(s.id);
            return (
              <g key={s.id}>
                <circle cx={px(s.x)} cy={pz(s.z)} r={g ? 7 : s.id.endsWith('stand') ? 30 : 6} className={`st-dot ${g && released[g] ? 'done' : ''} ${s.id.endsWith('stand') ? 'stand' : ''}`} />
                <text x={px(s.x)} y={pz(s.z) + 3.5} className="st-letter">{g ?? (s.id === 'smstand' ? 'SM' : s.id === 'cmstand' ? 'CM' : '•')}</text>
              </g>
            );
          })}
          <g transform={`translate(${px(player.x)} ${pz(player.z)}) rotate(${(-player.yaw * 180) / Math.PI})`}>
            <polygon points="0,-9 6,6 0,2 -6,6" className="you" />
          </g>
        </svg>
        <div className="dir-list">
          {ROOMS.map((r) => (
            <div key={r.id} className="dir-room">
              <h4>{r.name}</h4>
              {STATIONS.filter((s) => {
                const inside = s.x >= r.x0 && s.x <= r.x1 && s.z >= r.z0 && s.z <= r.z1;
                const inReview = s.x >= -12 && s.x <= -2 && s.z >= 6 && s.z <= 14;
                return inside && (r.id === 'review' ? true : !inReview || r.id !== 'office');
              }).map((s) => {
                const g = stationGroup(s.id);
                return (
                  <div key={s.id} className="dir-item">
                    <b>{g ? `${g} · ${GROUP_INFO[g].station}` : s.label}</b>
                    <span>{g ? GROUP_INFO[g].blurb : s.description}</span>
                  </div>
                );
              })}
              {r.id === 'highbay' && (
                <div className="dir-item">
                  <b>Receiving</b>
                  <span>Crane parts arrive on pallets along the south wall: small pallets in front, large ones behind.</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </Frame>
  );
}

// ------------------------------------------------------------------ intro and brief
function Intro({ close }: { close: () => void }) {
  const mode = useGame((s) => s.mode);
  const setOverlay = useGame((s) => s.setOverlay);
  return (
    <Frame kicker="Day 1 · RIWA Mission Integration Center" title="You are the Lead Engineer" onClose={close}>
      <p>
        Florida, early morning. The badge reader clicks and you step into the engineering office. In a few months you will be strapped into
        the spacecraft this team builds, on your way to the Moon to deliver <b>RELAY-1</b> to the far side.
      </p>
      <p>
        Right now there is no spacecraft. There are two empty work stands in the high bay, ten engineering workstations, a tool crib, and a
        launch window {LAUNCH_DAY} days away. You will design every system, then build it with your own hands: every bolt, connector, line
        and blanket, signed off by QA.
      </p>
      {mode === 'guided' ? (
        <p>Your supervisor hands you the <b>Mission Manual</b>. Amber arrows, floor markers and glowing work points show you where to go and what to do next.</p>
      ) : (
        <p><b>Expert mode:</b> no arrows, no hints, no auto-set wrenches. Press <kbd>Tab</kbd> for the facility map and <kbd>J</kbd> for the work orders. The manual is on your desk.</p>
      )}
      <p className="muted">Click the view to look around. W A S D to walk, E to interact, hold the left mouse button to use a tool, V to switch camera.</p>
      <div className="ov-actions">
        <button className="primary big" onClick={() => (mode === 'guided' ? setOverlay({ kind: 'manual' }) : close())}>
          {mode === 'guided' ? 'Open the Mission Manual' : 'Start'}
        </button>
      </div>
    </Frame>
  );
}

function Brief({ close }: { close: () => void }) {
  return (
    <Frame kicker="Mission brief" title={MISSION.name} onClose={close}>
      <p className="lead">
        A robotic rover is exploring <b>{MISSION.site.name}</b> ({Math.abs(MISSION.site.latDeg)}° S, {MISSION.site.lonDeg}° E) on the lunar far
        side, which never faces Earth. Carry <b>RELAY-1</b> to the Moon, release it into its own orbit, teleoperate the rover through it,
        and bring the crew home.
      </p>
      <table className="req-table">
        <tbody>
          {MISSION.requirements.map((r) => (
            <tr key={r.id}><td className="req">{r.id}</td><td><b>{r.title}.</b> {r.text}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="note">Budget cap based on NASA OIG's ~$4.1B per SLS/Orion launch, plus the relay, operations and reserve.</p>
    </Frame>
  );
}

export function Overlays() {
  const overlay = useGame((s) => s.overlay);
  const setOverlay = useGame((s) => s.setOverlay);
  const setFlag = useGame((s) => s.setFlag);
  if (!overlay) return null;
  const close = () => {
    if (overlay.kind === 'manual') setFlag('manualRead');
    if (overlay.kind === 'brief') setFlag('briefRead');
    setOverlay(null);
  };
  const view = (o: Overlay) => {
    switch (o.kind) {
      case 'terminal': return <Terminal g={o.group} close={close} />;
      case 'systems': return <Systems close={close} />;
      case 'review': return <Review close={close} />;
      case 'crane': return <Crane close={close} />;
      case 'woboard': return <WoBoard close={close} />;
      case 'tracker': return <Tracker item={o.item} close={close} />;
      case 'tests': return <Tests close={close} />;
      case 'directory': return <Directory close={close} />;
      case 'intro': return <Intro close={close} />;
      case 'brief': return <Brief close={close} />;
      case 'groundops': case 'baycfg': case 'cart': case 'svc': case 'lvcrane': case 'readiness':
        return <SiteOverlay o={o} close={close} />;
      case 'fd': case 'count': case 'crewbrief': case 'suitup':
        return <LaunchDayOverlay o={o} close={close} />;
      case 'manual':
        return (
          <Frame kicker="RIWA-FSR-001" title="Mission Manual" wide onClose={close}>
            <ManualBook />
          </Frame>
        );
    }
  };
  return view(overlay);
}
