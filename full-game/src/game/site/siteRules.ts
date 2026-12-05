/**
 * Rules of launch-site operations (pure functions; the store applies them).
 *
 * Hazardous servicing follows the real discipline: one propellant in the bay at a time, decontamination
 * between them, SCAPE suits with a limited air supply, vapor monitoring. A joint that is not right leaks
 * vapor during the transfer; a leak with both propellants in the bay can become a fire.
 */
import { isComplete, rand, type Ait } from '../ait/engine';
import type { Plan, SiteId } from '../ait/types';
import { LOC_SITE, LV_SITE, SHIP_HOURS, type StackLoc } from './sitePlan';
import type { Loads } from './loads';
import type { LaunchVehicleId } from '../../sim/design/catalog';

export type Propellant = 'fuel' | 'ox';

export interface Hazard {
  kind: 'vapor' | 'fire';
  prop: Propellant;
  ppm: number;
  /** Real time (ms) of the alarm and the deadline to be out of the bay. */
  at: number;
  evacuateBy: number;
  cause: string;
  evacuated: boolean;
}

export interface SiteState {
  /** Propellant carts in the servicing bay. */
  carts: { fuel: boolean; ox: boolean };
  scrubber: boolean;
  /** The bay has been decontaminated since the fuel was last handled in it. */
  decon: boolean;
  loads: Loads;
  /** Nitrogen purge time given to each ground line (min). */
  purge: Partial<Record<Propellant, number>>;
  hazard: Hazard | null;
  /** SCAPE breathing air left (program-clock hours of self-contained air). */
  scapeAir: number;
  incidents: string[];
  /** Mate onto the rocket in progress (crane lift or integration cart). */
  lvJob: { t0: number; manual: boolean } | null;
  /** Launch readiness review passed. */
  ready: boolean;
  /** The stack is on the pad (the rollout is done). */
  rolledOut: boolean;
}

export const SCAPE_AIR_H = 2.5;
export const EVACUATE_S = 90;
/** Ventilation and re-entry survey after a vapor alarm (program hours). */
export const ALL_CLEAR_H = 6;
export const DECON_H = 4;
export const CART_MOVE_H = 1.5;
export const PURGE_MIN_OK = 20;

export const newSite = (): SiteState => ({
  carts: { fuel: false, ox: false }, scrubber: false, decon: true, loads: {}, purge: {}, hazard: null, scapeAir: SCAPE_AIR_H,
  incidents: [], lvJob: null, ready: false, rolledOut: false,
});

/** Travel time between buildings by van (h). */
export const TRAVEL_H = 0.5;

export type Building = SiteId | 'oc' | 'crew' | 'lcc';
export const BUILDING_NAMES: Record<Building, string> = {
  oc: 'RIWA Mission Integration Center',
  mppf: 'Multi-Payload Processing Facility',
  vab: 'Vehicle Assembly Building',
  hif: 'Falcon Heavy hangar (39A)',
  vif: 'Vertical Integration Facility (SLC-41)',
  crew: 'O&C crew quarters',
  lcc: 'Launch Control Center',
};

/** Why the spacecraft cannot be shipped to `to` now (null = it can). */
export function shipBlock(plan: Plan, ait: Ait, at: string, reviewGo: boolean, lv: LaunchVehicleId, to: StackLoc): string | null {
  const done = (id: string) => !plan.byId[id] || isComplete(plan.byId[id], ait.items[id]);
  if (to === 'mppf') {
    if (at === 'mppf') return 'Already at the MPPF';
    if (!reviewGo) return 'Needs a GO from the Flight Readiness Review';
    if (at !== 'stand') return 'Bring the stack back to its stand first';
    return null;
  }
  const lvSite = LV_SITE[lv];
  if (LOC_SITE[to] !== lvSite || to !== lvSite) return `${BUILDING_NAMES[LOC_SITE[to]]} is not where this rocket is integrated`;
  if (at !== 'mppf') return 'The spacecraft must be serviced at the MPPF first';
  if (!done('site.svc')) return 'Servicing is not finished (fuel, oxidizer, and the console loads)';
  return null;
}

export const shipHours = (to: StackLoc) => SHIP_HOURS[LOC_SITE[to]];

/** Why the carts cannot be arranged this way (null = allowed). Guided refuses unsafe moves; Expert only warns. */
export function cartRule(s: SiteState, fuel: boolean, ox: boolean): { block: string | null; warn: string | null } {
  if (s.hazard) return { block: 'The bay is under a vapor alarm', warn: null };
  if (ox && !s.carts.ox && !s.decon) return { block: null, warn: 'The bay has not been decontaminated after fuel operations: fuel residue meets oxidizer' };
  if (fuel && ox) return { block: null, warn: 'Both propellants in the bay at once: a leak of either can start a fire' };
  return { block: null, warn: null };
}

/**
 * Chance that a transfer leaks vapor, from the state of the quick-disconnect and the hose B-nut. The
 * vapor check before the transfer catches most bad joints; this is what slips past it.
 */
export function transferLeakChance(plan: Plan, ait: Ait, prop: Propellant): number {
  const id = prop === 'fuel' ? 'site.fuel' : 'site.ox';
  const d = plan.byId[id];
  const s = ait.items[id];
  if (!d || !s) return 0;
  const qd = d.steps.findIndex((x) => x.kind === 'qd');
  const fit = d.steps.findIndex((x) => x.kind === 'fitting');
  const q = s.vals[`${qd}:FDV`]?.v ?? 0;
  const f = s.vals[`${fit}:HOSE`]?.v ?? 0;
  const ratio = f / (d.steps[fit]?.spec ?? 1);
  let p = 0.01;
  if (q < 0.999) p = Math.max(p, 0.85);
  if (ratio < 0.9 || ratio > 1.15) p = Math.max(p, 0.5);
  return p;
}

/** Whether (and at what fraction of the load) a transfer will leak: decided once when the valve first opens. */
export function plannedLeak(plan: Plan, ait: Ait, prop: Propellant, attempt: number): number | null {
  const p = transferLeakChance(plan, ait, prop);
  const r = rand(ait.seed, `xfer${prop}${attempt}`);
  if (r >= p) return null;
  return 0.15 + rand(ait.seed, `xferf${prop}${attempt}`) * 0.7;
}

/** A disconnect after too short a purge spills residual propellant. */
export function disconnectSpills(seed: number, minutes: number | undefined, prop: Propellant): boolean {
  const m = minutes ?? 0;
  const p = m >= PURGE_MIN_OK ? 0.02 : m >= 10 ? 0.55 : 0.9;
  return rand(seed, `spill${prop}${m}`) < p;
}

export function hazard(kind: Hazard['kind'], prop: Propellant, cause: string, now: number): Hazard {
  return { kind, prop, ppm: kind === 'fire' ? 0 : prop === 'fuel' ? 0.4 : 3, at: now, evacuateBy: now + EVACUATE_S * 1000, cause, evacuated: false };
}

/** A leak becomes a fire when the other propellant is in the bay too (or its residue was never cleaned up). */
export const leakIsFire = (s: SiteState, prop: Propellant) => (prop === 'fuel' ? s.carts.ox : s.carts.fuel || !s.decon);
