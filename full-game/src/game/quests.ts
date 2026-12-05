import { currentTask, freeMounts, isComplete, openItems, pendingPoints, rbfTags } from './ait/engine';
import { campaignDone, campaignReady, siteName, TESTS } from './ait/campaign';
import { toolKindsFor, toolsFor, TOOL_BY_ID, wrenchFits } from './ait/tools';
import type { Vec3 } from './ait/types';
import { draftComplete, fillDraft, GROUP_INFO, type GroupKey } from './draft';
import { HOURS_PER_DAY } from './ait/engine';
import { planOf, useGame } from './store';
import { itemFrame, worldPoint } from '../world/build/poses';
import { buildingAt, VAB_PLATFORM_Y, VIF_PLATFORM_Y } from '../world/siteLayout';
import { player } from '../world/playerState';
import { LV_SITE, SITE_NAMES } from './site/sitePlan';
import type { ConsoleOp, SiteId } from './ait/types';
import { clock, gateDone, GATES, openGates, type Place } from './launchday/countdown';
import { BUILDING_NAMES } from './site/siteRules';

type State = ReturnType<typeof useGame.getState>;

export interface Objective {
  id: string;
  step: number;
  total: number;
  title: string;
  text: string;
  /** Station id the guide points at… */
  target: string | null;
  /** …or a point in the world (a bolt, a mount, a tool on the board). */
  point?: Vec3;
}

const DESIGN_ORDER: GroupKey[] = ['A', 'B', 'D', 'C', 'E', 'F', 'G', 'H', 'I', 'J'];

const GROUP_TIPS: Record<GroupKey, string> = {
  A: 'Choose how many crew fly, which lunar orbit the ship parks in, the translunar path, how long you operate, and where RELAY-1 goes. The manual’s chapter 3 compares the orbits.',
  B: 'Pick the rocket that throws the whole stack to the Moon, and decide on the launch abort system.',
  D: 'Size the propulsion: engine and propellant load. Every kilogram of propellant must itself be lifted, so watch the mass spiral.',
  C: 'Pick the capsule, heat shield, CO₂ removal, storm shelter and consumables margin. Lunar return hits the atmosphere at ~11 km/s.',
  E: 'Solar arrays, cells, pointing and batteries. The ship must survive the longest eclipse of the orbit you chose.',
  F: 'Radiators reject all electrical power plus ~137 W per astronaut. Heaters cover the cold case.',
  G: 'Antenna, transmitter and ground network for the Earth link (HD video needs ~6 Mbps).',
  H: 'Navigation camera, flight computers and how many redundant strings.',
  I: 'RELAY-1’s dish, transmitter, hydrazine and power. It must carry rover video from the far side.',
  J: 'Test campaign and cost reserve. Full qualification costs more and catches early failures.',
};

const STEP_HELP: Record<string, string> = {
  torque: 'Hold the left mouse button to pull the wrench. It clicks at the set torque: let go right away. Stopping early leaves the bolt loose; pulling on past the click over-torques it.',
  fitting: 'Crowfoot on the B-nut. Pull to the click and stop. A badly torqued flare leaks.',
  rf: 'The SMA wrench breaks over at 0.9 N·m. Hold until it gives.',
  stripe: 'With the lacquer pen, hold the button over each torqued bolt: the stripe shows later if it ever turns.',
  mate: 'Hold to turn the coupling ring. It stiffens near the end: keep turning until it clicks and the red band disappears.',
  tim: 'Hold to lay the thermal pad over the whole mounting face. A partly covered face overheats in vacuum.',
  prep: 'Abrade the bonding pad to bare metal and wipe it with IPA (hold).',
  bond: 'Touch the 4-wire probes to the pad and the structure (hold). It must read ≤ 2.5 mΩ.',
  leak: 'Hold the sniffer at the joint while the system is pressurised with helium. ≤ 1×10⁻⁶ scc/s.',
  tape: 'Hold to run the tape along the seam. A lifted edge lets the blanket leak heat.',
  clamp: 'Hold to close each P-clamp and snip the tie.',
  lockwire: 'Hold to twist the safety wire: aim for 7–10 twists, then let go. Too many and it snaps.',
  strap: 'Hold to cinch each strap.',
  inspect: 'Look into every corner with the flashlight (hold at each spot). Pick up anything loose.',
  decap: 'Counter-torque the flight cap with a wrench and hold until it comes off. Keep the cap and its seal clean.',
  qd: 'Push the quick-disconnect onto the valve and hold to turn the sleeve until it locks. A sleeve that is not locked leaks.',
  vapor: 'Hold the vapor detector probe at each joint. Above the alarm level means a leak: fix the joint before any transfer.',
  disconnect: 'Hold to release the quick-disconnect sleeve and pull it off. Only after the line is drained and purged.',
  photo: 'Click at each spot: the photos go in the closeout record.',
  hatch: 'Hold to close and latch the hatch.',
};


/** The guided storyline. The first step whose condition is not met is the current objective. */
export function currentObjective(s: State): Objective | null {
  const steps: Omit<Objective, 'step' | 'total'>[] = [];
  let totalCount = 0;
  const push = (done: boolean, o: Omit<Objective, 'step' | 'total'>) => {
    if (!done) steps.push(o);
    totalCount++;
  };

  push(s.flags.manualRead, { id: 'manual', title: 'Read the Mission Manual', target: null, text: 'Your supervisor handed you the Mission Manual. Press M at any time to open it again.' });
  push(s.flags.briefRead, { id: 'brief', title: 'Get the mission brief', target: 'brief', text: 'Walk to the big display on the north wall and read the mission objectives.' });
  for (const g of DESIGN_ORDER)
    push(s.released[g], {
      id: `design-${g}`, title: `Design: ${GROUP_INFO[g].title}`, target: `ws-${g}`,
      text: `${GROUP_INFO[g].station} workstation. ${GROUP_TIPS[g]} Then release the design to fabrication.`,
    });
  const designDone = draftComplete(s.draft) && Object.values(s.released).every(Boolean);
  push(designDone && s.flags.systemsChecked, {
    id: 'systems', title: 'Check the mission budgets', target: 'systems',
    text: 'The Systems Engineering console adds up mass, ΔV, power, thermal, links, cost and risk across every subsystem. Fix anything red before you build.',
  });
  const plan = planOf(s.draft);
  const allBuilt = designDone && openItems(plan, s.ait).length === 0;
  push(allBuilt || s.outfit === 'cleanroom', {
    id: 'gown', title: 'Suit up for the clean room', target: 'suit',
    text: 'Flight hardware must stay free of dust and skin oils. Put on the coverall, hood, mask, gloves and boots in the gowning room.',
  });
  push(allBuilt || s.zone === 'highbay' || s.zone === 'testwing' || s.flags.boardSeen, { id: 'enter', title: 'Enter the high bay', target: 'woboard', text: 'Go through the air shower into the clean room.' });
  push(allBuilt || s.flags.boardSeen, {
    id: 'board', title: 'Open the work-order board', target: 'woboard',
    text: 'Every job on the spacecraft is a work order: the part, the steps, the torque values, the inspection points. The board shows what is ready, waiting for parts, or blocked.',
  });
  if (!allBuilt) {
    totalCount++;
    const w = workObjective(s);
    if (w) steps.push(w);
  }
  push(s.flags.reviewGo, {
    id: 'review', title: 'Flight Readiness Review', target: 'review',
    text: 'Leave the clean room and present the spacecraft to the Review Board in the glass room. They give GO only if every hard requirement is met.',
  });
  if (s.flags.reviewGo) {
    totalCount++;
    const so = s.count && !s.flight ? countObjective(s) : siteObjective(s);
    if (so) steps.push(so);
  }

  const first = steps[0];
  if (!first) return null;
  return { ...first, step: totalCount - steps.length + 1, total: totalCount };
}

/** What to do next on the active work order, as precisely as a technician would be told. */
function workObjective(s: State): Omit<Objective, 'step' | 'total'> | null {
  const plan = planOf(s.draft);
  const design = fillDraft(s.draft);
  const id = s.ait.activeWo;
  if (s.craneJob) return { id: 'crane-run', title: 'Crane lift in progress', target: null, text: 'Stand clear of the load path and watch the lift.' };
  // the test campaign takes over once the spacecraft is integrated
  const c = s.campaign;
  const anyRework = plan.items.some((d) => (s.ait.items[d.id]?.rework.length ?? 0) > 0);
  if (s.stackMove) return { id: 'stack-move', title: `Stack moving to the ${siteName(s.stackMove.to)}`, target: null, text: 'The integrated spacecraft rides a transporter on its lifting fixture. Walk along if you like.' };
  if (c.stackAt !== 'stand' && anyRework) return { id: 'stack-home', title: 'Bring the stack back to its stand', target: 'testcon', text: 'The test found problems. Rework happens on the service-module stand: move the stack back at the test conductor console.' };
  if (campaignReady(plan, s.ait) && !campaignDone(c) && !anyRework) {
    const running = TESTS.find((t) => c.tests[t.id].status === 'running');
    if (running) return { id: `test-run-${running.id}`, title: `Test running: ${running.name}`, target: 'testcon', text: `It ends on day ${Math.floor(c.tests[running.id].endsAt / HOURS_PER_DAY) + 1}. At the console you can work other tasks until it finishes.` };
    const next = TESTS.find((t) => c.tests[t.id].status !== 'passed')!;
    if (next.site !== c.stackAt) return { id: `test-move-${next.site}`, title: `Move the stack: ${siteName(next.site)}`, target: 'testcon', text: `Next test: ${next.name}. ${next.what}` };
    return { id: `test-${next.id}`, title: `Run the test: ${next.name}`, target: 'testcon', text: `${next.what}${c.tests[next.id].status === 'failed' ? ' It failed last time: the rework is done, so run it again.' : ''}` };
  }
  if (!id) {
    const fab = Object.entries(s.ait.items).filter(([, x]) => x.status === 'fab').sort((a, b) => a[1].readyAt - b[1].readyAt)[0];
    if (fab) return { id: 'wait', title: `Waiting for parts: ${plan.byId[fab[0]]?.name ?? fab[0]}`, target: 'woboard', text: `Nothing can move until the next delivery (day ${Math.floor(fab[1].readyAt / HOURS_PER_DAY) + 1}). At the work-order board you can work other tasks until it arrives.` };
    return { id: 'none', title: 'Choose a work order', target: 'woboard', text: 'Open the work-order board and start one.' };
  }
  const d = plan.byId[id];
  const st = s.ait.items[id];
  if (!d || !st) return null;
  const head = `${d.pn} · ${d.name}`;
  if (isComplete(d, st)) return { id: 'next', title: 'Order complete', target: 'woboard', text: 'Pick the next work order.' };
  if (st.status === 'fab') return { id: 'wait', title: `Waiting for delivery: ${d.name}`, target: 'woboard', text: `Due on day ${Math.floor(st.readyAt / HOURS_PER_DAY) + 1}. The work-order board can skip ahead to the delivery.` };
  const t = currentTask(d, st);
  if (!t) return null;
  const k = t.step.kind;
  const rw = t.rework ? `Rework: ${t.rework.reason}. ` : '';
  if (k === 'qa') return { id: `qa-${id}`, title: `QA buy-off: ${d.pn}`, target: 'qa', text: `All steps done. Press F (or ask at the QA desk) and the inspector checks your work.` };
  if (k === 'crane') return { id: `cop-${id}`, title: t.step.text, target: 'crane', text: `${head}. Crane operations run from the console between the stands.` };
  if (k === 'align') return { id: `al-${id}`, title: `Align: ${d.name}`, target: d.module === 'sm' ? 'tracker-sm' : 'tracker-cm', text: `${rw}${t.step.text}. Use the laser tracker by the stand.` };
  if (k === 'rbf') {
    const tag = rbfTags(plan, s.ait).find((x) => !st.vals[`rbf:${x.id}`]);
    const f = tag && itemFrame(plan, s.ait, design, plan.byId[tag.item]);
    return { id: 'rbf', title: 'Remove-before-flight items', target: null, point: f ? worldPoint(f.origin, f.mount, tag!.p) : undefined, text: 'Every red REMOVE BEFORE FLIGHT streamer comes off now: nozzle covers, lens caps, the engine plug. Press E at each.' };
  }
  if (k === 'place') {
    if (d.carry === 'crane') {
      if (!s.ait.pallets[id]) return { id: `stage-${id}`, title: `Receiving full: ${d.name}`, target: 'crane', text: 'The part is staged outside the roll-up door until a pallet is free. Lift something waiting in Receiving first.' };
      return { id: `lift-${id}`, title: `Crane lift: ${d.name}`, target: 'crane', text: `${head}. Heavy parts are lifted from Receiving with the 20 t bridge crane. Run the lift at the console.` };
    }
    if (s.carried !== id) {
      if (d.esd && s.ait.esd !== d.module) return esdObjective(d.module, head);
      return { id: `kit-${id}`, title: `Draw the part: ${d.name}`, target: 'stores', text: `${head}. Parts are issued at the bonded stores counter against the work order.` };
    }
    const f = itemFrame(plan, s.ait, design, d, freeMounts(plan, s.ait, id)[0]);
    return { id: `fit-${id}`, title: `Fit it: ${d.name}`, target: null, point: f ? worldPoint(f.origin, f.mount, [0.15, 0.3, 0]) : undefined, text: `Carry it to the glowing outline${d.mounts.length > 1 ? ' you choose (each mount changes centre of mass, heat or cable runs)' : ''}, press E, line up the guide pins with the mouse, press E to seat.` };
  }
  // point work: tools and grounding first
  const kinds = toolKindsFor(k);
  const belt = s.ait.belt.map((x) => TOOL_BY_ID[x]);
  if (kinds) {
    const fits = (tool: (typeof belt)[number]) => kinds.includes(tool.kind) && (!t.step.spec || !tool.range || wrenchFits(tool, t.step.spec));
    if (!belt.some(fits)) {
      const want = toolsFor(k, t.step.spec)[0];
      return { id: `tool-${want?.id}`, title: `Check out: ${want?.name ?? 'the right tool'}`, target: 'crib', text: `${rw}The next step (${t.step.text}) needs it. Take it off the shadow board (E). Check the calibration sticker.` };
    }
    const act = belt[s.ait.active];
    if (!act || !fits(act)) return { id: `sel-${k}`, title: 'Switch tools', target: null, text: `Press ${belt.findIndex(fits) + 1} for the ${belt.find(fits)!.short}.` };
  }
  if (d.esd && s.ait.esd !== d.module && (k === 'mate' || k === 'prep' || k === 'tim')) return esdObjective(d.module, head);
  const pts = pendingPoints(d, st, s.ait);
  const f = itemFrame(plan, s.ait, design, d, st.mount || d.mounts.length === 1 ? undefined : freeMounts(plan, s.ait, id)[0]);
  const p = pts[0];
  const point = p && f ? worldPoint(f.origin, f.mount, p.p) : undefined;
  if (k === 'inspect' && !pts.length) return { id: `fod-${id}`, title: 'Remove the loose items you found', target: null, text: 'Pick up every piece of FOD you can see (E), then the closeout continues.' };
  return { id: `pt-${id}-${t.stepIndex}`, title: `${t.step.text}`, target: null, point, text: `${rw}${head}. ${STEP_HELP[k] ?? ''}${d.esd ? ' ESD-sensitive.' : ''}` };
}

const CONSOLE_STATION: Record<ConsoleOp, string> = {
  'bay-fuel': 'baycfg', 'bay-ox': 'baycfg', 'load-fuel': 'cart-fuel', 'purge-fuel': 'cart-fuel', 'load-ox': 'cart-ox', 'purge-ox': 'cart-ox',
  he: 'svc', nh3: 'svc', water: 'svc', o2n2: 'svc', n2h4: 'svc',
};
const GO_STATION: Record<SiteId | 'oc' | 'crew' | 'lcc', string> = { oc: 'groundops', mppf: 'go-mppf', vab: 'go-vab', hif: 'go-hif', vif: 'go-vif', crew: 'go-crew', lcc: 'go-lcc' };

/** Where each part of launch day happens: the building and the station. */
const GATE_AT: Record<Place, { b: 'crew' | 'lcc' | null; station: string | null }> = {
  lcc: { b: 'lcc', station: 'fdconsole' },
  quarters: { b: 'crew', station: 'bed' },
  briefing: { b: 'crew', station: 'crewbrief' },
  suitroom: { b: 'crew', station: 'suitup' },
  exit: { b: 'crew', station: 'astrovan' },
  pad: { b: null, station: null },
  cabin: { b: null, station: null },
};

/** Launch day: the next job for the crew, or what the count is waiting for. */
function countObjective(s: State): Omit<Objective, 'step' | 'total'> | null {
  const c = s.count!;
  const here = buildingAt(player.x) ?? 'oc';
  const open = openGates(c)[0];
  if (open) {
    const at = GATE_AT[open.place];
    if (at.b && here !== at.b) return { id: `go-${at.b}`, title: `Travel to the ${BUILDING_NAMES[at.b]}`, target: GO_STATION[here], text: `${open.label}: due by T-${clock(-open.due)}.` };
    return { id: `gate-${open.id}`, title: open.label, target: at.station, text: `Due by T-${clock(-open.due)}. The count is running live while you do it.` };
  }
  const next = GATES.find((g) => !gateDone(c, g.id));
  return {
    id: 'count-wait', title: next ? `Next: ${next.label}` : 'Countdown', target: here === 'lcc' ? 'ldconsole' : null,
    text: `T-${clock(-c.t)}${c.hold ? ` (${c.hold.reason})` : ''}. The count is time-lapsing until the crew is needed${next ? `, at T-${clock(-next.open)}` : ''}.`,
  };
}

/** After the Flight Readiness Review: the launch site, step by step. */
function siteObjective(s: State): Omit<Objective, 'step' | 'total'> | null {
  const plan = planOf(s.draft);
  const design = fillDraft(s.draft);
  const at = s.campaign.stackAt;
  const here = buildingAt(player.x) ?? 'oc';
  const lv = LV_SITE[design.launchVehicle];
  const done = (id: string) => !plan.byId[id] || isComplete(plan.byId[id], s.ait.items[id]);
  const site = s.site;
  if (s.flight) return { id: 'flown', title: s.flight.outcome === 'orbit' ? 'In orbit: translunar injection is the next chapter' : 'Flight over: see the post-flight report', target: null, text: 'The next chapter flies the mission from here.' };
  if (site.hazard && !site.hazard.evacuated) return { id: 'evac', title: site.hazard.kind === 'fire' ? 'FIRE — get out of the bay' : 'VAPOR ALARM — evacuate the bay', target: 'scape', text: 'Leave the servicing bay through the dress-out room now. Nobody re-enters until the area is surveyed.' };
  if (site.hazard) return { id: 'clear', title: 'Wait for the all-clear', target: 'baycfg', text: 'Ventilation is running. Call the vapor survey and the all-clear at the bay configuration console.' };
  if (at === 'stand' || at === 'acoustic' || at === 'vibe' || at === 'tvac' || at === 'emc') {
    return { id: 'ship-mppf', title: 'Ship the spacecraft to the launch site', target: here === 'oc' ? 'groundops' : GO_STATION[here], text: 'At the ground operations desk by the roll-up door: a convoy takes the spacecraft to the Multi-Payload Processing Facility for fueling. Then take the van yourself.' };
  }
  const want: SiteId = at === 'mppf' ? 'mppf' : lv;
  if (here !== want) return { id: `go-${want}`, title: `Travel to the ${SITE_NAMES[want]}`, target: GO_STATION[here], text: 'Take the van from the ground operations desk.' };
  if (at === 'mppf' && done('site.svc')) return { id: 'ship-lv', title: `Ship the spacecraft to the ${SITE_NAMES[lv]}`, target: 'go-mppf', text: 'Fueled and serviced. The convoy takes it to the rocket.' };
  if (done('site.mate')) {
    if (!site.ready) return { id: 'readiness', title: 'Launch readiness review', target: GO_STATION[here], text: 'The loads, the incidents and the integration go to the launch readiness review at the ground operations desk. Then roll out to the pad.' };
    return { id: 'rollout', title: 'Roll out to the pad', target: GO_STATION[here], text: 'Ground operations: start the rollout.' };
  }
  const id = s.ait.activeWo;
  const d = id ? plan.byId[id] : null;
  if (!d || !d.site) return { id: 'site-wo', title: 'Open the next launch-site work order', target: null, text: 'Press J for the work orders.' };
  const st = s.ait.items[d.id];
  const t = st && currentTask(d, st);
  if (!t) return null;
  const k = t.step.kind;
  if (k === 'console') {
    const station = CONSOLE_STATION[t.step.console!];
    const needCart = station === 'cart-fuel' ? !site.carts.fuel : station === 'cart-ox' ? !site.carts.ox : false;
    if (needCart) return { id: 'cart', title: 'Bring the cart into the bay', target: 'baycfg', text: 'The propellant cart must be in the bay: bay configuration console.' };
    if ((station === 'cart-fuel' || station === 'cart-ox') && s.outfit !== 'scape') return { id: 'scape', title: 'Put on a SCAPE suit', target: 'scape', text: 'Nobody enters the servicing bay during hazardous operations without a sealed suit and its own air.' };
    return { id: `con-${t.step.console}`, title: t.step.text, target: station, text: `${d.pn} · ${d.name}.` };
  }
  if (k === 'crane') {
    const station = lv === 'vab' ? 'vabcrane' : lv === 'hif' ? 'hifcart' : 'vifcrane';
    return { id: 'lvjob', title: t.step.text, target: station, text: lv === 'hif' ? 'Drive the integration cart from its console.' : 'Run the lift from the crane console. Nobody stands under the load.' };
  }
  if (k === 'qa') return { id: `qa-${d.id}`, title: `QA buy-off: ${d.pn}`, target: null, text: 'Press F: the inspector checks the joints and the records.' };
  // hands-on work at the spacecraft
  if (d.site === 'mppf' && s.outfit !== 'scape') return { id: 'scape', title: 'Put on a SCAPE suit', target: 'scape', text: 'Hazardous servicing: Self-Contained Atmospheric Protective Ensemble, sealed, with its own air (2.5 h). Swap air packs in the dress-out room.' };
  if (k === 'vapor' && !s.ait.belt.includes('vapor')) return { id: 'kit', title: 'Draw the vapor detector', target: 'vaporkit', text: 'Hypergol vapor detector from the rack in the dress-out room.' };
  const platform = lv === 'vab' ? VAB_PLATFORM_Y : lv === 'vif' ? VIF_PLATFORM_Y : null;
  if (d.id === 'site.mate' && platform !== null && player.y < platform - 2) {
    return { id: 'elev', title: 'Ride up to the work platform', target: lv === 'vab' ? 'vab-elev' : 'vif-elev', text: `The spacecraft sits ${platform.toFixed(0)} m above the floor.` };
  }
  return workObjective(s);
}

function esdObjective(module: 'sm' | 'cm', head: string): Omit<Objective, 'step' | 'total'> {
  return { id: `esd-${module}`, title: 'Ground yourself', target: module === 'sm' ? 'esd-sm' : 'esd-cm', text: `${head} is ESD-sensitive. Plug your wrist strap into the stand's ground point first: a static zap you never feel can kill it.` };
}
