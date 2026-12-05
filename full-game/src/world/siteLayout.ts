/**
 * The launch site, on the same world map as the integration center but far to the east (metres; x east,
 * z south, y up). You travel between buildings by ground transport (a time skip on the program clock).
 *
 *   Multi-Payload Processing Facility (x 200…256): SCAPE dress-out room, control room behind blast glass,
 *     the hazardous servicing bay with the spacecraft on its stand and the propellant carts.
 *   Vehicle Assembly Building (x 300…400): transfer aisle and High Bay 3 with SLS stacked on Mobile Launcher 1.
 *   Falcon Heavy hangar at 39A (x 500…590): the rocket horizontal on its transporter-erector.
 *   Vertical Integration Facility at SLC-41 (x 620…660): Vulcan on its mobile launch platform.
 *   Neil Armstrong Operations and Checkout Building, crew quarters (x 700…740): bunks, the briefing room,
 *     the suit-up room and the walkout door to the Astrovan.
 *   Launch Control Center, Firing Room 1 (x 760…800): the console rows, the Flight Dynamics desk and the
 *     Launch Director's console facing the wall displays.
 */
import { BASE_HEIGHT } from '../sim/ascent/flight';
import { VEHICLES } from '../sim/ascent/vehicles';
import type { SiteId, Vec3 } from '../game/ait/types';
import type { StackLoc } from '../game/site/sitePlan';
import type { Collider, Room, Station, Wall } from './layout';
import type { Surface } from './build/stands';

// ------------------------------------------------------------------ Multi-Payload Processing Facility
export const MPPF = {
  x0: 200, x1: 256, z0: -24, z1: 24, height: 20,
  /** Service-module origin on the servicing stand. */
  stand: [234, 1.2, 0] as Vec3,
  /** Propellant carts when they are in the bay (each next to its own servicing panel). */
  fuelCart: { x: 240.5, z: 4.6 },
  oxCart: { x: 227.5, z: -4.6 },
  suits: { x: 206, z: -21.6 },
  kit: { x: 209.6, z: -21.6 },
  bayConsole: { x: 205.5, z: 21.4 },
  svcConsole: { x: 209.5, z: 21.4 },
  groundops: { x: 201.4, z: 0 },
  spawn: { x: 203.2, z: 0, yaw: -Math.PI / 2 },
  /** Vapor sensors on the bay walls and the alarm beacons. */
  sensors: [[213, 10, -20], [255, 10, -20], [213, 10, 20], [255, 10, 20]] as Vec3[],
};

// ------------------------------------------------------------------ Vehicle Assembly Building, High Bay 3
const SLS = VEHICLES.sls_b1;
export const VAB = {
  x0: 300, x1: 400, z0: -60, z1: 60,
  aisle: { x0: 300, x1: 340, z0: -60, z1: 60, height: 140 },
  bay: { x0: 340, x1: 400, z0: -40, z1: 40, height: 160 },
  /** Mobile launcher centre (deck at BASE_HEIGHT − 2, as at the pad). */
  ml: { x: 370, z: 0 },
  /** Spacecraft on its transporter in the transfer aisle. */
  aisleStack: [318, 1.6, -28] as Vec3,
  crane: { x: 332, z: -18 },
  groundops: { x: 302.4, z: 0 },
  spawn: { x: 304.5, z: 0, yaw: -Math.PI / 2 },
  /** ML tower elevator (floor) and its landing on the work platform. */
  elevator: { x: 361, z: -27.5 },
};
// ------------------------------------------------------------------ crew quarters (O&C) and the LCC firing room
export const CREW = {
  x0: 700, x1: 740, z0: -20, z1: 20, height: 3.4,
  /** Bunks along the west wall of the quarters. */
  beds: [-18.5, -15, -11.5, -8],
  bed: { x: 704, z: -13.2 },
  table: { x: 708, z: 10 },
  brief: { x: 708, z: 7.6 },
  /** Suit-up recliners (one per crew member) and the suit technicians' station. */
  chairs: [721, 725, 729, 733],
  suitup: { x: 727, z: -10.5 },
  exit: { x: 738.4, z: 12 },
  groundops: { x: 718.6, z: 18 },
  spawn: { x: 730, z: 12, yaw: Math.PI / 2 },
};
export const LCC = {
  x0: 760, x1: 800, z0: -20, z1: 20, height: 9,
  /** Console rows (x) running from z −14 to 14; operators face the wall displays at x = 760. */
  rows: [770, 778, 786],
  fd: { x: 779.4, z: -6 },
  ld: { x: 787.4, z: 0 },
  groundops: { x: 797.2, z: 16 },
  spawn: { x: 795, z: 10, yaw: Math.PI / 2 },
};

/** Body x of the rocket's payload interface above the vehicle base. */
export const VAB_PAYLOAD_Y = BASE_HEIGHT + SLS.payloadBaseX;
/** Work platform level: the adapter bolts are at chest height. */
export const VAB_PLATFORM_Y = VAB_PAYLOAD_Y - 1.25;

// ------------------------------------------------------------------ Falcon Heavy hangar (horizontal integration)
const FH = VEHICLES.falcon_heavy;
export const HIF = {
  x0: 500, x1: 590, z0: -30, z1: 30, height: 28,
  /** The rocket lies along +x on its transporter-erector, vehicle base at x0, axis at this height. */
  base: { x: 504, y: 5.5, z: 0 },
  cartStack: [574, 5.5, 0] as Vec3,
  groundops: { x: 588, z: 0 },
  spawn: { x: 586, z: 0, yaw: Math.PI / 2 },
  cartConsole: { x: 578, z: 8 },
};
export const HIF_PAYLOAD_X = HIF.base.x + FH.payloadBaseX;

// ------------------------------------------------------------------ Vulcan Vertical Integration Facility
const VULCAN = VEHICLES.vulcan_vc6;
export const VIF = {
  x0: 620, x1: 660, z0: -20, z1: 20, height: 90,
  /** Deck at the same height as at the pad: the vehicle base 2 m above it. */
  mlp: { x: 640, z: 2, deck: BASE_HEIGHT - 2 },
  floorStack: [628, 1.6, -13] as Vec3,
  crane: { x: 653, z: -16 },
  groundops: { x: 622.4, z: -16 },
  spawn: { x: 624, z: -16, yaw: -Math.PI / 2 },
  elevator: { x: 652, z: 13 },
};
export const VIF_BASE_Y = VIF.mlp.deck + 2;
export const VIF_PAYLOAD_Y = VIF_BASE_Y + VULCAN.payloadBaseX;
export const VIF_PLATFORM_Y = VIF_PAYLOAD_Y - 1.25;

/** Service-module origin for each launch-site location of the stack. */
export function stackLocOrigin(loc: StackLoc): Vec3 {
  switch (loc) {
    case 'mppf': return MPPF.stand;
    case 'vab': return VAB.aisleStack;
    case 'vabLv': return [VAB.ml.x, VAB_PAYLOAD_Y, VAB.ml.z];
    case 'hif': return HIF.cartStack;
    case 'hifLv': return [HIF_PAYLOAD_X, HIF.base.y, HIF.base.z];
    case 'vif': return VIF.floorStack;
    case 'vifLv': return [VIF.mlp.x, VIF_PAYLOAD_Y, VIF.mlp.z];
  }
}

/** Horizontal integration: the spacecraft axis (module +y) points along world +x. */
export const isHorizontal = (loc: string) => loc === 'hif' || loc === 'hifLv';

/** A launch-site building: where the spacecraft goes, plus the crew quarters and the firing room. */
export type PlaceId = SiteId | 'crew' | 'lcc';

/** Where you arrive in each building. */
export const SITE_SPAWN: Record<PlaceId, { x: number; z: number; yaw: number }> = { mppf: MPPF.spawn, vab: VAB.spawn, hif: HIF.spawn, vif: VIF.spawn, crew: CREW.spawn, lcc: LCC.spawn };

/** Which building a point is in (null = the integration center). */
export function buildingAt(x: number): PlaceId | null {
  if (x >= MPPF.x0 - 5 && x <= MPPF.x1 + 5) return 'mppf';
  if (x >= VAB.x0 - 5 && x <= VAB.x1 + 5) return 'vab';
  if (x >= HIF.x0 - 5 && x <= HIF.x1 + 5) return 'hif';
  if (x >= VIF.x0 - 5 && x <= VIF.x1 + 5) return 'vif';
  if (x >= CREW.x0 - 5 && x <= CREW.x1 + 5) return 'crew';
  if (x >= LCC.x0 - 5 && x <= LCC.x1 + 5) return 'lcc';
  return null;
}

// ------------------------------------------------------------------ rooms, walls, doors
export const SITE_ROOMS: Room[] = [
  { id: 'mppfLobby', name: 'MPPF lobby', x0: 200, z0: -6, x1: 212, z1: 6, height: 3.4, floor: 'rubber' },
  { id: 'mppfSuit', name: 'SCAPE dress-out room', x0: 200, z0: -24, x1: 212, z1: -6, height: 3.4, floor: 'rubber' },
  { id: 'mppfControl', name: 'MPPF control room', x0: 200, z0: 6, x1: 212, z1: 24, height: 3.4, floor: 'carpet' },
  { id: 'mppfBay', name: 'Hazardous servicing bay', x0: 212, z0: -24, x1: 256, z1: 24, height: 20, floor: 'concrete' },
  { id: 'vabAisle', name: 'VAB transfer aisle', x0: 300, z0: -60, x1: 340, z1: 60, height: 140, floor: 'concrete' },
  { id: 'vabHb3', name: 'VAB High Bay 3', x0: 340, z0: -40, x1: 400, z1: 40, height: 160, floor: 'concrete' },
  { id: 'hif', name: 'Falcon Heavy hangar', x0: 500, z0: -30, x1: 590, z1: 30, height: 28, floor: 'concrete' },
  { id: 'vif', name: 'Vertical Integration Facility', x0: 620, z0: -20, x1: 660, z1: 20, height: 90, floor: 'concrete' },
  { id: 'crewQuarters', name: 'Crew quarters', x0: 700, z0: -20, x1: 716, z1: -4, height: 3.4, floor: 'carpet' },
  { id: 'crewBrief', name: 'Crew briefing room', x0: 700, z0: -4, x1: 716, z1: 20, height: 3.4, floor: 'carpet' },
  { id: 'suitRoom', name: 'Suit-up room', x0: 716, z0: -20, x1: 740, z1: 4, height: 3.4, floor: 'rubber' },
  { id: 'crewHall', name: 'O&C walkout hall', x0: 716, z0: 4, x1: 740, z1: 20, height: 3.4, floor: 'rubber' },
  { id: 'firingRoom', name: 'LCC Firing Room 1', x0: 760, z0: -20, x1: 800, z1: 20, height: 9, floor: 'carpet' },
];

export const SITE_WALLS: Wall[] = [
  // MPPF shell
  { x0: 200, z0: -24, x1: 200, z1: 24, height: 3.4, kind: 'drywall' },
  { x0: 200, z0: -24, x1: 256, z1: -24, height: 20, kind: 'metal' },
  { x0: 200, z0: 24, x1: 256, z1: 24, height: 20, kind: 'metal' },
  { x0: 256, z0: -24, x1: 256, z1: 24, height: 20, kind: 'metal' },
  // rooms along the west side of the bay
  { x0: 200, z0: -6, x1: 212, z1: -6, height: 3.4, kind: 'drywall', gaps: [[204, 206]], doors: ['mppf-suit'] },
  { x0: 200, z0: 6, x1: 212, z1: 6, height: 3.4, kind: 'drywall', gaps: [[204, 206]], doors: ['mppf-control'] },
  { x0: 212, z0: -24, x1: 212, z1: -6, height: 20, kind: 'metal', gaps: [[-16, -14]], doors: ['scape-in'] },
  { x0: 212, z0: -6, x1: 212, z1: 6, height: 20, kind: 'metal' },
  { x0: 212, z0: 6, x1: 212, z1: 24, height: 20, kind: 'glass' },
  // VAB: transfer aisle and High Bay 3
  { x0: 300, z0: -60, x1: 300, z1: 60, height: 140, kind: 'metal' },
  { x0: 300, z0: -60, x1: 340, z1: -60, height: 140, kind: 'metal' },
  { x0: 300, z0: 60, x1: 340, z1: 60, height: 140, kind: 'metal' },
  { x0: 340, z0: -60, x1: 340, z1: -40, height: 160, kind: 'metal' },
  { x0: 340, z0: 40, x1: 340, z1: 60, height: 160, kind: 'metal' },
  { x0: 340, z0: -40, x1: 400, z1: -40, height: 160, kind: 'metal' },
  { x0: 340, z0: 40, x1: 400, z1: 40, height: 160, kind: 'metal' },
  { x0: 400, z0: -40, x1: 400, z1: 40, height: 160, kind: 'metal' },
  // Falcon Heavy hangar
  { x0: 500, z0: -30, x1: 590, z1: -30, height: 28, kind: 'metal' },
  { x0: 500, z0: 30, x1: 590, z1: 30, height: 28, kind: 'metal' },
  { x0: 500, z0: -30, x1: 500, z1: 30, height: 28, kind: 'metal' },
  { x0: 590, z0: -30, x1: 590, z1: 30, height: 28, kind: 'metal' },
  // Vulcan VIF
  { x0: 620, z0: -20, x1: 660, z1: -20, height: 90, kind: 'metal' },
  { x0: 620, z0: 20, x1: 660, z1: 20, height: 90, kind: 'metal' },
  { x0: 620, z0: -20, x1: 620, z1: 20, height: 90, kind: 'metal' },
  { x0: 660, z0: -20, x1: 660, z1: 20, height: 90, kind: 'metal' },
  // O&C crew quarters
  { x0: 700, z0: -20, x1: 700, z1: 20, height: 3.4, kind: 'drywall' },
  { x0: 740, z0: -20, x1: 740, z1: 20, height: 3.4, kind: 'drywall' },
  { x0: 700, z0: -20, x1: 740, z1: -20, height: 3.4, kind: 'drywall' },
  { x0: 700, z0: 20, x1: 740, z1: 20, height: 3.4, kind: 'drywall' },
  { x0: 700, z0: -4, x1: 716, z1: -4, height: 3.4, kind: 'drywall', gaps: [[707, 709]] },
  { x0: 716, z0: -20, x1: 716, z1: 20, height: 3.4, kind: 'drywall', gaps: [[11, 13]] },
  { x0: 716, z0: 4, x1: 740, z1: 4, height: 3.4, kind: 'drywall', gaps: [[725, 727]] },
  // LCC Firing Room 1
  { x0: 760, z0: -20, x1: 760, z1: 20, height: 9, kind: 'drywall' },
  { x0: 800, z0: -20, x1: 800, z1: 20, height: 9, kind: 'drywall' },
  { x0: 760, z0: -20, x1: 800, z1: -20, height: 9, kind: 'drywall' },
  { x0: 760, z0: 20, x1: 800, z1: 20, height: 9, kind: 'drywall' },
];

export const SITE_DOORS: Record<string, { label: string; requires?: 'cleanroom' | 'scape' }> = {
  'mppf-suit': { label: 'SCAPE dress-out' },
  'mppf-control': { label: 'Control room' },
  'scape-in': { label: 'Hazardous servicing bay', requires: 'scape' },
};

// ------------------------------------------------------------------ stations
export const SITE_STATIONS: Station[] = [
  { id: 'scape', label: 'SCAPE suits', x: MPPF.suits.x, z: MPPF.suits.z + 1.1, radius: 1.6, description: 'Self-Contained Atmospheric Protective Ensemble: sealed suit with its own breathing air.' },
  { id: 'vaporkit', label: 'Vapor detector rack', x: MPPF.kit.x, z: MPPF.kit.z + 1.1, radius: 1.5, description: 'Hand-held hypergol vapor detectors (MMH and NO₂, parts per billion).' },
  { id: 'baycfg', label: 'Bay configuration console', x: MPPF.bayConsole.x, z: MPPF.bayConsole.z - 1.1, radius: 1.6, description: 'Propellant carts in or out of the bay, scrubber, area status.' },
  { id: 'svc', label: 'Servicing console', x: MPPF.svcConsole.x, z: MPPF.svcConsole.z - 1.1, radius: 1.6, description: 'Helium, ammonia, water, oxygen/nitrogen and hydrazine servicing.' },
  { id: 'cart-fuel', label: 'Fuel cart console', x: MPPF.fuelCart.x - 1.6, z: MPPF.fuelCart.z, radius: 1.6, description: 'Propellant servicing cart: valves, flowmeter, scale.' },
  { id: 'cart-ox', label: 'Oxidizer cart console', x: MPPF.oxCart.x + 1.6, z: MPPF.oxCart.z, radius: 1.6, description: 'Propellant servicing cart: valves, flowmeter, scale.' },
  { id: 'go-mppf', label: 'Ground operations desk', x: MPPF.groundops.x + 1, z: MPPF.groundops.z, radius: 1.6, description: 'Transport between the launch-site buildings; spacecraft convoys.' },
  { id: 'go-vab', label: 'Ground operations desk', x: VAB.groundops.x + 1, z: VAB.groundops.z, radius: 1.6, description: 'Transport between the launch-site buildings; spacecraft convoys; rollout.' },
  { id: 'go-hif', label: 'Ground operations desk', x: HIF.groundops.x - 1, z: HIF.groundops.z, radius: 1.6, description: 'Transport between the launch-site buildings; spacecraft convoys; rollout.' },
  { id: 'go-vif', label: 'Ground operations desk', x: VIF.groundops.x + 1, z: VIF.groundops.z, radius: 1.6, description: 'Transport between the launch-site buildings; spacecraft convoys; rollout.' },
  { id: 'vabcrane', label: '325-ton crane console', x: VAB.crane.x, z: VAB.crane.z - 1.1, radius: 1.6, description: 'The VAB bridge crane: lifts the spacecraft 90 m onto the rocket.' },
  { id: 'vifcrane', label: 'VIF crane console', x: VIF.crane.x, z: VIF.crane.z + 1.1, radius: 1.6, description: 'Lifts the spacecraft onto Vulcan.' },
  { id: 'hifcart', label: 'Integration cart console', x: HIF.cartConsole.x, z: HIF.cartConsole.z - 1.1, radius: 1.6, description: 'Drives the spacecraft along its rails onto the payload adapter.' },
  { id: 'vab-elev', label: 'Mobile launcher elevator', x: VAB.elevator.x + 1.2, z: VAB.elevator.z, radius: 1.6, description: 'Up the tower to the spacecraft work platform.' },
  { id: 'vab-elev-top', label: 'Mobile launcher elevator', x: VAB.elevator.x + 1.2, z: VAB.elevator.z, radius: 1.6, y: VAB_PLATFORM_Y, description: 'Down to the VAB floor.' },
  { id: 'vif-elev', label: 'VIF elevator', x: VIF.elevator.x - 1.2, z: VIF.elevator.z, radius: 1.6, description: 'Up to the spacecraft work platform.' },
  { id: 'vif-elev-top', label: 'VIF elevator', x: VIF.elevator.x - 1.2, z: VIF.elevator.z, radius: 1.6, y: VIF_PLATFORM_Y, description: 'Down to the floor.' },
  // launch day
  { id: 'bed', label: 'Your bunk', x: CREW.bed.x, z: CREW.bed.z, radius: 1.8, description: 'Crew rest before launch day.' },
  { id: 'crewbrief', label: 'Crew briefing', x: CREW.brief.x, z: CREW.brief.z, radius: 1.8, description: 'Weather, the trajectory and the abort modes with the crew.' },
  { id: 'suitup', label: 'Suit-up room', x: CREW.suitup.x, z: CREW.suitup.z, radius: 1.8, description: 'Pressure suits on, with the suit technicians; suit leak check.' },
  { id: 'astrovan', label: 'Walkout door', x: CREW.exit.x, z: CREW.exit.z, radius: 1.8, description: 'Out to the Astrovan and the pad.' },
  { id: 'go-crew', label: 'Ground operations desk', x: CREW.groundops.x, z: CREW.groundops.z, radius: 1.6, description: 'Transport between the launch-site buildings.' },
  { id: 'fdconsole', label: 'Flight Dynamics console', x: LCC.fd.x, z: LCC.fd.z, radius: 1.6, description: 'Winds aloft, the day-of-launch trajectory and the load margins.' },
  { id: 'ldconsole', label: "Launch Director's console", x: LCC.ld.x, z: LCC.ld.z, radius: 1.6, description: 'The countdown, the holds, the window and the weather rules.' },
  { id: 'go-lcc', label: 'Ground operations desk', x: LCC.groundops.x, z: LCC.groundops.z, radius: 1.6, description: 'Transport between the launch-site buildings.' },
];

// ------------------------------------------------------------------ furniture and fixtures (floor colliders)
const floor = (c: Collider): Collider => ({ ...c, y0: 0, y1: 2.6 });
export const SITE_COLLIDERS: Collider[] = [
  floor({ x0: 203.5, x1: 211.5, z0: 22, z1: 23.6 }), // control-room console desk
  floor({ x0: 201.6, x1: 210.8, z0: -23.8, z1: -22.6 }), // suit racks
  floor({ x0: 200, x1: 201.4, z0: -1.2, z1: 1.2 }), // ground ops desk
  // VAB: mobile launcher base (floor to deck)
  { x0: VAB.ml.x - 24.4, x1: VAB.ml.x + 24.4, z0: VAB.ml.z - 20.6, z1: VAB.ml.z + 20.6, y0: 0, y1: BASE_HEIGHT - 2 },
  floor({ x0: VAB.aisleStack[0] - 4, x1: VAB.aisleStack[0] + 4, z0: VAB.aisleStack[2] - 4, z1: VAB.aisleStack[2] + 4 }),
  // VIF: mobile launch platform
  { x0: VIF.mlp.x - 11, x1: VIF.mlp.x + 11, z0: VIF.mlp.z - 11, z1: VIF.mlp.z + 11, y0: 0, y1: VIF.mlp.deck },
  // HIF: the transporter-erector under the rocket and the cart rails
  floor({ x0: HIF.base.x - 2, x1: HIF_PAYLOAD_X - 2.5, z0: -4.5, z1: 4.5 }),
  // crew quarters: bunks, the briefing table, the suit-up recliners, the ground ops desk
  ...CREW.beds.map((z) => floor({ x0: 700.1, x1: 702.4, z0: z - 0.55, z1: z + 0.55 })),
  floor({ x0: CREW.table.x - 2.5, x1: CREW.table.x + 2.5, z0: CREW.table.z - 1, z1: CREW.table.z + 1 }),
  ...CREW.chairs.map((x) => floor({ x0: x - 0.5, x1: x + 0.5, z0: -16.2, z1: -14.2 })),
  floor({ x0: 716.1, x1: 717.4, z0: 16.8, z1: 19.2 }),
  // firing room: three console rows, the ground ops desk
  ...LCC.rows.map((x) => floor({ x0: x - 0.6, x1: x + 0.6, z0: -14, z1: 14 })),
  floor({ x0: 798.6, x1: 799.9, z0: 14.8, z1: 17.2 }),
];

/** Walkable work platforms at the launch site. */
export const SITE_SURFACES: Surface[] = [
  // VAB High Bay 3: platform around the vehicle at the payload interface, and the walkway to the elevator
  { kind: 'ring', id: 'vab-plat', y: VAB_PLATFORM_Y, cx: VAB.ml.x, cz: VAB.ml.z, r0: 3.2, r1: 11 },
  { kind: 'rect', id: 'vab-walk', y: VAB_PLATFORM_Y, x0: VAB.elevator.x - 1.5, x1: VAB.elevator.x + 3, z0: VAB.elevator.z - 1.5, z1: VAB.ml.z - 4 },
  // VIF: platform at the payload adapter
  { kind: 'ring', id: 'vif-plat', y: VIF_PLATFORM_Y, cx: VIF.mlp.x, cz: VIF.mlp.z, r0: 3.4, r1: 9 },
  { kind: 'rect', id: 'vif-walk', y: VIF_PLATFORM_Y, x0: VIF.mlp.x + 3, x1: VIF.elevator.x + 1.5, z0: VIF.mlp.z + 7.5, z1: VIF.elevator.z + 1.5 },
  // HIF: scaffolds on both sides of the payload interface, with stairs
  { kind: 'rect', id: 'hif-s1', y: 2.4, x0: HIF_PAYLOAD_X - 3, x1: HIF_PAYLOAD_X + 3, z0: 2.4, z1: 5 },
  { kind: 'rect', id: 'hif-s2', y: 2.4, x0: HIF_PAYLOAD_X - 3, x1: HIF_PAYLOAD_X + 3, z0: -5, z1: -2.4 },
  { kind: 'rect', id: 'hif-t1', y: 4.8, x0: HIF_PAYLOAD_X - 3, x1: HIF_PAYLOAD_X + 3, z0: 2.4, z1: 5 },
  { kind: 'ramp', id: 'hif-r1', x0: HIF_PAYLOAD_X + 3, x1: HIF_PAYLOAD_X + 8.5, z0: 3.6, z1: 5, yW: 2.4, yE: 0 },
  { kind: 'ramp', id: 'hif-r2', x0: HIF_PAYLOAD_X + 3, x1: HIF_PAYLOAD_X + 8.5, z0: -5, z1: -3.6, yW: 2.4, yE: 0 },
  { kind: 'ramp', id: 'hif-r3', x0: HIF_PAYLOAD_X - 8.5, x1: HIF_PAYLOAD_X - 3, z0: 3.6, z1: 5, yW: 0, yE: 4.8 },
];

/** Floor navigation nodes for the guide. */
export const SITE_NODES: [number, number][] = [
  [203, 0], [205, -4], [205, -10], [206, -18], [209, -18], [210, -15], [214, -15], [220, -15], [228, -12], [234, -8], [240, -2], [244, 6], [232, 8],
  [205, 4], [205, 10], [207, 18],
  [305, 0], [312, -10], [318, -20], [326, -18], [332, -12], [338, -30], [352, -32], [361, -30],
  [584, 0], [576, 5], [570, 7], [566, 7], [566, -7], [578, 10],
  [625, -16], [630, -16], [645, -16], [655, -14], [655, 0], [652, 12],
  [730, 12], [722, 12], [714, 12], [708, 6], [708, 0], [708, -6], [705, -13], [726, 8], [726, 0], [727, -9], [736, 12],
  [795, 10], [795, 0], [790, -16], [782, -16], [782, -6], [790, 0], [790, 16],
];
