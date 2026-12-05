/**
 * The launch scene is drawn in a local east-up-south frame centred on the pad (three.js: x east, y up,
 * z south), in metres. Simulation positions are Earth-fixed (ECEF); these helpers convert in float64, so
 * nothing jitters even 2,000 km downrange.
 */
import * as THREE from 'three';
import { enuAxes, geodeticToEcef, type Q, type V3 } from '../sim/ascent/frames';
import { PADS, type PadId } from '../sim/ascent/vehicles';
import { gmst } from '../sim/core/time';
import { sunPosition } from '../sim/orbit/sun';

export const enu = {
  pad: 'lc39b' as PadId,
  latDeg: PADS.lc39b.latDeg,
  lonDeg: PADS.lc39b.lonDeg,
  origin: [0, 0, 0] as V3,
  east: [0, 1, 0] as V3,
  north: [0, 0, 1] as V3,
  up: [1, 0, 0] as V3,
  /** ECEF → scene rotation. */
  q: new THREE.Quaternion(),
  /** ECEF → scene transform (rotation + translation), for Earth-fixed meshes. */
  m: new THREE.Matrix4(),
  /** Earth centre in scene coordinates. */
  center: new THREE.Vector3(),
};

export function setPad(pad: PadId) {
  const p = PADS[pad];
  const ax = enuAxes(p.latDeg, p.lonDeg);
  enu.pad = pad;
  enu.latDeg = p.latDeg;
  enu.lonDeg = p.lonDeg;
  enu.origin = geodeticToEcef(p.latDeg, p.lonDeg, p.heightM);
  enu.east = ax.east;
  enu.north = ax.north;
  enu.up = ax.up;
  const rot = new THREE.Matrix4().set(
    ax.east[0], ax.east[1], ax.east[2], 0,
    ax.up[0], ax.up[1], ax.up[2], 0,
    -ax.north[0], -ax.north[1], -ax.north[2], 0,
    0, 0, 0, 1,
  );
  enu.q.setFromRotationMatrix(rot);
  const o = enu.origin;
  const t = new THREE.Vector3(-o[0], -o[1], -o[2]).applyMatrix4(rot);
  enu.m.copy(rot).setPosition(t);
  enu.center.copy(t);
}
setPad('lc39b');

/** ECEF point → scene. */
export function toScene(p: V3, out = new THREE.Vector3()): THREE.Vector3 {
  const dx = p[0] - enu.origin[0];
  const dy = p[1] - enu.origin[1];
  const dz = p[2] - enu.origin[2];
  return out.set(
    enu.east[0] * dx + enu.east[1] * dy + enu.east[2] * dz,
    enu.up[0] * dx + enu.up[1] * dy + enu.up[2] * dz,
    -(enu.north[0] * dx + enu.north[1] * dy + enu.north[2] * dz),
  );
}

/** ECEF direction → scene. */
export function dirToScene(d: V3, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(
    enu.east[0] * d[0] + enu.east[1] * d[1] + enu.east[2] * d[2],
    enu.up[0] * d[0] + enu.up[1] * d[1] + enu.up[2] * d[2],
    -(enu.north[0] * d[0] + enu.north[1] * d[1] + enu.north[2] * d[2]),
  );
}

/** Rocket meshes are modelled y-up; the simulation's body x is the nose. model x→body z, y→body x, z→body y. */
export const MODEL_TO_BODY = new THREE.Quaternion().setFromRotationMatrix(
  new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)),
);

const tmpQ = new THREE.Quaternion();
/** Body→ECEF attitude → scene quaternion for a y-up mesh. */
export function attitudeToScene(q: Q, out = new THREE.Quaternion()): THREE.Quaternion {
  tmpQ.set(q[1], q[2], q[3], q[0]);
  return out.copy(enu.q).multiply(tmpQ).multiply(MODEL_TO_BODY);
}

/** A body-frame point (x along the nose) → mesh-local y-up coordinates. */
export const bodyToModel = (x: number, y: number, z: number): [number, number, number] => [z, x, y];

/** Sun direction in the scene at a UTC time. */
export function sunDirScene(utcMs: number, out = new THREE.Vector3()): THREE.Vector3 {
  const t = (utcMs / 86_400_000 + 2_440_587.5 - 2_451_545.0) * 86_400 + 69.184;
  const s = sunPosition(t);
  const g = gmst(t);
  const c = Math.cos(-g);
  const sn = Math.sin(-g);
  const ecef: V3 = [c * s.x - sn * s.y, sn * s.x + c * s.y, s.z];
  return dirToScene(ecef, out).normalize();
}
