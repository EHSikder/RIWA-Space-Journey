import { DAY, MU_EARTH } from '../sim/core/constants';
import { simTimeFromUnixMs } from '../sim/core/time';
import { orbitalPeriod, stateToElements } from '../sim/orbit/kepler';
import type { PredictedPath } from '../sim/orbit/propagate';
import { planTli, Sandbox, type TliPlan } from '../sim/sandbox';
import { useUi } from './store';

/** The live simulation, starting at the real current date and time. */
export const sandbox = new Sandbox(simTimeFromUnixMs(Date.now()));

let path: PredictedPath | null = null;
let pathComputedAt = -Infinity;
export let lastPlan: TliPlan | null = null;

export const currentPath = (): PredictedPath | null => path;

/** How far ahead to draw: one orbit while bound and low, otherwise through the next 8 days. */
function predictionHorizon(): number {
  const r = sandbox.probePosition();
  const v = sandbox.probeVelocity();
  const el = stateToElements(MU_EARTH, r, v);
  if (sandbox.node) return sandbox.node.t - sandbox.t + 8 * DAY;
  if (el.e < 1 && el.ra < 200_000_000) return orbitalPeriod(MU_EARTH, el.a) * 1.02;
  return 8 * DAY;
}

export function refreshPath(force = false): void {
  const now = performance.now();
  if (!force && now - pathComputedAt < 1500) return;
  pathComputedAt = now;
  path = sandbox.impact ? null : sandbox.predict(predictionHorizon());
  useUi.getState().bumpPath();
}

export function planTranslunarInjection(): void {
  const ui = useUi.getState();
  ui.setBusy('Flight dynamics: targeting the Moon…');
  // let the overlay paint before the (≈0.2–0.5 s) numerical search
  setTimeout(() => {
    lastPlan = planTli(sandbox);
    sandbox.node = lastPlan.node;
    ui.setBusy(null);
    refreshPath(true);
  }, 30);
}

export function adjustNode(dPrograde: number): void {
  if (!sandbox.node) return;
  sandbox.node = { ...sandbox.node, prograde: sandbox.node.prograde + dPrograde };
  refreshPath(true);
}

export function shiftNode(dt: number): void {
  if (!sandbox.node) return;
  sandbox.node = { ...sandbox.node, t: Math.max(sandbox.t + 1, sandbox.node.t + dt) };
  refreshPath(true);
}

export function clearNode(): void {
  sandbox.node = null;
  refreshPath(true);
}

export function burnNow(prograde: number): void {
  sandbox.node = { t: sandbox.t, prograde, normal: 0, radial: 0, frame: 'earth' };
  sandbox.advanceTo(sandbox.t + 1e-3);
  refreshPath(true);
}

export function resetProbe(): void {
  sandbox.resetProbe();
  lastPlan = null;
  refreshPath(true);
}
