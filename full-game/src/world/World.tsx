import { Environment, Lightformer } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { driveCount } from '../launch/countDriver';
import { Bloom, EffectComposer, N8AO, SMAA, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { Suspense } from 'react';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { useGame } from '../game/store';
import { Assembly } from './build/Assembly';
import { CraneRig } from './build/CraneRig';
import { SiteCrane } from './build/SiteCrane';
import { FloorStations } from './build/FloorStations';
import { Stands } from './build/StandMeshes';
import { TestWing } from './build/TestWing';
import { Npcs } from './Npcs';
import { Facility } from './Facility';
import { Site } from './Site';
import { LaunchDayWorld } from './LaunchDayWorld';
import { Guide } from './Guide';
import { input, player } from './playerState';
import { Player } from './Player';
import { Stations } from './Stations';
import { work } from './work';

RectAreaLightUniformsLib.init();

/** Reflections for floors and metal come from a small studio of light panels (no HDR download). */
function Reflections() {
  return (
    <Environment resolution={256} frames={1}>
      <color attach="background" args={['#8d96a3']} />
      <Lightformer intensity={3} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[20, 20, 1]} />
      <Lightformer intensity={1.2} position={[0, 2, -8]} scale={[20, 4, 1]} />
      <Lightformer intensity={1.2} position={[0, 2, 8]} rotation-y={Math.PI} scale={[20, 4, 1]} />
      <Lightformer intensity={0.8} position={[8, 2, 0]} rotation-y={-Math.PI / 2} scale={[20, 4, 1]} />
    </Environment>
  );
}

/** Launch day: the countdown runs on (time-lapsed or live) while you walk the site. */
function CountRunner() {
  useFrame((_, dt) => driveCount(Math.min(dt, 0.25) * 1000, 'world'));
  return null;
}

/** Development aid: exposes the scene and camera for debugging from the console. */
function DevHandle() {
  const state = useThree();
  if (import.meta.env.DEV) Object.assign(window as unknown as Record<string, unknown>, { __r3f: state, __game: useGame, __player: player, __work: work, __input: input });
  return null;
}

/** The RIWA Mission Integration Center: the walkable first chapter of the game. */
export function WorldCanvas() {
  return (
    <Canvas
      shadows
      flat
      dpr={[1, 1.75]}
      camera={{ fov: 68, near: 0.05, far: 400, position: [player.x, 1.6, player.z + 3] }}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      onPointerDown={(e) => {
        const el = e.target as HTMLElement;
        if (!input.locked && !useGame.getState().overlay && el.tagName === 'CANVAS') el.requestPointerLock();
      }}
    >
      <color attach="background" args={['#cdd6e2']} />
      <Reflections />
      <Suspense fallback={null}>
        <Facility />
        <Stations />
        <Stands />
        <FloorStations />
        <Assembly />
        <CraneRig />
        <TestWing />
        <Site />
        <SiteCrane />
        <LaunchDayWorld />
        <Npcs />
      </Suspense>
      <Player />
      <CountRunner />
      <Guide />
      <DevHandle />
      <EffectComposer multisampling={0}>
        <N8AO aoRadius={0.8} intensity={2.2} distanceFalloff={0.6} quality="medium" />
        <Bloom mipmapBlur intensity={0.5} luminanceThreshold={1.6} luminanceSmoothing={0.3} />
        <ToneMapping mode={ToneMappingMode.AGX} />
        <SMAA />
      </EffectComposer>
    </Canvas>
  );
}
