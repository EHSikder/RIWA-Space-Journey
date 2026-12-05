/**
 * The crew cabin seen from the commander's couch: the inner pressure-vessel wall with four windows (dark
 * under the boost protective cover until the abort tower goes), the couches, and three display units drawn
 * live from the flight computer's data — flight, trajectory, systems and abort modes.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ABORT_NAMES } from '../../sim/ascent/abort';
import type { AscentSim } from '../../sim/ascent/flight';
import { qFromAxes, vcross, vnorm, type V3 } from '../../sim/ascent/frames';
import { attitudeToScene, toScene } from '../frame';
import { useLaunch } from '../launchState';
import { useGame } from '../../game/store';
import { directorShot } from './Cameras';

function windowAlpha(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#000';
  for (let i = 0; i < 4; i++) {
    const u = ((i + 0.5) / 4) * 512 + 64;
    g.beginPath();
    g.roundRect((u % 512) - 40, 36, 80, 74, 14);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

const MET = (t: number) => {
  const s = Math.abs(t);
  const m = Math.floor(s / 60);
  return `${t < 0 ? 'T−' : 'T+'}${String(m).padStart(2, '0')}:${(s % 60).toFixed(0).padStart(2, '0')}`;
};

function drawDisplays(ctxs: CanvasRenderingContext2D[], sim: AscentSim, path: [number, number][]) {
  const tl = { ...sim.telemetry() };
  const c = useGame.getState().count;
  if (useLaunch.getState().stage === 'cabin' && c) tl.t = c.t;
  const W = 640;
  const H = 400;
  const font = (px: number) => `${px}px Consolas, monospace`;
  for (const g of ctxs) {
    g.fillStyle = '#05080d';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#1d3346';
    g.lineWidth = 3;
    g.strokeRect(4, 4, W - 8, H - 8);
  }
  // DCU 1: flight
  {
    const g = ctxs[0];
    g.fillStyle = '#5ad1ff';
    g.font = font(22);
    g.fillText(`FLIGHT  ${MET(tl.t)}   ${tl.guidance.mode.toUpperCase()}`, 18, 34);
    // horizon
    const cx = 200, cy = 210, r = 120;
    g.save();
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.clip();
    const off = (tl.pitchDeg / 90) * r;
    g.fillStyle = '#20476d';
    g.fillRect(cx - r, cy - r, 2 * r, r + off);
    g.fillStyle = '#5a3a1e';
    g.fillRect(cx - r, cy + off, 2 * r, r * 2);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    for (let p = -80; p <= 80; p += 10) {
      const y = cy + off - (p / 90) * r;
      g.beginPath();
      g.moveTo(cx - (p % 30 ? 18 : 36), y);
      g.lineTo(cx + (p % 30 ? 18 : 36), y);
      g.stroke();
    }
    g.restore();
    g.strokeStyle = '#ffb547';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(cx - 60, cy); g.lineTo(cx - 20, cy); g.lineTo(cx, cy + 12); g.lineTo(cx + 20, cy); g.lineTo(cx + 60, cy);
    g.stroke();
    // flight director
    g.strokeStyle = '#ff4fd8';
    g.lineWidth = 3;
    const fx = cx + Math.max(-1, Math.min(1, tl.fd.yaw / 10)) * r * 0.8;
    const fy = cy - Math.max(-1, Math.min(1, tl.fd.pitch / 10)) * r * 0.8;
    g.beginPath(); g.moveTo(fx, cy - r); g.lineTo(fx, cy + r); g.moveTo(cx - r, fy); g.lineTo(cx + r, fy); g.stroke();
    g.fillStyle = '#dfe7f2';
    g.font = font(24);
    const rows: [string, string][] = [
      ['ALT', `${(tl.altitude / 1000).toFixed(1)} km`],
      ['VEL', `${tl.speed.toFixed(0)} m/s`],
      ['MACH', tl.mach.toFixed(2)],
      ['Q', `${(tl.q / 1000).toFixed(1)} kPa`],
      ['ACC', `${tl.g.toFixed(2)} g`],
      ['PITCH', `${tl.pitchDeg.toFixed(1)}°`],
      ['HDG', `${tl.headingDeg.toFixed(0)}°`],
    ];
    rows.forEach(([k, v], i) => {
      g.fillStyle = '#8592a8';
      g.fillText(k, 360, 90 + i * 40);
      g.fillStyle = '#dfe7f2';
      g.fillText(v, 450, 90 + i * 40);
    });
  }
  // DCU 2: trajectory
  {
    const g = ctxs[1];
    g.fillStyle = '#5ad1ff';
    g.font = font(22);
    g.fillText('TRAJECTORY', 18, 34);
    const x0 = 50, y0 = 340, w = 560, h = 270;
    g.strokeStyle = '#2a4258';
    g.lineWidth = 1;
    g.strokeRect(x0, y0 - h, w, h);
    const maxDr = Math.max(200, ...path.map((p) => p[0]));
    const maxH = Math.max(200, ...path.map((p) => p[1]));
    const tgt = sim.cfg.plan.insertion.cutoffKm;
    g.strokeStyle = '#4fd18b';
    g.setLineDash([8, 6]);
    g.beginPath();
    g.moveTo(x0, y0 - (tgt / maxH) * h);
    g.lineTo(x0 + w, y0 - (tgt / maxH) * h);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = '#ffb547';
    g.lineWidth = 3;
    g.beginPath();
    path.forEach(([dr, alt], i) => {
      const px = x0 + (dr / maxDr) * w;
      const py = y0 - (alt / maxH) * h;
      if (i) g.lineTo(px, py);
      else g.moveTo(px, py);
    });
    g.stroke();
    g.fillStyle = '#dfe7f2';
    g.font = font(20);
    g.fillText(`DOWNRANGE ${(tl.downrange / 1000).toFixed(0)} km`, x0, y0 + 30);
    const o = tl.orbit;
    g.fillText(tl.altitude > 80_000 ? `ORBIT ${o.perigeeKm.toFixed(0)} × ${Number.isFinite(o.apogeeKm) ? o.apogeeKm.toFixed(0) : '∞'} km` : `TGO ${tl.guidance.tgo.toFixed(0)} s`, x0 + 300, y0 + 30);
  }
  // DCU 3: systems and aborts
  {
    const g = ctxs[2];
    g.fillStyle = '#5ad1ff';
    g.font = font(22);
    g.fillText('SYSTEMS / ABORT', 18, 34);
    g.font = font(19);
    tl.stages.forEach((s, i) => {
      const y = 70 + i * 34;
      g.fillStyle = '#8592a8';
      g.fillText(s.name.slice(0, 22), 18, y);
      g.strokeStyle = '#2a4258';
      g.strokeRect(290, y - 16, 200, 18);
      g.fillStyle = s.state === 'burning' ? '#4fd18b' : s.state === 'separated' ? '#3a4452' : '#5ad1ff';
      g.fillRect(291, y - 15, (198 * Math.max(0, s.propPct)) / 100, 16);
      g.fillStyle = '#dfe7f2';
      g.fillText(s.state.toUpperCase(), 500, y);
    });
    const modes = Object.entries(tl.abortModes) as [keyof typeof ABORT_NAMES, boolean][];
    modes.forEach(([m, ok], i) => {
      g.fillStyle = ok ? '#4fd18b' : '#3a4452';
      g.fillText(`${ok ? '■' : '□'} ${ABORT_NAMES[m]}`, 18, 210 + i * 30);
    });
    const ev = sim.events.slice(-3);
    g.fillStyle = '#ffb547';
    ev.forEach((e, i) => g.fillText(`${MET(e.t)} ${e.text}`.slice(0, 52), 18, 340 + i * 24));
  }
}

export function Cockpit({ sim }: { sim: AscentSim }) {
  const root = useRef<THREE.Group>(null);
  const alpha = useMemo(windowAlpha, []);
  const { canvases, textures } = useMemo(() => {
    const canvases = [0, 1, 2].map(() => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 400;
      return c;
    });
    const textures = canvases.map((c) => {
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    });
    return { canvases, textures };
  }, []);
  const ctxs = useMemo(() => canvases.map((c) => c.getContext('2d')!), [canvases]);
  const path = useRef<[number, number][]>([]);
  const lastDraw = useRef(0);
  const lastSample = useRef(-100);
  const cmX0 = sim.stack.cmX0;
  const R = sim.stack.spacecraft.capsuleDiameter / 2;

  useFrame(() => {
    const g = root.current;
    if (!g) return;
    const mode = useLaunch.getState().camera;
    if (sim.t - lastSample.current >= 1 && sim.t > 0) {
      lastSample.current = sim.t;
      const tl = sim.telemetry();
      path.current.push([tl.downrange / 1000, tl.altitude / 1000]);
    }
    const a = sim.abort;
    if (a) {
      toScene(sim.toEcef(a.r), g.position);
      const ai: V3 = vnorm(a.axis);
      let side: V3 = vcross(ai, [0, 0, 1]);
      side = vnorm(Math.hypot(...side) < 1e-3 ? [1, 0, 0] : side);
      attitudeToScene(sim.qToEcef(qFromAxes(ai, side, vcross(ai, side))), g.quaternion);
      g.children[0].position.y = 0;
    } else {
      const pose = sim.pose();
      toScene(pose.origin, g.position);
      attitudeToScene(pose.q, g.quaternion);
      g.children[0].position.y = cmX0;
    }
    // only drawn when the camera is inside (from outside its inner walls would show through)
    g.visible = (mode === 'auto' ? directorShot(sim) : mode) === 'cockpit';
    const now = performance.now();
    if (now - lastDraw.current > 200) {
      lastDraw.current = now;
      drawDisplays(ctxs, sim, path.current);
      textures.forEach((t) => (t.needsUpdate = true));
    }
  });

  return (
    <group ref={root}>
      <group>
        {/* inner wall with the windows */}
        <mesh position={[0, 1.6, 0]}>
          <cylinderGeometry args={[R * 0.32, R * 0.93, 2.9, 40, 1, true]} />
          <meshStandardMaterial color="#c9ccd0" roughness={0.8} side={THREE.BackSide} alphaMap={alpha} alphaTest={0.5} />
        </mesh>
        <mesh position={[0, 0.25, 0]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[R * 0.93, 40]} />
          <meshStandardMaterial color="#8d939a" roughness={0.9} />
        </mesh>
        <mesh position={[0, 3.2, 0]}>
          <cylinderGeometry args={[0.55, 0.55, 0.5, 24, 1, true]} />
          <meshStandardMaterial color="#9aa0a6" side={THREE.BackSide} />
        </mesh>
        {/* couches */}
        {[[-0.35, -0.2], [0.55, -0.2], [-0.6, 0.6], [0.8, 0.6]].map(([x, z], i) => (
          <mesh key={i} position={[x, 0.85, z]} rotation-x={-0.15}>
            <boxGeometry args={[0.62, 0.22, 1.85]} />
            <meshStandardMaterial color="#3a4048" roughness={0.9} />
          </mesh>
        ))}
        {/* display units above the couches, facing the crew */}
        {textures.map((t, i) => (
          <mesh key={i} position={[0.55 + (i - 1) * 0.5, 2.15, -0.35 + Math.abs(i - 1) * 0.05]} rotation={[Math.PI / 2, 0, Math.PI]}>
            <planeGeometry args={[0.46, 0.29]} />
            <meshBasicMaterial map={t} toneMapped={false} />
          </mesh>
        ))}
        <mesh position={[0.55, 2.22, -0.35]} rotation-x={Math.PI / 2}>
          <boxGeometry args={[1.6, 0.4, 0.05]} />
          <meshStandardMaterial color="#25292f" />
        </mesh>
        <pointLight position={[0.4, 1.6, 0]} intensity={2.5} distance={4} color="#dfe8ff" />
      </group>
    </group>
  );
}
