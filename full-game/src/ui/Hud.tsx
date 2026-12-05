import { useUi, WARP_LEVELS, type Focus } from '../state/store';
import { adjustNode, burnNow, clearNode, planTranslunarInjection, resetProbe, sandbox, shiftNode } from '../state/world';

const fmt = (n: number, digits = 0) =>
  n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const warpLabel = (w: number) => (w >= 1000 ? `${w / 1000}k×` : `${w}×`);

function Row({ label, value, tone }: { label: string; value: string; tone?: 'warn' | 'accent' }) {
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <span className={`row-value ${tone ?? ''}`}>{value}</span>
    </div>
  );
}

export function Hud() {
  const { warp, paused, focus, quality, busy, telemetry: t } = useUi();
  const ui = useUi.getState();
  const hasNode = sandbox.node !== null;

  return (
    <div className="hud">
      <header className="topbar">
        <button className="ghost menu-btn" onClick={() => ui.setScreen('title')}>◀ Menu</button>
        <div className="brand">
          <span className="brand-name">RIWA SPACE GAME</span>
          <span className="brand-sub">Step 1 · Earth–Moon physics sandbox</span>
        </div>
        <div className="clock">{t?.utc ?? '—'}</div>
        <div className="warp">
          <button className={paused ? 'on' : ''} onClick={ui.togglePause} title="Pause / resume">
            {paused ? '▶' : '❚❚'}
          </button>
          {WARP_LEVELS.map((w) => (
            <button key={w} className={!paused && warp === w ? 'on' : ''} onClick={() => ui.setWarp(w)}>
              {warpLabel(w)}
            </button>
          ))}
        </div>
      </header>

      <aside className="panel left">
        <h3>View</h3>
        <div className="seg">
          {(['earth', 'moon', 'probe'] as Focus[]).map((f) => (
            <button key={f} className={focus === f ? 'on' : ''} onClick={() => ui.setFocus(f)}>
              {f[0].toUpperCase() + f.slice(1)}
            </button>
          ))}
        </div>
        <h3>Texture quality</h3>
        <div className="seg">
          <button className={quality === '4k' ? 'on' : ''} onClick={() => ui.setQuality('4k')}>High 4k</button>
          <button className={quality === '8k' ? 'on' : ''} onClick={() => ui.setQuality('8k')}>Ultra 8k</button>
        </div>
        <p className="hint">Drag to orbit · scroll to zoom. The sky, Sun, Earth rotation and Moon position are computed for the real date and time.</p>
      </aside>

      <aside className="panel right">
        <h3>Earth–Moon system</h3>
        {t && (
          <>
            <Row label="Earth–Moon distance" value={`${fmt(t.earthMoonKm)} km`} />
            <Row label="Moon–Sun elongation" value={`${fmt(t.sunElongationDeg, 1)}°`} />
          </>
        )}
        <h3>Test probe</h3>
        {t && (
          <>
            <Row label="Altitude" value={`${fmt(t.probeAltitudeKm, 1)} km`} />
            <Row label="Speed (inertial)" value={`${fmt(t.probeSpeed / 1000, 3)} km/s`} />
            <Row label="Apogee" value={t.probeApogeeKm === null ? 'escape' : `${fmt(t.probeApogeeKm)} km`} />
            <Row label="Perigee" value={`${fmt(t.probePerigeeKm, 1)} km`} />
            <Row label="Distance to Moon surface" value={`${fmt(t.probeMoonKm)} km`} />
            {t.closestMoonAltKm !== null && t.closestMoonAltKm < 60_000 && (
              <Row
                label={`Predicted perilune (T${t.closestMoonIn})`}
                value={`${fmt(t.closestMoonAltKm)} km`}
                tone="accent"
              />
            )}
            {t.impact && <Row label="Status" value={t.impact} tone="warn" />}
          </>
        )}

        <h3>Maneuver</h3>
        {hasNode && t?.nodeCountdown ? (
          <>
            <Row label="TLI burn in" value={t.nodeCountdown} tone="accent" />
            <Row label="Δv (prograde)" value={`${fmt(t.nodeDv ?? 0, 1)} m/s`} tone="accent" />
            <div className="btn-grid">
              <button onClick={() => adjustNode(-1)}>−1 m/s</button>
              <button onClick={() => adjustNode(1)}>+1 m/s</button>
              <button onClick={() => shiftNode(-60)}>−60 s</button>
              <button onClick={() => shiftNode(60)}>+60 s</button>
            </div>
            <div className="btn-row">
              <button onClick={() => ui.setWarp(1_000)}>Warp to burn</button>
              <button className="ghost" onClick={clearNode}>Delete node</button>
            </div>
          </>
        ) : (
          <div className="btn-row">
            <button className="primary" disabled={!!busy || !!t?.impact} onClick={planTranslunarInjection}>
              Plan TLI to the Moon
            </button>
          </div>
        )}
        <div className="btn-row">
          <button onClick={() => burnNow(10)} disabled={!!t?.impact}>Prograde +10 m/s now</button>
          <button className="ghost" onClick={resetProbe}>Reset probe</button>
        </div>
        {busy && <p className="hint accent">{busy}</p>}
      </aside>

      <footer className="credits">
        Imagery: NASA SVS CGI Moon Kit (LRO LROC + LOLA) · NASA Blue Marble NG & Black Marble · NASA SVS Deep Star Maps 2020
      </footer>
    </div>
  );
}
