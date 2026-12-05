/**
 * From the integration center to the pad: the built spacecraft (as-built centre of mass, latent defects
 * that escaped the tests) and the program clock become the launch-day setup.
 */
import { latentDefects } from '../game/ait/campaign';
import { massProps } from '../game/ait/engine';
import type { DefectKind } from '../game/ait/engine';
import { fillDraft } from '../game/draft';
import { loadTargets, usablePropellant } from '../game/site/loads';
import { clockDate, planOf, useGame, LAUNCH_DAY, WINDOW_SPACING_DAYS, type GameState } from '../game/store';
import type { DefectEvent, DefectTrigger } from '../sim/ascent/flight';
import type { Design } from '../sim/design/design';
import { seedFailures, type LaunchSetup } from './launchState';
import { dayWinds } from './flightDynamics';

const HOURS_PER_DAY = 16;

/** How each kind of workmanship defect can show itself on the way to orbit. */
const EFFECT: Record<DefectKind, { trigger: DefectTrigger; text: (name: string) => string; consequence: string } | null> = {
  loose: { trigger: 'maxQ', text: (n) => `${n}: accelerometer spike, a fastener is working loose`, consequence: 'The part may shift or fail to deploy in orbit.' },
  yield: { trigger: 'boosterSep', text: (n) => `${n}: an over-torqued bolt cracked under the separation shock`, consequence: 'Reduced preload: watch the part during the mission.' },
  preload: { trigger: 'maxQ', text: (n) => `${n}: uneven bolt preload, vibration higher than predicted`, consequence: 'Fatigue risk for the joint over the mission.' },
  demate: { trigger: 'liftoff', text: (n) => `${n}: a half-mated connector dropped out at ignition — bus fault`, consequence: 'One string of that system is lost; redundancy carries the load.' },
  rfLoose: { trigger: 'maxQ', text: (n) => `${n}: RF connector backed off, signal level dropping`, consequence: 'Lower link margin until the crew or ground works around it.' },
  tim: null,
  seam: null,
  clamp: { trigger: 'maxQ', text: (n) => `${n}: harness clamp open, cable rubbing`, consequence: 'Intermittent faults likely later in the flight.' },
  lockwire: { trigger: 'maxQ', text: (n) => `${n}: lockwire let go, fastener backing out`, consequence: 'The part may come loose in orbit.' },
  strap: { trigger: 'liftoff', text: (n) => `${n}: stowage strap slipped, a bag shifted under g`, consequence: 'Cabin clutter: the crew restows it in orbit.' },
  esd: { trigger: 'liftoff', text: (n) => `${n}: unit failed its power-up check after liftoff (static damage)`, consequence: 'The unit is dead; its backup takes over.' },
  fod: { trigger: 'orbit', text: (n) => `${n}: loose debris floating free in weightlessness`, consequence: 'FOD can jam mechanisms or be inhaled; the crew must catch it.' },
  impact: { trigger: 'maxQ', text: (n) => `${n}: damaged part flexing under load`, consequence: 'Weakened structure: margins reduced.' },
};

export function defectsFromAit(g: GameState): DefectEvent[] {
  const plan = planOf(g.draft);
  const out: DefectEvent[] = [];
  for (const d of latentDefects(g.ait)) {
    const fx = EFFECT[d.kind];
    if (!fx) continue;
    const item = plan.byId[d.item];
    const name = item ? item.name : d.item;
    out.push({ trigger: fx.trigger, system: item?.module === 'cm' ? 'Crew module' : 'Service module', text: fx.text(name), consequence: fx.consequence });
  }
  return out;
}

export function setupFromCareer(g: GameState): LaunchSetup {
  const design: Design = fillDraft(g.draft);
  const plan = planOf(g.draft);
  let cg: [number, number] = [0, 0];
  try {
    const mp = massProps(plan, g.ait, design);
    // module frame: x and z lateral → body y and z
    cg = [mp.cg[0], mp.cg[2]];
  } catch {
    cg = [0, 0];
  }
  const day = g.ait.clock / HOURS_PER_DAY;
  const slips = day <= LAUNCH_DAY ? 0 : Math.ceil((day - LAUNCH_DAY) / WINDOW_SPACING_DAYS);
  const launchDay = LAUNCH_DAY + slips * WINDOW_SPACING_DAYS;
  const planned = clockDate(launchDay * HOURS_PER_DAY);
  // a lunar window opens once a day; this campaign's falls mid-afternoon at the Cape (19:00 UTC).
  // Once the countdown is running, its window is the one that counts.
  const c = g.count;
  const utcMs = c ? c.windowOpen : Date.UTC(planned.getUTCFullYear(), planned.getUTCMonth(), planned.getUTCDate(), 19, 0, 0);
  const date = new Date(utcMs);
  // the hypergols loaded in the servicing bay (a cryogenic main engine only takes reaction-control propellant there)
  const targets = loadTargets(design);
  const l = g.site.loads;
  const loaded = !targets.rcsOnly && l.fuelKg !== undefined && l.oxKg !== undefined
    ? (({ usableKg, strandedKg }) => ({ propKg: usableKg, strandedKg }))(usablePropellant(targets, l))
    : undefined;
  return {
    source: 'career',
    mode: g.mode,
    design,
    cgOffset: cg,
    seed: g.ait.seed,
    month: date.getUTCMonth() + 1,
    utcMs,
    failures: seedFailures(g.ait.seed, design),
    defects: defectsFromAit(g),
    loaded,
    onRolledOut: (hours, incidents) => useGame.getState().rolledOut(hours, incidents),
    ...(c ? { countdown: true, plan: g.fdPlan ?? undefined, winds: dayWinds(c.seed, c.attempt, c.month, c.late ? 'late' : 'forecast') } : {}),
  };
}
