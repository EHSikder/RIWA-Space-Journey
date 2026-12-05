/**
 * Runs the career countdown: steps it from the world (time-lapsed while nobody needs you, live while the
 * crew has a job open) and from the launch scene, speaks the loop, and has Flight Dynamics re-run the
 * trajectory when the late balloon comes down on launch morning.
 */
import { newCount, pace, setLate, stepCount, WHO_NAME } from '../game/launchday/countdown';
import { clockDate, useGame } from '../game/store';
import { CAPSULES } from '../sim/design/catalog';
import { dayWinds, runFlightDynamics } from './flightDynamics';
import { setupFromCareer } from './fromCareer';
import { say } from './voice';
import { useLaunch } from './launchState';
import { useUi } from '../state/store';

let balloonBusy = false;

// development aid: drive launch day from the console
if (import.meta.env.DEV && typeof window !== 'undefined') {
  queueMicrotask(() => Object.assign(window as unknown as Record<string, unknown>, { __count: { beginLaunchDay, walkOut, driveCount } }));
}

/** The spacecraft's call sign on the loop. */
export function callsignOf(capsule: keyof typeof CAPSULES): string {
  return CAPSULES[capsule].name.split(/[-\s(]/)[0];
}

/** Call to stations: start the career countdown for the next launch window. */
export function beginLaunchDay() {
  const g = useGame.getState();
  const setup = setupFromCareer(g);
  const now = clockDate(g.ait.clock).getTime();
  let open = setup.utcMs;
  let c = newCount({ vehicle: setup.design.launchVehicle, callsign: callsignOf(setup.design.capsule), seed: g.ait.seed, month: setup.month, windowOpen: open });
  // too late for this window's full count: the next day's window (the Moon's comes back about 50 min later)
  while (c.utc < now) {
    open += 86_400_000 + 50 * 60_000;
    c = newCount({ vehicle: setup.design.launchVehicle, callsign: callsignOf(setup.design.capsule), seed: g.ait.seed, month: setup.month, windowOpen: open });
  }
  g.startLaunchDay(c);
  say('NTD', 'Call to stations. The launch team is on console for the countdown.');
}

/** Out of the O&C door and into the Astrovan: the launch scene takes over for the ride to the pad. */
export function walkOut() {
  const g = useGame.getState();
  g.doGate('walkout');
  useLaunch.getState().begin(setupFromCareer(useGame.getState()), 'ride');
  g.setOverlay(null);
  document.exitPointerLock?.();
  useUi.getState().setScreen('launch');
  say('PAO', 'The crew is walking out of the Operations and Checkout Building to the Astrovan.');
}

/** Advance the countdown by `realMs` of real time. */
export function driveCount(realMs: number, where: 'world' | 'scene') {
  const g = useGame.getState();
  const c = g.count;
  if (!c || c.phase !== 'count' || realMs <= 0) return;
  const k = pace(c, where);
  const { s, fresh } = stepCount(c, realMs * k);
  for (const l of fresh) {
    if (!l.say) continue;
    const urgent = /^(Hold|We are scrubbing|Hold the count)/.test(l.text);
    if (k <= 60 || urgent) say(l.who, l.text);
    if (where === 'world' && (k <= 60 || urgent)) g.toast(`${WHO_NAME[l.who]}: ${l.text}`);
  }
  g.setCount(s);
  if (s.balloonDue && !balloonBusy) {
    balloonBusy = true;
    setTimeout(() => {
      try {
        const st = useGame.getState();
        const cc = st.count;
        if (!cc?.balloonDue) return;
        const setup = setupFromCareer(st);
        const r = runFlightDynamics(setup, dayWinds(cc.seed, cc.attempt, cc.month, 'late'), st.fdPlan ?? undefined, true).result;
        const now = useGame.getState().count;
        if (now) useGame.getState().setCount(setLate(now, r));
      } finally {
        balloonBusy = false;
      }
    }, 60);
  }
}
