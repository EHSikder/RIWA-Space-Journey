import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { R_EARTH, R_MOON } from '../sim/core/constants';
import { frame, KM } from './frame';

/**
 * Shared camera exposure, multiplied into every body/sky shader. All bodies are lit with physically
 * consistent albedos (Earth surface ~0.07–0.3, Moon ~0.12), so like a real eye or camera the exposure
 * opens up when the dark Moon fills the view and closes down when bright, cloudy Earth does.
 */
export const exposure = { value: 1 };

/** Radiance factor for a white Lambertian surface facing the Sun (sets the base scene exposure). */
export const SURFACE_SUN = 2.4;

const coverage = (camera: THREE.Camera, center: THREE.Vector3, radiusKm: number, halfFov: number) => {
  const d = camera.position.distanceTo(center);
  if (d <= radiusKm) return 1;
  const a = Math.asin(radiusKm / d);
  return Math.min(1, (a / halfFov) ** 2);
};

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function AutoExposure() {
  useFrame(({ camera }, delta) => {
    const halfFov = ((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360;
    const moon = coverage(camera, frame.moon, R_MOON * KM, halfFov);
    const earth = coverage(camera, frame.earth, R_EARTH * KM, halfFov);
    const target = 1 + 1.6 * smoothstep(0.02, 0.5, moon) * (1 - smoothstep(0.02, 0.3, earth));
    exposure.value += (target - exposure.value) * Math.min(1, delta * 2);
  });
  return null;
}
