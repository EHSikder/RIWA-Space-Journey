import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MU_EARTH, R_EARTH, R_MOON } from '../sim/core/constants';
import { formatDuration, formatUtc, gmst } from '../sim/core/time';
import { angleBetween, norm, normalize, sub } from '../sim/core/vec3';
import { stateToElements } from '../sim/orbit/kepler';
import { nodeMagnitude } from '../sim/orbit/propagate';
import { sunPosition } from '../sim/orbit/sun';
import { useUi, WARP_LEVELS } from '../state/store';
import { currentPath, refreshPath, sandbox } from '../state/world';
import { frame, KM } from './frame';

const basis = new THREE.Matrix4();
const ax = new THREE.Vector3();
const ay = new THREE.Vector3();
const az = new THREE.Vector3();
let telemetryClock = 0;

/** Advances the simulation and publishes the frame state. Must be mounted before the bodies. */
export function SimDriver() {
  useFrame((_, delta) => {
    const ui = useUi.getState();
    const dtReal = Math.min(delta, 0.1);

    // Drop out of time warp ahead of a planned burn (≈3 real seconds of warning).
    if (sandbox.node && !ui.paused) {
      const toNode = sandbox.node.t - sandbox.t;
      if (toNode > 0 && toNode < ui.warp * 3 && ui.warp > 1) {
        const lower = [...WARP_LEVELS].reverse().find((w) => w < ui.warp && w * 3 <= toNode) ?? 1;
        ui.setWarp(lower);
      }
    }
    const hadNode = sandbox.node !== null;
    if (!ui.paused) sandbox.advanceTo(sandbox.t + dtReal * useUi.getState().warp);
    if (hadNode && sandbox.node === null) refreshPath(true);

    const t = sandbox.t;
    const moonPos = sandbox.moon.position(t);
    const probePos = sandbox.probePosition();
    const origin = ui.focus === 'moon' ? moonPos : ui.focus === 'probe' ? probePos : { x: 0, y: 0, z: 0 };
    frame.origin = origin;
    frame.earth.set(-origin.x * KM, -origin.y * KM, -origin.z * KM);
    frame.moon.set((moonPos.x - origin.x) * KM, (moonPos.y - origin.y) * KM, (moonPos.z - origin.z) * KM);
    frame.probe.set((probePos.x - origin.x) * KM, (probePos.y - origin.y) * KM, (probePos.z - origin.z) * KM);
    const sun = sunPosition(t);
    const sunDir = normalize(sun);
    frame.sunDir.set(sunDir.x, sunDir.y, sunDir.z);
    frame.earthRotation = gmst(t);
    const axes = sandbox.moon.bodyAxes(t);
    ax.set(axes.x.x, axes.x.y, axes.x.z);
    ay.set(axes.y.x, axes.y.y, axes.y.z);
    az.set(axes.z.x, axes.z.y, axes.z.z);
    frame.moonQuaternion.setFromRotationMatrix(basis.makeBasis(ax, ay, az));

    refreshPath(false);

    telemetryClock += dtReal;
    if (telemetryClock < 0.2) return;
    telemetryClock = 0;
    const v = sandbox.probeVelocity();
    const el = stateToElements(MU_EARTH, probePos, v);
    const path = currentPath();
    const node = sandbox.node;
    ui.setTelemetry({
      utc: formatUtc(t),
      earthMoonKm: norm(moonPos) * KM,
      sunElongationDeg: (angleBetween(moonPos, sun) * 180) / Math.PI,
      probeAltitudeKm: (norm(probePos) - R_EARTH) * KM,
      probeSpeed: norm(v),
      probeApogeeKm: el.e < 1 ? (el.ra - R_EARTH) * KM : null,
      probePerigeeKm: (el.rp - R_EARTH) * KM,
      probeMoonKm: (norm(sub(probePos, moonPos)) - R_MOON) * KM,
      nodeCountdown: node ? formatDuration(node.t - t) : null,
      nodeDv: node ? nodeMagnitude(node) : null,
      closestMoonAltKm: path?.closestMoon ? (path.closestMoon.distance - R_MOON) * KM : null,
      closestMoonIn: path?.closestMoon ? formatDuration(path.closestMoon.t - t) : null,
      impact: sandbox.impact ? `Impact on the ${sandbox.impact.body === 'earth' ? 'Earth' : 'Moon'}` : null,
    });
  }, -10);
  return null;
}
