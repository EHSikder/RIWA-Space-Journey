import type { GroupKey } from '../game/draft';
import { CM_STAND, SM_STAND } from './build/stands';
import { SITE_COLLIDERS, SITE_DOORS, SITE_NODES, SITE_ROOMS, SITE_STATIONS, SITE_WALLS } from './siteLayout';

export { CM_STAND, SM_STAND };

/**
 * Floor plan of the RIWA Mission Integration Center (metres; x east, z south, y up).
 *
 *   Engineering office (x −30…−2)  │ Gowning (−2…8) │ Air shower │ High bay / clean room (x 11…55)
 *
 * Modelled on how Orion is really built: engineers design at workstations, put on clean-room garments,
 * pass an air shower, and build the spacecraft by hand on two work stands under an overhead crane:
 * the service module stack and the crew module, mated at the end.
 */

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export type ZoneId = 'office' | 'review' | 'gowning' | 'airshower' | 'highbay' | 'testwing'
  | 'mppfLobby' | 'mppfSuit' | 'mppfControl' | 'mppfBay' | 'vabAisle' | 'vabHb3' | 'hif' | 'vif'
  | 'crewQuarters' | 'crewBrief' | 'suitRoom' | 'crewHall' | 'firingRoom';

export interface Room extends Rect {
  id: ZoneId;
  name: string;
  height: number;
  floor: 'carpet' | 'rubber' | 'concrete';
}

/** Rooms of the integration center (the launch-site buildings are in siteLayout.ts). */
export const BASE_ROOMS: Room[] = [
  { id: 'office', name: 'Engineering office', x0: -30, z0: -14, x1: -2, z1: 14, height: 3.6, floor: 'carpet' },
  { id: 'review', name: 'Review Board room', x0: -12, z0: 6, x1: -2, z1: 14, height: 3.6, floor: 'carpet' },
  { id: 'gowning', name: 'Gowning room', x0: -2, z0: -14, x1: 8, z1: -4, height: 3.0, floor: 'rubber' },
  { id: 'airshower', name: 'Air shower', x0: 8, z0: -10.2, x1: 11, z1: -7.8, height: 2.6, floor: 'rubber' },
  { id: 'highbay', name: 'High bay (clean room)', x0: 11, z0: -22, x1: 55, z1: 22, height: 24, floor: 'concrete' },
  { id: 'testwing', name: 'Environmental test wing', x0: 55, z0: -22, x1: 95, z1: 22, height: 18, floor: 'concrete' },
];
export const ROOMS: Room[] = [...BASE_ROOMS, ...SITE_ROOMS];

/** Most specific room containing a point (the review room sits inside the office footprint). */
export function zoneAt(x: number, z: number): ZoneId | null {
  const inside = ROOMS.filter((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  if (inside.length === 0) return null;
  return inside.sort((a, b) => (a.x1 - a.x0) * (a.z1 - a.z0) - (b.x1 - b.x0) * (b.z1 - b.z0))[0].id;
}

// ------------------------------------------------------------------ walls
export interface Wall {
  /** Axis-aligned segment from (x0,z0) to (x1,z1); gaps are door openings along it. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  height: number;
  kind: 'drywall' | 'glass' | 'metal' | 'window' | 'fence';
  gaps?: [number, number][];
  /** Door id for each gap (doors with leaves that open/close). */
  doors?: (string | null)[];
}

const BASE_WALLS: Wall[] = [
  // office exterior
  { x0: -30, z0: -14, x1: -30, z1: 14, height: 3.6, kind: 'drywall', gaps: [[8, 10.6]], doors: ['entrance'] },
  { x0: -30, z0: -14, x1: -2, z1: -14, height: 3.6, kind: 'window' },
  { x0: -30, z0: 14, x1: -12, z1: 14, height: 3.6, kind: 'window' },
  { x0: -2, z0: -4, x1: -2, z1: 6, height: 3.6, kind: 'drywall' },
  { x0: -2, z0: -14, x1: -2, z1: -4, height: 3.6, kind: 'drywall', gaps: [[-10, -8]], doors: ['office-gown'] },
  // review board room (glass)
  { x0: -12, z0: 6, x1: -2, z1: 6, height: 3.6, kind: 'glass', gaps: [[-9.2, -7.6]], doors: ['review'] },
  { x0: -12, z0: 6, x1: -12, z1: 14, height: 3.6, kind: 'glass' },
  { x0: -12, z0: 14, x1: -2, z1: 14, height: 3.6, kind: 'window' },
  { x0: -2, z0: 6, x1: -2, z1: 14, height: 3.6, kind: 'drywall' },
  // gowning room
  { x0: -2, z0: -14, x1: 8, z1: -14, height: 3.0, kind: 'drywall' },
  { x0: -2, z0: -4, x1: 8, z1: -4, height: 3.0, kind: 'drywall' },
  { x0: 8, z0: -14, x1: 8, z1: -4, height: 3.0, kind: 'drywall', gaps: [[-9.6, -8.4]], doors: ['shower-in'] },
  // air shower booth
  { x0: 8, z0: -10.2, x1: 11, z1: -10.2, height: 2.6, kind: 'metal' },
  { x0: 8, z0: -7.8, x1: 11, z1: -7.8, height: 2.6, kind: 'metal' },
  // high bay
  { x0: 11, z0: -22, x1: 11, z1: 22, height: 24, kind: 'metal', gaps: [[-9.6, -8.4]], doors: ['shower-out'] },
  { x0: 11, z0: -22, x1: 55, z1: -22, height: 24, kind: 'metal' },
  // east wall: a 10 m passage into the environmental test wing
  { x0: 55, z0: -22, x1: 55, z1: 22, height: 24, kind: 'metal', gaps: [[-5, 5]] },
  { x0: 11, z0: 22, x1: 55, z1: 22, height: 24, kind: 'metal' },
  // environmental test wing
  { x0: 55, z0: -22, x1: 95, z1: -22, height: 18, kind: 'metal' },
  { x0: 95, z0: -22, x1: 95, z1: 22, height: 18, kind: 'metal' },
  { x0: 55, z0: 22, x1: 95, z1: 22, height: 18, kind: 'metal' },
  // reverberant acoustic chamber (door on the south side)
  { x0: 57, z0: -7, x1: 70, z1: -7, height: 14, kind: 'drywall', gaps: [[61.5, 65.5]] },
  { x0: 57, z0: -21.5, x1: 57, z1: -7, height: 14, kind: 'drywall' },
  { x0: 70, z0: -21.5, x1: 70, z1: -7, height: 14, kind: 'drywall' },
  // anechoic EMC chamber (door on the north side)
  { x0: 76, z0: 6, x1: 93, z1: 6, height: 14, kind: 'metal', gaps: [[82.5, 86.5]] },
  { x0: 76, z0: 6, x1: 76, z1: 21.5, height: 14, kind: 'metal' },
  { x0: 93, z0: 6, x1: 93, z1: 21.5, height: 14, kind: 'metal' },
  // bonded stores cage (issued over the counter in its south fence)
  { x0: 31, z0: -14, x1: 39, z1: -14, height: 2.7, kind: 'fence' },
  { x0: 31, z0: -14, x1: 31, z1: -4, height: 2.7, kind: 'fence' },
  { x0: 39, z0: -14, x1: 39, z1: -4, height: 2.7, kind: 'fence' },
  { x0: 31, z0: -4, x1: 39, z1: -4, height: 2.7, kind: 'fence' },
];
export const WALLS: Wall[] = [...BASE_WALLS, ...SITE_WALLS];

export const WALL_THICKNESS = 0.2;

/** Doors with sliding leaves. `requires` names a condition checked by the game. */
export const DOORS: Record<string, { label: string; requires?: 'cleanroom' | 'scape' }> = {
  entrance: { label: 'Main entrance' },
  'office-gown': { label: 'To gowning room' },
  review: { label: 'Review Board room' },
  'shower-in': { label: 'Air shower', requires: 'cleanroom' },
  'shower-out': { label: 'High bay', requires: 'cleanroom' },
  ...SITE_DOORS,
};
/** The entrance stays shut: the mission is inside. */
export const LOCKED_DOORS = new Set(['entrance']);

// ------------------------------------------------------------------ stations and points of interest
export interface Station {
  id: string;
  label: string;
  /** Where the player stands to use it. */
  x: number;
  z: number;
  radius: number;
  group?: GroupKey;
  description: string;
  /** Level the station is used from (default: the floor). */
  y?: number;
}

const WS_COLS = [-24.5, -19.5, -14.5, -9.5];
const WS_ROWS = [-9.5, -4, 1.5];
const WS_LAYOUT: [GroupKey, number, number][] = [
  ['A', 0, 0], ['B', 1, 0], ['C', 2, 0], ['D', 3, 0],
  ['E', 0, 1], ['F', 1, 1], ['G', 2, 1], ['H', 3, 1],
  ['I', 1, 2], ['J', 2, 2],
];

/** Workstation desk centres (monitors face south, toward the user). */
export const WORKSTATIONS = WS_LAYOUT.map(([g, c, r]) => ({ group: g, x: WS_COLS[c], z: WS_ROWS[r] }));

export const MY_DESK = { x: -25.5, z: 6.5 };
export const BRIEF_SCREEN = { x: -17, z: -13.85, w: 4.2, h: 2.36 };
export const SYSTEMS_SCREEN = { x: -2.12, z: -1, w: 5.2, h: 2.9 };
export const SYSTEMS_CONSOLE = { x: -4.6, z: -1 };
export const REVIEW_TABLE = { x: -6.5, z: 10.2, w: 4.6, d: 1.5 };
export const SUIT_RACK = { x: 3, z: -4.6 };
export const CRANE_CONSOLE = { x: 35, z: 7.4 };
export const ROLLUP_DOOR = { x0: 27, x1: 39, z: 22 };
/** Work-order board: wall screen on the high bay's west wall, terminal desk in front of it. */
export const WO_BOARD = { x: 11.12, z: 3, w: 5.2, h: 2.9 };
export const WO_DESK = { x: 12.9, z: 3 };
export const QA_DESK = { x: 12.9, z: 9.6 };
/** Shadow board with every tool's outline, on the north wall by the entrance. */
export const TOOL_BOARD = { x0: 13.2, x1: 19.2, z: -21.85, y0: 0.7, y1: 2.45 };
export const TOOL_BENCH = { x: 16.2, z: -21.1, w: 6, d: 0.8 };
export const STORES = { x0: 31, x1: 39, z0: -14, z1: -4, counter: { x: 35, z: -4 } };
export const TRACKERS = { sm: { x: 31.4, z: 8.4 }, cm: { x: 49.8, z: 8.6 } };
export const ESD_JACKS = { sm: { x: 22.4, z: -0.9 }, cm: { x: 40.4, z: -0.9 } };

export interface Pallet {
  id: string;
  x: number;
  z: number;
  size: number;
}
/** Receiving: a row of small pallets and a row of large ones along the south wall. */
export const PALLETS: Pallet[] = [
  ...Array.from({ length: 9 }, (_, i) => ({ id: `ps${i + 1}`, x: 15.5 + i * 4.5, z: 12.6, size: 3.2 })),
  ...Array.from({ length: 5 }, (_, i) => ({ id: `pl${i + 1}`, x: 17 + i * 8.5, z: 18.3, size: 5 })),
];

/** Test conductor's console: commands the floor tests and the moves into the test wing. */
export const TEST_CONSOLE = { x: 52.2, z: -7.6 };
/** Where the integrated stack stands (service-module origin) at each test site. */
export const TEST_SITES = {
  acoustic: { x: 63.5, z: -14, label: 'Reverberant acoustic chamber' },
  vibe: { x: 82, z: -13, label: 'Vibration lab' },
  tvac: { x: 64, z: 12.5, label: 'Thermal-vacuum chamber' },
  emc: { x: 84.5, z: 13.5, label: 'Anechoic EMC chamber' },
};
export const TVAC = { x: 64, z: 12.5, r: 6.5, height: 15, door: [-Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45] as [number, number] };

export const SPAWN = { x: -27.6, z: 9.3, yaw: -Math.PI / 2 };

export const STATIONS: Station[] = [
  { id: 'manual', label: 'Mission Manual', x: MY_DESK.x, z: MY_DESK.z + 0.9, radius: 1.6,
    description: 'Your desk. The Mission Manual: procedures, systems primer and reference data.' },
  { id: 'brief', label: 'Mission brief display', x: BRIEF_SCREEN.x, z: BRIEF_SCREEN.z + 2.3, radius: 2.4,
    description: 'Mission objectives and requirements R1–R6.' },
  ...WORKSTATIONS.map((w) => ({
    id: `ws-${w.group}`,
    label: `Workstation ${w.group}`,
    x: w.x,
    z: w.z + 1.25,
    radius: 1.3,
    group: w.group,
    description: '',
  })),
  { id: 'systems', label: 'Systems Engineering console', x: SYSTEMS_CONSOLE.x - 0.9, z: SYSTEMS_CONSOLE.z, radius: 1.6,
    description: 'All mission budgets and the live design review.' },
  { id: 'review', label: 'Flight Readiness Review', x: REVIEW_TABLE.x - REVIEW_TABLE.w / 2 - 0.9, z: REVIEW_TABLE.z, radius: 1.8,
    description: 'Present the integrated spacecraft to the Review Board for a GO / NO-GO.' },
  { id: 'suit', label: 'Clean-room garments', x: SUIT_RACK.x, z: SUIT_RACK.z - 1.1, radius: 1.6,
    description: 'Coverall, hood, mask, gloves and boots. Required in the high bay.' },
  { id: 'crane', label: 'Crane control console', x: CRANE_CONSOLE.x, z: CRANE_CONSOLE.z - 0.9, radius: 1.6,
    description: '20-tonne bridge crane: lifts heavy parts from Receiving onto the stands.' },
  { id: 'woboard', label: 'Work-order board', x: WO_DESK.x + 0.9, z: WO_DESK.z, radius: 1.7,
    description: 'Every work order, its parts and status; assign technicians; check the schedule.' },
  { id: 'qa', label: 'Quality assurance desk', x: QA_DESK.x + 0.9, z: QA_DESK.z, radius: 1.6,
    description: 'The QA inspector who buys off every work order.' },
  { id: 'stores', label: 'Bonded stores counter', x: STORES.counter.x, z: STORES.counter.z + 0.9, radius: 1.7,
    description: 'Flight parts are issued here against a work order, and returned here.' },
  { id: 'crib', label: 'Tool crib (shadow board)', x: (TOOL_BOARD.x0 + TOOL_BOARD.x1) / 2, z: TOOL_BOARD.z + 1.9, radius: 3.2,
    description: 'Calibrated tools. Check one out by taking it off the board; return it to its outline.' },
  { id: 'tracker-sm', label: 'Laser tracker (SM stand)', x: TRACKERS.sm.x - 0.9, z: TRACKERS.sm.z, radius: 1.5,
    description: 'Measures alignment of the engine and sensors to the vehicle axes.' },
  { id: 'tracker-cm', label: 'Laser tracker (CM stand)', x: TRACKERS.cm.x - 0.9, z: TRACKERS.cm.z, radius: 1.5,
    description: 'Measures alignment of the crew module sensors.' },
  { id: 'esd-sm', label: 'ESD ground point (SM stand)', x: ESD_JACKS.sm.x + 0.7, z: ESD_JACKS.sm.z, radius: 1.3,
    description: 'Plug your wrist strap in before handling sensitive electronics.' },
  { id: 'esd-cm', label: 'ESD ground point (CM stand)', x: ESD_JACKS.cm.x + 0.7, z: ESD_JACKS.cm.z, radius: 1.3,
    description: 'Plug your wrist strap in before handling sensitive electronics.' },
  { id: 'testcon', label: 'Test conductor console', x: TEST_CONSOLE.x - 0.9, z: TEST_CONSOLE.z, radius: 1.6,
    description: 'Runs the floor tests and moves the integrated stack into the test wing.' },
  { id: 'acoustic', label: 'Reverberant acoustic chamber', x: 63.5, z: -5.5, radius: 3,
    description: 'Concrete room with horns: 141 dB of launch noise.' },
  { id: 'vibe', label: 'Vibration lab (shaker)', x: 82, z: -6, radius: 3,
    description: 'Electrodynamic shaker on a seismic block: sine and random vibration.' },
  { id: 'tvac', label: 'Thermal-vacuum chamber', x: 64, z: 4.6, radius: 3,
    description: 'Vacuum, liquid-nitrogen shrouds and heater lamps.' },
  { id: 'emc', label: 'Anechoic EMC chamber', x: 84.5, z: 4.6, radius: 3,
    description: 'Radiated emissions and susceptibility.' },
  { id: 'smstand', label: 'Service module stand', x: SM_STAND.x, z: SM_STAND.z, radius: SM_STAND.radius + 1,
    description: 'The service module, its adapter and RELAY-1 are built here. Stairs on the north side.' },
  { id: 'cmstand', label: 'Crew module stand', x: CM_STAND.x, z: CM_STAND.z, radius: CM_STAND.radius + 1,
    description: 'The crew module is outfitted here, then mated to the service module. Stairs on the north side.' },
  { id: 'groundops', label: 'Ground operations desk', x: 50.6, z: 19.6, radius: 1.6,
    description: 'Ships the finished spacecraft to the launch site and arranges your transport.' },
  ...SITE_STATIONS,
];

export const stationById = (id: string) => STATIONS.find((s) => s.id === id);

// ------------------------------------------------------------------ collision
export interface Collider extends Rect {
  /** Door id when this collider is a door leaf (ignored while the door is open). */
  door?: string;
  /** Vertical extent (default: floor to roof). */
  y0?: number;
  y1?: number;
}

function wallColliders(): Collider[] {
  const out: Collider[] = [];
  const t = WALL_THICKNESS / 2;
  for (const w of WALLS) {
    const horizontal = w.z0 === w.z1;
    const a0 = horizontal ? w.x0 : w.z0;
    const a1 = horizontal ? w.x1 : w.z1;
    const cuts = [...(w.gaps ?? [])].sort((p, q) => p[0] - q[0]);
    let start = a0;
    const pieces: [number, number, string | null][] = [];
    cuts.forEach(([g0, g1], i) => {
      pieces.push([start, g0, null]);
      pieces.push([g0, g1, w.doors?.[i] ?? null]);
      start = g1;
    });
    pieces.push([start, a1, null]);
    for (const [p0, p1, door] of pieces) {
      if (p1 - p0 < 1e-6) continue;
      const isGap = cuts.some(([g0, g1]) => g0 === p0 && g1 === p1);
      if (isGap && !door) continue;
      out.push(
        horizontal
          ? { x0: p0, x1: p1, z0: w.z0 - t, z1: w.z0 + t, door: isGap ? door! : undefined }
          : { x0: w.x0 - t, x1: w.x0 + t, z0: p0, z1: p1, door: isGap ? door! : undefined },
      );
    }
  }
  return out;
}

function furnitureColliders(): Collider[] {
  const out: Collider[] = [];
  for (const w of WORKSTATIONS) out.push({ x0: w.x - 0.85, x1: w.x + 0.85, z0: w.z - 0.45, z1: w.z + 0.42 });
  out.push({ x0: MY_DESK.x - 0.85, x1: MY_DESK.x + 0.85, z0: MY_DESK.z - 0.45, z1: MY_DESK.z + 0.42 });
  out.push({ x0: SYSTEMS_CONSOLE.x - 0.5, x1: SYSTEMS_CONSOLE.x + 0.5, z0: SYSTEMS_CONSOLE.z - 1.4, z1: SYSTEMS_CONSOLE.z + 1.4 });
  out.push({
    x0: REVIEW_TABLE.x - REVIEW_TABLE.w / 2, x1: REVIEW_TABLE.x + REVIEW_TABLE.w / 2,
    z0: REVIEW_TABLE.z - REVIEW_TABLE.d / 2, z1: REVIEW_TABLE.z + REVIEW_TABLE.d / 2,
  });
  // gowning room lockers (north wall) and bench
  out.push({ x0: -1.6, x1: 7.6, z0: -14, z1: -13.4 });
  out.push({ x0: 1, x1: 5, z0: -9.6, z1: -9.0 });
  out.push({ x0: SUIT_RACK.x - 1.6, x1: SUIT_RACK.x + 1.6, z0: SUIT_RACK.z - 0.35, z1: -4 });
  // high bay furniture (floor level only)
  const floor = (c: Collider): Collider => ({ ...c, y0: 0, y1: 2.6 });
  out.push(floor({ x0: CRANE_CONSOLE.x - 0.45, x1: CRANE_CONSOLE.x + 0.45, z0: CRANE_CONSOLE.z - 0.35, z1: CRANE_CONSOLE.z + 0.35 }));
  out.push(floor({ x0: WO_DESK.x - 0.5, x1: WO_DESK.x + 0.4, z0: WO_DESK.z - 1.2, z1: WO_DESK.z + 1.2 }));
  out.push(floor({ x0: QA_DESK.x - 0.5, x1: QA_DESK.x + 0.4, z0: QA_DESK.z - 0.9, z1: QA_DESK.z + 0.9 }));
  out.push(floor({ x0: TOOL_BENCH.x - TOOL_BENCH.w / 2, x1: TOOL_BENCH.x + TOOL_BENCH.w / 2, z0: TOOL_BENCH.z - TOOL_BENCH.d / 2, z1: TOOL_BENCH.z + TOOL_BENCH.d / 2 }));
  for (const p of PALLETS) out.push(floor({ x0: p.x - p.size / 2, x1: p.x + p.size / 2, z0: p.z - p.size / 2, z1: p.z + p.size / 2 }));
  out.push(floor({ x0: TEST_CONSOLE.x - 0.4, x1: TEST_CONSOLE.x + 0.4, z0: TEST_CONSOLE.z - 0.9, z1: TEST_CONSOLE.z + 0.9 }));
  // thermal-vacuum chamber wall (a ring of segments, open at the door)
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2 - Math.PI;
    if (a > TVAC.door[0] && a < TVAC.door[1]) continue;
    const x = TVAC.x + Math.cos(a) * TVAC.r, z = TVAC.z + Math.sin(a) * TVAC.r;
    out.push({ x0: x - 0.9, x1: x + 0.9, z0: z - 0.9, z1: z + 0.9, y0: 0, y1: TVAC.height });
  }
  // vibration lab: seismic block with the shaker
  out.push(floor({ x0: TEST_SITES.vibe.x - 3.4, x1: TEST_SITES.vibe.x + 3.4, z0: TEST_SITES.vibe.z - 3.4, z1: TEST_SITES.vibe.z + 3.4 }));
  // ground operations desk by the roll-up door
  out.push(floor({ x0: 51.2, x1: 52.4, z0: 18.6, z1: 20.6 }));
  out.push(...SITE_COLLIDERS);
  return out;
}

export const COLLIDERS: Collider[] = [...wallColliders(), ...furnitureColliders()];
export interface RoundCollider {
  x: number;
  z: number;
  r: number;
  y0?: number;
  y1?: number;
}
/** Stand legs, tracker tripods and ground posts (floor level). */
export const ROUND_COLLIDERS: RoundCollider[] = [
  ...Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    return { x: SM_STAND.x + Math.cos(a) * (SM_STAND.radius - 0.4), z: SM_STAND.z + Math.sin(a) * (SM_STAND.radius - 0.4), r: 0.2, y0: 0, y1: SM_STAND.deck };
  }),
  ...Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    return { x: CM_STAND.x + Math.cos(a) * (CM_STAND.radius - 0.4), z: CM_STAND.z + Math.sin(a) * (CM_STAND.radius - 0.4), r: 0.15, y0: 0, y1: 1.6 };
  }),
  { x: TRACKERS.sm.x, z: TRACKERS.sm.z, r: 0.45, y0: 0, y1: 1.8 },
  { x: TRACKERS.cm.x, z: TRACKERS.cm.z, r: 0.45, y0: 0, y1: 1.8 },
  { x: ESD_JACKS.sm.x, z: ESD_JACKS.sm.z, r: 0.12, y0: 0, y1: 1.2 },
  { x: ESD_JACKS.cm.x, z: ESD_JACKS.cm.z, r: 0.12, y0: 0, y1: 1.2 },
];

// ------------------------------------------------------------------ navigation (for the guide path)
export const NODES: [number, number][] = [
  // office aisles
  ...[-27, -22, -17, -12, -6].flatMap((x) => [-12, -6.75, -1.25, 4.3].map((z) => [x, z] as [number, number])),
  [-27, 9], [-17, 9], [-8.4, 4.3], [-8.4, 8.2], [-4, 8.6],
  // doors and gowning
  [-3, -9], [-1, -9], [3, -9], [3, -6.4], [7, -9], [9.5, -9], [12.5, -9],
  // high bay: west aisle, tool crib, north aisle, between the stands, south aisle, receiving lane, east aisle
  [14.6, -18], [14.6, -12], [14.6, -3], [14.6, 6.5], [14.6, 9.6], [16.2, -19.6],
  [20, -17], [26, -17], [35, -17], [44, -17], [52, -17],
  [19, -2], [19, 4], [30, -1.5], [35, 0.5], [35, -2.6], [40, -1.5],
  [18, 9.6], [26, 9.6], [35, 9.6], [44, 9.6], [52, 9.6],
  [16, 15], [26, 15], [35, 15], [44, 15], [52, 15],
  [52, -9], [52, 0], [22.9, -2.6], [40.9, -2.6],
  // test wing corridor and chamber doors
  [58, 0], [63.5, -1], [63.5, -5.5], [63.5, -10], [72.5, 0], [82, -1], [82, -8], [64, 2.5], [84.5, 2.5], [84.5, 9], [64, 8.5], [90, 0],
  [49.5, 19.6],
  ...SITE_NODES,
];

export function segmentClear(ax: number, az: number, bx: number, bz: number, pad = 0.35): boolean {
  for (const c of COLLIDERS) {
    if (c.door) continue;
    if (segmentHitsRect(ax, az, bx, bz, c.x0 - pad, c.z0 - pad, c.x1 + pad, c.z1 + pad)) return false;
  }
  for (const r of ROUND_COLLIDERS) {
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((r.x - ax) * dx + (r.z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(ax + t * dx - r.x, az + t * dz - r.z) < r.r + pad) return false;
  }
  return true;
}

export function segmentHitsRect(ax: number, az: number, bx: number, bz: number, x0: number, z0: number, x1: number, z1: number): boolean {
  // Liang–Barsky clip
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  const tests: [number, number][] = [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]];
  for (const [p, q] of tests) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  return true;
}

const EDGES: number[][] = NODES.map((a, i) =>
  NODES.map((_b, j) => j).filter((j) => j !== i && Math.hypot(NODES[j][0] - a[0], NODES[j][1] - a[1]) < 24 && segmentClear(a[0], a[1], NODES[j][0], NODES[j][1])),
);

/** Shortest walkable polyline from (ax,az) to (bx,bz) through the aisle/door graph. */
export function findPath(ax: number, az: number, bx: number, bz: number): [number, number][] {
  if (segmentClear(ax, az, bx, bz, 0.25)) return [[ax, az], [bx, bz]];
  const visibleFrom = (x: number, z: number) =>
    NODES.map((_n, i) => i).filter((i) => segmentClear(x, z, NODES[i][0], NODES[i][1], 0.2));
  const starts = visibleFrom(ax, az);
  const goals = new Set(visibleFrom(bx, bz));
  if (starts.length === 0 || goals.size === 0) return [[ax, az], [bx, bz]];
  const dist = new Map<number, number>();
  const prev = new Map<number, number>();
  const open = new Set<number>();
  for (const s of starts) {
    dist.set(s, Math.hypot(NODES[s][0] - ax, NODES[s][1] - az));
    open.add(s);
  }
  let best = -1;
  let bestCost = Infinity;
  while (open.size) {
    let u = -1;
    let du = Infinity;
    for (const i of open) if ((dist.get(i) ?? Infinity) < du) { du = dist.get(i)!; u = i; }
    open.delete(u);
    if (goals.has(u)) {
      const total = du + Math.hypot(NODES[u][0] - bx, NODES[u][1] - bz);
      if (total < bestCost) { bestCost = total; best = u; }
    }
    if (du > bestCost) break;
    for (const v of EDGES[u]) {
      const nd = du + Math.hypot(NODES[v][0] - NODES[u][0], NODES[v][1] - NODES[u][1]);
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); open.add(v); }
    }
  }
  if (best < 0) return [[ax, az], [bx, bz]];
  const chain: [number, number][] = [];
  for (let n: number | undefined = best; n !== undefined; n = prev.get(n)) chain.unshift(NODES[n]);
  return [[ax, az], ...chain, [bx, bz]];
}
