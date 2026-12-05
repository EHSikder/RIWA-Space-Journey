import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { EARTH_FLATTENING, R_EARTH } from '../sim/core/constants';
import { useUi } from '../state/store';
import { frame, KM } from './frame';
import { exposure, SURFACE_SUN } from './exposure';
import { createBodySphere } from './geometry';
import { atmosphereFragment, atmosphereVertex, earthFragment, earthVertex } from './shaders';
import { q, useBodyTextures } from './textures';

const RADIUS_KM = R_EARTH * KM;
const ATMOSPHERE_KM = RADIUS_KM + 100;

export function Earth() {
  const quality = useUi((s) => s.quality);
  const tex = useBodyTextures({
    day: [q(quality, 'earth_day'), 'srgb'],
    night: ['earth_night_4k.jpg', 'srgb'],
    clouds: [q(quality, 'earth_clouds'), 'data'],
    ocean: ['earth_ocean_4k.png', 'data'],
  });

  const geometry = useMemo(() => createBodySphere(RADIUS_KM, 512, 256), []);
  const atmosphereGeometry = useMemo(() => createBodySphere(ATMOSPHERE_KM, 192, 96), []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: earthVertex,
        fragmentShader: earthFragment,
        uniforms: {
          uDay: { value: tex.day },
          uNight: { value: tex.night },
          uClouds: { value: tex.clouds },
          uOcean: { value: tex.ocean },
          uSunDir: { value: new THREE.Vector3(1, 0, 0) },
          uSunIntensity: { value: SURFACE_SUN },
          uNightIntensity: { value: 1.6 },
          uExposure: exposure,
        },
      }),
    [tex],
  );

  const atmosphere = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: atmosphereVertex,
        fragmentShader: atmosphereFragment,
        uniforms: {
          uCenter: { value: new THREE.Vector3() },
          uSunDir: { value: new THREE.Vector3(1, 0, 0) },
          uPlanetRadius: { value: RADIUS_KM },
          uAtmosphereRadius: { value: ATMOSPHERE_KM },
          // Same sunlight as the surface: surface radiance uses E/π = SURFACE_SUN, so irradiance E = π·SURFACE_SUN.
          uSunIntensity: { value: Math.PI * SURFACE_SUN },
          uExposure: exposure,
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );

  const surface = useRef<THREE.Mesh>(null);
  const shell = useRef<THREE.Mesh>(null);

  useFrame(({ camera }) => {
    if (!surface.current || !shell.current) return;
    surface.current.position.copy(frame.earth);
    surface.current.rotation.set(0, 0, frame.earthRotation);
    material.uniforms.uSunDir.value.copy(frame.sunDir);
    shell.current.position.copy(frame.earth);
    atmosphere.uniforms.uCenter.value.copy(frame.earth);
    atmosphere.uniforms.uSunDir.value.copy(frame.sunDir);
    // Draw the shell's far side when inside the atmosphere, its near side from space (so it hazes the disk).
    const inside = camera.position.distanceTo(frame.earth) < ATMOSPHERE_KM;
    atmosphere.side = inside ? THREE.BackSide : THREE.FrontSide;
  });

  return (
    <>
      <mesh ref={surface} geometry={geometry} material={material} scale={[1, 1, 1 - EARTH_FLATTENING]} />
      <mesh ref={shell} geometry={atmosphereGeometry} material={atmosphere} renderOrder={2} />
    </>
  );
}
