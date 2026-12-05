/**
 * The HUD for launch morning in the scene: the count bar (T-minus, holds, the window, how fast time is
 * running), the Astrovan ride, the pad-walk prompts, the cabin's checklist with the weather rules and the
 * voice loop, and the scrub.
 */
import { useEffect } from 'react';
import { clock, lccNow, pace, WHO_NAME, type CountState } from '../game/launchday/countdown';
import { useGame } from '../game/store';
import { useUi } from '../state/store';
import { CrewChecklist } from './CrewChecklist';
import { CAMERA_NAMES, useLaunch, type CameraMode } from './launchState';
import { usePadPrompt } from './scene/CrewDay';
import { hushLoop, setVoiceEnabled, voiceEnabled } from './voice';

const CABIN_CAMS: CameraMode[] = ['cockpit', 'pad', 'tower', 'tracker', 'chase'];

function CountBar({ c, where }: { c: CountState; where: string }) {
  const k = pace(c, 'scene');
  return (
    <div className="lh-top">
      <div className="lh-clock">T-{clock(-c.t)}</div>
      <div className="lh-phase">{c.phase === 'scrubbed' ? 'SCRUBBED' : c.hold ? c.hold.reason : 'Counting'}</div>
      <div className="lh-sub">{where} · window {new Date(c.windowOpen).toISOString().slice(11, 16)}–{new Date(c.windowClose).toISOString().slice(11, 16)} UTC · {k > 1 ? `time ×${k}` : 'real time'}</div>
    </div>
  );
}

function Loop({ c }: { c: CountState }) {
  const v = lccNow(c);
  return (
    <div className="lh-left panel">
      <h3>Weather rules</h3>
      {v.length ? v.map((x) => <div key={x.rule} className="lh-row bad"><span>NO-GO</span><b>{x.text}</b></div>) : <div className="lh-row ok"><span>All</span><b>GO</b></div>}
      <h3>Voice loop</h3>
      <div className="lh-log small">
        {c.log.slice(-7).map((l, i) => <div key={i}><span className="mono">T-{clock(-l.t)}</span> <b>{WHO_NAME[l.who]}:</b> {l.text}</div>)}
      </div>
      <div className="btn-row">
        <button className="ghost" onClick={() => { setVoiceEnabled(!voiceEnabled()); useLaunch.setState({}); }}>{voiceEnabled() ? 'Voices on' : 'Voices off'}</button>
      </div>
    </div>
  );
}

function Scrub({ c }: { c: CountState }) {
  const back = () => {
    hushLoop();
    useGame.getState().recycleCount();
    useUi.getState().setScreen('world');
  };
  const s = c.scrubs[c.scrubs.length - 1];
  return (
    <div className="lh-confirm panel">
      <h3>Scrub</h3>
      <p>{s?.reason ?? 'The attempt is over.'} The launch team recycles {c.tanked ? '48' : '24'} hours; scrubs so far cost ${c.costM.toFixed(1)}M.</p>
      <button className="primary" onClick={back}>Egress: back to crew quarters</button>
    </div>
  );
}

export function CrewDayHud() {
  const stage = useLaunch((s) => s.stage);
  const camera = useLaunch((s) => s.camera);
  const c = useGame((s) => s.count);
  const prompt = usePadPrompt((s) => s.text);
  const setCamera = useLaunch((s) => s.setCamera);
  useEffect(() => {
    if (stage !== 'cabin') return;
    const key = (e: KeyboardEvent) => {
      const i = Number(e.key);
      if (i >= 1 && i <= CABIN_CAMS.length) setCamera(CABIN_CAMS[i - 1]);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [stage, setCamera]);
  if (!c) return null;
  return (
    <div className="hud launch-hud">
      <CountBar c={c} where={stage === 'ride' ? 'Astrovan to the pad' : stage === 'pad' ? 'At the pad' : 'In the seat'} />
      {stage === 'pad' && (
        <>
          {prompt && <div className="prompt"><kbd>E</kbd> {prompt.replace(/^E: /, '')}</div>}
          <div className="keys-hint"><span><kbd>WASD</kbd> walk</span><span><kbd>Shift</kbd> hurry</span><span>drag to look · wheel to zoom</span><span>Elevator at the foot of the tower, then the crew access arm to the white room</span></div>
        </>
      )}
      {stage === 'cabin' && (
        <>
          <Loop c={c} />
          <CrewChecklist c={c} />
          <div className="lh-controls">
            {CABIN_CAMS.map((m, i) => <button key={m} className={camera === m ? 'on' : ''} onClick={() => setCamera(m)}>{i + 1} {CAMERA_NAMES[m].split(':')[0].split(' (')[0]}</button>)}
          </div>
        </>
      )}
      {c.phase === 'scrubbed' && <Scrub c={c} />}
    </div>
  );
}
