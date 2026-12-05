import { COLLIDERS, DOORS, LOCKED_DOORS, ROUND_COLLIDERS, SPAWN, WALLS } from './layout';

/** Live player state (mutable, read every frame by the renderer; not React state). */
export const player = {
  x: SPAWN.x,
  z: SPAWN.z,
  /** Height of the floor/platform the player stands on. */
  y: 0,
  /** Camera/look yaw (rad); forward = (−sin yaw, 0, −cos yaw). */
  yaw: SPAWN.yaw,
  pitch: -0.12,
  /** Body facing (rad), turns toward the movement direction in third person. */
  bodyYaw: SPAWN.yaw,
  speed: 0,
  tppDistance: 3.2,
};

/** Whether the camera is currently first-person (forced inside the cabin). */
export const view = { fpp: false };

export const PLAYER_RADIUS = 0.32;
export const WALK_SPEED = 2.5;
export const RUN_SPEED = 6.2;

export function resetPlayer() {
  Object.assign(player, { x: SPAWN.x, z: SPAWN.z, y: 0, yaw: SPAWN.yaw, pitch: -0.12, bodyYaw: SPAWN.yaw, speed: 0 });
}

// ------------------------------------------------------------------ input
export const input = { keys: new Set<string>(), dx: 0, dy: 0, wheel: 0, locked: false, lmb: false };

export function attachInput(canvas: HTMLElement): () => void {
  const down = (e: KeyboardEvent) => input.keys.add(e.code);
  const up = (e: KeyboardEvent) => input.keys.delete(e.code);
  const move = (e: MouseEvent) => {
    if (!input.locked) return;
    input.dx += e.movementX;
    input.dy += e.movementY;
  };
  const wheel = (e: WheelEvent) => {
    input.wheel += Math.sign(e.deltaY);
  };
  const mdown = (e: MouseEvent) => {
    if (e.button === 0 && input.locked) input.lmb = true;
  };
  const mup = (e: MouseEvent) => {
    if (e.button === 0) input.lmb = false;
  };
  const lockChange = () => {
    input.locked = document.pointerLockElement === canvas;
    if (!input.locked) {
      input.keys.clear();
      input.lmb = false;
    }
  };
  const blur = () => {
    input.keys.clear();
    input.lmb = false;
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('mousemove', move);
  window.addEventListener('mousedown', mdown);
  window.addEventListener('mouseup', mup);
  canvas.addEventListener('wheel', wheel, { passive: true });
  document.addEventListener('pointerlockchange', lockChange);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mousedown', mdown);
    window.removeEventListener('mouseup', mup);
    canvas.removeEventListener('wheel', wheel);
    document.removeEventListener('pointerlockchange', lockChange);
    window.removeEventListener('blur', blur);
  };
}

// ------------------------------------------------------------------ doors
interface DoorState {
  id: string;
  /** Centre of the opening and its axis. */
  x: number;
  z: number;
  alongX: boolean;
  width: number;
  height: number;
  /** 0 = closed, 1 = open (animated). */
  open: number;
}

export const doors: DoorState[] = [];
for (const w of WALLS) {
  (w.gaps ?? []).forEach(([g0, g1], i) => {
    const id = w.doors?.[i];
    if (!id) return;
    const alongX = w.z0 === w.z1;
    doors.push({
      id,
      x: alongX ? (g0 + g1) / 2 : w.x0,
      z: alongX ? w.z0 : (g0 + g1) / 2,
      alongX,
      width: g1 - g0,
      height: Math.min(w.height, 2.5),
      open: 0,
    });
  });
}

export const doorOpen = (id: string) => (doors.find((d) => d.id === id)?.open ?? 0) > 0.75;

/** Doors slide open when the player approaches and is allowed through. */
export function updateDoors(dt: number, outfit: string): { blocked: string | null } {
  let blocked: string | null = null;
  for (const d of doors) {
    const near = Math.hypot(player.x - d.x, player.z - d.z) < 2.4;
    const rule = DOORS[d.id];
    const allowed = !LOCKED_DOORS.has(d.id) && (!rule.requires || outfit === rule.requires);
    if (near && !allowed && !LOCKED_DOORS.has(d.id)) blocked = d.id;
    const target = near && allowed ? 1 : 0;
    d.open += Math.sign(target - d.open) * Math.min(Math.abs(target - d.open), dt * 2.2);
  }
  return { blocked };
}

// ------------------------------------------------------------------ collision
/** Pushes a circle of radius r out of every solid collider (closed doors are solid). */
export function resolveCollisions(px: number, pz: number, r = PLAYER_RADIUS, py = 0): [number, number] {
  const overlaps = (y0 = -Infinity, y1 = Infinity) => py + 1.8 > y0 && py < y1;
  for (let iter = 0; iter < 3; iter++) {
    for (const c of COLLIDERS) {
      if (c.door && doorOpen(c.door)) continue;
      if (!overlaps(c.y0, c.y1)) continue;
      const cx = Math.max(c.x0, Math.min(px, c.x1));
      const cz = Math.max(c.z0, Math.min(pz, c.z1));
      const dx = px - cx;
      const dz = pz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        px += (dx / d) * (r - d);
        pz += (dz / d) * (r - d);
      } else {
        // centre inside the box: leave by the nearest face
        const exits = [px - c.x0 + r, c.x1 - px + r, pz - c.z0 + r, c.z1 - pz + r];
        const m = Math.min(...exits);
        if (m === exits[0]) px = c.x0 - r;
        else if (m === exits[1]) px = c.x1 + r;
        else if (m === exits[2]) pz = c.z0 - r;
        else pz = c.z1 + r;
      }
    }
    for (const rc of ROUND_COLLIDERS) {
      if (!overlaps(rc.y0, rc.y1)) continue;
      const dx = px - rc.x;
      const dz = pz - rc.z;
      const d = Math.hypot(dx, dz);
      const min = rc.r + r;
      if (d < min && d > 1e-6) {
        px = rc.x + (dx / d) * min;
        pz = rc.z + (dz / d) * min;
      }
    }
  }
  return [px, pz];
}

/** Fraction (0–1) of the segment from a to b that is clear of tall walls (for the third-person camera). */
export function wallClearFraction(ax: number, az: number, bx: number, bz: number): number {
  let best = 1;
  for (const c of COLLIDERS) {
    if (c.door && doorOpen(c.door)) continue;
    // only walls are tall enough to block the camera: walls are thin in one axis
    if (c.x1 - c.x0 > 0.3 && c.z1 - c.z0 > 0.3) continue;
    const t = segmentEnter(ax, az, bx, bz, c.x0 - 0.15, c.z0 - 0.15, c.x1 + 0.15, c.z1 + 0.15);
    if (t !== null && t < best) best = t;
  }
  return best;
}

function segmentEnter(ax: number, az: number, bx: number, bz: number, x0: number, z0: number, x1: number, z1: number): number | null {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  const tests: [number, number][] = [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]];
  for (const [p, q] of tests) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; }
      else { if (r < t0) return null; if (r < t1) t1 = r; }
    }
  }
  return t0;
}
