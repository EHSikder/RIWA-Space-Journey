import { useEffect, useState } from 'react';
import { currentObjective, type Objective } from '../../game/quests';
import { planOf, useGame } from '../../game/store';
import { setMuted, isMuted } from '../../game/sfx';
import { interact, usePrompt } from '../../world/interaction';
import { cancelFit, work } from '../../world/work';
import { useUi } from '../../state/store';
import { ROOMS } from '../../world/layout';
import { clock } from '../../game/launchday/countdown';
import { Overlays } from './Overlays';
import { AimHud, ClockChip, PendantHud, SitePendantHud, ToolBelt, WorkPanel } from './WorkHud';

function useLocked() {
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    const f = () => setLocked(!!document.pointerLockElement);
    document.addEventListener('pointerlockchange', f);
    return () => document.removeEventListener('pointerlockchange', f);
  }, []);
  return locked;
}

/** Keyboard actions (edge-triggered) and pointer-lock release when a screen opens. */
function KeyActions() {
  const overlay = useGame((s) => s.overlay);
  useEffect(() => {
    if (overlay && document.pointerLockElement) document.exitPointerLock();
  }, [overlay]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const g = useGame.getState();
      const typing = (e.target as HTMLElement)?.tagName === 'INPUT';
      if (e.code === 'Tab') {
        e.preventDefault();
        g.setOverlay(g.overlay?.kind === 'directory' ? null : { kind: 'directory' });
        return;
      }
      if (e.code === 'Escape' && g.overlay) {
        if (g.overlay.kind === 'manual') g.setFlag('manualRead');
        if (g.overlay.kind === 'brief') g.setFlag('briefRead');
        g.setOverlay(null);
        return;
      }
      if (g.overlay || typing || e.repeat) return;
      if (e.code === 'KeyE') interact();
      if (e.code === 'KeyQ') {
        if (work.fit) cancelFit();
        else if (g.carried && g.zone === 'highbay') g.toast('Carry it back to the stores counter to return it (or fit it).');
      }
      if (e.code === 'KeyF') {
        const id = g.ait.activeWo;
        if (id) g.callQa(id);
      }
      if (e.code === 'KeyJ') g.setOverlay({ kind: 'woboard' });
      if (e.code === 'KeyV') g.setCamera(g.camera === 'tpp' ? 'fpp' : 'tpp');
      if (e.code === 'KeyM' && g.flags.hasManual) g.setOverlay({ kind: 'manual' });
      if (e.code === 'KeyN') setMuted(!isMuted());
      if (/^Digit[1-6]$/.test(e.code)) g.selectTool(Number(e.code.slice(5)) - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}

function ObjectiveCard() {
  const mode = useGame((s) => s.mode);
  const [o, setO] = useState<Objective | null>(null);
  useEffect(() => {
    const id = setInterval(() => setO(currentObjective(useGame.getState())), 300);
    return () => clearInterval(id);
  }, []);
  if (mode !== 'guided' || !o) return null;
  return (
    <div className="objective">
      <div className="obj-step">OBJECTIVE {o.step} / {o.total}</div>
      <div className="obj-title">{o.title}</div>
      <div className="obj-text">{o.text}</div>
    </div>
  );
}

/** T-minus on launch day. */
function CountChip() {
  const c = useGame((s) => s.count);
  if (!c || c.phase === 'handoff') return null;
  return <span className={c.hold ? 'late' : ''} title={c.hold?.reason ?? 'Counting'}>T-{clock(-c.t)}{c.hold ? ' HOLD' : ''}</span>;
}

/** SCAPE breathing air while suited, and the vapor or fire alarm until you are out of the bay. */
function ScapeBanner() {
  const outfit = useGame((s) => s.outfit);
  const air = useGame((s) => s.site.scapeAir);
  const hazard = useGame((s) => s.site.hazard);
  const [, force] = useState(0);
  useEffect(() => {
    if (!hazard || hazard.evacuated) return;
    const id = setInterval(() => force((x) => x + 1), 250);
    return () => clearInterval(id);
  }, [hazard]);
  if (hazard && !hazard.evacuated) {
    const left = Math.max(0, (hazard.evacuateBy - Date.now()) / 1000);
    return (
      <div className="banner-alarm">
        <b>{hazard.kind === 'fire' ? 'FIRE IN THE BAY' : 'VAPOR ALARM'}</b> · {hazard.cause}
        <div>Leave the hazardous bay now: {left.toFixed(0)} s</div>
      </div>
    );
  }
  if (outfit !== 'scape') return null;
  const min = air * 60;
  return (
    <div className={`banner-scape ${min < 20 ? 'low' : ''}`}>
      SCAPE air {Math.floor(min / 60)}:{String(Math.floor(min % 60)).padStart(2, '0')} left
    </div>
  );
}

export function GameHud() {
  const prompt = usePrompt((s) => s.prompt);
  const toasts = useGame((s) => s.toasts);
  const overlay = useGame((s) => s.overlay);
  const camera = useGame((s) => s.camera);
  const carried = useGame((s) => s.carried);
  const outfit = useGame((s) => s.outfit);
  const mode = useGame((s) => s.mode);
  const zone = useGame((s) => s.zone);
  const draft = useGame((s) => s.draft);
  const setScreen = useUi((s) => s.setScreen);
  const locked = useLocked();
  const carriedName = carried ? planOf(draft).byId[carried]?.name : null;

  return (
    <div className="ghud">
      <KeyActions />
      <ObjectiveCard />
      <WorkPanel />
      <div className="ghud-status">
        <ClockChip />
        <CountChip />
        <span>{zone ? ROOMS.find((r) => r.id === zone)?.name ?? zone : '—'}</span>
        <span>{outfit === 'cleanroom' ? 'gowned' : outfit === 'scape' ? 'SCAPE suit' : outfit === 'ocss' ? 'launch suit' : 'office clothes'}</span>
        <span>{mode}</span>
        <button className="ghost" onClick={() => setScreen('title')}>Menu</button>
      </div>
      {carriedName && <div className="carrying">Carrying: {carriedName}</div>}
      <ScapeBanner />
      {!overlay && prompt && (
        <div className={`prompt ${prompt.enabled ? '' : 'disabled'}`}>
          <kbd>E</kbd> {prompt.label}
          {!prompt.enabled && prompt.reason && <small>{prompt.reason}</small>}
        </div>
      )}
      <AimHud />
      <PendantHud />
      <SitePendantHud />
      {!overlay && locked && <div className="crosshair" />}
      {!overlay && !locked && <div className="click-hint">Click to look around</div>}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className="toast">{t.text}</div>
        ))}
      </div>
      <ToolBelt />
      <div className="keys-hint">
        <span><kbd>WASD</kbd> move</span>
        <span><kbd>E</kbd> interact</span>
        <span><kbd>LMB</kbd> use tool</span>
        <span><kbd>1–6</kbd> tools</span>
        {mode === 'expert' && <span><kbd>R</kbd>+wheel set wrench</span>}
        <span><kbd>F</kbd> QA</span>
        <span><kbd>J</kbd> work orders</span>
        <span><kbd>V</kbd> {camera === 'tpp' ? 'first person' : 'third person'}</span>
        <span><kbd>Tab</kbd> map</span>
      </div>
      <Overlays />
    </div>
  );
}
