/**
 * The way from the Astrovan to the hatch, per pad (scene metres, the vehicle axis at x = z = 0, the
 * service tower to the north, −z): the elevator at the foot of the tower, the landing at hatch level, the
 * walkway along the tower face, the crew access arm out to the white room around the crew module's hatch.
 */
import { BASE_HEIGHT } from '../sim/ascent/flight';
import type { Stack } from '../sim/ascent/stack';

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface PadAccess {
  /** z of the tower face toward the vehicle. */
  towerFront: number;
  /** The elevator at the foot of the tower (pad deck, y = 0). */
  foot: { x: number; z: number };
  /** Walkway level at the hatch sill. */
  armY: number;
  /** The white room spans z0…z1 (z1 at the crew module's skin). */
  whiteRoom: { z0: number; z1: number };
  /** Where the Astrovan stops. */
  van: { x: number; z: number };
  ground: Rect;
  /** Walkable at arm level: the landing, the walkway along the tower face, the arm, the white room. */
  arm: Rect[];
}

export function padAccess(stack: Stack): PadAccess {
  const id = stack.vehicle.id;
  const R = stack.spacecraft.capsuleDiameter / 2;
  // SLS: Mobile Launcher 1 tower (12 m) centred 25 m north; Falcon Heavy: 39A's fixed service structure;
  // Vulcan: the platform's umbilical tower on the launch platform
  const towerFront = id === 'falcon_heavy' ? -18 : id === 'vulcan_vc6' ? -7.5 : -19;
  const foot = id === 'falcon_heavy' ? { x: 11, z: -23 } : id === 'vulcan_vc6' ? { x: 13, z: -11 } : { x: 12, z: -24 };
  const armY = BASE_HEIGHT + stack.cmX0 + 0.4;
  const whiteRoom = { z0: -(R + 3.2), z1: -(R + 0.15) };
  return {
    towerFront, foot, armY, whiteRoom,
    van: { x: 38, z: foot.z - 2 },
    ground: { x0: foot.x - 1.5, x1: 44, z0: foot.z - 6, z1: foot.z + 4 },
    arm: [
      { x0: foot.x - 1.5, x1: foot.x + 1.5, z0: foot.z - 1.5, z1: towerFront + 1.5 },
      { x0: -1.4, x1: foot.x + 1.5, z0: towerFront - 0.2, z1: towerFront + 2.2 },
      { x0: -1.2, x1: 1.2, z0: towerFront - 0.2, z1: whiteRoom.z0 + 0.1 },
      { x0: -1.6, x1: 1.6, z0: whiteRoom.z0, z1: whiteRoom.z1 },
    ],
  };
}

export const inRect = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
