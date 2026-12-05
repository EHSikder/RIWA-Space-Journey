/**
 * What the display keys do. Page keys change the unit's page; soft keys act on the ship (attitude, the
 * storm shelter, acknowledging the master alarm) or on the page (map scale, subpage, scrolling, zoom).
 * Burn keys hand over to the mission flow, which owns the burn sequence.
 */
import { acknowledge } from '../sim/systems/cw';
import { duState, type DuAction } from './displays';
import { flight, useFlight } from './flightState';
import type { AttitudeMode } from './flightSim';

/** The mission flow registers how burns are requested and armed (4D). */
export const burnHooks: { request: (() => void) | null; arm: (() => void) | null } = { request: null, arm: null };

export function duAction(du: number, a: DuAction): void {
  const ui = useFlight.getState();
  const sim = flight.sim;
  if (a.kind === 'page') {
    ui.setPage(du, a.page);
    duState[du].scroll = 0;
    return;
  }
  const [key, arg] = a.id.split(':');
  const st = duState[du];
  switch (key) {
    case 'zoom':
      ui.setZoom(ui.zoom === du ? null : du);
      break;
    case 'att':
      if (sim && sim.attitude !== 'burn') {
        sim.attitude = arg as AttitudeMode;
        sim.logEvent('CREW', `Attitude ${arg.toUpperCase()} selected`);
      }
      break;
    case 'map':
      st.mapMoon = arg === 'moon';
      break;
    case 'sys':
      st.sys = Number(arg);
      break;
    case 'scroll':
      st.scroll = arg === 'now' ? 0 : Math.max(-6, st.scroll + (arg === 'up' ? -3 : 3));
      break;
    case 'cw':
      if (sim) sim.sys = { ...sim.sys, alarms: acknowledge(sim.sys.alarms) };
      break;
    case 'comm':
      if (sim) {
        sim.sheltered = !sim.sheltered;
        sim.logEvent('CREW', sim.sheltered ? 'Crew moving into the storm shelter' : 'Crew out of the shelter');
      }
      break;
    case 'burn':
      if (arg === 'request') burnHooks.request?.();
      else burnHooks.arm?.();
      if (!burnHooks.request && sim) sim.logEvent('CAPCOM', 'No burn is planned at the moment.');
      break;
  }
  ui.bump();
}
