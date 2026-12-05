/**
 * Winds aloft over the Cape, seeded. A Florida launch-day profile: light surface winds, a westerly jet
 * stream peaking near 12 km (strong in winter, weak in summer), small-scale shear layers that a vehicle
 * feels as gusts, and nearly calm air above 25 km. Speeds in m/s; direction is where the wind comes FROM.
 */
import { createRng } from '../core/rng';

export interface WindLayer {
  hKm: number;
  speed: number;
  fromDeg: number;
}

export interface WindProfile {
  layers: WindLayer[];
  /** Shear "gust" components: amplitude (m/s), vertical wavelength (km), phase, direction (deg). */
  shear: { amp: number; waveKm: number; phase: number; dirDeg: number }[];
  /** Peak jet-stream speed, for briefings. */
  jetSpeed: number;
  jetKm: number;
  surface: number;
}

/** month 1–12 sets the jet-stream season. */
export function windProfile(seed: number, month = 1): WindProfile {
  const rng = createRng(seed ^ 0x5eed_a1f);
  const winter = 0.5 + 0.5 * Math.cos(((month - 1) / 12) * 2 * Math.PI); // 1 in January, 0 in July
  const jetSpeed = 12 + winter * 38 + rng.next() * 22;
  const jetKm = 10.5 + rng.next() * 3;
  const jetFrom = 255 + rng.next() * 35;
  const surface = 2 + rng.next() * 7;
  const surfaceFrom = rng.next() * 360;
  const layers: WindLayer[] = [
    { hKm: 0, speed: surface, fromDeg: surfaceFrom },
    { hKm: 1.5, speed: surface * 1.4 + 3, fromDeg: (surfaceFrom * 0.5 + jetFrom * 0.5) % 360 },
    { hKm: 5, speed: jetSpeed * 0.45, fromDeg: jetFrom - 10 },
    { hKm: jetKm - 2, speed: jetSpeed * 0.85, fromDeg: jetFrom - 4 },
    { hKm: jetKm, speed: jetSpeed, fromDeg: jetFrom },
    { hKm: jetKm + 3, speed: jetSpeed * 0.6, fromDeg: jetFrom + 6 },
    { hKm: 20, speed: 6 + rng.next() * 6, fromDeg: 90 + rng.next() * 40 },
    { hKm: 30, speed: 8 + rng.next() * 10, fromDeg: 80 + rng.next() * 40 },
    { hKm: 50, speed: 10 + rng.next() * 15, fromDeg: 270 + rng.next() * 60 },
    { hKm: 80, speed: 0, fromDeg: 0 },
  ];
  const shear = Array.from({ length: 4 }, () => ({
    amp: 1.5 + rng.next() * (2 + winter * 4),
    waveKm: 0.4 + rng.next() * 1.6,
    phase: rng.next() * Math.PI * 2,
    dirDeg: rng.next() * 360,
  }));
  return { layers, shear, jetSpeed, jetKm, surface };
}

const DEG = Math.PI / 180;

/** Wind velocity toward [east, north] (m/s) at altitude h (m). */
export function windAt(p: WindProfile, h: number): [number, number] {
  const hKm = Math.max(0, h / 1000);
  const L = p.layers;
  let e = 0;
  let n = 0;
  if (hKm < L[L.length - 1].hKm) {
    let i = 0;
    while (i < L.length - 2 && hKm > L[i + 1].hKm) i++;
    const f = (hKm - L[i].hKm) / (L[i + 1].hKm - L[i].hKm);
    const toVec = (l: WindLayer): [number, number] => [-l.speed * Math.sin(l.fromDeg * DEG), -l.speed * Math.cos(l.fromDeg * DEG)];
    const a = toVec(L[i]);
    const b = toVec(L[i + 1]);
    e = a[0] + f * (b[0] - a[0]);
    n = a[1] + f * (b[1] - a[1]);
  }
  if (hKm < 25) {
    const fade = hKm < 0.3 ? hKm / 0.3 : 1;
    for (const s of p.shear) {
      const g = s.amp * fade * Math.sin((2 * Math.PI * hKm) / s.waveKm + s.phase);
      e += g * Math.sin(s.dirDeg * DEG);
      n += g * Math.cos(s.dirDeg * DEG);
    }
  }
  return [e, n];
}
