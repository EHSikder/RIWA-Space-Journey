/**
 * Launch cameras: fixed pad and tower cameras, a long-range tracker at the press site (auto-zoom down to
 * a 0.2° field of view), a chase camera you can drag around the vehicle, an onboard camera looking aft,
 * and the cockpit. In "Director" mode the shot follows the flight.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { AscentSim } from '../../sim/ascent/flight';
import { BASE_HEIGHT } from '../../sim/ascent/flight';
import { qFromAxes, vcross, vnorm, type V3 } from '../../sim/ascent/frames';
import { attitudeToScene, bodyToModel, toScene } from '../frame';
import { useLaunch, type CameraMode } from '../launchState';
import { env } from './env';
import { vehiclePose } from './Rollout';
import { llToXZ } from './terrainTex';

const PRESS_SITE: [number, number] = [28.5841, -80.6489];

/** Which camera the director picks for this moment of the flight. */
export function directorShot(sim: AscentSim): Exclude<CameraMode, 'auto'> {
  const t = sim.t;
  if (sim.abort) return 'chase';
  if (sim.phase === 'lost') return 'tracker';
  if (t < -2) return 'tower';
  if (t < 9) return 'pad';
  if (t < 24) return 'tower';
  const sep = sim.events.find((e) => e.kind === 'sep');
  if (!sep) return t < 100 ? 'tracker' : 'onboard';
  if (t < sep.t + 25) return 'onboard';
  const las = sim.events.find((e) => e.kind === 'las');
  if (las && t > las.t && t < las.t + 45) return 'cockpit';
  if (sim.phase === 'coast' || sim.phase === 'orbit' || sim.phase === 'prm') return 'chase';
  return Math.floor(t / 40) % 2 ? 'onboard' : 'chase';
}

const look = new THREE.Matrix4();
const v1 = new THREE.Vector3();
const q1 = new THREE.Quaternion();

export function CameraRig({ sim }: { sim: AscentSim }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const drag = useRef({ yaw: 0.8, pitch: 0.15, dist: 0, active: false, x: 0, y: 0, lookYaw: 0, lookPitch: 0 });
  const smooth = useRef(new THREE.Vector3());
  const lastMode = useRef<string>('');

  useEffect(() => {
    const el = gl.domElement;
    const down = (e: PointerEvent) => {
      drag.current.active = true;
      drag.current.x = e.clientX;
      drag.current.y = e.clientY;
    };
    const up = () => (drag.current.active = false);
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d.active) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      d.yaw -= dx * 0.005;
      d.pitch = Math.max(-1.4, Math.min(1.4, d.pitch + dy * 0.005));
      d.lookYaw = Math.max(-1.2, Math.min(1.2, d.lookYaw - dx * 0.004));
      d.lookPitch = Math.max(-0.9, Math.min(0.9, d.lookPitch - dy * 0.004));
    };
    const wheel = (e: WheelEvent) => {
      drag.current.dist = Math.max(-0.9, Math.min(6, drag.current.dist + Math.sign(e.deltaY) * 0.15));
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointermove', move);
    el.addEventListener('wheel', wheel, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointermove', move);
      el.removeEventListener('wheel', wheel);
    };
  }, [gl]);

  useFrame((_, delta) => {
    // the Astrovan ride and the pad walk run their own cameras
    const stage = useLaunch.getState().stage;
    if (stage === 'ride' || stage === 'pad') return;
    const chosen = useLaunch.getState().camera;
    const mode = chosen === 'auto' ? directorShot(sim) : chosen;
    const L = sim.stack.length;
    const origin = v1.clone();
    const q = q1.clone();
    vehiclePose(sim, origin, q);
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const center = origin.clone().addScaledVector(axis, L * 0.45);
    const a = sim.abort;
    const underChutes = !!a && (a.phase === 'main' || a.phase === 'drogue');
    if (a && (mode === 'chase' || mode === 'tracker' || mode === 'pad')) {
      toScene(sim.toEcef(a.r), center);
      // frame the canopies as well as the capsule
      if (underChutes) center.y += a.phase === 'main' ? 22 : 8;
    }
    const cut = mode !== lastMode.current;
    lastMode.current = mode;
    let fov = 50;
    camera.up.set(0, 1, 0);
    const shake = Math.min(1, env.thrust / 35e6) * (0.4 + 0.6 * Math.min(1, env.q / 25_000 + (env.solidThrust > 0 ? 0.6 : 0)));

    switch (mode) {
      case 'pad': {
        camera.position.set(-260, 3, 330);
        const d = camera.position.distanceTo(center);
        fov = THREE.MathUtils.clamp((2 * Math.atan((L * 0.85) / d) * 180) / Math.PI, 1.2, 40);
        camera.lookAt(center);
        break;
      }
      case 'tower': {
        if (sim.t < 1) {
          camera.position.set(9, BASE_HEIGHT + 34, -12);
          camera.lookAt(0, BASE_HEIGHT - 3, -1);
          fov = 58;
        } else {
          camera.position.set(8, BASE_HEIGHT + 60, -13);
          camera.lookAt(origin.clone().addScaledVector(axis, -2));
          fov = 70;
        }
        break;
      }
      case 'tracker': {
        const [x, z] = llToXZ(PRESS_SITE);
        camera.position.set(x, -9, z);
        if (cut) smooth.current.copy(center);
        smooth.current.lerp(center, Math.min(1, delta * 6));
        const d = camera.position.distanceTo(smooth.current);
        fov = THREE.MathUtils.clamp((2 * Math.atan((L * 1.6) / d) * 180) / Math.PI, 0.2, 30);
        camera.lookAt(smooth.current);
        break;
      }
      case 'chase': {
        const dist = (a ? (underChutes ? 150 : 70) : L * 1.5) * Math.exp(drag.current.dist);
        const d = drag.current;
        const localUp = center.clone().sub(new THREE.Vector3(0, -6_371_000, 0)).normalize();
        const east = new THREE.Vector3(1, 0, 0).sub(localUp.clone().multiplyScalar(localUp.x)).normalize();
        const north = new THREE.Vector3().crossVectors(localUp, east);
        const off = east.multiplyScalar(Math.cos(d.pitch) * Math.cos(d.yaw)).add(north.multiplyScalar(Math.cos(d.pitch) * Math.sin(d.yaw))).add(localUp.clone().multiplyScalar(Math.sin(d.pitch)));
        camera.position.copy(center).addScaledVector(off, dist);
        camera.up.copy(localUp);
        camera.lookAt(center);
        fov = 45;
        break;
      }
      case 'onboard': {
        // mounted on the highest stage still attached, looking aft along the vehicle
        const upper = sim.stages.find((s) => s.def.role === 'upper')!;
        const core = sim.stages.find((s) => s.def.role === 'core')!;
        const mountX = core.attached ? core.def.x1 - 3 : upper.def.x0 + 4;
        const r = (core.attached ? core.def.radius : upper.def.radius) + 0.5;
        const [mx, my, mz] = bodyToModel(mountX, 0, -r);
        const pos = new THREE.Vector3(mx, my, mz).applyQuaternion(q).add(origin);
        const outward = new THREE.Vector3(...bodyToModel(0, 0, -1)).applyQuaternion(q);
        const target = pos.clone().addScaledVector(axis, -40).addScaledVector(outward, 4);
        camera.position.copy(pos);
        camera.up.copy(outward);
        camera.lookAt(target);
        fov = 75;
        break;
      }
      case 'cockpit': {
        const sc = sim.stack;
        let pos: THREE.Vector3;
        let ax = axis;
        let quat = q;
        if (a) {
          toScene(sim.toEcef(a.r), (pos = new THREE.Vector3()));
          const ai: V3 = vnorm(a.axis);
          let side: V3 = vcross(ai, [0, 0, 1]);
          side = vnorm(Math.hypot(...side) < 1e-3 ? [1, 0, 0] : side);
          const qa = qFromAxes(ai, side, vcross(ai, side));
          quat = attitudeToScene(sim.qToEcef(qa), new THREE.Quaternion());
          ax = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
          pos.addScaledVector(ax, 1.15);
        } else {
          const [mx, my, mz] = bodyToModel(sc.cmX0 + 1.15, 0, 0.55);
          pos = new THREE.Vector3(mx, my, mz).applyQuaternion(q).add(origin);
        }
        const fwd = ax.clone();
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
        const headUp = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
        const dir = fwd.clone().applyAxisAngle(headUp, drag.current.lookYaw).applyAxisAngle(right, drag.current.lookPitch);
        camera.position.copy(pos);
        camera.up.copy(headUp);
        look.lookAt(pos, pos.clone().add(dir), headUp);
        camera.quaternion.setFromRotationMatrix(look);
        fov = 78;
        break;
      }
    }
    // vibration: the stack shakes hardest on the solids and through max-Q
    const amp = mode === 'cockpit' ? 0.006 : mode === 'onboard' ? 0.003 : mode === 'pad' || mode === 'tower' ? 0.0025 : 0;
    if (amp && shake > 0) {
      const tt = performance.now() / 1000;
      camera.rotateX(Math.sin(tt * 61) * amp * shake);
      camera.rotateY(Math.sin(tt * 47 + 1) * amp * shake);
    }
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = cut ? fov : camera.fov + (fov - camera.fov) * Math.min(1, delta * 4);
      camera.updateProjectionMatrix();
    }
    env.cameraAlt = camera.position.y + (camera.position.x ** 2 + camera.position.z ** 2) / (2 * 6_371_000);
  });
  return null;
}
