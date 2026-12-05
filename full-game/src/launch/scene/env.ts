/**
 * Shared per-frame environment of the launch scene: the Sun, the planet, the exposure, and the vehicle's
 * pose in scene coordinates. Written once per frame by the driver; uniforms are shared by reference.
 */
import * as THREE from 'three';
import { atmosphere } from '../../sim/ascent/atmosphere';
import { enu } from '../frame';

export const uni = {
  uCenter: { value: enu.center.clone() },
  uRadius: { value: 6_373_000 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  /** Sky radiance scale (single scattering) and the direct sunlight on surfaces (matches the scene's sun light). */
  uSunIntensity: { value: 22 },
  uSunE: { value: 3.2 },
  uStars: { value: 0 },
  uExposure: { value: 1 },
  uTime: { value: 0 },
};

export const env = {
  /** Sun colour after the atmosphere (at the camera), 0–1. */
  sunColor: new THREE.Color(1, 1, 1),
  /** Sky ambient colour. */
  ambient: new THREE.Color(0.3, 0.35, 0.45),
  /** Camera altitude (m). */
  cameraAlt: 0,
  /** Body origin and nose direction of the vehicle in the scene (for cameras and effects). */
  rocketPos: new THREE.Vector3(0, 12, 0),
  rocketQuat: new THREE.Quaternion(),
  rocketAxis: new THREE.Vector3(0, 1, 0),
  rocketVel: new THREE.Vector3(),
  /** Total thrust (N) and the solid-motor share. */
  thrust: 0,
  solidThrust: 0,
  /** Brightest plume point (for lighting). */
  glowPos: new THREE.Vector3(0, 0, 0),
  /** Ambient pressure ratio p / p₀ at the vehicle. */
  pressure: 1,
  /** Dynamic pressure (Pa) and Mach at the vehicle. */
  q: 0,
  mach: 0,
  /** Mission elapsed time. */
  t: -40,
  /** Night factor: 0 = day, 1 = night at the pad. */
  night: 0,
};

const BETA_R = [5.802e-6, 13.558e-6, 33.1e-6];
const BETA_M_EXT = 4.4e-6;

/** Sun colour reaching a point at altitude h (m) with the Sun at elevation `el` (rad): Chapman-style air mass. */
export function sunColorAt(h: number, el: number, out: THREE.Color): THREE.Color {
  const R = 6_373_000;
  // horizon dip below 0 when high up
  const dip = Math.acos(Math.min(1, R / (R + Math.max(0, h))));
  if (el < -dip - 0.01) return out.setRGB(0, 0, 0);
  // air mass (Kasten & Young 1989), measured from the local horizon of a high observer
  const elDeg = Math.max(-0.5, ((el + dip) * 180) / Math.PI);
  const airMass = Math.min(40, 1 / (Math.sin((elDeg * Math.PI) / 180) + 0.505_72 * Math.pow(elDeg + 6.079_95, -1.6364)));
  const path = (H: number) => H * Math.exp(-Math.max(0, h) / H) * airMass;
  const odR = path(8000);
  const odM = path(1200);
  const t = BETA_R.map((b) => Math.exp(-(b * odR + BETA_M_EXT * odM)));
  return out.setRGB(t[0], t[1], t[2]);
}

/** Air at the camera, for fog density. */
export function airDensityRatio(h: number): number {
  return atmosphere(Math.max(0, h)).density / 1.225;
}
