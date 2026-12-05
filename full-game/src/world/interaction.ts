import { create } from 'zustand';
import { currentTask, woState } from '../game/ait/engine';
import { GROUP_INFO } from '../game/draft';
import { planOf, useGame } from '../game/store';
import { STATIONS } from './layout';
import { player } from './playerState';
import { VAB, VAB_PLATFORM_Y, VIF, VIF_PLATFORM_Y } from './siteLayout';
import { interactAim, work } from './work';
import { gateDone, gateOpen } from '../game/launchday/countdown';
import { walkOut } from '../launch/countDriver';
import { sfx } from '../game/sfx';

/** The hazardous-operations tool kit issued in the MPPF dress-out room. */
const HAZ_KIT = ['vapor', 'crowfoot', 'tw-m'] as const;

const ride = (x: number, z: number, y: number, label: string) => {
  sfx('beep');
  Object.assign(player, { x, z, y });
  useGame.getState().toast(label);
};

export interface Prompt {
  key: string;
  label: string;
  enabled: boolean;
  reason?: string;
}

interface Candidate extends Prompt {
  dist: number;
  run: () => void;
}

/** What the HUD shows as the "[E] …" prompt for stations. */
export const usePrompt = create<{ prompt: Prompt | null; set: (p: Prompt | null) => void }>((set) => ({
  prompt: null,
  set: (prompt) => set({ prompt }),
}));

let current: Candidate | null = null;

const facing = (x: number, z: number) => {
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const dx = x - player.x;
  const dz = z - player.z;
  const d = Math.hypot(dx, dz) || 1;
  return (fx * dx + fz * dz) / d;
};

export function updateInteraction(): void {
  const g = useGame.getState();
  const plan = planOf(g.draft);
  const cands: Candidate[] = [];
  const onFloor = player.y < 0.3;
  let level: number | undefined;
  const add = (c: Omit<Candidate, 'dist'>, x: number, z: number, radius: number) => {
    const dist = Math.hypot(player.x - x, player.z - z);
    const atLevel = level === undefined ? onFloor : Math.abs(player.y - level) < 0.6;
    if (dist <= radius && atLevel) cands.push({ ...c, dist: dist - 0.6 * facing(x, z) });
  };
  const active = g.ait.activeWo ? plan.byId[g.ait.activeWo] : null;
  const activeState = active ? g.ait.items[active.id] : null;
  const task = active && activeState ? currentTask(active, activeState) : null;

  for (const st of STATIONS) {
    level = st.y;
    switch (st.id) {
      case 'manual':
        add({ key: 'manual', label: g.flags.hasManual ? 'Read the Mission Manual' : 'Pick up the Mission Manual', enabled: true, run: () => { g.setFlag('hasManual'); g.setOverlay({ kind: 'manual' }); } }, st.x, st.z, st.radius);
        break;
      case 'brief':
        add({ key: 'brief', label: 'Read the mission brief', enabled: true, run: () => g.setOverlay({ kind: 'brief' }) }, st.x, st.z, st.radius);
        break;
      case 'systems':
        add({ key: 'systems', label: 'Open the Systems Engineering console', enabled: true, run: () => g.setOverlay({ kind: 'systems' }) }, st.x, st.z, st.radius);
        break;
      case 'review':
        add({ key: 'review', label: 'Request the Flight Readiness Review', enabled: true, run: () => g.setOverlay({ kind: 'review' }) }, st.x, st.z, st.radius);
        break;
      case 'suit':
        add({
          key: 'suit', label: g.outfit === 'office' ? 'Put on clean-room garments' : 'Take off clean-room garments', enabled: !g.carried, reason: 'Hands full',
          run: () => { g.toggleOutfit(); g.toast(useGame.getState().outfit === 'cleanroom' ? 'Gowned: coverall, hood, mask, gloves, boots.' : 'Garments returned to the rack.'); },
        }, st.x, st.z, st.radius);
        break;
      case 'crane':
        add({ key: 'crane', label: 'Use the crane control console', enabled: !g.carried, reason: 'Hands full', run: () => g.setOverlay({ kind: 'crane' }) }, st.x, st.z, st.radius);
        break;
      case 'woboard':
        add({ key: 'woboard', label: 'Open the work-order board', enabled: true, run: () => { g.setFlag('boardSeen'); g.setOverlay({ kind: 'woboard' }); } }, st.x, st.z, st.radius);
        break;
      case 'qa': {
        const ok = active && woState(plan, g.ait, active.id) === 'qa';
        add({ key: 'qa', label: ok ? `Ask QA to buy off ${active!.pn}` : 'Quality assurance', enabled: !!ok && !g.qaCall, reason: g.qaCall ? 'The inspector is on the way' : 'Nothing ready for buy-off (press F anywhere when it is)', run: () => g.callQa(active!.id) }, st.x, st.z, st.radius);
        break;
      }
      case 'stores': {
        if (g.carried) {
          add({ key: 'return', label: `Return ${plan.byId[g.carried].name} to stores`, enabled: true, run: () => g.returnPart() }, st.x, st.z, st.radius);
          break;
        }
        const s = activeState;
        const can = active && active.carry === 'hand' && s?.status === 'stores' && task?.step.kind === 'place';
        const reason = !active ? 'Open a work order first (J or the work-order board)'
          : active.carry === 'crane' ? 'This part is a crane lift from Receiving'
            : active.carry === 'none' ? 'This order has no hardware to issue'
              : s?.status === 'fab' ? `Not delivered yet (due day ${Math.floor(s.readyAt / 16) + 1})`
                : s?.status !== 'stores' ? 'Already issued'
                  : `Finish first: ${task?.step.text}`;
        add({ key: 'stores', label: can ? `Draw ${active!.name} (${active!.pn})` : 'Bonded stores', enabled: !!can, reason, run: () => g.kit(active!.id) }, st.x, st.z, st.radius);
        break;
      }
      case 'tracker-sm':
      case 'tracker-cm': {
        const mod = st.id === 'tracker-sm' ? 'sm' : 'cm';
        const ok = active && active.module === mod && task?.step.kind === 'align' && !task.rework;
        add({ key: st.id, label: 'Use the laser tracker', enabled: !!ok, reason: 'No alignment step on the active order for this stand', run: () => g.setOverlay({ kind: 'tracker', item: active!.id }) }, st.x, st.z, st.radius);
        break;
      }
      case 'esd-sm':
      case 'esd-cm': {
        const mod = st.id === 'esd-sm' ? 'sm' : 'cm';
        const plugged = g.ait.esd === mod;
        add({ key: st.id, label: plugged ? 'Unplug your wrist strap' : 'Plug in your ESD wrist strap', enabled: g.outfit === 'cleanroom', reason: 'Gown up first', run: () => g.plugEsd(plugged ? null : mod) }, st.x, st.z, st.radius);
        break;
      }
      case 'crib': case 'smstand': case 'cmstand': case 'acoustic': case 'vibe': case 'tvac': case 'emc':
        break;
      case 'testcon':
        add({ key: 'testcon', label: 'Open the test conductor console', enabled: true, run: () => g.setOverlay({ kind: 'tests' }) }, st.x, st.z, st.radius);
        break;
      // ------------------------------------------------------------ launch site
      case 'groundops': case 'go-mppf': case 'go-vab': case 'go-hif': case 'go-vif': case 'go-crew': case 'go-lcc':
        add({ key: st.id, label: 'Ground operations: transport, convoys, rollout', enabled: !g.carried, reason: 'Hands full', run: () => g.setOverlay({ kind: 'groundops' }) }, st.x, st.z, st.radius);
        break;
      case 'scape': {
        const on = g.outfit === 'scape';
        add({ key: 'scape', label: on ? `Take off the SCAPE suit (air ${(g.site.scapeAir * 60).toFixed(0)} min left)` : 'Put on a SCAPE suit (charged air pack)', enabled: !g.carried, reason: 'Hands full', run: () => g.suitScape(!on) }, st.x, st.z, st.radius);
        if (on && g.site.scapeAir < 2.4) add({ key: 'scape-air', label: 'Swap your air pack for a charged one', enabled: true, run: () => g.suitScape(true) }, st.x + 1.2, st.z, st.radius);
        break;
      }
      case 'vaporkit': {
        const has = g.ait.belt.includes('vapor');
        add({
          key: 'vaporkit', label: has ? 'Return the hazardous-ops kit' : 'Take the hazardous-ops kit (vapor detector, crowfoot, torque wrench)', enabled: true,
          run: () => {
            if (has) { g.issueVapor(false); return; }
            g.issueVapor(true);
            for (const t of HAZ_KIT) if (t !== 'vapor' && !useGame.getState().ait.belt.includes(t)) useGame.getState().takeTool(t);
          },
        }, st.x, st.z, st.radius);
        break;
      }
      case 'baycfg':
        add({ key: 'baycfg', label: 'Open the bay configuration console', enabled: true, run: () => g.setOverlay({ kind: 'baycfg' }) }, st.x, st.z, st.radius);
        break;
      case 'svc':
        add({ key: 'svc', label: 'Open the servicing console', enabled: true, run: () => g.setOverlay({ kind: 'svc' }) }, st.x, st.z, st.radius);
        break;
      case 'cart-fuel': case 'cart-ox': {
        const prop = st.id === 'cart-fuel' ? 'fuel' : 'ox';
        const inBay = g.site.carts[prop];
        if (!inBay) break;
        add({ key: st.id, label: `Operate the ${prop === 'fuel' ? 'fuel' : 'oxidizer'} cart`, enabled: g.outfit === 'scape', reason: 'SCAPE suit required', run: () => g.setOverlay({ kind: 'cart', prop }) }, st.x, st.z, st.radius);
        break;
      }
      // ------------------------------------------------------------ launch day
      case 'fdconsole':
        add({ key: st.id, label: 'Open the Flight Dynamics console', enabled: true, run: () => g.setOverlay({ kind: 'fd' }) }, st.x, st.z, st.radius);
        break;
      case 'ldconsole':
        add({ key: st.id, label: "Open the Launch Director's count console", enabled: true, run: () => g.setOverlay({ kind: 'count' }) }, st.x, st.z, st.radius);
        break;
      case 'crewbrief':
        add({ key: st.id, label: 'Join the crew briefing', enabled: !!g.count, reason: 'No countdown running', run: () => g.setOverlay({ kind: 'crewbrief' }) }, st.x, st.z, st.radius);
        break;
      case 'suitup':
        add({ key: st.id, label: 'Suit up with the technicians', enabled: !!g.count, reason: 'No countdown running', run: () => g.setOverlay({ kind: 'suitup' }) }, st.x, st.z, st.radius);
        break;
      case 'bed': {
        const c = g.count;
        if (!c) break;
        const open = gateOpen(c, 'rest');
        add({
          key: st.id, label: gateDone(c, 'rest') ? 'Rested' : 'Go to sleep (crew rest)', enabled: open, reason: gateDone(c, 'fd') ? 'Crew rest starts at T-20:00:00' : 'Sign the trajectory first',
          run: () => { g.doGate('rest'); sfx('ok'); g.toast('Lights out. The wake-up call comes at T-9 hours.'); },
        }, st.x, st.z, st.radius);
        break;
      }
      case 'astrovan': {
        const c = g.count;
        if (!c) break;
        const open = gateOpen(c, 'walkout');
        add({
          key: st.id, label: 'Walk out to the Astrovan', enabled: open && g.outfit === 'ocss', reason: g.outfit !== 'ocss' ? 'Suit up first' : 'Not time yet',
          run: () => walkOut(),
        }, st.x, st.z, st.radius);
        break;
      }
      case 'vabcrane': case 'vifcrane': case 'hifcart':
        add({ key: st.id, label: st.id === 'hifcart' ? 'Use the integration cart console' : 'Use the crane console', enabled: !g.carried, reason: 'Hands full', run: () => g.setOverlay({ kind: 'lvcrane' }) }, st.x, st.z, st.radius);
        break;
      case 'vab-elev':
        add({ key: st.id, label: 'Ride the mobile launcher elevator up to the spacecraft platform', enabled: !g.carried, reason: 'Hands full', run: () => ride(VAB.elevator.x + 1.2, VAB.elevator.z + 2, VAB_PLATFORM_Y, `Elevator: ${VAB_PLATFORM_Y.toFixed(0)} m, spacecraft work platform.`) }, st.x, st.z, st.radius);
        break;
      case 'vab-elev-top':
        add({ key: st.id, label: 'Ride the elevator down', enabled: true, run: () => ride(VAB.elevator.x + 1.2, VAB.elevator.z, 0, 'Elevator: VAB floor.') }, st.x, st.z, st.radius);
        break;
      case 'vif-elev':
        add({ key: st.id, label: 'Ride the elevator up to the spacecraft platform', enabled: !g.carried, reason: 'Hands full', run: () => ride(VIF.elevator.x - 1.2, VIF.elevator.z, VIF_PLATFORM_Y, `Elevator: ${VIF_PLATFORM_Y.toFixed(0)} m, spacecraft work platform.`) }, st.x, st.z, st.radius);
        break;
      case 'vif-elev-top':
        add({ key: st.id, label: 'Ride the elevator down', enabled: true, run: () => ride(VIF.elevator.x - 1.2, VIF.elevator.z, 0, 'Elevator: VIF floor.') }, st.x, st.z, st.radius);
        break;
      default:
        if (st.group)
          add({ key: st.id, label: `Use the ${GROUP_INFO[st.group].station} workstation`, enabled: !g.carried, reason: 'Hands full', run: () => g.setOverlay({ kind: 'terminal', group: st.group! }) }, st.x, st.z, st.radius);
    }
  }

  cands.sort((a, b) => a.dist - b.dist);
  // an aimed work target with E beats a nearby station
  const aim = work.aim;
  const best = aim && aim.button === 'E' ? null : cands[0] ?? null;
  current = best;
  const shown = usePrompt.getState().prompt;
  const next = best ? { key: best.key, label: best.label, enabled: best.enabled, reason: best.reason } : null;
  if (shown?.key !== next?.key || shown?.enabled !== next?.enabled || shown?.label !== next?.label || shown?.reason !== next?.reason)
    usePrompt.getState().set(next);
}

export function interact(): void {
  if (interactAim()) return;
  if (current?.enabled) current.run();
}
