/**
 * The crew's checklist in the seat, worked while the count runs: comm checks, the suit leak check (with
 * the suit umbilical connected), the cabin leak check after the hatch is closed, the pre-launch switch
 * configuration that launch control verifies from its telemetry, the abort-mode review, the final poll
 * and the visors. Mistakes are reported back and cost holds while the team works them.
 */
import { useMemo, useState } from 'react';
import { gateDone, gateOpen, lccNow, upperWindsGo, type CountState, type GateId } from '../game/launchday/countdown';
import { sfx } from '../game/sfx';
import { useGame } from '../game/store';
import { SuitLeakCheck } from '../ui/game/LaunchDayOverlays';
import { say } from './voice';

type Mistake = { text: string; minutes: number };

const done = (g: GateId, mistakes: Mistake[] = []) => {
  useGame.getState().doGate(g, mistakes);
  sfx('ok');
};

// ------------------------------------------------------------------ comm checks
function CommCheck({ c }: { c: CountState }) {
  const [step, setStep] = useState(0);
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  const cs = c.callsign;
  const calls = [
    { who: 'Test Director', line: `${cs}, Test, comm check on OIS-1.`, options: [`Test, ${cs}, loud and clear on OIS-1.`, `Test, ${cs}, loud and clear on OIS-2.`, 'Say again?'], right: 0, wrong: 'Comm check answered on the wrong loop' },
    { who: 'Houston CAPCOM', line: `${cs}, Houston, comm check on S-band.`, options: [`Houston, ${cs}, read you five by five.`, `Test, ${cs}, five by five.`, 'Stand by.'], right: 0, wrong: 'Crew answered Houston on the launch control loop' },
  ];
  const k = calls[step];
  const pick = (i: number) => {
    if (i === k.right) {
      sfx('radio');
      if (step + 1 < calls.length) setStep(step + 1);
      else done('comm', mistakes);
    } else if (i === 2) {
      sfx('radio');
    } else {
      sfx('fail');
      setMistakes((m) => [...m, { text: k.wrong, minutes: 3 }]);
      say('NTD', `${cs}, we did not copy on that loop. Say again on the right one.`);
    }
  };
  return (
    <>
      <p className="small"><b>{k.who}:</b> “{k.line}”</p>
      <div className="btn-col">{k.options.map((o, i) => <button key={o} onClick={() => pick(i)}>{o}</button>)}</div>
    </>
  );
}

// ------------------------------------------------------------------ suit leak check in the seat
function SeatSuitCheck() {
  const [umb, setUmb] = useState(false);
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  return (
    <>
      <p className="small">Connect the suit umbilical (oxygen/nitrogen and comm) to the seat, then leak-check the suit.</p>
      <div className="btn-row"><button className={umb ? 'on' : ''} onClick={() => { setUmb(!umb); sfx('snap'); }}>{umb ? 'Suit umbilical connected' : 'Connect the suit umbilical'}</button></div>
      <SuitLeakCheck
        seals={[{ id: 'umb', label: 'the suit umbilical at the seat', ok: umb }]}
        onPass={() => done('suitleak', mistakes)}
        onFail={(why) => setMistakes((m) => [...m, { text: `Suit leak check failed (${why})`, minutes: 6 }])}
      />
    </>
  );
}

// ------------------------------------------------------------------ cabin leak check
function CabinLeak({ c }: { c: CountState }) {
  const [valve, setValve] = useState<'OPEN' | 'CLOSED'>('OPEN');
  const [ctl, setCtl] = useState<'AUTO' | 'GROUND'>('AUTO');
  const [phase, setPhase] = useState<'set' | 'run' | 'fail'>('set');
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  if (!c.hatch) return <p className="muted small">Waiting for the closeout crew to close the hatch.</p>;
  const run = () => {
    setPhase('run');
    say('NTD', `${c.callsign}, Test, pressurizing the cabin for the leak check.`);
    setTimeout(() => {
      if (valve === 'CLOSED' && ctl === 'GROUND') {
        say('NTD', 'Cabin leak check is good. Decay within limits.');
        done('cabinleak', mistakes);
      } else {
        sfx('fail');
        const why = valve !== 'CLOSED' ? 'cabin pressure relief valve open' : 'cabin pressure control not in GROUND';
        say('NTD', `${c.callsign}, the cabin is not holding pressure: we see the ${why}. Reconfigure and we'll run it again.`);
        setMistakes((m) => [...m, { text: `Cabin leak check failed: ${why}`, minutes: 12 }]);
        setPhase('fail');
      }
    }, 3500);
  };
  return (
    <>
      <p className="small">The hatch is closed. Configure the cabin for the leak check, then report ready.</p>
      <div className="switches">
        <label>Cabin pressure relief valve <button onClick={() => setValve(valve === 'OPEN' ? 'CLOSED' : 'OPEN')}>{valve}</button></label>
        <label>Cabin pressure control <button onClick={() => setCtl(ctl === 'AUTO' ? 'GROUND' : 'AUTO')}>{ctl}</button></label>
      </div>
      <div className="btn-row"><button className="primary" disabled={phase === 'run'} onClick={run}>{phase === 'run' ? 'Pressurizing…' : phase === 'fail' ? 'Report ready again' : 'Report ready for the cabin leak check'}</button></div>
    </>
  );
}

// ------------------------------------------------------------------ switch configuration
const SWITCHES: { id: string; label: string; options: string[]; target: string }[] = [
  { id: 'abort', label: 'Abort mode select', options: ['MANUAL', 'AUTO'], target: 'AUTO' },
  { id: 'timer', label: 'Event timer', options: ['STOP', 'SYNC'], target: 'SYNC' },
  { id: 'fan', label: 'Cabin fan', options: ['OFF', 'ON'], target: 'ON' },
  { id: 'o2', label: 'Suit O₂ flow', options: ['LOW', 'HIGH'], target: 'HIGH' },
  { id: 'comm', label: 'Comm', options: ['OIS-1', 'OIS-1 + S-BAND'], target: 'OIS-1 + S-BAND' },
  { id: 'disp', label: 'Displays', options: ['SYSTEMS', 'ASCENT'], target: 'ASCENT' },
  { id: 'rcs', label: 'Crew module RCS', options: ['SAFE', 'ARMED'], target: 'SAFE' },
  { id: 'seat', label: 'Seat and harness', options: ['LOOSE', 'LOCKED'], target: 'LOCKED' },
];

function Switches({ c }: { c: CountState }) {
  const init = useMemo(() => Object.fromEntries(SWITCHES.map((s, i) => [s.id, s.options[(c.seed + i) % 2]])), [c.seed]);
  const [set, setSet] = useState<Record<string, string>>(init);
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  const guided = useGame((s) => s.mode) === 'guided';
  const report = () => {
    const wrong = SWITCHES.filter((s) => set[s.id] !== s.target);
    if (!wrong.length) {
      say('NTD', `${c.callsign}, we confirm your configuration. Thank you.`);
      done('switches', mistakes);
      return;
    }
    sfx('fail');
    say('NTD', `${c.callsign}, Test: we show ${wrong[0].label.toLowerCase()} in ${set[wrong[0].id]}. Please verify.`);
    setMistakes((m) => [...m, ...wrong.map((w) => ({ text: `${w.label} found in ${set[w.id]}`, minutes: 3 }))]);
  };
  return (
    <>
      <p className="small">Pre-launch configuration, from the cue card. Launch control checks it on telemetry.</p>
      <div className="switches">
        {SWITCHES.map((s) => (
          <label key={s.id}>
            {s.label}{guided && <small className="muted"> → {s.target}</small>}
            <button className={set[s.id] === s.target ? 'on' : ''} onClick={() => { setSet({ ...set, [s.id]: s.options[(s.options.indexOf(set[s.id]) + 1) % s.options.length] }); sfx('click'); }}>{set[s.id]}</button>
          </label>
        ))}
      </div>
      {!guided && <p className="muted small">Cue card: abort AUTO · timer SYNC · fan ON · suit O₂ HIGH · OIS-1 + S-band · ascent displays · CM RCS SAFE · seat LOCKED.</p>}
      <div className="btn-row"><button className="primary" onClick={report}>Report configured for launch</button></div>
    </>
  );
}

// ------------------------------------------------------------------ abort modes
const ABORT_Q = [
  { q: 'From liftoff until the abort tower is jettisoned, an abort…', options: ['fires the launch abort system: the crew module is pulled away and parachutes down', 'separates the service module and burns its engine', 'waits for the boosters to burn out'], right: 0 },
  { q: 'After the tower is gone, before the vehicle has the energy for orbit, an abort…', options: ['fires the launch abort system', 'separates the spacecraft from the rocket for an entry and splashdown downrange', 'always aborts to orbit'], right: 1 },
  { q: 'Late in the ascent, with enough speed and service-module propellant, an abort…', options: ['returns to the Cape', 'goes to orbit on the service-module engine', 'jettisons the heat shield'], right: 1 },
];

function Aborts() {
  const [i, setI] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const k = ABORT_Q[i];
  const pick = (j: number) => {
    if (j !== k.right) {
      sfx('fail');
      setNote(`CAPCOM: negative — ${k.options[k.right]}.`);
      return;
    }
    sfx('ok');
    setNote(null);
    if (i + 1 < ABORT_Q.length) setI(i + 1);
    else done('aborts');
  };
  return (
    <>
      <p className="small"><b>Abort-mode review ({i + 1}/{ABORT_Q.length}):</b> {k.q}</p>
      <div className="btn-col">{k.options.map((o, j) => <button key={o} onClick={() => pick(j)}>{o}</button>)}</div>
      {note && <p className="warnc small">{note}</p>}
    </>
  );
}

// ------------------------------------------------------------------ the poll and the visors
function Poll({ c }: { c: CountState }) {
  const v = lccNow(c);
  const wx = v.length ? 'NO-GO' : 'GO';
  const answer = (go: boolean) => {
    if (go) {
      say('CREW', `${c.callsign} is GO.`);
      done('poll');
    } else {
      say('CREW', `${c.callsign} is NO-GO.`);
      useGame.getState().doGate('poll', [{ text: 'The crew called NO-GO in the poll', minutes: 10 }]);
    }
  };
  return (
    <>
      <p className="small"><b>Launch Director:</b> “Booster?” GO. “Core?” GO. “Range?” GO. “Weather?” {wx}. “Flight Dynamics?” {upperWindsGo(c) ? 'GO' : 'NO-GO'}. “{c.callsign}?”</p>
      <div className="btn-row">
        <button className="primary" onClick={() => answer(true)}>“{c.callsign} is GO.”</button>
        <button className="danger" onClick={() => answer(false)}>“{c.callsign} is NO-GO.”</button>
      </div>
    </>
  );
}

const TASK: Partial<Record<GateId, (c: CountState) => React.ReactNode>> = {
  comm: (c) => <CommCheck c={c} />,
  suitleak: () => <SeatSuitCheck />,
  cabinleak: (c) => <CabinLeak c={c} />,
  switches: (c) => <Switches c={c} />,
  aborts: () => <Aborts />,
  poll: (c) => <Poll c={c} />,
  visors: () => (
    <div className="btn-row"><button className="primary" onClick={() => { sfx('snap'); done('visors'); }}>Close and lock the visor</button></div>
  ),
};

const ORDER: GateId[] = ['comm', 'suitleak', 'cabinleak', 'switches', 'aborts', 'poll', 'visors'];
const LABEL: Record<string, string> = {
  comm: 'Comm checks', suitleak: 'Suit leak check', cabinleak: 'Cabin leak check', switches: 'Switch configuration', aborts: 'Abort-mode review', poll: 'Final poll', visors: 'Visors',
};

export function CrewChecklist({ c }: { c: CountState }) {
  const open = ORDER.find((g) => gateOpen(c, g));
  return (
    <div className="lh-right panel checklist">
      <h3>Crew checklist</h3>
      <ul className="checks">
        {ORDER.map((g) => <li key={g} className={gateDone(c, g) ? 'ok' : g === open ? 'warnc' : 'muted'}>{gateDone(c, g) ? '✔' : g === open ? '▶' : '·'} {LABEL[g]}</li>)}
      </ul>
      {open ? <div key={open} className="task">{TASK[open]!(c)}</div> : <p className="muted small">{ORDER.every((g) => gateDone(c, g)) ? 'All done. Ride it out.' : 'Nothing for the crew right now: the count runs on.'}</p>}
    </div>
  );
}
