/**
 * The rollout in the launch-site scene: where the stack is while Crawler-Transporter 2, the
 * transporter-erector or Vulcan's rail platform brings it to the pad, and that ground equipment itself.
 * Once the rollout is over the equipment stays where it ended: the launcher on its pad mounts (drawn by
 * the pad), the erector raised beside the rocket (leaning back a little for launch), the platform at the pad.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { BASE_HEIGHT, type AscentSim } from '../../sim/ascent/flight';
import type { LaunchVehicleId } from '../../sim/design/catalog';
import { attitudeToScene, toScene } from '../frame';
import { launch, useLaunch } from '../launchState';
import { pathAt, rolloutPath, type RolloutState } from '../rollout';
import { env } from './env';
import { Crawler, CRAWLER_DECK, LaunchPlatform, ML_PEDESTAL, MobileLauncher, TeCarriage, TransporterErector } from './Gse';

const DEG = Math.PI / 180;
const Y = new THREE.Vector3(0, 1, 0);
/** Launcher base above the crawlerway while it is carried: the JEL cylinders lift it clear of the pad mounts. */
const ML_CARRY = CRAWLER_DECK + 1.3;
/** The final metres onto the level pad deck, where the ramp's pitch fades out. */
const LEVEL_IN = 20;
/** The erector leans back from the rocket for launch. */
const TE_LEAN = 1.5;
/** The erector's carriage runs under the strongback, which lies 7.5 m off the rocket axis. */
const TE_CARRIAGE_H = BASE_HEIGHT - 9.5;

export interface RolloutPose {
  /** Rocket model origin (the vehicle base) and attitude. */
  rocketPos: THREE.Vector3;
  rocketQuat: THREE.Quaternion;
  /** The launcher, the erector or the platform. */
  carrierPos: THREE.Vector3;
  carrierQuat: THREE.Quaternion;
  /** What runs on the ground: the crawler or the erector's carriage. */
  basePos: THREE.Vector3;
  baseQuat: THREE.Quaternion;
}

export const newRolloutPose = (): RolloutPose => ({
  rocketPos: new THREE.Vector3(), rocketQuat: new THREE.Quaternion(),
  carrierPos: new THREE.Vector3(), carrierQuat: new THREE.Quaternion(),
  basePos: new THREE.Vector3(), baseQuat: new THREE.Quaternion(),
});

const padPos = new THREE.Vector3();
const padQuat = new THREE.Quaternion();
const qYaw = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const rightF = new THREE.Vector3();
const off = new THREE.Vector3();
const euler = new THREE.Euler();
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Where everything is at this point of the rollout; `r` null means it is over and everything is at the
 * pad. The carrier turns with the path and keeps the stack in the same place on it as at the pad, so the
 * last frame of the rollout is exactly the pad pose the flight starts from.
 */
export function rolloutPose(sim: AscentSim, r: RolloutState | null, out: RolloutPose, teLean = 0): RolloutPose {
  const path = r?.path ?? rolloutPath(sim.stack.vehicle.id as LaunchVehicleId);
  const p0 = sim.pose();
  toScene(p0.origin, padPos);
  attitudeToScene(p0.q, padQuat);
  const s = r ? r.s : path.length;
  const at = pathAt(path, s);
  const end = pathAt(path, path.length);
  const slope = r && r.phase === 'drive' ? at.slope * Math.min(1, (path.length - s) / LEVEL_IN) : 0;
  const lat = r ? r.lateral : 0;
  // right of the direction of travel: (cos h, 0, sin h)
  const gx = at.x + Math.cos(at.heading) * lat;
  const gz = at.z + Math.sin(at.heading) * lat;
  qYaw.setFromAxisAngle(Y, wrap(end.heading - at.heading));
  rightF.set(Math.cos(end.heading), 0, Math.sin(end.heading));
  euler.set(slope, -at.heading, 0, 'YXZ');
  out.baseQuat.setFromEuler(euler);
  out.basePos.set(gx, at.y, gz);

  if (path.kind === 'te') {
    // the hinge is the vehicle base, carried at its pad height; the rocket lies nose-back until raised
    const erect = r ? r.erect : 90;
    out.carrierPos.set(padPos.x + gx - end.x, padPos.y + at.y - end.y, padPos.z + gz - end.z);
    out.rocketPos.copy(out.carrierPos);
    out.rocketQuat.copy(qYaw).multiply(qb.setFromAxisAngle(rightF, (90 - erect) * DEG + slope)).multiply(padQuat);
    // the erector's own frame (strongback on −z): on the side it came from, leaning back for launch
    out.carrierQuat.copy(qYaw).multiply(qb.setFromAxisAngle(rightF, (90 - erect + teLean) * DEG + slope)).multiply(qb.setFromAxisAngle(Y, Math.PI - end.heading));
    out.basePos.set(out.carrierPos.x, at.y, out.carrierPos.z);
    return out;
  }
  if (path.kind === 'crawler') {
    const setDown = r ? r.setDown : 1;
    // the JEL cylinders keep the launcher level; what is left over is the stack's tilt
    out.carrierQuat.copy(qYaw).multiply(qb.setFromAxisAngle(rightF, (r ? r.tilt : 0) * DEG));
    out.carrierPos.set(gx, at.y + ML_CARRY + (ML_PEDESTAL - ML_CARRY) * setDown, gz);
    off.set(padPos.x - end.x, padPos.y - (end.y + ML_PEDESTAL), padPos.z - end.z);
  } else {
    // the rail platform follows the grade
    out.carrierQuat.copy(qYaw).multiply(qb.setFromAxisAngle(rightF, slope));
    out.carrierPos.set(gx, at.y, gz);
    off.set(padPos.x - end.x, padPos.y - end.y, padPos.z - end.z);
  }
  out.rocketPos.copy(out.carrierPos).add(off.applyQuaternion(out.carrierQuat));
  out.rocketQuat.copy(out.carrierQuat).multiply(padQuat);
  return out;
}

const tmpPose = newRolloutPose();
/** The rocket's scene pose: on its carrier during the rollout, otherwise where the flight puts it. */
export function vehiclePose(sim: AscentSim, pos: THREE.Vector3, quat: THREE.Quaternion): void {
  if (launch.roll) {
    rolloutPose(sim, launch.roll, tmpPose);
    pos.copy(tmpPose.rocketPos);
    quat.copy(tmpPose.rocketQuat);
    return;
  }
  const p = sim.pose();
  toScene(p.origin, pos);
  attitudeToScene(p.q, quat);
}

/** JEL cylinders at the crawler's four truck corners. */
const JACKS: [number, number][] = [[-13.5, -15], [13.5, -15], [-13.5, 15], [13.5, 15]];
const inv = new THREE.Matrix4();
const corner = new THREE.Vector3();

/** The ground equipment that brings the stack and stays with it at the pad. */
export function LaunchGse({ sim }: { sim: AscentSim }) {
  const kind = useMemo(() => rolloutPath(sim.stack.vehicle.id as LaunchVehicleId).kind, [sim]);
  const carrier = useRef<THREE.Group>(null);
  const base = useRef<THREE.Group>(null);
  const jacks = useRef<(THREE.Mesh | null)[]>([]);
  const pose = useMemo(newRolloutPose, []);
  const jackMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c8ccd0', metalness: 0.8, roughness: 0.3 }), []);
  const L = sim.stack.length;

  useFrame(() => {
    const r = launch.roll;
    const stage = useLaunch.getState().stage;
    // the erector backs off a degree and a half once the count is running
    const lean = !r && (stage === 'count' || stage === 'flight') ? TE_LEAN * THREE.MathUtils.clamp((env.t + 40) / 15, 0, 1) : 0;
    rolloutPose(sim, r, pose, lean);
    const c = carrier.current;
    const b = base.current;
    if (!c || !b) return;
    c.position.copy(pose.carrierPos);
    c.quaternion.copy(pose.carrierQuat);
    b.position.copy(pose.basePos);
    b.quaternion.copy(pose.baseQuat);
    if (kind !== 'crawler') return;
    // after the rollout the launcher belongs to the pad and the crawler has gone back to its park site
    c.visible = b.visible = !!r;
    if (!r) return;
    c.updateMatrixWorld();
    b.updateMatrixWorld();
    inv.copy(c.matrixWorld).invert();
    JACKS.forEach(([x, z], i) => {
      const j = jacks.current[i];
      if (!j) return;
      // the gap between the crawler's deck and the launcher's underside at this corner
      corner.set(x, CRAWLER_DECK, z).applyMatrix4(b.matrixWorld).applyMatrix4(inv);
      const gap = Math.max(0.05, -corner.y);
      j.position.set(x, CRAWLER_DECK + gap / 2, z);
      j.scale.set(1, gap, 1);
    });
  });

  return (
    <>
      <group ref={base}>
        {kind === 'crawler' && (
          <>
            <Crawler />
            {JACKS.map((_, i) => (
              <mesh key={i} ref={(el) => { jacks.current[i] = el; }} material={jackMat}>
                <cylinderGeometry args={[0.7, 0.7, 1, 12]} />
              </mesh>
            ))}
          </>
        )}
        {kind === 'te' && <TeCarriage length={L * 0.8} height={TE_CARRIAGE_H} />}
      </group>
      <group ref={carrier}>
        {kind === 'crawler' && <MobileLauncher stack={sim.stack} />}
        {kind === 'te' && <TransporterErector length={L * 0.95} />}
        {kind === 'rail' && <LaunchPlatform />}
      </group>
    </>
  );
}
