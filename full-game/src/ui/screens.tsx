import { useState } from 'react';
import { useGame, type Mode } from '../game/store';
import { useUi } from '../state/store';
import { resetPlayer } from '../world/playerState';
import { useLaunch } from '../launch/launchState';
import { startFlightSimulator } from '../flight/simulator';

export function TitleScreen() {
  const setScreen = useUi((s) => s.setScreen);
  const started = useGame((s) => s.started);
  const newGame = useGame((s) => s.newGame);
  const [choosing, setChoosing] = useState(false);

  const start = (mode: Mode) => {
    newGame(mode);
    resetPlayer();
    setScreen('world');
  };

  return (
    <div className="title-screen">
      <div className="title-block">
        <div className="title-kicker">NASA Space Apps 2026 · Space Mission Design Game</div>
        <h1>RIWA SPACE GAME</h1>
        <p>
          Design a space mission and fly it. Choose what it is for, build the spacecraft, pick the orbit and the rocket, and keep mass,
          power, money, data, communications and time in balance, alone or as a team of up to four. Then see what happened, and why.
        </p>
        {!choosing ? (
          <div className="title-actions">
            <button className="primary big" onClick={() => setScreen('studio')}>Mission Design Studio</button>
            <button className="big" onClick={() => setChoosing(true)}>Crewed lunar campaign (advanced)</button>
            {started && <button className="big" onClick={() => setScreen('world')}>Continue</button>}
            <button className="big ghost" onClick={() => { useLaunch.getState().reset(); setScreen('launch'); }}>Ascent simulator</button>
            <button className="big ghost" onClick={() => { startFlightSimulator(); setScreen('flight'); }}>Flight simulator</button>
            <button className="big ghost" onClick={() => setScreen('sandbox')}>Physics sandbox</button>
          </div>
        ) : (
          <div className="mode-pick">
            <button className="mode-card" onClick={() => start('guided')}>
              <b>Guided</b>
              <span>Mission Manual, step-by-step objectives, arrows and floor markers to every station, explanations of every trade-off.</span>
            </button>
            <button className="mode-card" onClick={() => start('expert')}>
              <b>Expert</b>
              <span>No guidance. A facility directory of what is where, raw engineering numbers, and your judgement.</span>
            </button>
            <button className="ghost" onClick={() => setChoosing(false)}>Back</button>
          </div>
        )}
      </div>
      <footer className="credits">
        Imagery: NASA SVS CGI Moon Kit (LRO LROC + LOLA) · NASA Blue Marble & Black Marble · NASA Deep Star Maps · Props and textures: Poly Haven (CC0) · Not endorsed by NASA
      </footer>
    </div>
  );
}
