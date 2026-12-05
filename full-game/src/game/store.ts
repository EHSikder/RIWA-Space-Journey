import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Design } from '../sim/design/design';
import { buildPlan } from './ait/plan';
import {
  autoBuild, chooseMount, completeStep, currentTask, deliver, esdExposure, HOURS_PER_DAY, isComplete, isPlaced, newAit, nextOrder, qaBuyOff,
  recordPoint, remate as remateFn, removeFod, settle, syncAit, woHours, woState, type Ait, type CmLocation, type Effect,
} from './ait/engine';
import { BELT_SIZE, TOOL_BY_ID, type ToolId } from './ait/tools';
import { finishTest, moveBlock, MOVE_HOURS, newCampaign, siteName, startTest, TEST_BY_ID, testBlock, TESTS, type Campaign, type Site, type TestId } from './ait/campaign';
import type { CraneOp, Plan } from './ait/types';
import { emptyDraft, fillDraft, groupComplete, GROUP_KEYS, groupOfField, type Draft, type GroupKey } from './draft';
import { sfx } from './sfx';
import { freePallet, live } from '../world/build/poses';
import { player } from '../world/playerState';
import { buildingAt, SITE_SPAWN } from '../world/siteLayout';
import type { ConsoleOp, SiteId } from './ait/types';
import type { Loads } from './site/loads';
import { completeGate, recycle, signFd, type CountState, type FdResult, type GateId } from './launchday/countdown';
import type { AscentPlan } from '../sim/ascent/flight';
import { LOC_SITE, SITE_NAMES, type StackLoc } from './site/sitePlan';
import {
  ALL_CLEAR_H, BUILDING_NAMES, CART_MOVE_H, cartRule, DECON_H, disconnectSpills, hazard as makeHazard, leakIsFire, newSite, SCAPE_AIR_H,
  shipBlock, shipHours, TRAVEL_H, type Building, type Hazard, type Propellant, type SiteState,
} from './site/siteRules';

export type Mode = 'guided' | 'expert';
export type Outfit = 'office' | 'cleanroom' | 'scape' | 'ocss';
export type CameraMode = 'tpp' | 'fpp';

export type Overlay =
  | { kind: 'terminal'; group: GroupKey }
  | { kind: 'systems' }
  | { kind: 'review' }
  | { kind: 'manual' }
  | { kind: 'brief' }
  | { kind: 'directory' }
  | { kind: 'crane' }
  | { kind: 'woboard' }
  | { kind: 'tracker'; item: string }
  | { kind: 'tests' }
  | { kind: 'intro' }
  // launch site
  | { kind: 'groundops' }
  | { kind: 'baycfg' }
  | { kind: 'cart'; prop: Propellant }
  | { kind: 'svc' }
  | { kind: 'lvcrane' }
  | { kind: 'readiness' }
  // launch day
  | { kind: 'fd' }
  | { kind: 'count' }
  | { kind: 'crewbrief' }
  | { kind: 'suitup' };

export interface Toast {
  id: number;
  text: string;
  at: number;
}

/** A crane job: place a part on its mount, or move the crew module. */
export type CraneJob =
  | { kind: 'place'; item: string; mount: string }
  | { kind: 'op'; item: string; op: CraneOp };

export interface Tech {
  id: string;
  name: string;
  wo: string | null;
  doneAt: number;
}

export const TECH_NAMES = ['Maria Okafor', 'Sam Patel', 'Lena Hoffmann'];

export interface FlightRecord {
  outcome: 'orbit' | 'safe' | 'land' | 'injured' | 'lost';
  perigeeKm: number;
  apogeeKm: number;
  upperPropKg: number;
  maxG: number;
  maxQ: number;
}
export const QA_NAME = 'Dana Reyes';

export interface GameState {
  started: boolean;
  mode: Mode;
  outfit: Outfit;
  camera: CameraMode;
  zone: string | null;
  flags: { manualRead: boolean; briefRead: boolean; systemsChecked: boolean; reviewGo: boolean; hasManual: boolean; boardSeen: boolean };
  draft: Draft;
  released: Record<GroupKey, boolean>;
  ait: Ait;
  campaign: Campaign;
  /** The stack on its way between the stand and a chamber (real-time ms when it arrives). */
  stackMove: { to: Site; from: Site; t0: number; t1: number } | null;
  /** Item in the player's hands (hand-carried flight part). */
  carried: string | null;
  craneJob: CraneJob | null;
  /** QA inspector on the way to buy off an order (real-time ms when they arrive). */
  qaCall: { item: string; at: number } | null;
  techs: Tech[];
  overlay: Overlay | null;
  toasts: Toast[];
  lastTick: number;
  /** The launch: how the ascent ended (null until flown). */
  flight: FlightRecord | null;
  /** Launch-site operations. */
  site: SiteState;
  /** Launch day: the countdown (null until call to stations) and the trajectory Flight Dynamics signed. */
  count: CountState | null;
  fdPlan: AscentPlan | null;

  newGame: (mode: Mode) => void;
  recordFlight: (r: FlightRecord) => void;

  // launch site
  shipTo: (to: StackLoc) => void;
  travel: (to: Building) => void;
  setCarts: (fuel: boolean, ox: boolean) => void;
  decontaminate: () => void;
  setScrubber: (on: boolean) => void;
  suitScape: (on: boolean) => void;
  issueVapor: (take: boolean) => void;
  consoleDone: (id: string, op: ConsoleOp, result: Partial<Loads> & { purgeMin?: number }) => void;
  raiseHazard: (h: Hazard) => void;
  allClear: () => void;
  startLvJob: (manual: boolean) => void;
  finishLvJob: () => void;
  cancelLvJob: () => void;
  setReady: () => void;
  /** Call to stations: the countdown starts and you report to the firing room. */
  startLaunchDay: (c: CountState) => void;
  /** The count after a step (the program clock follows the count's calendar). */
  setCount: (c: CountState) => void;
  doGate: (g: GateId, mistakes?: { text: string; minutes: number }[]) => void;
  signTrajectory: (plan: AscentPlan, r: FdResult) => void;
  /** After a scrub: the next attempt; the crew goes back to quarters. */
  recycleCount: () => void;
  /** Back from the rollout: its hours on the program clock, its incidents on the record. */
  rolledOut: (hours: number, incidents: string[]) => void;
  setOverlay: (o: Overlay | null) => void;
  setZone: (z: string | null) => void;
  setCamera: (c: CameraMode) => void;
  setFlag: (k: keyof GameState['flags'], v?: boolean) => void;
  toggleOutfit: () => void;
  setField: <K extends keyof Design>(key: K, value: Design[K]) => void;
  release: (g: GroupKey) => void;
  engineeringChange: (g: GroupKey) => void;
  tick: (now: number) => void;
  toast: (text: string) => void;

  // build floor
  activate: (id: string | null) => void;
  takeTool: (t: ToolId) => void;
  returnTool: (t: ToolId) => void;
  selectTool: (i: number) => void;
  setWrench: (t: ToolId, nm: number) => void;
  plugEsd: (m: 'sm' | 'cm' | null) => void;
  kit: (id: string) => void;
  returnPart: () => void;
  seat: (id: string, mount: string) => void;
  pickMount: (id: string, mount: string) => void;
  work: (id: string, point: string, v: number) => void;
  finishAlign: (id: string, err: number) => void;
  simpleStep: (id: string) => void;
  startCrane: (job: CraneJob) => void;
  finishCrane: () => void;
  cancelCrane: () => void;
  callQa: (id: string) => void;
  pickFod: (fodId: string) => void;
  removeRbf: (tag: string, total: number) => void;
  remate: (id: string, step: number, point: string, v: number) => void;
  assignTech: (techId: string, wo: string | null) => void;
  skipToDelivery: () => void;
  moveStack: (to: Site) => void;
  runTest: (id: TestId) => void;
}

const noneReleased = () => Object.fromEntries(GROUP_KEYS.map((g) => [g, false])) as Record<GroupKey, boolean>;
let toastId = 1;

// ------------------------------------------------------------------ plan cache
let planKey = '';
let planCache: Plan | null = null;
/** The build plan for the current draft (unreleased decisions fall back to the reference only for geometry). */
export function planOf(draft: Draft): Plan {
  const d = fillDraft(draft);
  const key = JSON.stringify(d);
  if (key !== planKey || !planCache) {
    planKey = key;
    planCache = buildPlan(d);
  }
  return planCache;
}
export const usePlan = () => planOf(useGame((s) => s.draft));

const CLOCK_START = Date.UTC(2027, 0, 11);
/** The calendar date for a program clock value. */
export function clockDate(clock: number): Date {
  return new Date(CLOCK_START + (clock / HOURS_PER_DAY) * 86_400_000);
}
/** The program clock for a calendar time. */
export const clockAt = (utcMs: number) => ((utcMs - CLOCK_START) / 86_400_000) * HOURS_PER_DAY;
/** Launch window opens on day 120 of the campaign; backups every lunar month. */
export const LAUNCH_DAY = 120;
export const WINDOW_SPACING_DAYS = 29.5;
/** Standing army: AIT crew, facility, ground systems ($M per day). */
export const STANDING_ARMY_M_PER_DAY = 1.0;

const fxPlay = (fx: Effect[], toast: (t: string) => void) => {
  for (const f of fx) {
    if (f.sound) sfx(f.sound);
    if (f.toast) toast(f.toast);
  }
};

export const useGame = create<GameState>()(
  persist(
    (set, get) => {
      /** Applies an engine update to the build-floor state and advances the clock. */
      const setAit = (ait: Ait, hours = 0) => set({ ait: hours ? { ...ait, clock: ait.clock + hours } : ait, flags: { ...get().flags, reviewGo: false } });
      const plan = () => planOf(get().draft);
      const by = () => 'player' as const;

      return {
        started: false,
        mode: 'guided',
        outfit: 'office',
        camera: 'tpp',
        zone: null,
        flags: { manualRead: false, briefRead: false, systemsChecked: false, reviewGo: false, hasManual: false, boardSeen: false },
        draft: emptyDraft(),
        released: noneReleased(),
        ait: newAit(1),
        campaign: newCampaign(),
        stackMove: null,
        carried: null,
        craneJob: null,
        qaCall: null,
        techs: TECH_NAMES.map((name, i) => ({ id: `t${i + 1}`, name, wo: null, doneAt: 0 })),
        overlay: null,
        toasts: [],
        lastTick: 0,
        flight: null,
        site: newSite(),
        count: null,
        fdPlan: null,

        newGame: (mode) =>
          set({
            started: true,
            mode,
            outfit: 'office',
            flags: { manualRead: false, briefRead: false, systemsChecked: false, reviewGo: false, hasManual: mode === 'guided', boardSeen: false },
            draft: emptyDraft(),
            released: noneReleased(),
            ait: newAit(Math.floor(Math.random() * 2 ** 31)),
            campaign: newCampaign(),
            stackMove: null,
            carried: null,
            craneJob: null,
            qaCall: null,
            techs: TECH_NAMES.map((name, i) => ({ id: `t${i + 1}`, name, wo: null, doneAt: 0 })),
            overlay: { kind: 'intro' },
            toasts: [],
            lastTick: 0,
            flight: null,
            site: newSite(),
            count: null,
            fdPlan: null,
          }),
        recordFlight: (flight) => set({ flight }),
        setOverlay: (overlay) => set({ overlay }),
        setZone: (zone) => set({ zone }),
        setCamera: (camera) => set({ camera }),
        setFlag: (k, v = true) => set((s) => ({ flags: { ...s.flags, [k]: v } })),
        toggleOutfit: () => set((s) => ({ outfit: s.outfit === 'office' ? 'cleanroom' : 'office' })),

        // ---------------------------------------------------------------- launch site
        shipTo: (to) => {
          const s = get();
          const why = shipBlock(plan(), s.ait, s.campaign.stackAt, s.flags.reviewGo, fillDraft(s.draft).launchVehicle, to);
          if (why) {
            get().toast(why);
            sfx('fail');
            return;
          }
          const h = shipHours(to);
          sfx('horn');
          set({ campaign: { ...s.campaign, stackAt: to }, stackMove: null, ait: { ...s.ait, clock: s.ait.clock + h, at: to } });
          get().toast(`Convoy: the spacecraft is lifted onto its transporter, driven at walking pace and set down in the ${SITE_NAMES[LOC_SITE[to]]} (${h} working hours).`);
        },
        travel: (to) => {
          const s = get();
          if (s.carried) {
            get().toast('Put the part back first.');
            return;
          }
          const p = to === 'oc' ? { x: 49.4, z: 19.6, yaw: Math.PI / 2 } : SITE_SPAWN[to as SiteId];
          Object.assign(player, { x: p.x, z: p.z, y: 0, yaw: p.yaw, bodyYaw: p.yaw, speed: 0 });
          // garments stay in their building: you arrive in office clothes
          set({ outfit: 'office', overlay: null, ait: { ...s.ait, clock: s.ait.clock + TRAVEL_H, esd: null } });
          get().toast(`Van to the ${BUILDING_NAMES[to]} (${TRAVEL_H * 60} min).`);
        },
        setCarts: (fuel, ox) => {
          const s = get();
          const rule = cartRule(s.site, fuel, ox);
          if (rule.block) {
            get().toast(rule.block);
            sfx('fail');
            return;
          }
          if (rule.warn && s.mode === 'guided') {
            get().toast(`Refused by the safety officer: ${rule.warn}.`);
            sfx('fail');
            return;
          }
          const moves = Number(fuel !== s.site.carts.fuel) + Number(ox !== s.site.carts.ox);
          if (!moves) return;
          sfx('horn');
          set({ site: { ...s.site, carts: { fuel, ox }, decon: fuel ? false : s.site.decon }, ait: { ...s.ait, clock: s.ait.clock + moves * CART_MOVE_H } });
          get().toast(`${fuel ? 'Fuel cart in the bay' : 'Fuel cart out'} · ${ox ? 'oxidizer cart in the bay' : 'oxidizer cart out'}${rule.warn ? ` — WARNING: ${rule.warn}` : ''}.`);
        },
        decontaminate: () => {
          const s = get();
          if (s.site.carts.fuel) {
            get().toast('Take the fuel cart out of the bay first.');
            return;
          }
          set({ site: { ...s.site, decon: true }, ait: { ...s.ait, clock: s.ait.clock + DECON_H } });
          get().toast(`Bay decontaminated: floor and drains neutralized, air sampled clean (${DECON_H} h).`);
        },
        setScrubber: (on) => set((s) => ({ site: { ...s.site, scrubber: on } })),
        suitScape: (on) => {
          const s = get();
          sfx('pick');
          set({ outfit: on ? 'scape' : 'office', site: { ...s.site, scapeAir: on ? SCAPE_AIR_H : s.site.scapeAir }, ait: { ...s.ait, clock: s.ait.clock + (on ? 0.4 : 0.2) } });
          get().toast(on ? `SCAPE on and sealed: air pack charged for ${SCAPE_AIR_H} h. Buddy check done.` : 'SCAPE off: decontamination shower, suit back on its rack.');
        },
        issueVapor: (take) => {
          const s = get();
          if (take) {
            if (s.ait.tools.vapor === 'belt') return;
            if (s.ait.belt.length >= BELT_SIZE) {
              get().toast(`Tool bag full (${BELT_SIZE}). Return a tool first.`);
              return;
            }
            const belt = [...s.ait.belt, 'vapor' as ToolId];
            set({ ait: { ...s.ait, tools: { ...s.ait.tools, vapor: 'belt' }, belt, active: belt.length - 1 } });
            get().toast(`Issued: ${TOOL_BY_ID.vapor.name} · S/N ${TOOL_BY_ID.vapor.sn} · bump-tested this shift.`);
          } else get().returnTool('vapor');
          sfx('pick');
        },
        consoleDone: (id, op, result) => {
          const s = get();
          const p = plan();
          const d = p.byId[id];
          const st = s.ait.items[id];
          const t = d && st && currentTask(d, st);
          if (!t || t.step.kind !== 'console' || t.step.console !== op || t.rework) return;
          const { purgeMin, ...loads } = result;
          let site = { ...s.site, loads: { ...s.site.loads, ...loads } };
          if (purgeMin !== undefined) site = { ...site, purge: { ...site.purge, [op === 'purge-fuel' ? 'fuel' : 'ox']: purgeMin } };
          sfx('ok');
          set({ site });
          setAit(completeStep(s.ait, p, id), t.step.hours);
        },
        raiseHazard: (h) => {
          const s = get();
          if (s.site.hazard) return;
          sfx('fail');
          const fire = h.kind === 'fire';
          set({ site: { ...s.site, hazard: h, incidents: [...s.site.incidents, `${fire ? 'FIRE' : 'Vapor alarm'}: ${h.cause}`] } });
          get().toast(fire ? `FIRE in the servicing bay! ${h.cause}. Deluge activated. EVACUATE NOW.` : `VAPOR ALARM: ${h.cause}. Evacuate the bay within ${Math.round((h.evacuateBy - h.at) / 1000)} s.`);
        },
        allClear: () => {
          const s = get();
          const h = s.site.hazard;
          if (!h || !h.evacuated) return;
          const fire = h.kind === 'fire';
          // a fire costs the servicing done so far (the propellant is offloaded and the panels replaced)
          let ait = { ...s.ait, clock: s.ait.clock + (fire ? 16 * 30 : ALL_CLEAR_H) };
          let site: SiteState = { ...s.site, hazard: null };
          if (fire) {
            const items = { ...ait.items };
            for (const id of ['site.fuel', 'site.ox', 'site.svc']) if (items[id]) items[id] = { ...items[id], step: 0, vals: {}, rework: [] };
            ait = { ...ait, items };
            site = { ...site, loads: {}, purge: {}, carts: { fuel: false, ox: false }, decon: true };
          }
          set({ ait, site });
          get().toast(fire
            ? 'Fire investigation complete: propellant offloaded, damaged panels replaced, servicing starts over (30 days).'
            : `All clear: ventilation and a vapor survey (${ALL_CLEAR_H} h). Fix the leaking joint before you transfer again.`);
        },
        startLvJob: (manual) => {
          const s = get();
          if (s.site.lvJob) return;
          sfx('horn');
          set({ site: { ...s.site, lvJob: { t0: Date.now(), manual } }, ait: { ...s.ait, activeWo: 'site.mate' } });
        },
        finishLvJob: () => {
          const s = get();
          if (!s.site.lvJob) return;
          const p = plan();
          const lv = `${s.campaign.stackAt}Lv` as StackLoc;
          live.siteLift = false;
          live.sm = null;
          sfx('seat');
          set({ site: { ...s.site, lvJob: null }, campaign: { ...s.campaign, stackAt: lv } });
          setAit({ ...completeStep(s.ait, p, 'site.mate'), at: lv }, 0);
          get().toast('Spacecraft seated on the payload adapter: guide pins engaged. Torque the adapter bolts.');
        },
        cancelLvJob: () => {
          const s = get();
          live.siteLift = false;
          live.sm = null;
          set({ site: { ...s.site, lvJob: null } });
        },
        setReady: () => set((s) => ({ site: { ...s.site, ready: true } })),
        startLaunchDay: (c) => {
          const s = get();
          const p = SITE_SPAWN.lcc;
          Object.assign(player, { x: p.x, z: p.z, y: 0, yaw: p.yaw, bodyYaw: p.yaw, speed: 0 });
          set({ count: c, fdPlan: null, outfit: 'office', overlay: null, ait: { ...s.ait, clock: Math.max(s.ait.clock, clockAt(c.utc)) } });
          get().toast('Call to stations: the launch team is on console. Report to the Flight Dynamics desk.');
        },
        setCount: (c) => {
          const s = get();
          set({ count: c, ait: { ...s.ait, clock: Math.max(s.ait.clock, clockAt(c.utc)) } });
        },
        doGate: (g, mistakes = []) => {
          const c = get().count;
          if (!c) return;
          set({ count: completeGate(c, g, mistakes) });
        },
        signTrajectory: (plan, r) => {
          const c = get().count;
          if (!c) return;
          set({ count: signFd(c, r), fdPlan: plan });
        },
        recycleCount: () => {
          const s = get();
          if (!s.count) return;
          const p = SITE_SPAWN.crew;
          Object.assign(player, { x: p.x, z: p.z, y: 0, yaw: p.yaw, bodyYaw: p.yaw, speed: 0 });
          set({ count: recycle(s.count), fdPlan: null, outfit: 'office', overlay: null });
          get().toast('Scrubbed. The crew is back in quarters; the launch team recycles for the next attempt.');
        },
        rolledOut: (hours, incidents) => set((s) => ({
          site: { ...s.site, rolledOut: true, incidents: [...s.site.incidents, ...incidents.map((i) => `Rollout: ${i}`)] },
          ait: { ...s.ait, clock: s.ait.clock + hours },
        })),

        setField: (key, value) => {
          const g = groupOfField(key);
          const s = get();
          if (groupLocked(s, g)) return;
          set({ draft: { ...s.draft, [key]: value }, released: { ...s.released, [g]: false }, flags: { ...s.flags, reviewGo: false } });
          // parts not yet installed are cancelled until the group is released again
          set({ ait: syncAit(get().ait, plan(), get().released) });
        },

        release: (g) => {
          const s = get();
          if (!groupComplete(s.draft, g)) return;
          const released = { ...s.released, [g]: true };
          const before = Object.keys(s.ait.items).length;
          const ait = syncAit(s.ait, plan(), released);
          set({ released, ait, flags: { ...s.flags, reviewGo: false } });
          const made = Object.keys(ait.items).length - before;
          if (made > 0) get().toast(`Released to fabrication: ${made} flight item${made > 1 ? 's' : ''}. Deliveries to the high bay start in ${Math.min(...plan().items.filter((d) => d.group === g && d.carry !== 'none').map((d) => d.leadDays))} days.`);
        },

        engineeringChange: (g) => {
          const s = get();
          const p = plan();
          // remove this group's installed hardware and everything that depends on it
          const own = new Set(p.items.filter((d) => d.group === g && d.carry !== 'none').map((d) => d.id));
          let grew = true;
          while (grew) {
            grew = false;
            for (const d of p.items) if (!own.has(d.id) && d.requires.some((r) => own.has(r)) && s.ait.items[d.id]?.step) { own.add(d.id); grew = true; }
          }
          const items = { ...s.ait.items };
          let removed = 0;
          for (const id of own) {
            const st = items[id];
            if (!st) continue;
            if (st.status === 'installed' || st.step > 0) {
              items[id] = { ...st, status: p.byId[id].carry === 'none' ? 'installed' : 'stores', step: 0, vals: {}, rework: [], mount: p.byId[id].mounts.length === 1 ? p.byId[id].mounts[0].id : null };
              removed++;
            }
          }
          const hours = removed * 1.5;
          set({ ait: { ...s.ait, items, clock: s.ait.clock + hours }, released: { ...s.released, [g]: false }, flags: { ...s.flags, reviewGo: false } });
          get().toast(`Engineering change order: ${removed} work order${removed === 1 ? '' : 's'} de-integrated (${hours.toFixed(0)} h). Re-release the design to re-fabricate changed parts.`);
        },

        tick: (now) => {
          const s = get();
          let ait = s.ait;
          // the program clock runs at one working minute per real second while you play
          const dt = s.lastTick ? Math.min(2, (now - s.lastTick) / 1000) : 0;
          if (s.started && dt > 0) ait = { ...ait, clock: ait.clock + dt / 60 };
          const d = deliver(ait);
          ait = d.ait;
          for (const id of d.arrived.slice(0, 3)) get().toast(`Delivered: ${plan().byId[id]?.name ?? id}${plan().byId[id]?.carry === 'crane' ? ' (Receiving)' : ' (bonded stores)'}`);
          if (d.arrived.length > 3) get().toast(`…and ${d.arrived.length - 3} more parts delivered.`);
          // crane parts take a pallet in Receiving; when none is free they wait outside the roll-up door
          let pallets = ait.pallets;
          for (const def of plan().items) {
            if (def.carry !== 'crane') continue;
            const st = ait.items[def.id];
            if (st?.status === 'stores' && !pallets[def.id]) {
              const pal = freePallet(def, pallets);
              if (pal) pallets = { ...pallets, [def.id]: pal.id };
            } else if (pallets[def.id] && st?.status !== 'stores') {
              pallets = { ...pallets };
              delete pallets[def.id];
            }
          }
          if (pallets !== ait.pallets) ait = { ...ait, pallets };
          // technicians finish their orders
          let techs = s.techs;
          for (const t of techs) {
            if (!t.wo || ait.clock < t.doneAt) continue;
            const id = t.wo;
            const st = ait.items[id];
            if (st && (st.status === 'stores' || st.status === 'installed')) {
              ait = autoBuild({ ...ait, items: { ...ait.items, [id]: { ...st, tech: null } } }, plan(), id);
              get().toast(`${t.name}: ${plan().byId[id].name} ${isComplete(plan().byId[id], ait.items[id]) ? 'done and bought off' : 'needs your help'}.`);
            }
            techs = techs.map((x) => (x.id === t.id ? { ...x, wo: null } : x));
          }
          // the inspector arrives
          let qaCall = s.qaCall;
          if (qaCall && now >= qaCall.at) {
            const id = qaCall.item;
            qaCall = null;
            const r = qaBuyOff(ait, plan(), id, s.ait.belt);
            ait = { ...r.ait, clock: r.ait.clock + 0.5 };
            if (r.accepted) {
              sfx('stamp');
              get().toast(`${QA_NAME} (QA): ${plan().byId[id].name} — bought off. Stamp.`);
            } else {
              sfx('fail');
              get().toast(`${QA_NAME} (QA): rejected. ${r.findings.join(' · ')}`);
            }
          }
          // tests finish on the program clock; the stack arrives at its destination in real time
          let campaign = s.campaign;
          let stackMove = s.stackMove;
          for (const t of TESTS) {
            const run = campaign.tests[t.id];
            if (run.status === 'running' && ait.clock >= run.endsAt) {
              const r = finishTest(ait, campaign, plan(), fillDraft(s.draft), t.id);
              ait = r.ait;
              campaign = r.c;
              if (r.found.length) {
                sfx('fail');
                get().toast(`${t.name}: ${r.found.length} discrepanc${r.found.length > 1 ? 'ies' : 'y'} — ${r.found.map((x) => x.id).join(', ')}. Rework, then run it again.`);
              } else {
                sfx('ok');
                get().toast(`${t.name}: passed. ${r.c.tests[t.id].result}`);
              }
            }
          }
          {
            const tested = TESTS.every((t) => campaign.tests[t.id].status === 'passed');
            const stackHome = campaign.stackAt === 'stand' && !stackMove;
            if (ait.tested !== tested || ait.stackHome !== stackHome || ait.at !== campaign.stackAt) ait = { ...ait, tested, stackHome, at: campaign.stackAt };
          }
          // the launch site: SCAPE air runs down in the bay; an alarm must be answered by leaving it
          let site = s.site;
          const inBay = s.zone === 'mppfBay';
          if (s.outfit === 'scape' && inBay && dt > 0) {
            const air = Math.max(0, site.scapeAir - dt / 60);
            if (site.scapeAir > 0.25 && air <= 0.25) get().toast('SCAPE: 15 minutes of air left. Head back to the dress-out room.');
            if (air <= 0 && site.scapeAir > 0) {
              sfx('fail');
              get().toast('SCAPE air exhausted: you were pulled out by the rescue team. Medical check and an incident review (1 day).');
              Object.assign(player, { x: 206, z: -18, y: 0 });
              ait = { ...ait, clock: ait.clock + HOURS_PER_DAY };
              site = { ...site, incidents: [...site.incidents, 'SCAPE air exhausted in the bay'] };
            }
            site = { ...site, scapeAir: air };
          }
          if (site.hazard && !site.hazard.evacuated) {
            if (!inBay) {
              site = { ...site, hazard: { ...site.hazard, evacuated: true } };
              get().toast('Out of the bay. Ventilation running. When the area is safe, call the all-clear at the bay configuration console.');
            } else if (now > site.hazard.evacuateBy) {
              sfx('fail');
              Object.assign(player, { x: 206, z: -18, y: 0 });
              ait = { ...ait, clock: ait.clock + HOURS_PER_DAY * 2 };
              site = { ...site, hazard: { ...site.hazard, evacuated: true }, incidents: [...site.incidents, 'Exposure: did not evacuate in time'] };
              get().toast('You stayed in the alarm too long: exposure, decontamination and medical observation (2 days).');
            }
          }
          if (stackMove && now >= stackMove.t1) {
            campaign = { ...campaign, stackAt: stackMove.to };
            get().toast(`The stack is in the ${siteName(stackMove.to)}.`);
            stackMove = null;
          }
          // guided players are handed the next order in build sequence
          if (s.mode === 'guided' && !s.carried && !s.craneJob && !qaCall) {
            const cur = ait.activeWo;
            const st = cur ? woState(plan(), ait, cur) : 'none';
            if (!cur || st === 'done' || st === 'blocked' || st === 'none' || st === 'fab') {
              const next = nextOrder(plan(), ait, new Set(techs.map((t) => t.wo).filter(Boolean) as string[]));
              if (next !== cur && (next || st === 'done')) ait = { ...ait, activeWo: next };
            }
          }
          const fresh = s.toasts.filter((t) => now - t.at < 8000);
          set({ ait, techs, qaCall, campaign, stackMove, site, lastTick: now, ...(fresh.length !== s.toasts.length ? { toasts: fresh } : {}) });
        },

        toast: (text) => set((s) => ({ toasts: [...s.toasts.slice(-3), { id: toastId++, text, at: Date.now() }] })),

        // ---------------------------------------------------------------- build floor
        activate: (id) => {
          const s = get();
          set({ ait: { ...s.ait, activeWo: id } });
        },
        takeTool: (t) => {
          const s = get();
          if (s.ait.tools[t] === 'belt') return;
          if (s.ait.belt.length >= BELT_SIZE) {
            get().toast(`Tool bag full (${BELT_SIZE}). Return a tool to its outline first.`);
            return;
          }
          sfx('pick');
          const belt = [...s.ait.belt, t];
          set({ ait: { ...s.ait, tools: { ...s.ait.tools, [t]: 'belt' }, belt, active: belt.length - 1 } });
          const def = TOOL_BY_ID[t];
          get().toast(`Checked out ${def.name} · S/N ${def.sn} · cal due ${def.calDue}`);
        },
        returnTool: (t) => {
          const s = get();
          if (s.ait.tools[t] !== 'belt') return;
          sfx('pick');
          const belt = s.ait.belt.filter((x) => x !== t);
          const tools = { ...s.ait.tools };
          delete tools[t];
          set({ ait: { ...s.ait, tools, belt, active: Math.min(s.ait.active, Math.max(0, belt.length - 1)) } });
        },
        selectTool: (i) => {
          const s = get();
          if (i >= 0 && i < s.ait.belt.length) set({ ait: { ...s.ait, active: i } });
        },
        setWrench: (t, nm) => {
          const s = get();
          const def = TOOL_BY_ID[t];
          if (!def.range) return;
          const v = Math.min(def.range[1], Math.max(def.range[0], Math.round(nm * 10) / 10));
          set({ ait: { ...s.ait, wrench: { ...s.ait.wrench, [t]: v } } });
        },
        plugEsd: (m) => {
          const s = get();
          if (s.ait.esd === m) return;
          set({ ait: { ...s.ait, esd: m } });
          if (m) {
            sfx('pick');
            get().toast(`Wrist strap plugged into the ${m === 'sm' ? 'service module' : 'crew module'} stand ground (1 MΩ).`);
          }
        },
        kit: (id) => {
          const s = get();
          const st = s.ait.items[id];
          if (s.carried || !st || st.status !== 'stores' || plan().byId[id].carry !== 'hand') return;
          sfx('pick');
          set({ carried: id, ait: { ...s.ait, activeWo: id, clock: s.ait.clock + 0.25, items: { ...s.ait.items, [id]: { ...st, status: 'carried' } } } });
          get().toast(`Issued against WO ${plan().byId[id].pn}: ${plan().byId[id].name}`);
        },
        returnPart: () => {
          const s = get();
          if (!s.carried) return;
          const st = s.ait.items[s.carried];
          set({ carried: null, ait: { ...s.ait, items: { ...s.ait.items, [s.carried]: { ...st, status: 'stores' } } } });
        },
        pickMount: (id, mount) => set({ ait: chooseMount(get().ait, plan(), id, mount) }),
        seat: (id, mount) => {
          const s = get();
          const p = plan();
          const d = p.byId[id];
          let ait = chooseMount(s.ait, p, id, mount);
          const st = ait.items[id];
          if (st.mount !== mount && d.mounts.length > 1) return;
          ait = { ...ait, items: { ...ait.items, [id]: { ...st, mount, status: 'installed' } } };
          const e = esdExposure(ait, d, ait.items[id], by());
          ait = completeStep(e.ait, p, id);
          sfx('seat');
          setAit(ait, d.steps.find((x) => x.kind === 'place')?.hours ?? 0.5);
          set({ carried: s.carried === id ? null : s.carried });
          if (d.esd && s.ait.esd !== d.module && s.mode === 'guided') get().toast('You handled an ESD-sensitive unit without your wrist strap plugged in. Damage may not show until test.');
        },
        work: (id, point, v) => {
          const s = get();
          const p = plan();
          const d = p.byId[id];
          const st = s.ait.items[id];
          const task = st && currentTask(d, st);
          if (!task) return;
          let ait = s.ait;
          // first mount-specific action on a multi-mount item picks the mount
          const tool = s.ait.belt[s.ait.active];
          if (task.step.kind === 'mate' || task.step.kind === 'rf') ait = esdExposure(ait, d, st, by()).ait;
          const r = recordPoint(ait, p, id, point, v, { mode: s.mode, tool, by: by() });
          fxPlay(r.fx, get().toast);
          const n = Math.max(1, task.points.length);
          setAit(r.ait, task.step.hours / n);
          if (task.step.kind === 'disconnect' && (id === 'site.fuel' || id === 'site.ox')) {
            const prop: Propellant = id === 'site.fuel' ? 'fuel' : 'ox';
            if (disconnectSpills(s.ait.seed + s.ait.seq, s.site.purge[prop], prop)) {
              const fire = leakIsFire(get().site, prop);
              get().raiseHazard(makeHazard(fire ? 'fire' : 'vapor', prop, `residual ${prop === 'fuel' ? 'fuel' : 'oxidizer'} spilled from the quick-disconnect (line not purged long enough)`, Date.now()));
            }
          }
        },
        finishAlign: (id, err) => {
          const s = get();
          const st = s.ait.items[id];
          const d = plan().byId[id];
          if (!st || currentTask(d, st)?.step.kind !== 'align') return;
          sfx('ok');
          setAit(completeStep(s.ait, plan(), id, { alignErr: err }), 1.5);
          get().toast(`Laser tracker report filed: ${err.toFixed(3)}°${err > 0.05 ? ' (out of tolerance)' : ''}`);
        },
        simpleStep: (id) => {
          const s = get();
          const d = plan().byId[id];
          const st = s.ait.items[id];
          const t = st && currentTask(d, st);
          if (!t || t.points.length > 0) return;
          sfx(t.step.kind === 'hatch' ? 'seat' : 'ok');
          setAit(completeStep(s.ait, plan(), id), t.step.hours);
        },
        startCrane: (job) => {
          const s = get();
          if (s.craneJob) return;
          const st = s.ait.items[job.item];
          if (job.kind === 'place') {
            if (!st || st.status !== 'stores') return;
            set({ craneJob: job, ait: { ...s.ait, activeWo: job.item, items: { ...s.ait.items, [job.item]: { ...st, status: 'crane', mount: job.mount } } } });
          } else set({ craneJob: job, ait: { ...s.ait, activeWo: job.item } });
          sfx('horn');
        },
        finishCrane: () => {
          const s = get();
          const job = s.craneJob;
          if (!job) return;
          const p = plan();
          let ait = s.ait;
          if (job.kind === 'place') {
            const st = ait.items[job.item];
            ait = completeStep({ ...ait, items: { ...ait.items, [job.item]: { ...st, status: 'installed', mount: job.mount } } }, p, job.item);
            get().toast(`${p.byId[job.item].name} set down on its guide pins.`);
          } else {
            const loc: CmLocation = job.op === 'raiseCm' ? 'raised' : job.op === 'lowerCm' ? 'stand' : 'stack';
            ait = completeStep({ ...ait, cm: loc }, p, job.item);
            get().toast(job.op === 'cmToStack' ? 'Crew module lowered onto the adapter. Install the tension ties.' : job.op === 'raiseCm' ? 'Crew module hanging 3 m above its stand.' : 'Crew module seated on the heat shield.');
          }
          sfx('seat');
          set({ craneJob: null });
          setAit(ait, 2);
        },
        cancelCrane: () => {
          const s = get();
          const job = s.craneJob;
          if (!job) return;
          const items = { ...s.ait.items };
          if (job.kind === 'place' && items[job.item]?.status === 'crane') items[job.item] = { ...items[job.item], status: 'stores' };
          set({ craneJob: null, ait: { ...s.ait, items } });
          get().toast('Pendant back on its hook. No lift.');
        },
        callQa: (id) => {
          const s = get();
          if (s.qaCall) return;
          if (woState(plan(), s.ait, id) !== 'qa') return;
          sfx('radio');
          // she walks over from the QA desk (about 1.35 m/s; at the launch site from the building's
          // ground-operations desk, and up the elevator to a platform), then looks the job over
          const b = buildingAt(player.x);
          const desk = b ? SITE_SPAWN[b] : { x: 13.8, z: 10 };
          const walk = Math.hypot(player.x - desk.x, player.z - desk.z) + Math.abs(player.y) * (b ? 0.6 : 3);
          set({ qaCall: { item: id, at: Date.now() + Math.min(30_000, 3000 + (walk / 1.35) * 1000) } });
          get().toast(`${QA_NAME} (QA) is on the way to buy off ${plan().byId[id].pn}.`);
        },
        pickFod: (fodId) => {
          const s = get();
          let ait = removeFod(s.ait, fodId);
          sfx('pick');
          get().toast('FOD removed and bagged.');
          if (s.ait.activeWo) ait = settle(ait, plan(), s.ait.activeWo, s.mode);
          setAit(ait, 0.1);
        },
        removeRbf: (tag, total) => {
          const s = get();
          const id = 'final.co';
          const st = s.ait.items[id];
          if (!st) return;
          sfx('pick');
          const vals = { ...st.vals, [`rbf:${tag}`]: { v: 1, seq: s.ait.seq } };
          let ait: Ait = { ...s.ait, seq: s.ait.seq + 1, items: { ...s.ait.items, [id]: { ...st, vals } } };
          const removed = Object.keys(vals).filter((k) => k.startsWith('rbf:')).length;
          if (removed >= total) ait = completeStep(ait, plan(), id);
          setAit(ait, 0.05);
          get().toast(`Remove-before-flight item ${removed}/${total} pulled and logged.`);
        },
        remate: (id, step, point, v) => {
          setAit(remateFn(get().ait, id, step, point, v), 0.05);
          if (v >= 0.999) sfx('click');
        },
        assignTech: (techId, wo) => {
          const s = get();
          const p = plan();
          if (wo && (!['ready', 'inwork'].includes(woState(p, s.ait, wo)) || p.byId[wo].carry === 'crane')) return;
          const techs = s.techs.map((t) => (t.id === techId ? { ...t, wo, doneAt: wo ? s.ait.clock + woHours(p.byId[wo]) * 1.25 + 1 : 0 } : t.wo === wo ? { ...t, wo: null } : t));
          const items = { ...s.ait.items };
          for (const [id, st] of Object.entries(items)) if (st.tech === techId) items[id] = { ...st, tech: null };
          if (wo) items[wo] = { ...items[wo], tech: techId };
          set({ techs, ait: { ...s.ait, items } });
          if (wo) get().toast(`${s.techs.find((t) => t.id === techId)!.name} took ${p.byId[wo].pn}: ${p.byId[wo].name} (~${(woHours(p.byId[wo]) * 1.25).toFixed(1)} h).`);
        },
        moveStack: (to) => {
          const s = get();
          const why = moveBlock(plan(), s.ait, s.campaign, to);
          if (why || s.stackMove) {
            if (why) get().toast(why);
            return;
          }
          sfx('horn');
          set({ stackMove: { to, from: s.campaign.stackAt, t0: Date.now(), t1: Date.now() + 9000 }, campaign: { ...s.campaign, stackAt: to }, ait: { ...s.ait, clock: s.ait.clock + MOVE_HOURS } });
          get().toast(`Moving the integrated stack to the ${siteName(to)}: lift fixture, transporter, set-down (≈ ${MOVE_HOURS} working hours).`);
        },
        runTest: (id) => {
          const s = get();
          const why = testBlock(plan(), s.ait, s.campaign, id);
          if (why || s.stackMove) {
            get().toast(why ?? 'The stack is still moving');
            return;
          }
          sfx('radio');
          set({ campaign: startTest(s.ait, s.campaign, id, fillDraft(s.draft)) });
          get().toast(`${TEST_BY_ID[id].name} started. It runs on the program clock (${TEST_BY_ID[id].days} days); you can keep working or skip ahead at the console.`);
        },
        skipToDelivery: () => {
          const s = get();
          const running = TESTS.map((t) => s.campaign.tests[t.id]).filter((r) => r.status === 'running').map((r) => r.endsAt);
          const next = [...Object.values(s.ait.items).filter((x) => x.status === 'fab').map((x) => x.readyAt), ...running].sort((a, b) => a - b)[0];
          if (next === undefined || next <= s.ait.clock) return;
          set({ ait: { ...s.ait, clock: next + 0.01 } });
          get().toast(`Worked other tasks until day ${Math.floor(next / HOURS_PER_DAY) + 1}.`);
        },
      };
    },
    {
      name: 'riwa-game-v2',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        started: s.started, mode: s.mode, outfit: s.outfit, camera: s.camera, flags: s.flags, draft: s.draft, released: s.released,
        ait: s.ait, campaign: s.campaign, carried: s.carried, craneJob: s.craneJob, techs: s.techs, site: s.site, flight: s.flight,
        count: s.count, fdPlan: s.fdPlan,
      }),
      // a crane move interrupted by a reload completes; the inspector call is dropped
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<GameState>;
        const merged = {
          ...current, ...p, draft: { ...emptyDraft(), ...(p.draft ?? {}) }, flags: { ...current.flags, ...(p.flags ?? {}) }, qaCall: null, lastTick: 0, stackMove: null,
          campaign: { ...newCampaign(), ...(p.campaign ?? {}) }, site: { ...newSite(), ...(p.site ?? {}), lvJob: null },
        } as GameState;
        if (p.craneJob && p.ait) {
          const job = p.craneJob;
          const plan = planOf(merged.draft);
          let ait = p.ait;
          if (job.kind === 'place') ait = completeStep({ ...ait, items: { ...ait.items, [job.item]: { ...ait.items[job.item], status: 'installed', mount: job.mount } } }, plan, job.item);
          else ait = completeStep({ ...ait, cm: job.op === 'raiseCm' ? 'raised' : job.op === 'lowerCm' ? 'stand' : 'stack' }, plan, job.item);
          merged.ait = ait;
          merged.craneJob = null;
        }
        return merged;
      },
    },
  ),
);

/** A subsystem is locked against edits while any of its hardware is on the spacecraft. */
export function groupLocked(s: Pick<GameState, 'ait' | 'draft'>, g: GroupKey): boolean {
  const p = planOf(s.draft);
  return p.items.some((d) => d.group === g && d.carry !== 'none' && isPlaced(d, s.ait.items[d.id]));
}

/** Hours of program time as "Day N, hh:mm" and the date. */
export function clockLabel(clock: number): string {
  const day = Math.floor(clock / HOURS_PER_DAY) + 1;
  const date = clockDate(clock).toISOString().slice(0, 10);
  return `Day ${day} · ${date}`;
}
