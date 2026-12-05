/**
 * Launch sound, synthesised: the low rumble and roar of the engines, the crackle of solid motors, and the
 * structure-borne vibration in the cabin. On the ground the sound arrives late (343 m/s) and fades with
 * distance; in the cabin it is the airframe shaking.
 */
import { audioOut } from '../game/sfx';

let nodes: { rumble: GainNode; roar: GainNode; crackle: GainNode; lp: BiquadFilterNode; srcs: AudioBufferSourceNode[] } | null = null;
let crackleTimer = 0;
const history: { t: number; thrust: number; solid: number }[] = [];

export function startLaunchAudio() {
  const out = audioOut();
  if (!out || nodes) return;
  const { ctx, master, noise } = out;
  const mk = () => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    return s;
  };
  const s1 = mk();
  const s2 = mk();
  const s3 = mk();
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 140;
  const rumble = ctx.createGain();
  rumble.gain.value = 0;
  s1.connect(lp).connect(rumble).connect(master);
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 420;
  bp.Q.value = 0.6;
  const roar = ctx.createGain();
  roar.gain.value = 0;
  s2.connect(bp).connect(roar).connect(master);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 1800;
  const crackle = ctx.createGain();
  crackle.gain.value = 0;
  s3.connect(hp).connect(crackle).connect(master);
  [s1, s2, s3].forEach((s, i) => s.start(ctx.currentTime, i * 0.37));
  nodes = { rumble, roar, crackle, lp, srcs: [s1, s2, s3] };
  history.length = 0;
}

export function stopLaunchAudio() {
  if (!nodes) return;
  nodes.srcs.forEach((s) => s.stop());
  nodes = null;
}

/** distance: camera to vehicle (m); inside: cabin or onboard camera. */
export function updateLaunchAudio(t: number, thrust: number, solid: number, q: number, distance: number, inside: boolean, paused: boolean) {
  const out = audioOut();
  if (!out || !nodes) return;
  const { ctx } = out;
  history.push({ t, thrust, solid });
  while (history.length > 2 && history[0].t < t - 40) history.shift();
  let level: number;
  let sol: number;
  if (inside) {
    level = Math.min(1, thrust / 30e6) * (0.5 + 0.5 * Math.min(1, q / 30_000)) + Math.min(0.6, q / 60_000);
    sol = solid > 0 ? 1 : 0;
  } else {
    // sound travels at 343 m/s
    const delayed = t - distance / 343;
    let h = history[0];
    for (const x of history) if (x.t <= delayed) h = x;
    const lv = h.t <= delayed ? h.thrust : 0;
    level = Math.min(1.4, (lv / 30e6) * (900 / (900 + distance)));
    sol = h.t <= delayed && h.solid > 0 ? 1 : 0;
  }
  if (paused) level = 0;
  const now = ctx.currentTime;
  nodes.rumble.gain.setTargetAtTime(level * (inside ? 1.6 : 1.1), now, 0.15);
  nodes.roar.gain.setTargetAtTime(level * (inside ? 0.25 : 0.5), now, 0.15);
  nodes.lp.frequency.setTargetAtTime(inside ? 90 : 160, now, 0.3);
  crackleTimer -= 1;
  if (crackleTimer <= 0) {
    crackleTimer = 2;
    const c = sol * level * (inside ? 0.15 : 0.9) * (0.2 + Math.random() * Math.random() * 1.6);
    nodes.crackle.gain.setValueAtTime(c, now);
  }
}
