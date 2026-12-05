import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { R_MOON } from '../sim/core/constants';
import { useUi } from '../state/store';
import { frame, KM } from './frame';
import { exposure, SURFACE_SUN } from './exposure';
import { createBodySphere } from './geometry';
import { moonFragment, moonVertex } from './shaders';
import { q, useBodyTextures } from './textures';

const RADIUS_KM = R_MOON * KM;
const inverse = new THREE.Quaternion();
const tmp = new THREE.Vector3();

export function Moon() {
  const quality = useUi((s) => s.quality);
  const tex = useBodyTextures({
    color: [q(quality, 'moon_color'), 'srgb'],
    // 8k: built from the LOLA ldem_16 elevations (NASA SVS CGI Moon Kit), sharp enough for low orbit
    normal: [q(quality, 'moon_normal'), 'data'],
    height: ['moon_height_2k.png', 'data'],
  });

  // Height is RG-encoded 16-bit: nearest sampling avoids blending the high and low bytes.
  useMemo(() => {
    tex.height.magFilter = THREE.NearestFilter;
    tex.height.minFilter = THREE.NearestFilter;
    tex.height.generateMipmaps = false;
    tex.height.needsUpdate = true;
  }, [tex.height]);

  const geometry = useMemo(() => createBodySphere(RADIUS_KM, 1024, 512), []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: moonVertex,
        fragmentShader: moonFragment,
        uniforms: {
          uColor: { value: tex.color },
          uNormal: { value: tex.normal },
          uHeight: { value: tex.height },
          uRadius: { value: RADIUS_KM },
          uHeightScale: { value: 1.0 },
          uSunDirBody: { value: new THREE.Vector3(1, 0, 0) },
          uEarthDirBody: { value: new THREE.Vector3(1, 0, 0) },
          uCameraBody: { value: new THREE.Vector3() },
          // LROC colour map is display-stretched (mean linear 0.48); real lunar albedo is ~0.12.
          uSunIntensity: { value: SURFACE_SUN * (0.12 / 0.48) },
          uEarthshine: { value: 0.002 },
          uExposure: exposure,
        },
      }),
    [tex],
  );

  const mesh = useRef<THREE.Mesh>(null);
  useFrame(({ camera }) => {
    if (!mesh.current) return;
    mesh.current.position.copy(frame.moon);
    mesh.current.quaternion.copy(frame.moonQuaternion);
    inverse.copy(frame.moonQuaternion).invert();
    const u = material.uniforms;
    u.uSunDirBody.value.copy(frame.sunDir).applyQuaternion(inverse);
    u.uEarthDirBody.value.copy(tmp.copy(frame.earth).sub(frame.moon).normalize()).applyQuaternion(inverse);
    u.uCameraBody.value.copy(tmp.copy(camera.position).sub(frame.moon)).applyQuaternion(inverse);
  });

  return <mesh ref={mesh} geometry={geometry} material={material} />;
}
