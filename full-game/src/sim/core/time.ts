import { DAY, DEG, J2000_JD, JULIAN_CENTURY_DAYS } from './constants';

/**
 * Simulation time is "seconds of Terrestrial Time (TT) since J2000.0" (JD 2451545.0 TT).
 * Wall-clock dates are UTC. TT − UTC = 32.184 s + 37 leap seconds (constant since 2017-01-01).
 * UT1 is approximated by UTC (|UT1 − UTC| < 0.9 s), which is far below anything the game can show.
 */
export const TT_MINUS_UTC = 69.184;

const UNIX_EPOCH_JD = 2_440_587.5;

export const julianDateFromUnixMs = (ms: number): number => ms / 86_400_000 + UNIX_EPOCH_JD;

export const simTimeFromUnixMs = (ms: number): number =>
  (julianDateFromUnixMs(ms) - J2000_JD) * DAY + TT_MINUS_UTC;

export const unixMsFromSimTime = (t: number): number =>
  ((t - TT_MINUS_UTC) / DAY + J2000_JD - UNIX_EPOCH_JD) * 86_400_000;

/** Julian centuries of TT since J2000.0 (the argument of most ephemeris series). */
export const centuriesTT = (t: number): number => t / (DAY * JULIAN_CENTURY_DAYS);

/** Julian Date (TT) for a simulation time. */
export const julianDateTT = (t: number): number => J2000_JD + t / DAY;

/** Greenwich Mean Sidereal Time in radians (Meeus, Astronomical Algorithms, eq. 12.4). */
export function gmst(t: number): number {
  const jdUt = J2000_JD + (t - TT_MINUS_UTC) / DAY;
  const d = jdUt - J2000_JD;
  const T = d / JULIAN_CENTURY_DAYS;
  const deg = 280.460_618_37 + 360.985_647_366_29 * d + 0.000_387_933 * T * T - (T * T * T) / 38_710_000;
  return (((deg % 360) + 360) % 360) * DEG;
}

export function formatUtc(t: number): string {
  const iso = new Date(unixMsFromSimTime(t)).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

/** "T+ 2d 03:14:07" style duration. */
export function formatDuration(seconds: number): string {
  const sign = seconds < 0 ? '-' : '+';
  let s = Math.abs(Math.round(seconds));
  const d = Math.floor(s / DAY);
  s -= d * DAY;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${sign}${d > 0 ? `${d}d ` : ''}${pad(h)}:${pad(m)}:${pad(s)}`;
}
