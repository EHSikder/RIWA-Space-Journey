import { Html, Line } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { EARTH_MOON_DISTANCE, R_EARTH, R_MOON } from '../sim/core/constants';
import { useUi } from '../state/store';
import { currentPath, sandbox } from '../state/world';
import { frame, KM } from './frame';

/** Test probe: a small real-scale body (~3 m) plus a constant-size marker visible from anywhere. */
export function Probe() {
  const group = useRef<THREE.Group>(null);
  const marker = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    return g;
  }, []);
  useFrame(() => group.current?.position.copy(frame.probe));
  return (
    <group ref={group}>
      <mesh>
        <cylinderGeometry args={[0.0015, 0.0015, 0.003, 24]} />
        <meshStandardMaterial color="#d8dde6" metalness={0.6} roughness={0.35} />
      </mesh>
      <points geometry={marker}>
        <pointsMaterial color="#5ad1ff" size={7} sizeAttenuation={false} depthTest={false} />
      </points>
      <Html center style={{ pointerEvents: 'none' }}>
        <div className="body-label probe-label">PROBE</div>
      </Html>
    </group>
  );
}

/** Predicted trajectory (cyan before the maneuver node, amber after) and the Moon's orbit. */
export function Trajectories() {
  const version = useUi((s) => s.pathVersion);
  const group = useRef<THREE.Group>(null);
  const node = useRef<THREE.Mesh>(null);

  const lines = useMemo(() => {
    const path = currentPath();
    if (!path) return null;
    const pts = Array.from(path.pointsKm);
    // point maneuverIndex-1 is the burn point; it starts the amber segment and ends the cyan one
    const split = path.maneuverIndex > 0 ? path.maneuverIndex * 3 : pts.length;
    const before = pts.slice(0, split);
    const after = split < pts.length ? pts.slice(split - 3) : [];
    return { before, after, node: split < pts.length ? pts.slice(split - 3, split) : null };
  }, [version]);

  const moonOrbit = useMemo(() => {
    const pts: number[] = [];
    const n = sandbox.moon.orbitNormal;
    const x = new THREE.Vector3(1, 0, 0).cross(new THREE.Vector3(n.x, n.y, n.z)).normalize();
    const y = new THREE.Vector3(n.x, n.y, n.z).cross(x).normalize();
    const r = EARTH_MOON_DISTANCE * KM;
    for (let i = 0; i <= 360; i++) {
      const a = (i / 360) * Math.PI * 2;
      pts.push(r * (x.x * Math.cos(a) + y.x * Math.sin(a)), r * (x.y * Math.cos(a) + y.y * Math.sin(a)), r * (x.z * Math.cos(a) + y.z * Math.sin(a)));
    }
    return pts;
  }, []);

  // Lines are stored Earth-centred; shift the whole group by the floating origin.
  useFrame(() => group.current?.position.copy(frame.earth));

  return (
    <group ref={group}>
      <Line points={moonOrbit} color="#3d4a63" lineWidth={1} transparent opacity={0.55} />
      {lines && lines.before.length >= 6 && <Line points={lines.before} color="#5ad1ff" lineWidth={1.6} />}
      {lines && lines.after.length >= 6 && <Line points={lines.after} color="#ffb547" lineWidth={1.6} />}
      {lines?.node && (
        <mesh ref={node} position={lines.node as [number, number, number]}>
          <sphereGeometry args={[60, 16, 8]} />
          <meshBasicMaterial color="#ffb547" toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

const toBody = new THREE.Vector3();
const toOther = new THREE.Vector3();

/** A label is useful only while the body looks small and is not hidden behind the other body. */
function labelVisible(
  camera: THREE.Camera, center: THREE.Vector3, radius: number, other: THREE.Vector3, otherRadius: number,
): boolean {
  toBody.copy(center).sub(camera.position);
  const d = toBody.length();
  if (d < radius || Math.asin(radius / d) > 0.05) return false;
  toOther.copy(other).sub(camera.position);
  const dOther = toOther.length();
  if (dOther >= d || dOther < otherRadius) return true;
  return toBody.angleTo(toOther) > Math.asin(otherRadius / dOther);
}

/** Name tags for Earth and Moon. */
export function BodyLabels() {
  const earth = useRef<THREE.Group>(null);
  const moon = useRef<THREE.Group>(null);
  const earthTag = useRef<HTMLDivElement>(null);
  const moonTag = useRef<HTMLDivElement>(null);
  useFrame(({ camera }) => {
    earth.current?.position.copy(frame.earth);
    moon.current?.position.copy(frame.moon);
    const re = R_EARTH * KM;
    const rm = R_MOON * KM;
    if (earthTag.current)
      earthTag.current.style.opacity = labelVisible(camera, frame.earth, re, frame.moon, rm) ? '1' : '0';
    if (moonTag.current)
      moonTag.current.style.opacity = labelVisible(camera, frame.moon, rm, frame.earth, re) ? '1' : '0';
  });
  return (
    <>
      <group ref={earth}>
        <Html center style={{ pointerEvents: 'none' }}>
          <div ref={earthTag} className="body-label">EARTH</div>
        </Html>
      </group>
      <group ref={moon}>
        <Html center style={{ pointerEvents: 'none' }}>
          <div ref={moonTag} className="body-label">MOON</div>
        </Html>
      </group>
    </>
  );
}
