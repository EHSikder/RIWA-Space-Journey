/**
 * The flight simulator on the title screen: the Orion-like reference design in the parking orbit on a
 * launch day in May 2027, tanks as the pad would load them, a fixed seed — for trying the cockpit
 * without playing the career up to launch.
 */
import { loadTargets } from '../game/site/loads';
import { ORION_REFERENCE } from '../sim/design/design';
import { startFlight } from './flightState';

export function startFlightSimulator(seed = 2027) {
  const d = ORION_REFERENCE;
  const lt = loadTargets(d);
  const sim = startFlight({ design: d, dayUtcMs: Date.UTC(2027, 4, 11), loaded: { o2Kg: lt.o2Kg, n2Kg: lt.n2Kg, waterKg: lt.waterKg }, seed });
  sim.logEvent('CAPCOM', 'Orion, Houston. Good insertion; you are in a 185 kilometre parking orbit. Systems look good from here.');
  return sim;
}
