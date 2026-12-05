import { Billboard } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AU, R_SUN } from '../sim/core/constants';
import { useUi } from '../state/store';
import { exposure } from './exposure';
import { frame, KM } from './frame';
import { glowFragment, glowVertex, starsFragment, starsVertex } from './shaders';
import { q, useBodyTextures } from './textures';

/** Real star field (NASA Deep Star Maps), always centred on the camera. */
export function Stars() {
  const quality = useUi((s) => s.quality);
  const tex = useBodyTextures({ stars: [q(quality, 'stars'), 'srgb'] });
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: starsVertex,
        fragmentShader: starsFragment,
        uniforms: { uStars: { value: tex.stars }, uIntensity: { value: 1.6 }, uExposure: exposure },
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
      }),
    [tex],
  );
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(({ camera }) => mesh.current?.position.copy(camera.position));
  return (
    <mesh ref={mesh} material={material} renderOrder={-1000} frustumCulled={false} scale={1e7}>
      <sphereGeometry args={[1, 96, 48]} />
    </mesh>
  );
}

const SUN_DISTANCE_KM = AU * KM;
const SUN_RADIUS_KM = R_SUN * KM;

/** The Sun at its true distance and angular size (0.53°), bright enough to bloom. */
export function Sun() {
  const group = useRef<THREE.Group>(null);
  const light = useRef<THREE.DirectionalLight>(null);
  const glow = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: glowVertex,
        fragmentShader: glowFragment,
        uniforms: {
          uColor: { value: new THREE.Color(1.0, 0.9, 0.75).multiplyScalar(6) },
          uCoreFraction: { value: 1 / 30 },
          uExposure: exposure,
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );
  useFrame(() => {
    group.current?.position.copy(frame.sunDir).multiplyScalar(SUN_DISTANCE_KM);
    light.current?.position.copy(frame.sunDir).multiplyScalar(1e5);
  });
  return (
    <>
      <directionalLight ref={light} intensity={3} />
      <ambientLight intensity={0.03} />
      <group ref={group}>
        <mesh>
          <sphereGeometry args={[SUN_RADIUS_KM, 32, 16]} />
          <meshBasicMaterial color={new THREE.Color(1, 0.97, 0.92).multiplyScalar(40)} toneMapped={false} />
        </mesh>
        <Billboard>
          <mesh material={glow}>
            <planeGeometry args={[SUN_RADIUS_KM * 60, SUN_RADIUS_KM * 60]} />
          </mesh>
        </Billboard>
      </group>
    </>
  );
}
