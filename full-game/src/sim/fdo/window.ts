/**
 * The lunar launch window. The parking orbit must contain the direction the spacecraft departs toward —
 * roughly opposite where the Moon will be when it arrives — so that translunar injection is an in-plane
 * burn. At any launch time the plane through the launch site and that direction fixes the launch azimuth;
 * as the Earth turns, the azimuth swings, and the window is the time the azimuth stays inside the range
 * safety limits (72°–108° from the Cape, as for Apollo). Two windows a day, a few hours each.
 */
import { DEG, R_EARTH } from '../core/constants';
import { gmst } from '../core/time';
import { cross, dot, normalize, scale, vec3, type Vec3 } from '../core/vec3';
import type { MoonModel } from '../orbit/moon';

export interface Site {
  lat: number;
  lon: number;
}

export const PADS: Record<'lc39a' | 'lc39b' | 'slc41', Site> = {
  lc39b: { lat: 28.6272 * DEG, lon: -80.6208 * DEG },
  lc39a: { lat: 28.6084 * DEG, lon: -80.6043 * DEG },
  slc41: { lat: 28.5835 * DEG, lon: -80.5831 * DEG },
};

/** Launch-site position in the inertial frame of date at sim time t. */
export function siteInertial(site: Site, t: number): Vec3 {
  const th = gmst(t) + site.lon;
  return vec3(R_EARTH * Math.cos(site.lat) * Math.cos(th), R_EARTH * Math.cos(site.lat) * Math.sin(th), R_EARTH * Math.sin(site.lat));
}

export interface WindowOptions {
  azMin?: number;
  azMax?: number;
  /** Ascent and parking-orbit coast before TLI, and the translunar transfer, for the target direction. */
  tliDelayH?: number;
  transferDays?: number;
}

/**
 * Launch azimuth (rad, from north through east) that puts the parking orbit in the plane of the site and
 * the departure direction, and that plane's inclination. Always the eastward (prograde) solution.
 */
export function launchAzimuth(site: Site, t: number, moon: MoonModel, o: WindowOptions = {}): { az: number; inc: number; normal: Vec3 } {
  const tArr = t + (o.tliDelayH ?? 1.5) * 3600 + (o.transferDays ?? 3.5) * 86_400;
  const u = scale(normalize(moon.position(tArr)), -1);
  const rs = normalize(siteInertial(site, t));
  let h = normalize(cross(rs, u));
  if (h.z < 0) h = scale(h, -1);
  const vdir = cross(h, rs);
  const up = rs;
  const east = normalize(cross(vec3(0, 0, 1), up));
  const north = cross(up, east);
  const az = Math.atan2(dot(vdir, east), dot(vdir, north));
  return { az, inc: Math.acos(h.z), normal: h };
}

export interface LaunchWindow {
  open: number;
  close: number;
  /** The time the azimuth crosses due east (the middle of the window). */
  centre: number;
}

/** The windows between t0 and t1 (sim times), scanning minute by minute. */
export function lunarWindows(site: Site, t0: number, t1: number, moon: MoonModel, o: WindowOptions = {}): LaunchWindow[] {
  const lo = (o.azMin ?? 72) * DEG, hi = (o.azMax ?? 108) * DEG;
  const out: LaunchWindow[] = [];
  let open: number | null = null;
  let centre = 0;
  let bestDev = Infinity;
  for (let t = t0; t <= t1; t += 60) {
    const { az } = launchAzimuth(site, t, moon, o);
    const inside = az >= lo && az <= hi;
    if (inside && open === null) {
      open = t;
      bestDev = Infinity;
    }
    if (inside) {
      const dev = Math.abs(az - 90 * DEG);
      if (dev < bestDev) { bestDev = dev; centre = t; }
    }
    if (!inside && open !== null) {
      out.push({ open, close: t - 60, centre });
      open = null;
    }
  }
  if (open !== null) out.push({ open, close: t1, centre });
  return out;
}
