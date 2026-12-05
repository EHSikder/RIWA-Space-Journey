/**
 * U.S. Standard Atmosphere 1976 (NOAA-S/T 76-1562).
 * 0–86 km: the seven exact geopotential layers (temperature, pressure, density from the hydrostatic law).
 * 86–1000 km: density interpolated log-linearly in the published table; temperature from the same table.
 */

const R_AIR = 287.052_87; // J/(kg·K)
const G0 = 9.806_65;
const R0_KM = 6_356.766; // effective Earth radius for geopotential altitude
const GAMMA = 1.4;

/** Base geopotential altitude (km), base temperature (K), lapse rate (K/km), base pressure (Pa). */
const LAYERS: [number, number, number, number][] = [
  [0, 288.15, -6.5, 101_325],
  [11, 216.65, 0, 22_632.06],
  [20, 216.65, 1.0, 5_474.889],
  [32, 228.65, 2.8, 868.018_7],
  [47, 270.65, 0, 110.906_3],
  [51, 270.65, -2.8, 66.938_87],
  [71, 214.65, -2.0, 3.956_420],
];

/** Geometric altitude (km), density (kg/m³), kinetic temperature (K) — USSA76 table above 86 km. */
const UPPER: [number, number, number][] = [
  [86, 6.958e-6, 186.87],
  [90, 3.416e-6, 186.87],
  [100, 5.604e-7, 195.08],
  [110, 9.708e-8, 240.0],
  [120, 2.222e-8, 360.0],
  [130, 8.152e-9, 469.27],
  [150, 2.076e-9, 634.39],
  [175, 6.954e-10, 755.33],
  [200, 2.541e-10, 854.56],
  [250, 6.073e-11, 941.33],
  [300, 1.916e-11, 976.01],
  [400, 2.803e-12, 995.83],
  [500, 5.215e-13, 999.24],
  [600, 1.137e-13, 999.85],
  [700, 3.070e-14, 999.97],
  [800, 1.136e-14, 999.99],
  [900, 5.759e-15, 1000],
  [1000, 3.561e-15, 1000],
];

export interface AirState {
  /** Pa */
  pressure: number;
  /** kg/m³ */
  density: number;
  /** K */
  temperature: number;
  /** m/s */
  soundSpeed: number;
}

const out: AirState = { pressure: 0, density: 0, temperature: 0, soundSpeed: 0 };

/** Atmosphere at geometric altitude h (m). Returns a shared object: copy it if you keep it. */
export function atmosphere(hMeters: number): AirState {
  const hKm = Math.max(-1, hMeters / 1000);
  if (hKm < 86) {
    const H = (R0_KM * hKm) / (R0_KM + hKm); // geopotential km
    let i = LAYERS.length - 1;
    while (i > 0 && H < LAYERS[i][0]) i--;
    const [hb, tb, lapse, pb] = LAYERS[i];
    const dh = H - hb;
    const T = tb + lapse * dh;
    const p = lapse === 0 ? pb * Math.exp((-G0 * dh * 1000) / (R_AIR * tb)) : pb * (tb / T) ** ((G0 * 1000) / (R_AIR * lapse));
    out.temperature = T;
    out.pressure = p;
    out.density = p / (R_AIR * T);
  } else if (hKm >= 1000) {
    out.temperature = 1000;
    out.density = 0;
    out.pressure = 0;
  } else {
    let i = 0;
    while (i < UPPER.length - 2 && hKm > UPPER[i + 1][0]) i++;
    const [h0, d0, t0] = UPPER[i];
    const [h1, d1, t1] = UPPER[i + 1];
    const f = (hKm - h0) / (h1 - h0);
    out.density = Math.exp(Math.log(d0) + f * (Math.log(d1) - Math.log(d0)));
    out.temperature = t0 + f * (t1 - t0);
    // Above 86 km the mean molecular weight drops; R_AIR keeps the pressure order-of-magnitude right,
    // which is all thrust back-pressure needs at these heights.
    out.pressure = out.density * R_AIR * out.temperature;
  }
  out.soundSpeed = Math.sqrt(GAMMA * R_AIR * Math.min(out.temperature, 300));
  return out;
}

export const SEA_LEVEL_PRESSURE = 101_325;
