import * as THREE from 'three';
import { cmGeom, smGeom } from '../../game/ait/geometry';
import { mountOf, toModule, type Ait } from '../../game/ait/engine';
import type { ItemDef, Mount, Plan, Vec3 } from '../../game/ait/types';
import type { Design } from '../../sim/design/design';
import { isTestSite, type Site } from '../../game/ait/campaign';
import { PALLETS, TEST_SITES, type Pallet } from '../layout';
import { isHorizontal, stackLocOrigin } from '../siteLayout';
import { CM_STAND, SM_STAND } from './stands';

/** Where things are in the world: module origins, item frames, points, pallets. */

/** Live crew-module origin while it hangs on the crane, and the stack's origin while it is being moved. */
export const live = { cm: null as Vec3 | null, sm: null as Vec3 | null, siteLift: false };

/** Where the integrated stack is (set by the world from the test campaign). */
export const stackPose = { site: 'stand' as Site };

/** Service-module origin at a site: the SM stand, a test fixture in the test wing, or a launch-site building. */
export function siteOrigin(site: Site): Vec3 {
  if (site === 'stand') return [SM_STAND.x, SM_STAND.deck, SM_STAND.z];
  if (isTestSite(site)) {
    const t = TEST_SITES[site];
    return [t.x, SM_STAND.deck, t.z];
  }
  return stackLocOrigin(site);
}

/**
 * The stack's orientation: upright, except in the Falcon Heavy hangar where the spacecraft lies on its
 * side (module +y along world +x), as the rocket does on its transporter-erector.
 */
export const STACK_HORIZONTAL = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
export const stackHorizontal = () => isHorizontal(stackPose.site);

const tmpV = new THREE.Vector3();
/** Turns a point given relative to the stack pivot (the SM origin) into the world, applying the stack's orientation. */
function fromPivot(rel: Vec3): Vec3 {
  const o = smOrigin();
  if (!stackHorizontal()) return [o[0] + rel[0], o[1] + rel[1], o[2] + rel[2]];
  tmpV.set(rel[0], rel[1], rel[2]).applyQuaternion(STACK_HORIZONTAL);
  return [o[0] + tmpV.x, o[1] + tmpV.y, o[2] + tmpV.z];
}

export const RAISE_HEIGHT = 3.2;

export function smOrigin(): Vec3 {
  return live.sm ?? siteOrigin(stackPose.site);
}

/** Crew-module origin for a given location (stand, raised over its stand, mated on the stack). */
export function cmOriginAt(loc: Ait['cm'], design: Design): Vec3 {
  if (loc === 'stack') {
    const g = smGeom(design), c = cmGeom(design);
    const o = smOrigin();
    return [o[0], o[1] + g.L + g.adapterH + c.shieldT, o[2]];
  }
  return [CM_STAND.x, CM_STAND.top + (loc === 'raised' ? RAISE_HEIGHT : 0), CM_STAND.z];
}

export function cmOrigin(ait: Ait, design: Design): Vec3 {
  return live.cm ?? cmOriginAt(ait.cm, design);
}

export const moduleOrigin = (d: ItemDef, ait: Ait, design: Design): Vec3 => (d.module === 'sm' ? smOrigin() : cmOrigin(ait, design));

/**
 * The frame an item sits in: its mount in its module. RELAY-1 rides on the deployer's face; the heat
 * shield stays on its stand while the crew module hangs above it.
 */
export function itemFrame(plan: Plan, ait: Ait, design: Design, d: ItemDef, mountOverride?: Mount | null): { origin: Vec3; mount: Mount } | null {
  let mount = mountOverride ?? mountOf(d, ait.items[d.id]);
  if (d.kind === 'relaySat') {
    const dep = plan.byId['sm.depl'];
    const dm = dep && mountOf(dep, ait.items[dep.id]);
    if (!dm) return null;
    mount = { ...dm, id: 'onDeployer', pos: toModule(dm, [0.45, 0, 0]) };
  }
  if (!mount) return null;
  let origin = moduleOrigin(d, ait, design);
  if (d.kind === 'heatShield' && ait.cm === 'raised' && !live.cm) origin = cmOriginAt('stand', design);
  return { origin, mount };
}

/** World position of an item-local point. */
export function worldPoint(origin: Vec3, mount: Mount, p: Vec3): Vec3 {
  const m = toModule(mount, p);
  if (!stackHorizontal()) return [origin[0] + m[0], origin[1] + m[1], origin[2] + m[2]];
  const o = smOrigin();
  return fromPivot([origin[0] - o[0] + m[0], origin[1] - o[1] + m[1], origin[2] - o[2] + m[2]]);
}

/** World direction of an item-local normal. */
export function worldDir(mount: Mount, n: Vec3): Vec3 {
  const c = Math.cos(mount.rotY), s = Math.sin(mount.rotY);
  const d: Vec3 = [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
  if (!stackHorizontal()) return d;
  tmpV.set(d[0], d[1], d[2]).applyQuaternion(STACK_HORIZONTAL);
  return [tmpV.x, tmpV.y, tmpV.z];
}

export function frameMatrix(origin: Vec3, mount: Mount, target = new THREE.Matrix4()): THREE.Matrix4 {
  target.makeRotationY(mount.rotY);
  if (!stackHorizontal()) {
    target.setPosition(origin[0] + mount.pos[0], origin[1] + mount.pos[1], origin[2] + mount.pos[2]);
    return target;
  }
  const o = smOrigin();
  const p = fromPivot([origin[0] - o[0] + mount.pos[0], origin[1] - o[1] + mount.pos[1], origin[2] - o[2] + mount.pos[2]]);
  target.premultiply(new THREE.Matrix4().makeRotationFromQuaternion(STACK_HORIZONTAL));
  target.setPosition(p[0], p[1], p[2]);
  return target;
}

// ------------------------------------------------------------------ receiving pallets
/** Crane parts too wide for a small pallet. */
export function needsLargePallet(d: ItemDef): boolean {
  const x = d.dims as Record<string, number>;
  switch (d.kind) {
    case 'bulkhead': case 'ring': case 'adapter': case 'vessel': case 'heatShield': case 'las': case 'cover': case 'relaySat': return true;
    case 'engine': return x.exitR > 1.0;
    case 'hga': return x.D > 2.6;
    default: return false;
  }
}

/** Pallet for each crane part waiting in Receiving (kept in item state, assigned on delivery). */
export function freePallet(d: ItemDef, slots: Record<string, string>): Pallet | null {
  const used = new Set(Object.values(slots));
  const large = needsLargePallet(d);
  return PALLETS.find((p) => !used.has(p.id) && (large ? p.size >= 5 : p.size < 5)) ?? (large ? null : PALLETS.find((p) => !used.has(p.id)) ?? null);
}

/** Top of a pallet deck. */
export const PALLET_TOP = 0.22;
