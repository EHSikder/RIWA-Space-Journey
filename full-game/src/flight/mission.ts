/**
 * The mission flow from the parking orbit to RELAY-1 on station — Houston's flight plan, run against the
 * live simulation:
 *
 *   parking ─ TLI (upper stage, finite burn targeted as flown) ─ separation ─ translunar coast with up to
 *   four midcourse corrections (planned from the navigation estimate, waived when tiny) ─ arrival:
 *   LOI-1 (finite, as flown) and LOI-2 for LLO; LOI for the ELFO; outbound powered flyby then NRHO
 *   insertion for the NRHO ─ lunar orbit ─ RELAY-1 released, flying its own transfer on its own
 *   hydrazine ─ on station, requirement R2 checked.
 *
 * Every burn goes up as a PAD; the crew arms it (in Guided the pilot arms it if the commander has not by
 * a minute before ignition; in Expert a missed burn is replanned). Plans come from the FDO solvers
 * through `fdo` — the Web Worker in the game, a synchronous call in tests. In Expert the player asks for
 * each plan (REQ PAD); every request is counted in the mission record.
 */
import { G0, MU_MOON, R_MOON } from '../sim/core/constants';
import { Dopri5 } from '../sim/core/integrators';
import { vec3 } from '../sim/core/vec3';
import { AUX_THRUSTERS, RELAY } from '../sim/design/catalog';
import { MISSION, RELAY_ORBITS } from '../sim/design/mission';
import { burnDuration, executeBurn, propellantFor, type BurnResult, type Dispersion, type Engine } from '../sim/fdo/burns';
import { bPlane, encounter } from '../sim/fdo/flyby';
import type { LambertSolution } from '../sim/fdo/lambert';
import { estimateOf } from '../sim/fdo/nav';
import type { NrhoArrival } from '../sim/fdo/nrho';
import { refStateAt } from '../sim/fdo/nrho';
import { lunarOrbitOf, type RelayTransfer } from '../sim/fdo/relay';
import { applyImpulse, ARRIVAL, coast, impulseFromVector, impulseMagnitude, impulseVector, insertionImpulse, lunarRadius, lunarSma, residuals, type Impulse, type LunarTarget, type TargetResult } from '../sim/fdo/targeting';
import type { Trajectory } from '../sim/orbit/multishoot';
import { coastDerivative } from '../sim/orbit/gravity';
import type { MissionEvent } from '../sim/systems/crew';
import type { FdoRequest } from './fdoClient';
import type { FlightSim } from './flightSim';

export type Phase = 'parking' | 'translunar' | 'arrival' | 'lunarOrbit' | 'complete' | 'failed';
export type FdoFn = <T>(req: Omit<FdoRequest, 'id'>) => Promise<T>;

export type BurnKind = 'tli' | 'mcc' | 'loi1' | 'loi2' | 'opf' | 'nri';

export interface PlannedBurn {
  id: string;
  kind: BurnKind;
  title: string;
  /** Impulse whose time is the burn's mid-point. */
  impulse: Impulse;
  engine: 'main' | 'aux' | 'upper';
  tig: number;
  durationS: number;
  propellantKg: number;
  result: string;
  armed: boolean;
  done: boolean;
  /** Ignition attempts that failed (engine start). */
  failedStarts: number;
}

export interface BurnRecord {
  title: string;
  t: number;
  plannedDv: number;
  flownDv: number;
  propellantKg: number;
  engine: string;
}

export interface MissionRecord {
  mode: 'guided' | 'expert';
  /** Plans the player asked the FDO solver for (Expert). */
  solverRequests: number;
  /** Plans Houston had to compute because none was asked for in time (Expert). */
  houstonStepIns: number;
  burns: BurnRecord[];
  waived: string[];
  /** RELAY-1 on station with the hydrazine left for its two-year life (R2). */
  r2: { ok: boolean; note: string } | null;
  insertion: string | null;
}

/** A plan step that waits for its moment, then asks the solver. */
interface Step {
  id: string;
  /** Start planning at this time; the plan must be in hand by `deadline`. */
  at: number;
  deadline: number;
  run: () => Promise<void>;
  started: boolean;
  /** Expert: the player has asked for it (REQ PAD). */
  requested: boolean;
}

/** RELAY-1 after release: its own coast and impulsive burns on its own hydrazine. */
export interface RelayFlight {
  s: Float64Array;
  t: number;
  massKg: number;
  dryKg: number;
  propKg: number;
  burns: Impulse[];
  next: number;
  approved: boolean;
  ref: Trajectory | null;
  integ: Dopri5;
}

const HOUR = 3600, DAY = 86_400;
/**
 * Execution errors (1σ). Closed-loop guidance holds a long burn's direction to hundredths of a degree
 * (a TLI's residual is a few tenths of a m/s); the cutoff transient is the larger error on short burns.
 */
const DISP: Record<PlannedBurn['engine'], Dispersion> = {
  upper: { thrust: 0.003, pointing: 1e-4, cutoff: 0.1 },
  main: { thrust: 0.005, pointing: 3e-4, cutoff: 0.05 },
  aux: { thrust: 0.01, pointing: 1e-3, cutoff: 0.02 },
};
const AUX: Engine = { thrust: AUX_THRUSTERS.thrustN, isp: AUX_THRUSTERS.isp, name: 'Auxiliary thrusters' };

const fmt = (dv: number) => `${dv.toFixed(dv < 10 ? 2 : 1)} m/s`;

export class Mission {
  readonly sim: FlightSim;
  readonly fdo: FdoFn;
  phase: Phase = 'parking';
  burns: PlannedBurn[] = [];
  steps: Step[] = [];
  record: MissionRecord;
  relay: RelayFlight | null = null;
  /** Translunar targets and times. */
  goal: LunarTarget | null = null;
  tTli = 0;
  tArrive = 0;
  nrho: NrhoArrival | null = null;
  tInserted = 0;
  error: string | null = null;
  private busy = 0;

  constructor(sim: FlightSim, opts: { mode: 'guided' | 'expert'; fdo: FdoFn }) {
    this.sim = sim;
    this.fdo = opts.fdo;
    this.record = { mode: opts.mode, solverRequests: 0, houstonStepIns: 0, burns: [], waived: [], r2: null, insertion: null };
  }

  get mode() {
    return this.record.mode;
  }

  /** The PAD on the displays: the next burn not yet flown. */
  get next(): PlannedBurn | null {
    return this.burns.find((b) => !b.done) ?? null;
  }

  get planning(): boolean {
    return this.busy > 0;
  }

  /** Start the chapter: Houston begins on the TLI plan. */
  start(): void {
    const s = this.sim;
    this.addStep('tli', s.t, s.t + 40 * 60, () => this.planTli());
  }

  // ---------------------------------------------------------------- plan steps
  private addStep(id: string, at: number, deadline: number, run: () => Promise<void>) {
    this.steps.push({ id, at, deadline, run, started: false, requested: false });
  }

  /** Expert's REQ PAD: start the next plan step now. */
  requestPad(): boolean {
    const st = this.steps.find((x) => !x.started);
    if (!st) return false;
    st.requested = true;
    this.record.solverRequests++;
    this.sim.logEvent('FD', `Solver running: ${st.id.toUpperCase()} plan requested from the cockpit.`);
    this.launchStep(st);
    return true;
  }

  private launchStep(st: Step) {
    st.started = true;
    this.busy++;
    st.run()
      .catch((e) => {
        this.error = (e as Error).message;
        this.sim.logEvent('FD', `Plan failed: ${(e as Error).message}`, 'caution');
      })
      .finally(() => this.busy--);
  }

  /** What the estimate says the state is now (truth plus navigation error). */
  private estimate(): Float64Array {
    return estimateOf(this.sim.s, this.sim.nav);
  }

  private engineFor(dv: number): { kind: PlannedBurn['engine']; engine: Engine } {
    if (dv < 30 && this.sim.design.auxThrusters) return { kind: 'aux', engine: AUX };
    return { kind: 'main', engine: this.sim.engine };
  }

  /** Put a burn on the plan (and the crew's timeline) and uplink its PAD. */
  private uplink(kind: BurnKind, title: string, impulse: Impulse, engine: PlannedBurn['engine'], result: string) {
    const s = this.sim;
    const eng = engine === 'upper' ? s.upper!.engine : engine === 'aux' ? AUX : s.engine;
    const dv = impulseMagnitude(impulse);
    const dur = burnDuration(dv, s.massKg, eng);
    const b: PlannedBurn = {
      id: `${kind}-${this.burns.length}`, kind, title, impulse, engine, tig: impulse.t - dur / 2, durationS: dur,
      propellantKg: propellantFor(dv, s.massKg, eng.isp), result, armed: false, done: false, failedStarts: 0,
    };
    this.burns.push(b);
    this.syncEvents();
    this.showPad();
    s.logEvent('CAPCOM', `${title} PAD: ignition in ${hm(b.tig - s.t)}, delta-V ${fmt(dv)}, burn ${Math.round(dur)} seconds on the ${eng.name ?? 'main engine'}. ${result}.`);
  }

  private showPad() {
    const b = this.next;
    const s = this.sim;
    s.pad = b ? { title: b.title, impulse: b.impulse, tig: b.tig, durationS: b.durationS, propellantKg: b.propellantKg, result: b.result + (b.armed ? ' · ARMED' : '') } : null;
  }

  private syncEvents() {
    const ev: MissionEvent[] = this.burns.map((b) => ({ id: b.id, title: b.title, t: b.tig, kind: 'burn', prepH: b.kind === 'mcc' || b.kind === 'loi2' ? 1 : 2, durH: Math.max(0.1, b.durationS / 3600) }));
    if (this.tInserted) ev.push({ id: 'release', title: 'RELAY-1 release', t: this.tInserted + 12 * HOUR, kind: 'release', prepH: 1.5, durH: 0.5 });
    this.sim.setEvents(ev);
  }

  // ---------------------------------------------------------------- TLI
  private async planTli() {
    const s = this.sim, d = s.design;
    const kind = d.lunarOrbit;
    const est = this.estimate();
    const t0 = s.t; // the estimate's time: planning takes minutes of warped time, so never re-read s.t with est
    let tli: TargetResult;
    if (kind === 'nrho') {
      this.nrho = await this.fdo<NrhoArrival>({ kind: 'nrhoArrival', epoch: t0, s: est, t: t0, opts: { earliest: t0 + 30 * 60 } });
      tli = this.nrho.tli;
      // course corrections hold the flyby the plan chose: its radius and its B-plane aim angle
      const p = tli.enc.perilune!;
      const bp = bPlane(p, s.ephem);
      this.goal = bp ? { kind: 'perilune', rp: p.rp, theta: Math.atan2(bp.BR, bp.BT) } : { kind: 'perilune', rp: p.rp };
    } else {
      const a = ARRIVAL[kind];
      this.goal = { kind: 'perilune', rp: lunarRadius(a.periluneAlt), inc: a.inc };
      tli = d.trajectory === 'freeReturn'
        ? await this.fdo<TargetResult>({ kind: 'freeReturn', epoch: t0, s: est, t: t0, returnPerigeeAlt: 50_000, opts: { earliest: t0 + 30 * 60 } })
        : await this.fdo<TargetResult>({ kind: 'tli', epoch: t0, s: est, t: t0, target: this.goal, opts: { earliest: t0 + 30 * 60 } });
    }
    if (!tli.ok) throw new Error('no TLI solution today');
    this.tArrive = tli.enc.perilune!.t;
    // the upper stage burns for ~20 minutes: target the finite burn onto the planned lunar arrival
    // (aim and perilune time), gravity losses and all
    const imp = tli.burn;
    const upper = s.upper;
    let flown = imp;
    if (upper && this.goal) {
      const arrivalAim = kind === 'nrho' || d.trajectory !== 'freeReturn' ? this.goal : { kind: 'perilune' as const, rp: tli.enc.perilune!.rp, theta: (() => { const bp = bPlane(tli.enc.perilune!, s.ephem); return bp ? Math.atan2(bp.BR, bp.BT) : 0; })() };
      // first onto a checkpoint three quarters of the way out (a smooth problem), then onto the arrival
      const tCheck = imp.t + 0.75 * (this.tArrive - imp.t);
      const ref = coast(applyImpulse(coast(est, t0, imp.t, s.model), imp, s.model), imp.t, tCheck, s.model);
      const near = await this.fdo<{ burn: Impulse; residual: number }>({
        kind: 'finiteBurn', epoch: t0, s: est, t: t0, burn: imp, engine: upper.engine, massKg: s.massKg, propellantKg: upper.propKg,
        goal: { kind: 'match', tCheck, r: [ref[0], ref[1], ref[2]] },
      });
      const fb = await this.fdo<{ burn: Impulse; residual: number }>({
        kind: 'finiteBurn', epoch: t0, s: est, t: t0, burn: near.burn, engine: upper.engine, massKg: s.massKg, propellantKg: upper.propKg,
        goal: { kind: 'arrival', target: arrivalAim, tPeri: this.tArrive },
      });
      // check both candidates as flown (finite burn, then the coast to the Moon) and keep the better arrival
      const score = (bn: Impulse) => {
        const dur = burnDuration(impulseMagnitude(bn), s.massKg, upper.engine);
        const r = executeBurn(coast(est, t0, bn.t - dur / 2, s.model), s.massKg, bn, upper.engine, s.model, upper.propKg);
        const e = encounter(r.s, r.t, s.model, 8);
        if ((globalThis as { __fdoDebug?: boolean }).__fdoDebug) s.logEvent('FD', `candidate: closest ${(e.closest / 1000).toFixed(0)} km, perilune ${e.perilune ? ((e.perilune.rp - R_MOON) / 1000).toFixed(0) + ' km at ' + ((e.perilune.t - this.tArrive) / 60).toFixed(0) + ' min' : 'none'}, impact ${e.impact}`);
        if (!e.perilune) return Infinity;
        const res = residuals(e, arrivalAim, undefined, s.ephem);
        return res ? Math.hypot(...res.slice(0, 2), (e.perilune.t - this.tArrive) / 3600) : Infinity;
      };
      const sNear = score(near.burn), sArr = score(fb.burn);
      flown = sArr <= sNear ? fb.burn : near.burn;
      if ((globalThis as { __fdoDebug?: boolean }).__fdoDebug) s.logEvent('FD', `finite TLI: checkpoint ${near.residual.toFixed(3)} → arrival miss ${sNear.toFixed(3)}; arrival-targeted ${fb.residual.toFixed(3)} → ${sArr.toFixed(3)}`);
    }
    const p = tli.enc.perilune!;
    const what = kind === 'nrho' ? `lunar flyby at ${((p.rp - R_MOON) / 1000).toFixed(0)} km` : d.trajectory === 'freeReturn' ? `free return, perilune ${((p.rp - R_MOON) / 1000).toFixed(0)} km` : `perilune ${((p.rp - R_MOON) / 1000).toFixed(0)} km, ${((p.inc * 180) / Math.PI).toFixed(1)}°`;
    this.uplink('tli', 'TLI', flown, upper ? 'upper' : 'main', `${what} in ${((p.t - imp.t) / DAY).toFixed(1)} days`);
  }

  // ---------------------------------------------------------------- course corrections
  private scheduleMccs() {
    const T = this.tTli, A = this.tArrive;
    const at = [['MCC-1', T + 6 * HOUR], ['MCC-2', T + 24 * HOUR], ['MCC-3', A - 24 * HOUR], ['MCC-4', A - 6 * HOUR]] as const;
    for (const [name, tc] of at) {
      if (tc <= T + 2 * HOUR || tc >= A - 2 * HOUR) continue;
      this.addStep(name.toLowerCase(), tc - HOUR, tc - 15 * 60, () => this.planMcc(name, tc));
    }
    this.addStep('arrival', A - 3 * HOUR, A - 45 * 60, () => this.planArrival());
  }

  private async planMcc(name: string, tc: number) {
    const s = this.sim;
    if (!this.goal) return;
    let goal = this.goal;
    // a free return gives itself up at MCC-2 for the lunar-orbit perilune
    const freeReturn = s.design.trajectory === 'freeReturn' && s.design.lunarOrbit !== 'nrho';
    if (freeReturn && name !== 'MCC-2' && name !== 'MCC-3' && name !== 'MCC-4') return this.waive(name, 'free return holding');
    if (freeReturn && name === 'MCC-2') {
      const a = ARRIVAL[s.design.lunarOrbit as 'llo' | 'elfo'];
      goal = { kind: 'perilune', rp: lunarRadius(a.periluneAlt), inc: a.inc };
    }
    if ((globalThis as { __fdoDebug?: boolean }).__fdoDebug) { const e = encounter(this.estimate(), s.t, s.model, 8); const et = encounter(s.s, s.t, s.model, 8); s.logEvent('FD', `truth sees ${et.perilune ? ((et.perilune.rp - R_MOON) / 1000).toFixed(0) + ' km' : 'none'} closest ${(et.closest / 1000).toFixed(0)}; nav error ${Math.hypot(s.nav.e[0], s.nav.e[1], s.nav.e[2]).toFixed(0)} m, ${Math.hypot(s.nav.e[3], s.nav.e[4], s.nav.e[5]).toFixed(3)} m/s`); s.logEvent('FD', `${name} sees: perilune ${e.perilune ? ((e.perilune.rp - R_MOON) / 1000).toFixed(0) + ' km' : 'none'}, closest ${(e.closest / 1000).toFixed(0)} km, impact ${e.impact}, goal ${JSON.stringify(goal)}`); }
    const r = await this.fdo<TargetResult>({ kind: 'mcc', epoch: s.t, s: this.estimate(), t: s.t, tc, target: goal });
    const dv = impulseMagnitude(r.burn);
    if (!r.ok || dv < 0.5) return this.waive(name, r.ok ? `${fmt(dv)} needed, inside the deadband` : 'no solution');
    this.tArrive = r.enc.perilune?.t ?? this.tArrive;
    const eng = this.engineFor(dv);
    this.uplink('mcc', name, r.burn, eng.kind, freeReturn && name === 'MCC-2' ? 'leaves the free return for the insertion perilune' : `perilune back to ${((r.enc.perilune!.rp - R_MOON) / 1000).toFixed(0)} km`);
  }

  private waive(name: string, why: string) {
    this.record.waived.push(`${name}: ${why}`);
    this.sim.logEvent('CAPCOM', `${name} is not required: ${why}.`);
  }

  // ---------------------------------------------------------------- arrival
  private async planArrival() {
    const s = this.sim, kind = s.design.lunarOrbit;
    const est = this.estimate();
    const t0 = s.t; // the estimate's time: planning takes minutes of warped time, so never re-read s.t with est
    const enc = encounter(est, t0, s.model, 2);
    const p = enc.perilune;
    if (!p) throw new Error('no perilune ahead: the ship is not on a lunar trajectory');
    if (kind === 'nrho' && this.nrho) {
      const tNri = this.nrho.nri.t;
      const target = refStateAt(this.nrho.ref, tNri, s.model);
      const opf = this.nrho.opf;
      const sol = await this.fdo<LambertSolution>({ kind: 'lambert', epoch: s.t, s: p.s, t: p.t, opts: { t2: tNri, r2: [target[0], target[1], target[2]], u0: [opf.prograde, opf.normal, opf.radial] } });
      if ((globalThis as { __fdoDebug?: boolean }).__fdoDebug) s.logEvent('FD', `flyby Lambert: ok ${sol?.ok}, miss ${sol ? (sol.miss / 1000).toFixed(1) : '-'} km, flyby ${((p.rp - R_MOON) / 1000).toFixed(0)} km at ${((p.t - this.nrho.tli.enc.perilune!.t) / 60).toFixed(1)} min from plan`);
      // seven minutes of thrust deep in the well: flown so that six hours on it is where the impulse would
      // put it; a correction half a day later aims at the insertion point
      const tCheck = p.t + 6 * HOUR;
      const chk = coast(applyImpulse(p.s, sol.burn, s.model), p.t, tCheck, s.model);
      const fb = await this.fdo<{ burn: Impulse; residual: number }>({
        kind: 'finiteBurn', epoch: t0, s: est, t: t0, burn: sol.burn, engine: s.engine, massKg: s.massKg, propellantKg: s.propellantKg,
        goal: { kind: 'match', tCheck, r: [chk[0], chk[1], chk[2]] },
      });
      if ((globalThis as { __fdoDebug?: boolean }).__fdoDebug) s.logEvent('FD', `finite flyby burn match residual ${fb.residual.toFixed(3)}`);
      this.uplink('opf', 'Powered flyby', fb.burn, 'main', `out to the NRHO, insertion in ${((tNri - p.t) / DAY).toFixed(1)} days`);
      const tc = p.t + 12 * HOUR;
      this.addStep('opc', tc - HOUR, tc - 15 * 60, () => this.planOutboundCorrection(tc, tNri, [target[0], target[1], target[2]]));
      this.addStep('nri', tNri - 3 * HOUR, tNri - 45 * 60, () => this.planNri());
      return;
    }
    const ins = insertionImpulse(p, kind === 'llo' ? 'llo' : 'elfo', s.model);
    const a = ARRIVAL[kind === 'llo' ? 'llo' : 'elfo'];
    const goal = kind === 'llo'
      ? { kind: 'lunarOrbit' as const, altM: a.periluneAlt }
      : { kind: 'apsides' as const, periM: a.periluneAlt, apoM: 2 * lunarSma(12 * HOUR) - lunarRadius(a.periluneAlt) - R_MOON };
    const fb = await this.fdo<{ burn: Impulse; result: BurnResult; residual: number }>({
      kind: 'finiteBurn', epoch: t0, s: est, t: t0, burn: ins.burn, engine: s.engine, massKg: s.massKg, propellantKg: s.propellantKg, goal,
    });
    this.uplink('loi1', kind === 'llo' ? 'LOI-1' : 'LOI', fb.burn, 'main', kind === 'llo' ? 'into lunar orbit, LOI-2 rounds it to 100 km' : 'into the 12-hour ELFO');
  }

  /** After the flyby: a correction that puts the ship on the NRHO insertion point at its time. */
  private async planOutboundCorrection(tc: number, tNri: number, r: number[]) {
    const s = this.sim;
    const res = await this.fdo<TargetResult>({ kind: 'mcc', epoch: s.t, s: this.estimate(), t: s.t, tc, target: { kind: 'point', t: tNri, r: vec3(r[0], r[1], r[2]) } });
    const dv = impulseMagnitude(res.burn);
    if (!res.ok || dv < 0.5) return this.waive('OPC', res.ok ? `${fmt(dv)} needed, inside the deadband` : 'no solution');
    const eng = this.engineFor(dv);
    this.uplink('mcc', 'Outbound correction', res.burn, eng.kind, 'onto the NRHO insertion point');
  }

  private async planNri() {
    const s = this.sim;
    const n = this.nrho!;
    const tNri = n.nri.t;
    const at = coast(this.estimate(), s.t, tNri, s.model);
    const r = refStateAt(n.ref, tNri, s.model);
    const imp = impulseFromVector(tNri, at, vec3(r[3] - at[3], r[4] - at[4], r[5] - at[5]), s.model);
    // flown as a finite burn that leaves the ship on the reference six hours later
    const tCheck = tNri + 6 * HOUR;
    const ref = refStateAt(n.ref, tCheck, s.model);
    const fb = await this.fdo<{ burn: Impulse; residual: number }>({
      kind: 'finiteBurn', epoch: s.t, s: this.estimate(), t: s.t, burn: imp, engine: s.engine, massKg: s.massKg, propellantKg: s.propellantKg,
      goal: { kind: 'match', tCheck, r: [ref[0], ref[1], ref[2]] },
    });
    this.uplink('nri', 'NRHO insertion', fb.burn, 'main', 'into the 9:2 NRHO');
  }

  private planLoi2() {
    const s = this.sim;
    // the next apolune of the LOI-1 orbit, two-body circularisation to the 100 km energy
    const est = this.estimate();
    const t0 = s.t; // the estimate's time: planning takes minutes of warped time, so never re-read t0 with est
    const o = lunarOrbitOf(est, t0, s.ephem);
    if (o.apo - o.peri < 8_000) return this.waive('LOI-2', `orbit already ${(o.peri / 1000).toFixed(0)} × ${(o.apo / 1000).toFixed(0)} km`);
    let best = { t: t0, r: 0, st: est };
    let cur = est;
    for (let k = 1; k <= Math.ceil(o.period / 60); k++) {
      cur = coast(cur, t0 + (k - 1) * 60, t0 + k * 60, s.model);
      const m = s.ephem.position(t0 + k * 60);
      const r = Math.hypot(cur[0] - m.x, cur[1] - m.y, cur[2] - m.z);
      if (r > best.r && k * 60 > 20 * 60) best = { t: t0 + k * 60, r, st: cur };
    }
    const mv = s.ephem.velocity(best.t);
    const v = Math.hypot(best.st[3] - mv.x, best.st[4] - mv.y, best.st[5] - mv.z);
    const dv = Math.sqrt(MU_MOON / best.r) - v;
    const eng = this.engineFor(Math.abs(dv));
    this.uplink('loi2', 'LOI-2', { t: best.t, prograde: dv, normal: 0, radial: 0, body: 'moon' }, eng.kind, 'circular at the LOI-1 apolune');
  }

  // ---------------------------------------------------------------- execution
  /** Arm the next burn (the cockpit's ARM key). */
  arm(): boolean {
    const b = this.next;
    if (!b || b.done) return false;
    b.armed = true;
    this.sim.attitude = 'burn';
    this.pointForBurn(b);
    this.showPad();
    this.sim.logEvent('CREW', `${b.title} armed. Maneuvering to burn attitude.`);
    return true;
  }

  private pointForBurn(b: PlannedBurn) {
    const v = impulseVector(b.impulse, this.sim.s, this.sim.model);
    const l = Math.hypot(v.x, v.y, v.z) || 1;
    this.sim.burnDir = vec3(v.x / l, v.y / l, v.z / l);
  }

  private execute(b: PlannedBurn) {
    const s = this.sim;
    // a main-engine start that the failure schedule says fails: no chamber pressure, recycle
    if (b.engine === 'main') {
      const f = s.failures.find((x) => x.mode === 'engineStart' && !s.fixed.has(x.id) && x.tOnset <= s.t + DAY);
      if (f) {
        s.fixed.add(f.id);
        b.failedStarts++;
        b.tig += 600;
        b.impulse = { ...b.impulse, t: b.impulse.t + 600 };
        b.armed = this.mode === 'guided';
        s.logEvent('SYS', 'WARNING: MAIN ENGINE NO IGNITION', 'warning');
        s.logEvent('CAPCOM', `${b.title}: no chamber pressure at ignition. Safe the engine; we recycle in ten minutes, same PAD shifted.`);
        this.syncEvents();
        this.showPad();
        return;
      }
    }
    // a late ignition (the plan came in after its time) burns now, the whole burn shifted
    if (b.tig < s.t) {
      const late = s.t - b.tig;
      b.tig = s.t;
      b.impulse = { ...b.impulse, t: b.impulse.t + late };
    }
    s.coastTo(b.tig);
    const eng = b.engine === 'upper' ? s.upper!.engine : b.engine === 'aux' ? AUX : s.engine;
    const disp = (globalThis as { __noDisp?: boolean }).__noDisp ? { thrust: 0, pointing: 0, cutoff: 0 } : DISP[b.engine];
    const r = s.burn(b.impulse, disp, { engine: eng, tank: b.engine === 'upper' ? 'upper' : 'sm' });
    b.done = true;
    s.attitude = 'sun';
    s.burnDir = null;
    const planned = impulseMagnitude(b.impulse);
    this.record.burns.push({ title: b.title, t: b.tig, plannedDv: planned, flownDv: r.dv, propellantKg: r.propellant, engine: eng.name ?? b.engine });
    s.logEvent('CREW', `${b.title} complete: ${fmt(r.dv)} in ${Math.round(r.duration)} s${r.depleted ? ' — PROPELLANT DEPLETED before cutoff' : ''}.`, r.depleted ? 'warning' : 'info');
    this.after(b, r);
    this.showPad();
  }

  private after(b: PlannedBurn, r: BurnResult) {
    const s = this.sim, kind = s.design.lunarOrbit;
    if (b.kind === 'tli') {
      this.tTli = b.tig;
      this.phase = 'translunar';
      s.logEvent('CAPCOM', 'Good burn. You are on your way to the Moon. Upper stage separation in twenty minutes.');
      this.addStep('sep', s.t + 20 * 60, s.t + 20 * 60, async () => {
        if (!s.upper) return;
        s.shed(s.upper.dryKg + s.upper.propKg);
        s.logEvent('CREW', `${s.upper.name} separation confirmed; it goes to a disposal orbit.`);
        s.upper = null;
      });
      this.scheduleMccs();
    } else if (b.kind === 'loi1') {
      const o = lunarOrbitOf(s.s, s.t, s.ephem);
      this.record.insertion = `${(o.peri / 1000).toFixed(0)} × ${(o.apo / 1000).toFixed(0)} km, ${((o.inc * 180) / Math.PI).toFixed(1)}°`;
      s.logEvent('CAPCOM', `Welcome to lunar orbit: ${this.record.insertion}.`);
      if (kind === 'llo') this.addStep('loi2', s.t + 10 * 60, s.t + 20 * 60, async () => this.planLoi2());
      else this.inOrbit();
    } else if (b.kind === 'loi2') {
      const o = lunarOrbitOf(s.s, s.t, s.ephem);
      this.record.insertion = `${(o.peri / 1000).toFixed(0)} × ${(o.apo / 1000).toFixed(0)} km after LOI-2`;
      this.inOrbit();
    } else if (b.kind === 'opf') {
      this.phase = 'arrival';
      s.logEvent('CAPCOM', 'Good flyby burn. Next stop the NRHO.');
    } else if (b.kind === 'nri') {
      const ref = this.nrho!.ref;
      const later = coast(s.s, s.t, s.t + DAY, s.model);
      const rr = refStateAt(ref, s.t + DAY, s.model);
      const dev = Math.hypot(later[0] - rr[0], later[1] - rr[1], later[2] - rr[2]);
      this.record.insertion = `NRHO, ${(dev / 1000).toFixed(1)} km off the reference a day later`;
      s.logEvent('CAPCOM', `NRHO insertion confirmed. A day out you hold the reference to ${(dev / 1000).toFixed(1)} kilometres.`);
      this.inOrbit();
    }
    void r;
  }

  private inOrbit() {
    const s = this.sim;
    this.phase = 'lunarOrbit';
    this.tInserted = s.t;
    this.syncEvents();
    s.relay = { ...s.relay, note: `Release planned in 12 hours (${s.design.relayOrbit === 'l2halo' ? 'to the L2 halo' : 'to its ELFO'})` };
    this.addStep('release', s.t + 12 * HOUR, s.t + 12 * HOUR, async () => this.release());
  }

  // ---------------------------------------------------------------- RELAY-1
  private async release() {
    const s = this.sim, d = s.design;
    // a hung separation (the failure schedule or an escaped defect) is cleared by the backup pyros
    const hang = s.failures.find((f) => f.mode === 'relaySep' && !s.fixed.has(f.id));
    if (hang) {
      s.fixed.add(hang.id);
      s.logEvent('SYS', 'CAUTION: RELAY SEP INCOMPLETE', 'caution');
      s.logEvent('CAPCOM', 'We see two of four separation switches. Fire the backup pyros.');
    }
    const relayDry = (RELAY.busBaseKg + RELAY.dishBaseKg + RELAY.dishKgPerM2 * Math.PI * (d.relayDishM / 2) ** 2 + RELAY.txBaseKg + RELAY.txKgPerW * d.relayTxW + d.relayArrayM2 * RELAY.arrayKgPerM2 + d.relayBatteryWh / RELAY.batteryWhPerKg + RELAY.propSystemBaseKg + RELAY.propTankFraction * d.relayPropellantKg) * 1.15;
    const wet = relayDry + d.relayPropellantKg;
    s.shed(wet);
    // pushed off at half a metre per second along the orbit
    const rel = applyImpulse(s.s, { t: s.t, prograde: 0.5, normal: 0, radial: 0, body: 'moon' }, s.model);
    const o = lunarOrbitOf(s.s, s.t, s.ephem);
    const periodS = d.lunarOrbit === 'nrho' ? 6.56 * DAY : o.period;
    s.relay = { status: 'released', massKg: wet, propellantKg: d.relayPropellantKg, note: 'Released; Houston is planning its transfer' };
    s.logEvent('CREW', 'RELAY-1 is free. Clean separation, and it is waving its arrays at us.');
    const plan = d.relayOrbit === 'l2halo'
      ? (await this.fdo<{ plan: RelayTransfer; ref: Trajectory }>({ kind: 'relayHalo', epoch: s.t, s: rel, t: s.t, periodS }))
      : { plan: await this.fdo<RelayTransfer>({ kind: 'relayElfo', epoch: s.t, s: rel, t: s.t }), ref: null };
    this.relay = {
      s: rel, t: s.t, massKg: wet, dryKg: relayDry, propKg: d.relayPropellantKg, burns: plan.plan.burns, next: 0,
      approved: false, ref: plan.ref, integ: new Dopri5(6, coastDerivative(s.model), { rtol: 1e-10, atol: Float64Array.of(1e-2, 1e-2, 1e-2, 1e-5, 1e-5, 1e-5), hMax: 600, hInit: 10 }),
    };
    s.relay = { ...s.relay, status: 'transfer', note: `${plan.plan.burns.length} burns, ${fmt(plan.plan.totalDv)} in all; on station in ${((plan.plan.tArrive - s.t) / DAY).toFixed(1)} days` };
    s.logEvent('CAPCOM', `RELAY-1 transfer: ${plan.plan.burns.length} burns, ${fmt(plan.plan.totalDv)} in all, on station in ${((plan.plan.tArrive - s.t) / DAY).toFixed(1)} days. First burn ${hm(plan.plan.burns[0].t - s.t)} from now; approve it on the RELAY page.`);
  }

  /** Approve RELAY-1's next burn (the RELAY page's GO key). */
  approveRelay(): boolean {
    if (!this.relay || this.relay.next >= this.relay.burns.length) return false;
    this.relay.approved = true;
    this.sim.logEvent('CREW', `RELAY-1 burn ${this.relay.next + 1} approved and commanded.`);
    return true;
  }

  private flyRelay(t: number) {
    const r = this.relay!;
    const s = this.sim;
    while (r.t < t) {
      const nextBurn = r.next < r.burns.length ? r.burns[r.next] : null;
      const tStop = nextBurn ? Math.min(t, nextBurn.t) : t;
      if (tStop > r.t) {
        r.integ.integrate(r.t, r.s, tStop);
        r.t = tStop;
      }
      if (!nextBurn || r.t < nextBurn.t) break;
      if (!r.approved) {
        if (this.mode === 'guided') {
          r.approved = true;
          s.logEvent('CAPCOM', `RELAY-1 burn ${r.next + 1}: we commanded it from the ground.`);
        } else {
          // Expert: unapproved, the relay holds; Houston shifts the burn by a day once
          s.logEvent('CAPCOM', `RELAY-1 burn ${r.next + 1} was not approved; it does not fire. The transfer will cost more.`, 'caution');
          r.next = r.burns.length;
          this.relayDone(false, 'transfer abandoned: a burn was not commanded');
          break;
        }
      }
      const dv = impulseMagnitude(nextBurn);
      const need = propellantFor(dv, r.massKg, RELAY.isp);
      if (need > r.propKg) {
        r.propKg = 0;
        s.relay = { ...s.relay, status: 'failed', propellantKg: 0, note: `Hydrazine ran out on burn ${r.next + 1} (${fmt(dv)})` };
        s.logEvent('CAPCOM', `RELAY-1 has run out of hydrazine on burn ${r.next + 1}. It will not reach its station.`, 'warning');
        this.relayDone(false, 'out of hydrazine before reaching station');
        return;
      }
      r.s = applyImpulse(r.s, nextBurn, s.model);
      r.integ = new Dopri5(6, coastDerivative(s.model), { rtol: 1e-10, atol: Float64Array.of(1e-2, 1e-2, 1e-2, 1e-5, 1e-5, 1e-5), hMax: 600, hInit: 10 });
      r.propKg -= need;
      r.massKg -= need;
      r.next++;
      r.approved = false;
      s.relay = { ...s.relay, propellantKg: r.propKg, massKg: r.massKg, note: r.next < r.burns.length ? `Burn ${r.next} done; next in ${hm(r.burns[r.next].t - r.t)}` : 'Last burn done' };
      s.logEvent('FD', `RELAY-1 burn ${r.next}: ${fmt(dv)}, ${r.propKg.toFixed(1)} kg of hydrazine left.`);
      if (r.next >= r.burns.length) {
        // two years of station-keeping from what is left (R2)
        const sk = RELAY_ORBITS[s.design.relayOrbit].stationKeepingPerYear * MISSION.relayLifeYears;
        const left = RELAY.isp * G0 * Math.log(r.massKg / r.dryKg);
        this.relayDone(left >= sk, `${left.toFixed(0)} m/s left for ${sk} m/s of station-keeping over ${MISSION.relayLifeYears} years`);
      }
    }
  }

  private relayDone(ok: boolean, note: string) {
    const s = this.sim;
    this.record.r2 = { ok, note };
    s.relay = { ...s.relay, status: ok ? 'onStation' : 'failed', note };
    s.logEvent('CAPCOM', ok ? `RELAY-1 is on station. ${note}. Requirement R2 is met.` : `RELAY-1: ${note}. Requirement R2 is not met.`, ok ? 'info' : 'warning');
    this.phase = 'complete';
  }

  // ---------------------------------------------------------------- the loop
  /** The next moment the simulation must stop at, so warp never jumps a burn or a plan deadline. */
  nextStop(): number {
    let t = Infinity;
    for (const st of this.steps) if (!st.started) t = Math.min(t, this.mode === 'expert' && !st.requested ? st.deadline : st.at);
    if (this.busy > 0) for (const st of this.steps) if (st.started) t = Math.min(t, st.deadline);
    const b = this.next;
    if (b) t = Math.min(t, b.tig);
    if (this.relay && this.relay.next < this.relay.burns.length) t = Math.min(t, this.relay.burns[this.relay.next].t);
    return t;
  }

  /** Called every frame after the simulation advanced. */
  update(): void {
    const s = this.sim;
    if (this.phase === 'complete' || this.phase === 'failed') return;
    // plan steps whose time has come (Expert waits for REQ PAD until the deadline, then Houston steps in)
    for (const st of this.steps) {
      if (st.started) continue;
      if (this.mode === 'guided' && s.t >= st.at) this.launchStep(st);
      else if (this.mode === 'expert' && (st.requested || (s.t >= st.deadline && (st.id === 'sep' || st.id === 'release' || st.id === 'loi2')))) this.launchStep(st);
      else if (this.mode === 'expert' && s.t >= st.deadline) {
        this.record.houstonStepIns++;
        s.logEvent('CAPCOM', `No ${st.id.toUpperCase()} plan requested; Houston has run the numbers for you.`);
        this.launchStep(st);
      }
    }
    // the next burn: keep the burn attitude, the pilot arms it in Guided, fire at ignition
    const b = this.next;
    if (b) {
      if (b.armed) this.pointForBurn(b);
      if (!b.armed && s.t >= b.tig - 60) {
        if (this.mode === 'guided') {
          s.logEvent('CREW', `PLT: arming ${b.title}.`);
          this.arm();
        } else if (s.t >= b.tig) {
          // Expert missed the ignition: Houston replans the same burn a little later
          s.logEvent('CAPCOM', `${b.title} missed: not armed at ignition. We are recomputing.`, 'caution');
          b.done = true;
          this.burns = this.burns.filter((x) => x !== b);
          if (b.kind === 'mcc') this.addStep(b.title.toLowerCase() + '-late', s.t + 10 * 60, s.t + 30 * 60, () => this.planMcc(b.title, s.t + 45 * 60));
          else this.error = `${b.title} missed`;
          this.showPad();
        }
      }
      if (b.armed && !b.done && s.t >= b.tig - 1e-6) this.execute(b);
    }
    if (this.relay && this.relay.next < this.relay.burns.length) this.flyRelay(s.t);
    // propellant gone with burns still to fly: the mission cannot continue as planned
    if (s.propellantKg <= 0 && this.phase !== 'lunarOrbit') {
      this.phase = 'failed';
      s.logEvent('CAPCOM', 'The service module is out of propellant.', 'warning');
    }
  }
}

function hm(s: number): string {
  s = Math.max(0, s);
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}
