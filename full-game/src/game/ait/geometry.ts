import { CAPSULES, ENGINES, PROPELLANTS, SERVICE_MODULE_DIAMETER } from '../../sim/design/catalog';
import type { Design } from '../../sim/design/design';
import { shipLayout } from '../../render/ship/layout';

/**
 * Real-scale geometry of the two modules as the player builds them, derived from the design.
 *
 * Service module frame: origin at the centre of the aft ring's underside, +y forward (up on the stand).
 * Angular positions θ go from +x toward +z: point = (r cos θ, y, r sin θ); an item at θ facing outward has
 * rotY = −θ. Crew module frame: origin at the centre of the pressure vessel's base (heat-shield interface).
 */

const deg = Math.PI / 180;

export interface TankGeom {
  id: string;
  label: string;
  angle: number;
  /** Radius and cylindrical length (0 = sphere). */
  r: number;
  cyl: number;
  height: number;
  fluid: 'MMH' | 'MON-3' | 'LH2' | 'LOX';
}

export interface BaySlot {
  id: string;
  y0: number;
  y1: number;
}

export interface Bay {
  id: string;
  label: string;
  angle: number;
  slots: BaySlot[];
}

export interface SmGeom {
  R: number;
  L: number;
  aftH: number;
  holeR: number;
  ringH: number;
  tankD: number;
  tankBase: number;
  tanks: TankGeom[];
  bayR: number;
  bays: Bay[];
  copvR: number;
  engine: { exitR: number; len: number; cryo: boolean; flangeR: number };
  adapterH: number;
  adapterTopR: number;
  /** Radius of the adapter at height y above the SM top. */
  adapterR: (dy: number) => number;
}

export interface CmGeom {
  Rb: number;
  Rt: number;
  H: number;
  half: number;
  shoulder: number;
  floorY: number;
  hatchAngle: number;
  hatchY0: number;
  hatchY1: number;
  hatchHalfW: number;
  wall: number;
  shieldT: number;
  /** Outer radius of the vessel at local height y. */
  outerR: (y: number) => number;
  /** Radius a standing person's body centre can reach inside the cabin. */
  interiorWalkR: number;
}

export const BAY_ANGLES = [0, 90, 180, 270];
export const bayLabel = (a: number) => ({ 0: '+X', 90: '+Z', 180: '−X', 270: '−Z' })[a] ?? `${a}°`;

/** Tank radius and cylindrical length for a volume, capped at 0.75 m radius (spheres when small). */
function tankShape(volume: number): { r: number; cyl: number } {
  const rMax = 0.75;
  const sphereR = Math.cbrt((3 * volume) / (4 * Math.PI));
  if (sphereR <= rMax) return { r: Math.max(0.3, sphereR), cyl: 0 };
  const cyl = (volume - (4 / 3) * Math.PI * rMax ** 3) / (Math.PI * rMax ** 2);
  return { r: rMax, cyl };
}

export function smGeom(d: Design): SmGeom {
  const l = shipLayout(d);
  const engine = ENGINES[d.mainEngine];
  const prop = PROPELLANTS[engine.propellant];
  const R = SERVICE_MODULE_DIAMETER / 2;
  const volume = (d.propellantKg / prop.bulkDensity) * 1.05;
  const cryo = engine.propellant === 'cryogenic';
  // Hypergols at MR 1.65 need nearly equal fuel and oxidiser volumes; LH2 needs ~3× the volume of LOX.
  const share = cryo ? [0.37, 0.13, 0.37, 0.13] : [0.25, 0.25, 0.25, 0.25];
  const fluids: TankGeom['fluid'][] = cryo ? ['LH2', 'LOX', 'LH2', 'LOX'] : ['MMH', 'MON-3', 'MMH', 'MON-3'];
  const tankBase = 0.35;
  const tankD = 1.18;
  const tanks: TankGeom[] = [45, 135, 225, 315].map((a, i) => {
    const s = tankShape(volume * share[i]);
    const label = `${fluids[i]} tank ${i < 2 ? 1 : 2}`;
    return { id: `t${i}`, label, angle: a * deg, r: s.r, cyl: s.cyl, height: s.cyl + 2 * s.r, fluid: fluids[i] };
  });
  const tallest = Math.max(...tanks.map((t) => t.height));
  const L = Math.max(2.4, l.sm.length, tankBase + tallest + 0.45);
  const slotH = 0.42;
  const bays: Bay[] = BAY_ANGLES.map((a) => {
    // the helium bottles sit on the aft bulkhead in the ±Z bays
    const start = a === 90 || a === 270 ? 1.22 : 0.55;
    const n = Math.max(2, Math.floor((L - 0.45 - start) / slotH));
    return {
      id: `b${a}`,
      label: `Bay ${bayLabel(a)}`,
      angle: a * deg,
      slots: Array.from({ length: n }, (_, i) => ({ id: `b${a}.s${i}`, y0: start + i * slotH, y1: start + (i + 1) * slotH - 0.04 })),
    };
  });
  const capsule = CAPSULES[d.capsule];
  const adapterTopR = (capsule.diameter / 2) * 0.98;
  const adapterH = 0.6;
  return {
    R,
    L,
    aftH: 0.3,
    holeR: 0.55,
    ringH: 0.3,
    tankD,
    tankBase,
    tanks,
    bayR: 1.4,
    bays,
    copvR: 0.36,
    engine: { exitR: engine.nozzleExitM / 2, len: engine.lengthM * 0.85, cryo, flangeR: 0.42 },
    adapterH,
    adapterTopR,
    adapterR: (dy) => R + (adapterTopR - R) * Math.min(1, Math.max(0, dy / adapterH)),
  };
}

export function cmGeom(d: Design): CmGeom {
  const l = shipLayout(d);
  const Rb = l.capsule.baseRadius;
  const H = l.capsule.height;
  const half = l.capsule.halfAngleDeg * deg;
  const shoulder = 0.12;
  const outerR = (y: number) => {
    if (y <= shoulder) return Rb - (shoulder - y) * 0.5;
    if (y <= H * 0.82) return Rb - (y - shoulder) * Math.tan(half);
    return l.capsule.topRadius * 0.72;
  };
  const wall = 0.12;
  const floorY = 0.45;
  // a standing person's chest (floor + 1.35 m) must clear the inner wall
  const interiorWalkR = Math.max(0.35, outerR(floorY + 1.35) - wall - 0.3);
  return {
    Rb,
    Rt: l.capsule.topRadius,
    H,
    half,
    shoulder,
    floorY,
    hatchAngle: -Math.PI / 2,
    hatchY0: floorY + 0.05,
    hatchY1: floorY + 1.3,
    hatchHalfW: 0.45,
    wall,
    shieldT: l.shieldThickness,
    outerR,
    interiorWalkR,
  };
}

/** Point at angle θ, radius r, height y in a module frame. */
export const polar = (r: number, theta: number, y: number): [number, number, number] => [r * Math.cos(theta), y, r * Math.sin(theta)];
