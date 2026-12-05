import { useEffect, useState } from 'react';
import { currentTask, pendingPoints, woState } from '../../game/ait/engine';
import { calExpired, TOOL_BY_ID } from '../../game/ait/tools';
import { clockLabel, LAUNCH_DAY, planOf, useGame } from '../../game/store';
import { HOURS_PER_DAY } from '../../game/ait/engine';
import { crane } from '../../world/build/CraneRig';
import { siteCrane } from '../../world/build/SiteCrane';
import { fitAligned, useWorkHud } from '../../world/work';

/** The paper work order, on the side of the screen: steps, specs, tools, notes. */
export function WorkPanel() {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const mode = useGame((s) => s.mode);
  const qaCall = useGame((s) => s.qaCall);
  const zone = useGame((s) => s.zone);
  const plan = planOf(draft);
  const id = ait.activeWo;
  if (!id || zone !== 'highbay') return null;
  const d = plan.byId[id];
  const s = ait.items[id];
  if (!d || !s) return null;
  const state = woState(plan, ait, id);
  const task = currentTask(d, s);
  const left = task ? pendingPoints(d, s, ait) : [];
  const mount = s.mount ? d.mounts.find((m) => m.id === s.mount)?.label : d.mounts.length > 1 ? `${d.mounts.length} mount options` : d.mounts[0].label;
  return (
    <div className="wo-panel">
      <div className="wo-head">
        <span className="wo-pn">{d.pn}</span>
        <span className={`wo-state ${state}`}>{state === 'qa' ? (qaCall ? 'QA on the way' : 'ready for QA') : state}</span>
      </div>
      <div className="wo-title">{d.name}</div>
      <div className="wo-meta">
        S/N {String(s.sn).padStart(3, '0')} · {d.massKg.toFixed(d.massKg < 10 ? 1 : 0)} kg · {mount}
        {d.esd && <span className="tag esd">ESD</span>}
        {d.carry === 'crane' && <span className="tag">CRANE</span>}
      </div>
      {d.note && <div className="wo-note">{d.note}</div>}
      {s.rework.length > 0 && (
        <div className="wo-rework">
          <b>Rework</b>
          {s.rework.map((r) => <div key={r.id}>{r.reason}</div>)}
        </div>
      )}
      <ol className="wo-steps">
        {d.steps.map((st, i) => {
          const done = i < s.step;
          const cur = i === s.step && !s.rework.length;
          const order = st.order && mode === 'expert' && cur ? ` · order ${st.order.map((k) => st.points![k].id).join('-')}` : '';
          return (
            <li key={i} className={done ? 'done' : cur ? 'cur' : ''}>
              <span>{st.text}{order}</span>
              {cur && st.points && st.points.length > 1 && <small>{st.points.length - left.length}/{st.points.length}</small>}
            </li>
          );
        })}
      </ol>
      <div className="wo-foot">
        {task && toolLine(task.step.kind, task.step.spec, ait.belt, ait.active)}
        {state === 'qa' && !qaCall && <div className="wo-hint"><kbd>F</kbd> call QA for buy-off</div>}
      </div>
    </div>
  );
}

function toolLine(kind: string, spec: number | undefined, belt: string[], active: number) {
  const tool = belt[active] ? TOOL_BY_ID[belt[active] as keyof typeof TOOL_BY_ID] : null;
  const needs: Record<string, string> = {
    torque: `Torque wrench${spec ? ` (${spec} N·m)` : ''}`, fitting: `Crowfoot wrench (${spec} N·m)`, rf: 'SMA 0.9 N·m wrench', stripe: 'Torque-stripe pen',
    lockwire: 'Lockwire pliers', tape: 'MLI tape', tim: 'Thermal pads', prep: 'Bond prep kit', bond: 'Milliohm meter', leak: 'Helium sniffer', inspect: 'Flashlight', photo: 'Closeout camera',
    mate: 'Hands (gloves)', clamp: 'Hands', strap: 'Hands', place: 'Hands / crane', hatch: 'Hands', align: 'Laser tracker (by the stand)', crane: 'Crane console', qa: 'QA inspector', rbf: 'Hands',
  };
  return (
    <div className="wo-tool">
      Needs: <b>{needs[kind] ?? kind}</b>
      {tool && <span> · in hand: {tool.short}</span>}
    </div>
  );
}

/** Tool bag: numbered slots, the active one highlighted, wrench settings shown. */
export function ToolBelt() {
  const belt = useGame((s) => s.ait.belt);
  const active = useGame((s) => s.ait.active);
  const wrench = useGame((s) => s.ait.wrench);
  const esd = useGame((s) => s.ait.esd);
  const zone = useGame((s) => s.zone);
  if (zone !== 'highbay' && belt.length === 0) return null;
  return (
    <div className="belt">
      {belt.map((t, i) => {
        const def = TOOL_BY_ID[t];
        return (
          <div key={t} className={`slot ${i === active ? 'on' : ''} ${calExpired(def) ? 'cal' : ''}`}>
            <kbd>{i + 1}</kbd>
            <span>{def.short}</span>
            {def.range && def.kind !== 'sma' && <small>{(wrench[t] ?? def.range[0]).toFixed(def.range[1] <= 12 ? 1 : 0)} N·m</small>}
          </div>
        );
      })}
      {belt.length === 0 && <div className="slot empty">No tools — the shadow board is by the entrance</div>}
      <div className={`slot esd ${esd ? 'on' : ''}`}>{esd ? `ESD strap: ${esd.toUpperCase()} stand` : 'ESD strap: not plugged in'}</div>
    </div>
  );
}

/** What the crosshair is on, and the gauge while you hold an action. */
export function AimHud() {
  const aim = useWorkHud((s) => s.aim);
  const action = useWorkHud((s) => s.action);
  const fit = useWorkHud((s) => s.fit);
  const mode = useGame((s) => s.mode);
  const overlay = useGame((s) => s.overlay);
  if (overlay) return null;
  if (fit) {
    const ok = fitAligned(fit);
    return (
      <div className="aim-hud fit">
        <div className="pins">
          <div className="pin target" />
          <div className="pin" style={{ transform: `translate(${fit.dx * 2500}px, ${fit.rot * 600}px)` }} />
        </div>
        <div className={`aim-label ${ok ? 'ok' : ''}`}>
          {ok ? <span><kbd>E</kbd> seat it — the pins line up</span> : <span>Line up the guide pins with the mouse · {(Math.abs(fit.dx) * 1000).toFixed(0)} mm · {((Math.abs(fit.rot) * 180) / Math.PI).toFixed(1)}° · <kbd>Q</kbd> back off</span>}
        </div>
      </div>
    );
  }
  if (action) {
    const torque = ['torque', 'fitting', 'rf'].includes(action.kind);
    const frac = torque ? action.value / (action.spec * 1.4) : action.kind === 'lockwire' ? action.value / 12 : action.value;
    return (
      <div className="aim-hud">
        <div className="gauge">
          {torque && mode === 'guided' && <div className="band" style={{ left: `${(0.9 / 1.4) * 100}%`, width: `${(0.2 / 1.4) * 100}%` }} />}
          {action.kind === 'lockwire' && mode === 'guided' && <div className="band" style={{ left: `${(7 / 12) * 100}%`, width: `${(3 / 12) * 100}%` }} />}
          {action.kind === 'mate' && <div className="band" style={{ left: '97%', width: '3%' }} />}
          <div className={`needle ${action.clicked ? 'clicked' : ''}`} style={{ width: `${Math.min(1, frac) * 100}%` }} />
        </div>
        <div className="aim-label">
          {torque
            ? mode === 'guided'
              ? `${action.value.toFixed(1)} / ${action.spec} N·m ${action.clicked ? '— CLICK: let go!' : ''}`
              : action.clicked ? 'click' : 'pulling…'
            : action.kind === 'lockwire'
              ? `${Math.floor(action.value)} twists`
              : action.kind === 'mate' || action.kind === 'remate'
                ? action.clicked ? 'Click — fully mated' : mode === 'guided' ? `Coupling ${(action.value * 100).toFixed(0)}%` : 'turning…'
                : `${(action.value * 100).toFixed(0)}%`}
        </div>
      </div>
    );
  }
  if (!aim) return null;
  return (
    <div className={`aim-hud ${aim.enabled ? '' : 'disabled'}`}>
      <div className="aim-label">
        <kbd>{aim.button === 'E' ? 'E' : 'Hold LMB'}</kbd> {aim.label}
        {!aim.enabled && aim.reason && <small>{aim.reason}</small>}
      </div>
    </div>
  );
}

/** Crane pendant read-out (expert, manual lifts). */
export function PendantHud() {
  const job = useGame((s) => s.craneJob);
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((x) => x + 1), 120);
    return () => clearInterval(id);
  }, []);
  if (!job || !crane.manual) return null;
  return (
    <div className="pendant">
      <b>CRANE PENDANT</b>
      <div>Hook {crane.y.toFixed(2)} m · swing {(Math.hypot(crane.sx, crane.sz) * 100).toFixed(0)} cm</div>
      <div>{crane.attached ? `Load on hook · ${(crane.err * 100).toFixed(1)} cm from the pins${crane.blocked ? ' — NOT ALIGNED' : ''}` : 'No load — bring the hook down over the lifting fixture, then E'}</div>
      <div className="keys"><kbd>←→</kbd> bridge <kbd>↑↓</kbd> trolley <kbd>R</kbd>/<kbd>F</kbd> hoist <kbd>Shift</kbd> fast</div>
    </div>
  );
}

/** Launch-site crane pendant or integration-cart read-out (expert). */
export function SitePendantHud() {
  const job = useGame((s) => s.site.lvJob);
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((x) => x + 1), 120);
    return () => clearInterval(id);
  }, []);
  if (!job?.manual) return null;
  if (siteCrane.kind === 'cart') {
    return (
      <div className="pendant">
        <b>INTEGRATION CART</b>
        <div>{(siteCrane.above * 100).toFixed(0)} cm to the payload adapter · cradle off by {(siteCrane.err * 1000).toFixed(0)} mm{siteCrane.blocked ? ' — NOT ALIGNED' : ''}</div>
        <div className="keys"><kbd>↑↓</kbd> drive <kbd>←→</kbd> cradle sideways <kbd>R</kbd>/<kbd>F</kbd> cradle height <kbd>Shift</kbd> fast</div>
      </div>
    );
  }
  return (
    <div className="pendant">
      <b>CRANE PENDANT</b>
      <div>{siteCrane.above.toFixed(2)} m above the stage adapter · {(siteCrane.err * 100).toFixed(1)} cm from the pins{siteCrane.blocked ? ' — NOT ALIGNED' : ''}</div>
      <div className="keys"><kbd>←→</kbd> bridge <kbd>↑↓</kbd> trolley <kbd>R</kbd>/<kbd>F</kbd> hoist <kbd>Shift</kbd> fast</div>
    </div>
  );
}

/** Program day and the launch window. */
export function ClockChip() {
  const clock = useGame((s) => Math.floor(s.ait.clock * 4) / 4);
  const day = clock / HOURS_PER_DAY;
  return (
    <span className={day > LAUNCH_DAY - 10 ? 'late' : ''} title="Working hours run at one minute per real second; every task adds its labour">
      {clockLabel(clock)} · L−{Math.max(0, LAUNCH_DAY - day).toFixed(0)} d
    </span>
  );
}
