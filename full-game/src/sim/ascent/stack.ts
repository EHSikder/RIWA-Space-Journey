/**
 * The integrated stack: launch vehicle + the player's spacecraft, as mass parts for the 6-DOF model and
 * as geometry for rendering. Masses come from the design budgets (or the as-built mass properties).
 */
import { computeBudgets } from '../design/budgets';
import { AUX_THRUSTERS, CAPSULES, ENGINES, SERVICE_MODULE_DIAMETER } from '../design/catalog';
import type { Design } from '../design/design';
import type { V3 } from './frames';
import { VEHICLES, type LaunchVehicleDef, type Tank } from './vehicles';

export interface SpacecraftConfig {
  cmKg: number;
  /** Service module dry mass plus RELAY-1 and its deployer. */
  smDryKg: number;
  smPropKg: number;
  lasKg: number;
  /** Service-module fairing panels (jettisoned before the LAS). */
  fairingKg: number;
  capsuleDiameter: number;
  capsuleHeight: number;
  smLength: number;
  smDiameter: number;
  engineThrustN: number;
  engineIsp: number;
  crew: number;
  /** As-built lateral centre-of-mass offset of the spacecraft (body y, z), m. */
  cgOffset: [number, number];
  name: string;
}

export function spacecraftFromDesign(d: Design, cgOffset: [number, number] = [0, 0]): SpacecraftConfig {
  const b = computeBudgets(d);
  const capsule = CAPSULES[d.capsule];
  const engine = ENGINES[d.mainEngine];
  const aux = d.auxThrusters ? AUX_THRUSTERS.thrustN : 0;
  return {
    cmKg: b.mass.crewModuleKg,
    smDryKg: b.mass.serviceModuleDryKg + b.mass.relayKg + b.mass.deployerKg,
    smPropKg: b.mass.propellantKg,
    lasKg: d.las ? capsule.lasMassKg : 0,
    fairingKg: 450 * (capsule.diameter / 5.02) ** 2,
    capsuleDiameter: capsule.diameter,
    capsuleHeight: capsule.height,
    smLength: 4.8,
    smDiameter: SERVICE_MODULE_DIAMETER,
    engineThrustN: engine.thrustN + aux,
    engineIsp: (engine.thrustN * engine.isp + aux * AUX_THRUSTERS.isp) / (engine.thrustN + aux),
    crew: d.crewSize,
    cgOffset,
    name: capsule.name,
  };
}

export type PartOwner = string; // stage id | 'sm' | 'cm' | 'las' | 'fairing' | 'adapter:<stage>'

export interface MassPart {
  owner: PartOwner;
  /** Stage index for stage-owned parts (dry and propellant), else -1. */
  stage: number;
  unit: number;
  x0: number;
  x1: number;
  r: number;
  y: number;
  z: number;
  /** Dry parts: fixed mass. Propellant parts: mass comes from the stage's remaining propellant. */
  kg: number;
  shell: boolean;
  tank?: Tank;
}

export interface Stack {
  vehicle: LaunchVehicleDef;
  spacecraft: SpacecraftConfig;
  parts: MassPart[];
  /** Body x of the spacecraft elements (for rendering and abort separation). */
  smX0: number;
  cmX0: number;
  lasX1: number;
  length: number;
}

export function buildStack(vehicleId: keyof typeof VEHICLES, sc: SpacecraftConfig): Stack {
  const vehicle = VEHICLES[vehicleId];
  const parts: MassPart[] = [];
  vehicle.stages.forEach((s, i) => {
    s.units.forEach(([y, z], u) => {
      parts.push({ owner: s.id, stage: i, unit: u, x0: s.x0, x1: s.x1, r: s.radius, y, z, kg: s.dryKg, shell: true });
      for (const t of s.tanks) {
        parts.push({ owner: s.id, stage: i, unit: u, x0: t.x0, x1: t.x1, r: s.radius * 0.97, y, z, kg: 0, shell: false, tank: t });
      }
    });
  });
  for (const a of vehicle.adapters) {
    parts.push({ owner: `adapter:${a.withStage}`, stage: vehicle.stages.findIndex((s) => s.id === a.withStage), unit: 0, x0: a.x0, x1: a.x1, r: (a.r0 + a.r1) / 2, y: 0, z: 0, kg: a.kg, shell: true });
  }
  const b = vehicle.payloadBaseX;
  const smX0 = b;
  const cmX0 = b + sc.smLength;
  const smR = sc.smDiameter / 2;
  const [cy, cz] = sc.cgOffset;
  parts.push({ owner: 'sm', stage: -1, unit: 0, x0: smX0, x1: cmX0, r: smR, y: cy, z: cz, kg: sc.smDryKg + sc.smPropKg, shell: false });
  parts.push({ owner: 'fairing', stage: -1, unit: 0, x0: smX0, x1: cmX0, r: sc.capsuleDiameter / 2 + 0.05, y: 0, z: 0, kg: sc.fairingKg, shell: true });
  // the crew module's mass sits low (heat shield, floor): a solid cylinder over its lower 60 %
  parts.push({ owner: 'cm', stage: -1, unit: 0, x0: cmX0, x1: cmX0 + sc.capsuleHeight * 0.6, r: sc.capsuleDiameter * 0.4, y: cy, z: cz, kg: sc.cmKg, shell: false });
  let lasX1 = cmX0 + sc.capsuleHeight;
  if (sc.lasKg > 0) {
    lasX1 = cmX0 + sc.capsuleHeight + 10.1;
    // boost protective cover around the CM, and the tower with its motors
    parts.push({ owner: 'las', stage: -1, unit: 0, x0: cmX0, x1: cmX0 + sc.capsuleHeight, r: sc.capsuleDiameter / 2 + 0.05, y: 0, z: 0, kg: sc.lasKg * 0.2, shell: true });
    parts.push({ owner: 'las', stage: -1, unit: 0, x0: cmX0 + sc.capsuleHeight, x1: lasX1 - 2, r: 0.55, y: 0, z: 0, kg: sc.lasKg * 0.8, shell: false });
  }
  return { vehicle, spacecraft: sc, parts, smX0, cmX0, lasX1, length: lasX1 - Math.min(...vehicle.stages.map((s) => s.x0)) };
}

export interface MassProps {
  mass: number;
  /** Body-frame centre of mass. */
  cg: V3;
  /** Principal moments (roll, pitch, yaw) about the CG, kg·m². */
  I: V3;
}

/**
 * Mass properties of the attached parts. Liquid settles aft: a tank holding fraction f of its load is a
 * solid cylinder filling the lower f of the tank.
 */
export function massProps(parts: MassPart[], attached: (p: MassPart) => boolean, tankMass: (p: MassPart) => [now: number, full: number]): MassProps {
  let m = 0;
  let sx = 0, sy = 0, sz = 0;
  const items: { m: number; x: number; y: number; z: number; r: number; L: number; shell: boolean }[] = [];
  for (const p of parts) {
    if (!attached(p)) continue;
    let pm = p.kg;
    let x0 = p.x0;
    let x1 = p.x1;
    if (p.tank) {
      const [now, full] = tankMass(p);
      pm = now;
      if (pm <= 0) continue;
      if (p.tank.fluid !== 'solid') {
        const f = Math.min(1, pm / Math.max(pm, full));
        x1 = x0 + Math.max(0.05, f * (p.x1 - p.x0));
      }
    }
    const x = (x0 + x1) / 2;
    m += pm;
    sx += pm * x;
    sy += pm * p.y;
    sz += pm * p.z;
    items.push({ m: pm, x, y: p.y, z: p.z, r: p.r, L: x1 - x0, shell: p.shell });
  }
  const cg: V3 = [sx / m, sy / m, sz / m];
  let Ixx = 0, Iyy = 0, Izz = 0;
  for (const it of items) {
    const ixx = it.shell ? it.m * it.r * it.r : (it.m * it.r * it.r) / 2;
    const iperp = it.shell ? it.m * (it.r * it.r / 2 + (it.L * it.L) / 12) : it.m * (it.r * it.r / 4 + (it.L * it.L) / 12);
    const dx = it.x - cg[0];
    const dy = it.y - cg[1];
    const dz = it.z - cg[2];
    Ixx += ixx + it.m * (dy * dy + dz * dz);
    Iyy += iperp + it.m * (dx * dx + dz * dz);
    Izz += iperp + it.m * (dx * dx + dy * dy);
  }
  return { mass: m, cg, I: [Ixx, Iyy, Izz] };
}
