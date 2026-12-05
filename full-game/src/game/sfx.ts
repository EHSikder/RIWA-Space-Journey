/**
 * Sound effects synthesised with Web Audio (no downloads): the click of a torque wrench breaking over, a
 * washer bouncing on aluminium, the QA stamp, the crane warning horn, the clean-room air handling.
 */
export type Sfx =
  | 'click' | 'ratchet' | 'clink' | 'stamp' | 'fail' | 'ok' | 'snap' | 'pick' | 'seat' | 'horn' | 'radio' | 'shower' | 'step' | 'tape' | 'beep';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = false;

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);
    const len = ctx.sampleRate * 1.5;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export const setMuted = (m: boolean) => {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.6;
};
export const isMuted = () => muted;

function tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; at?: number; to?: number; attack?: number } = {}) {
  const a = audio();
  if (!a || !master) return;
  const t = a.currentTime + (opts.at ?? 0);
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = opts.type ?? 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.2, t + (opts.attack ?? 0.004));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, opts: { type?: BiquadFilterType; freq?: number; q?: number; gain?: number; at?: number; attack?: number } = {}) {
  const a = audio();
  if (!a || !master || !noiseBuf) return;
  const t = a.currentTime + (opts.at ?? 0);
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const f = a.createBiquadFilter();
  f.type = opts.type ?? 'bandpass';
  f.frequency.value = opts.freq ?? 2000;
  f.Q.value = opts.q ?? 1;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.2, t + (opts.attack ?? 0.003));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random());
  src.stop(t + dur + 0.02);
}

export function sfx(name: Sfx) {
  if (muted) return;
  switch (name) {
    case 'click': // click-type torque wrench breaking over
      noise(0.03, { freq: 3200, q: 4, gain: 0.5 });
      tone(2300, 0.05, { gain: 0.12, type: 'triangle' });
      break;
    case 'ratchet':
      for (let i = 0; i < 4; i++) noise(0.012, { freq: 4200, q: 6, gain: 0.18, at: i * 0.045 });
      break;
    case 'clink': // a washer bouncing
      [[4200, 0], [5600, 0.08], [3900, 0.17], [4700, 0.23]].forEach(([f, at], i) => tone(f, 0.12, { gain: 0.09 / (i + 1), at, type: 'sine' }));
      break;
    case 'stamp':
      tone(95, 0.14, { gain: 0.45, to: 55 });
      noise(0.08, { type: 'lowpass', freq: 700, gain: 0.35 });
      break;
    case 'fail':
      tone(220, 0.16, { type: 'square', gain: 0.07 });
      tone(170, 0.22, { type: 'square', gain: 0.07, at: 0.18 });
      break;
    case 'ok':
      tone(880, 0.08, { gain: 0.08 });
      tone(1320, 0.12, { gain: 0.08, at: 0.08 });
      break;
    case 'beep':
      tone(1500, 0.05, { gain: 0.05 });
      break;
    case 'snap':
      noise(0.05, { type: 'highpass', freq: 2500, gain: 0.4 });
      tone(3100, 0.03, { gain: 0.1 });
      break;
    case 'pick':
      noise(0.14, { type: 'lowpass', freq: 1400, gain: 0.12, attack: 0.02 });
      break;
    case 'tape':
      noise(0.35, { freq: 1800, q: 0.7, gain: 0.08, attack: 0.05 });
      break;
    case 'seat':
      tone(62, 0.25, { gain: 0.5, to: 45 });
      tone(410, 0.45, { gain: 0.05, type: 'triangle' });
      noise(0.1, { type: 'lowpass', freq: 500, gain: 0.25 });
      break;
    case 'horn':
      for (let i = 0; i < 3; i++) {
        tone(480, 0.22, { type: 'square', gain: 0.05, at: i * 0.5 });
        tone(620, 0.22, { type: 'square', gain: 0.05, at: i * 0.5 + 0.24 });
      }
      break;
    case 'radio':
      tone(1500, 0.06, { to: 2600, gain: 0.06 });
      noise(0.18, { freq: 2200, q: 0.5, gain: 0.05, at: 0.06 });
      break;
    case 'shower':
      noise(2.6, { type: 'bandpass', freq: 900, q: 0.4, gain: 0.25, attack: 0.15 });
      break;
    case 'step':
      noise(0.06, { type: 'lowpass', freq: 380, gain: 0.08 });
      break;
  }
}

// ------------------------------------------------------------------ ambience
let ambient: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode; hum: OscillatorNode } | null = null;

/** Air handling: louder and brighter in the high bay (HEPA ceiling, laminar flow), soft in the office. */
export function setAmbience(level: 'off' | 'office' | 'highbay') {
  const a = audio();
  if (!a || !master || !noiseBuf) return;
  if (!ambient) {
    const src = a.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const filter = a.createBiquadFilter();
    filter.type = 'lowpass';
    const gain = a.createGain();
    gain.gain.value = 0;
    const hum = a.createOscillator();
    hum.frequency.value = 60;
    const humGain = a.createGain();
    humGain.gain.value = 0.015;
    src.connect(filter).connect(gain).connect(master);
    hum.connect(humGain).connect(gain);
    src.start();
    hum.start();
    ambient = { src, gain, filter, hum };
  }
  const t = a.currentTime;
  const target = level === 'off' ? 0 : level === 'office' ? 0.035 : 0.08;
  ambient.filter.frequency.setTargetAtTime(level === 'highbay' ? 420 : 220, t, 0.5);
  ambient.gain.gain.setTargetAtTime(muted ? 0 : target, t, 0.6);
}

/** The shared audio graph, for scenes that run their own continuous sound (the launch). */
export function audioOut(): { ctx: AudioContext; master: GainNode; noise: AudioBuffer } | null {
  const a = audio();
  return a && master && noiseBuf ? { ctx: a, master, noise: noiseBuf } : null;
}
