import { OrbitControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { Suspense, useEffect } from 'react';
import type * as THREE from 'three';
import { R_EARTH, R_MOON } from '../sim/core/constants';
import { useUi, type Focus } from '../state/store';
import { Earth } from './Earth';
import { AutoExposure } from './exposure';
import { KM } from './frame';
import { Moon } from './Moon';
import { BodyLabels, Probe, Trajectories } from './Probe';
import { SimDriver } from './SimDriver';
import { Stars, Sun } from './Sky';

const MIN_DISTANCE_KM: Record<Focus, number> = {
  earth: R_EARTH * KM + 30,
  moon: R_MOON * KM + 15,
  probe: 0.008,
};
const DEFAULT_DISTANCE_KM: Record<Focus, number> = { earth: 26_000, moon: 7_500, probe: 0.025 };

/** Keeps the camera orbiting the focused body; resets to a sensible distance when focus changes. */
function FocusCamera({ cinematic }: { cinematic: boolean }) {
  const focus = useUi((s) => s.focus);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    const dir = camera.position.clone();
    if (dir.lengthSq() === 0) dir.set(0, -1, 0.35);
    camera.position.copy(dir.normalize().multiplyScalar(DEFAULT_DISTANCE_KM[focus]));
    camera.updateProjectionMatrix();
  }, [focus, camera]);
  return (
    <OrbitControls
      makeDefault
      enablePan={false}
      target={[0, 0, 0]}
      minDistance={MIN_DISTANCE_KM[focus]}
      maxDistance={3_000_000}
      zoomSpeed={1.4}
      rotateSpeed={0.6}
      enableDamping
      dampingFactor={0.08}
      autoRotate={cinematic}
      autoRotateSpeed={0.12}
      enableZoom={!cinematic}
      enableRotate={!cinematic}
    />
  );
}

/** Menu backdrop: shift the rendered image right so Earth sits beside the menu text, not under it. */
function BackdropFraming() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  useEffect(() => {
    camera.setViewOffset(size.width, size.height, -size.width * 0.2, 0, size.width, size.height);
    return () => camera.clearViewOffset();
  }, [camera, size.width, size.height]);
  return null;
}

/** "sandbox": interactive physics sandbox; "backdrop": slow cinematic view behind the menus. */
export function SpaceScene({ mode }: { mode: 'sandbox' | 'backdrop' }) {
  const sandbox = mode === 'sandbox';
  return (
    <>
      <SimDriver />
      <FocusCamera cinematic={!sandbox} />
      {!sandbox && <BackdropFraming />}
      <AutoExposure />
      <Suspense fallback={null}>
        <Stars />
        <Earth />
        <Moon />
      </Suspense>
      <Sun />
      {sandbox && (
        <>
          <Trajectories />
          <Probe />
          <BodyLabels />
        </>
      )}
      <EffectComposer multisampling={4}>
        {/* Only the Sun and specular glints exceed the threshold; sunlit clouds (~2.2) must not bloom. */}
        <Bloom mipmapBlur intensity={0.8} luminanceThreshold={3.5} luminanceSmoothing={0.3} radius={0.75} />
        <ToneMapping mode={ToneMappingMode.AGX} />
      </EffectComposer>
    </>
  );
}
