/**
 * The voice loop: launch control, the weather officer, Flight Dynamics and the crew, spoken with the
 * browser's own speech voices (offline, free), each console position with its own voice, pitch and pace,
 * keyed by a radio click. Lines queue; a backlog is trimmed so the loop never runs minutes behind.
 */
import type { Who } from '../game/launchday/countdown';
import { isMuted, sfx } from '../game/sfx';

const POSITION: Record<Who, { voice: number; pitch: number; rate: number }> = {
  NTD: { voice: 0, pitch: 0.95, rate: 1.05 },
  LD: { voice: 1, pitch: 0.85, rate: 1.0 },
  LWO: { voice: 2, pitch: 1.1, rate: 1.08 },
  FD: { voice: 3, pitch: 1.0, rate: 1.1 },
  PAO: { voice: 4, pitch: 1.0, rate: 1.0 },
  CREW: { voice: 5, pitch: 1.05, rate: 1.05 },
  CLOSEOUT: { voice: 6, pitch: 0.9, rate: 1.05 },
  CAPCOM: { voice: 7, pitch: 1.05, rate: 1.0 },
  ALS: { voice: 0, pitch: 0.8, rate: 1.0 },
};

let voices: SpeechSynthesisVoice[] = [];
let enabled = true;
let queued = 0;

const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);

function loadVoices() {
  const s = synth();
  if (!s) return;
  const all = s.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
  // prefer the clearer (often "Natural"/online) voices first, keep the rest as variety
  voices = [...all.filter((v) => /natural|neural|google/i.test(v.name)), ...all.filter((v) => !/natural|neural|google/i.test(v.name))];
}
if (synth()) {
  loadVoices();
  synth()!.onvoiceschanged = loadVoices;
}

/** Spoken forms for the loop's abbreviations. */
function speakable(text: string): string {
  return text
    .replace(/T-(\d+):(\d\d):(\d\d)/g, (_, h, m, s) => `T minus ${Number(h) ? `${Number(h)} hours ` : ''}${Number(m)} minutes${Number(s) ? ` ${Number(s)} seconds` : ''}`)
    .replace(/T-/g, 'T minus ')
    .replace(/(\d+(?:\.\d+)?)°/g, '$1 degrees')
    .replace(/\bq-alpha\b/gi, 'Q alpha')
    .replace(/\bnmi\b/g, 'nautical miles')
    .replace(/(\d) kn\b/g, '$1 knots')
    .replace(/(\d) ft\b/g, '$1 feet')
    .replace(/°F/g, ' degrees')
    .replace(/\bLOX\b/g, 'LOX')
    .replace(/GO\/NO-GO/g, 'go no go')
    .replace(/NO-GO/g, 'no go')
    .replace(/\bGO\b/g, 'go');
}

export function setVoiceEnabled(on: boolean) {
  enabled = on;
  if (!on) synth()?.cancel();
}
export const voiceEnabled = () => enabled;

/** Speak a line on the loop as `who`. */
export function say(who: Who, text: string) {
  const s = synth();
  if (!s || !enabled || isMuted()) return;
  if (queued > 3) {
    s.cancel();
    queued = 0;
  }
  const u = new SpeechSynthesisUtterance(speakable(text));
  const p = POSITION[who];
  if (voices.length) u.voice = voices[p.voice % voices.length];
  u.pitch = p.pitch;
  u.rate = p.rate;
  u.volume = 0.9;
  u.onstart = () => sfx('radio');
  u.onend = u.onerror = () => {
    queued = Math.max(0, queued - 1);
  };
  queued++;
  s.speak(u);
}

export function hushLoop() {
  synth()?.cancel();
  queued = 0;
}
