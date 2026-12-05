/**
 * Step 4D: whole missions flown headless — the mission flow driving the live simulation from the parking
 * orbit to RELAY-1 on station, the FDO solvers called synchronously instead of through the worker.
 */
import { describe, expect, it } from 'vitest';
import { R_MOON } from '../src/sim/core/constants';
import { computeBudgets } from '../src/sim/design/budgets';
import { ORION_REFERENCE, type Design } from '../src/sim/design/design';
import { lunarOrbitOf } from '../src/sim/fdo/relay';
import { loadTargets } from '../src/game/site/loads';
import { parkingFor, parkingOrbit, upperStageFor } from '../src/flight/flightState';
import { FlightSim } from '../src/flight/flightSim';
import { Mission, type FdoFn } from '../src/flight/mission';
import { runFdo } from '../src/flight/fdoRun';

const fdo: FdoFn = async <T,>(req: Parameters<FdoFn>[0]) => runFdo(req) as T;

async function fly(d: Design, mode: 'guided' | 'expert', maxDays = 20) {
  if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.MISSION_LOG) (globalThis as { __fdoDebug?: boolean }).__fdoDebug = true;
  const lt = loadTargets(d);
  const b = computeBudgets(d);
  const p = parkingOrbit(Date.UTC(2027, 4, 11), 3.5, parkingFor(d));
  const upper = upperStageFor(d);
  const sim = new FlightSim({
    design: d, t: p.t, s: p.s, massKg: b.mass.stackAtTliKg + upper.dryKg + upper.propKg, propellantKg: d.propellantKg,
    loaded: { o2Kg: lt.o2Kg, n2Kg: lt.n2Kg, waterKg: lt.waterKg }, seed: 99, defects: [], events: [], durationS: maxDays * 86_400, upper,
  });
  // a clean run: no random failures, so the flow itself is what is tested
  sim.failures = [];
  const m = new Mission(sim, { mode, fdo });
  m.start();
  const end = sim.t + maxDays * 86_400;
  for (let guard = 0; guard < 20_000 && m.phase !== 'complete' && m.phase !== 'failed' && sim.t < end; guard++) {
    const stop = m.nextStop();
    const dt = Math.min(1800, Math.max(1, stop - sim.t));
    sim.advance(dt);
    m.update();
    if (m.planning) await new Promise((r) => setTimeout(r, 0));
    if (mode === 'expert' && m.steps.some((s) => !s.started && sim.t >= s.at)) m.requestPad();
    // the Expert player arms each burn as soon as its PAD is up
    if (mode === 'expert' && m.next && !m.next.armed) m.arm();
    if (mode === 'expert' && m.relay && !m.relay.approved) m.approveRelay();
    if (m.error) {
      console.log(sim.log.map((l) => `${((l.t - sim.t0) / 3600).toFixed(2)}h ${l.who} ${l.text}`).join('\n'));
      throw new Error(m.error);
    }
  }
  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
  if (env.MISSION_LOG) console.log(sim.log.map((l) => `${((l.t - sim.t0) / 3600).toFixed(2)}h ${l.who} ${l.text}`).join('\n'));
  return { sim, m };
}

describe('missions flown end to end', () => {
  it('LLO with an ELFO relay (Guided): TLI on the upper stage, MCCs, LOI-1 + LOI-2, RELAY-1 on station', async () => {
    const { sim, m } = await fly({ ...ORION_REFERENCE, lunarOrbit: 'llo', relayOrbit: 'elfo', trajectory: 'fast' }, 'guided');
    expect(m.phase).toBe('complete');
    const names = m.record.burns.map((b) => b.title);
    expect(names[0]).toBe('TLI');
    expect(names).toContain('LOI-1');
    const tli = m.record.burns[0];
    // from the 185 × 1 806 km parking orbit, less than from a circular 185 km one
    expect(tli.flownDv).toBeGreaterThan(2_900);
    expect(tli.flownDv).toBeLessThan(3_300);
    expect(sim.upper).toBeNull();
    // in a low lunar orbit, about 100 km
    const o = lunarOrbitOf(sim.s, sim.t, sim.ephem);
    expect(o.peri / 1000).toBeGreaterThan(40);
    expect(o.apo / 1000).toBeLessThan(250);
    // course corrections stay small
    for (const b of m.record.burns.filter((x) => x.title.startsWith('MCC'))) expect(b.flownDv).toBeLessThan(40);
    expect(m.record.r2?.ok).toBe(true);
    expect(sim.relay.status).toBe('onStation');
    expect(m.record.solverRequests).toBe(0);
  }, 600_000);

  // ~6 minutes (the arrival-targeted finite TLI for the NRHO flyby): run with SLOW=1
  const slow = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SLOW ? it : it.skip;
  slow('the reference design (NRHO, L2 halo) in Expert: every plan requested, flyby and insertion, the relay to its halo', async () => {
    const { sim, m } = await fly(ORION_REFERENCE, 'expert', 25);
    expect(m.phase).toBe('complete');
    const names = m.record.burns.map((b) => b.title);
    expect(names).toContain('Powered flyby');
    expect(names).toContain('NRHO insertion');
    expect(m.record.solverRequests).toBeGreaterThan(2);
    expect(m.record.houstonStepIns).toBe(0);
    expect(m.record.r2?.ok).toBe(true);
    // still near the Moon, far above it
    const mm = sim.ephem.position(sim.t);
    const d = Math.hypot(sim.s[0] - mm.x, sim.s[1] - mm.y, sim.s[2] - mm.z) - R_MOON;
    expect(d / 1000).toBeGreaterThan(1_000);
    expect(d / 1000).toBeLessThan(80_000);
  }, 900_000);
});
