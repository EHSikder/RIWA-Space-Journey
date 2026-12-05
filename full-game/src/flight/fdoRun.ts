/**
 * The FDO solvers behind one request shape, shared by the Web Worker (in the game) and the tests (run
 * synchronously). Each request carries the ephemeris epoch; one ephemeris is kept per day.
 */
import { Ephemeris } from '../sim/ephem/ephemeris';
import { targetFiniteBurn, type Engine } from '../sim/fdo/burns';
import { lambertFull } from '../sim/fdo/lambert';
import { targetNrhoArrival } from '../sim/fdo/nrho';
import { elfoRelayPlan, haloReference, lunarOrbitOf, planRelayToHalo } from '../sim/fdo/relay';
import { encounter } from '../sim/fdo/flyby';
import { coast, residuals, targetFreeReturn, targetMcc, targetTli, type Impulse, type LunarTarget } from '../sim/fdo/targeting';
import type { GravityModel } from '../sim/orbit/gravity';
import type { FdoRequest } from './fdoClient';

let eph: Ephemeris | null = null;
let model: GravityModel | null = null;

function modelFor(epoch: number): GravityModel {
  if (!eph || Math.abs(eph.epoch - epoch) > 86_400) {
    eph = new Ephemeris(epoch);
    const e = eph;
    model = { j2: true, moon: e, sun: (tt: number) => e.sun(tt), moonHarmonics: false };
  }
  return model!;
}

export function runFdo(req: Omit<FdoRequest, 'id'>): unknown {
  const m = modelFor(req.epoch);
  switch (req.kind) {
    case 'tli':
      return targetTli(req.s, req.t, m, req.target as LunarTarget, req.opts as Parameters<typeof targetTli>[4]);
    case 'freeReturn':
      return targetFreeReturn(req.s, req.t, m, req.returnPerigeeAlt!, req.opts as Parameters<typeof targetFreeReturn>[4]);
    case 'mcc':
      return targetMcc(req.s, req.t, req.tc!, m, req.target as LunarTarget);
    case 'nrhoArrival':
      return targetNrhoArrival(req.s, req.t, m, req.opts as Parameters<typeof targetNrhoArrival>[3]);
    case 'lambert': {
      // from (t, s), the impulse at t reaching r2 at t2 (warm start u0)
      const o = req.opts as { t2: number; r2: number[]; u0: number[] };
      return lambertFull(req.s, req.t, o.t2, o.r2, m, o.u0, { tol: 5, maxIter: 30 });
    }
    case 'relayHalo': {
      const ref = haloReference(req.t, m);
      return { plan: planRelayToHalo(req.s, req.t, m, ref, req.periodS!), ref };
    }
    case 'relayElfo':
      return elfoRelayPlan(req.s, req.t, m);
    case 'finiteBurn': {
      // the state is given at req.t; the burn's ignition is later on the same coast
      const s0 = req.s, t0 = req.t;
      const goal = req.goal!;
      return targetFiniteBurn((tt) => coast(s0, t0, tt, m), req.massKg!, req.burn as Impulse, req.engine as Engine, m, req.propellantKg!, (s, tt) => {
        // a translunar burn flown to the lunar arrival it was planned for: the aim and the time of perilune
        if (goal.kind === 'arrival') {
          const enc = encounter(s, tt, m, 8);
          const r = enc.perilune ? residuals(enc, goal.target as LunarTarget, undefined, m.moon) : null;
          // no perilune to aim from: steer by the closest approach (still a slope for the solver)
          if (!r || !enc.perilune) return [enc.closest / 1e5, enc.closest / 1e5, 10];
          return [...r.slice(0, 2), (enc.perilune.t - goal.tPeri) / 3600];
        }
        // a long burn flown so that, hours later, the ship is where the impulsive plan would have put it
        // (with a velocity too, close after the burn: the state there, position in 10 km, velocity in m/s)
        if (goal.kind === 'match') {
          const at = coast(s, tt, goal.tCheck, m);
          if (goal.v) return [(at[0] - goal.r[0]) / 1e4, (at[1] - goal.r[1]) / 1e4, (at[2] - goal.r[2]) / 1e4, at[3] - goal.v[0], at[4] - goal.v[1], at[5] - goal.v[2]];
          return [(at[0] - goal.r[0]) / 1e5, (at[1] - goal.r[1]) / 1e5, (at[2] - goal.r[2]) / 1e5];
        }
        const o = lunarOrbitOf(s, tt, m.moon as Ephemeris);
        // a target orbit's energy (mean altitude) as round as the burn can make it, or both apsides
        return goal.kind === 'lunarOrbit'
          ? [((o.peri + o.apo) / 2 - goal.altM) / 1e4, (o.apo - o.peri) / 2e4]
          : [(o.peri - goal.periM) / 1e4, (o.apo - goal.apoM) / 1e4];
      });
    }
    default:
      throw new Error(`unknown FDO request ${(req as { kind: string }).kind}`);
  }
}
