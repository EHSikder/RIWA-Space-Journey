/**
 * The flight HUD over the 3D view: mission clock, time warp, cameras, the master alarm, the voice loop
 * (spoken with the launch-day voices), and a display unit zoomed to full screen (clickable like the one
 * in the cabin).
 */
import { useEffect, useRef } from 'react';
import { formatUtc } from '../sim/core/time';
import { masterAlarm } from '../sim/systems/cw';
import { say, setVoiceEnabled, voiceEnabled } from '../launch/voice';
import { useUi } from '../state/store';
import { duAction } from './actions';
import { drawDu, DU_H, DU_W, hitDu } from './displays';
import { fdoBusy } from './fdoClient';
import { flight, useFlight, WARP_LEVELS, type FlightCamera } from './flightState';

const met = (s: number) => {
  const d = Math.floor(s / 86_400), h = Math.floor((s % 86_400) / 3600), m = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60);
  return `${d}/${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};

function ZoomedDu({ du }: { du: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const page = useFlight((s) => s.pages[du]);
  useFlight((s) => s.tick);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (g) drawDu(g, page, du, flight.sim);
  });
  const click = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const a = hitDu(page, du, flight.sim, (e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height);
    if (a) duAction(du, a);
  };
  return (
    <div className="du-zoom" onClick={() => useFlight.getState().setZoom(null)}>
      <canvas ref={ref} width={DU_W} height={DU_H} onClick={(e) => { e.stopPropagation(); click(e); }} />
      <div className="muted">Display unit {['left', 'centre', 'right'][du]} · click outside to close</div>
    </div>
  );
}

export function FlightHud() {
  const ui = useFlight();
  const sim = flight.sim;
  const spoken = useRef(0);

  // speak new loop lines
  useEffect(() => {
    if (!sim) return;
    for (; spoken.current < sim.log.length; spoken.current++) {
      const l = sim.log[spoken.current];
      if (l.who === 'CAPCOM') say('CAPCOM', l.text);
      else if (l.who === 'SYS') say('CREW', `Houston, master alarm: ${l.text.replace(/^(CAUTION|WARNING): /, '')}.`);
      else if (l.who === 'FD') say('FD', l.text);
    }
  });

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const s = useFlight.getState();
      if (e.key === ' ') { s.setPaused(!s.paused); e.preventDefault(); }
      if (e.key === '.' || e.key === '>') s.setWarp(WARP_LEVELS[Math.min(WARP_LEVELS.length - 1, WARP_LEVELS.indexOf(s.warp) + 1)]);
      if (e.key === ',' || e.key === '<') s.setWarp(WARP_LEVELS[Math.max(0, WARP_LEVELS.indexOf(s.warp) - 1)]);
      if (e.key === '1') s.setCamera('cockpit');
      if (e.key === '2') s.setCamera('chase');
      if (e.key === '3') s.setCamera('map');
      if (e.key === 'Escape') s.setZoom(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  if (!ui.active || !sim) return null;
  const alarm = masterAlarm(sim.sys.alarms);
  const warn = sim.sys.alarms.some((a) => a.level === 'warning' && !a.acked);
  const cams: [FlightCamera, string][] = [['cockpit', 'Cockpit'], ['chase', 'Outside'], ['map', 'Map']];
  return (
    <>
      <div className="flight-top">
        <div className="flight-clock">
          <div className="kicker">Flight day {Math.floor(sim.met / 86_400) + 1}</div>
          <div className="mono big">MET {met(sim.met)}</div>
          <div className="mono muted">{formatUtc(sim.t)}</div>
          {fdoBusy() && <div className="fdo-busy">Houston FDO is working a plan…</div>}
        </div>
        <div className="flight-controls">
          <div className="seg">
            {cams.map(([c, l]) => <button key={c} className={ui.camera === c ? 'on' : ''} onClick={() => ui.setCamera(c)}>{l}</button>)}
          </div>
          <div className="seg">
            <button className={ui.paused ? 'on' : ''} onClick={() => ui.setPaused(!ui.paused)}>{ui.paused ? '▶' : '❚❚'}</button>
            {WARP_LEVELS.map((w) => <button key={w} className={ui.warp === w ? 'on' : ''} onClick={() => ui.setWarp(w)}>{w}×</button>)}
          </div>
          <div className="seg">
            <button onClick={() => { setVoiceEnabled(!voiceEnabled()); ui.bump(); }}>{voiceEnabled() ? 'Voice on' : 'Voice off'}</button>
            <button onClick={() => { ui.end(); useUi.getState().setScreen('title'); }}>Exit</button>
          </div>
        </div>
      </div>
      {alarm && (
        <button className={`master-alarm ${warn ? 'warning' : 'caution'}`} onClick={() => duAction(1, { kind: 'soft', id: 'cw:ack' })}>
          MASTER {warn ? 'WARNING' : 'CAUTION'}
          <small>{sim.sys.alarms.filter((a) => !a.acked).map((a) => a.text).join(' · ')}</small>
        </button>
      )}
      <div className="flight-loop">
        {sim.log.slice(-6).map((l, i) => (
          <div key={i} className={l.level}>
            <span className="mono">{met(l.t - sim.t0)}</span> <b>{l.who}</b> {l.text}
          </div>
        ))}
      </div>
      {ui.camera === 'cockpit' && ui.zoom === null && <div className="flight-hint">Drag to look around · click the display keys · 1/2/3 cameras · , . warp · space pause</div>}
      {ui.zoom !== null && <ZoomedDu du={ui.zoom} />}
    </>
  );
}
