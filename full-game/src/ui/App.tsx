import { useProgress } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { SpaceScene } from '../render/SpaceScene';
import { useUi } from '../state/store';
import { WorldCanvas } from '../world/World';
import { LaunchCanvas } from '../launch/LaunchCanvas';
import { LaunchHud } from '../launch/LaunchHud';
import { FlightCanvas } from '../flight/FlightCanvas';
import { FlightHud } from '../flight/FlightHud';
import { StudioApp } from '../studio/ui/StudioApp';
import { GameHud } from './game/GameHud';
import { Hud } from './Hud';
import { TitleScreen } from './screens';

function Loading() {
  const { active, progress } = useProgress();
  if (!active && progress >= 100) return null;
  return (
    <div className="loading">
      <div className="loading-title">RIWA SPACE GAME</div>
      <div className="loading-bar">
        <div style={{ width: `${progress.toFixed(0)}%` }} />
      </div>
      <div className="loading-note">Loading · {progress.toFixed(0)}%</div>
    </div>
  );
}

export default function App() {
  const screen = useUi((s) => s.screen);
  return (
    <div className="app">
      {screen === 'world' ? (
        <>
          <WorldCanvas />
          <GameHud />
        </>
      ) : screen === 'launch' ? (
        <>
          <LaunchCanvas />
          <LaunchHud />
        </>
      ) : screen === 'flight' ? (
        <>
          <FlightCanvas />
          <FlightHud />
        </>
      ) : screen === 'studio' ? (
        <StudioApp />
      ) : (
        <Canvas
          flat
          dpr={[1, 2]}
          gl={{ logarithmicDepthBuffer: true, antialias: false, powerPreference: 'high-performance' }}
          camera={{ fov: 45, near: 1e-4, far: 1e10, position: [-9_000, -24_000, 9_000], up: [0, 0, 1] }}
        >
          <SpaceScene mode={screen === 'sandbox' ? 'sandbox' : 'backdrop'} />
        </Canvas>
      )}
      {screen === 'sandbox' && <Hud />}
      {screen === 'title' && <TitleScreen />}
      <Loading />
    </div>
  );
}
