import * as THREE from 'three';

/**
 * Per-frame render state shared by scene components. Written once per frame by SimDriver (which runs
 * first), read by every body. Positions are kilometres relative to the floating origin (the focused body),
 * computed from float64 simulation positions so nothing jitters at Earth–Moon distances.
 */
export const frame = {
  /** Floating origin in simulation metres (Earth-centred inertial). */
  origin: { x: 0, y: 0, z: 0 },
  earth: new THREE.Vector3(),
  moon: new THREE.Vector3(),
  probe: new THREE.Vector3(),
  sunDir: new THREE.Vector3(1, 0, 0),
  /** Earth rotation angle (Greenwich mean sidereal time), radians. */
  earthRotation: 0,
  /** Moon body orientation (x: mean sub-Earth point, z: spin axis). */
  moonQuaternion: new THREE.Quaternion(),
};

export const KM = 1 / 1000;
