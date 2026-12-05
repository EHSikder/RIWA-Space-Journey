/**
 * Who can see whom: the Sun (eclipses by the Earth and the Moon, with penumbra), the Deep Space Network
 * stations (elevation mask, the Moon in the way), and a site on the lunar surface (for RELAY-1's
 * coverage of the far side). All positions geocentric, inertial frame of date.
 */
import { DEG, R_EARTH, R_MOON, R_SUN } from '../core/constants';
import { gmst } from '../core/time';
import { dot, norm, sub, vec3, type Vec3 } from '../core/vec3';
import type { MoonModel } from '../orbit/moon';

/**
 * Fraction of the Sun's disc visible from p past one occulting sphere (centre c, radius R): the overlap
 * of two discs in apparent angle (conical shadow: umbra 0, penumbra in between, full Sun 1).
 */
function visibleFraction(p: Vec3, sun: Vec3, c: Vec3, R: number): number {
  const s = sub(sun, p), b = sub(c, p);
  const ds = norm(s), db = norm(b);
  if (db <= R) return 0;
  const a = Math.asin(Math.min(1, R_SUN / ds)); // Sun's apparent radius
  const r = Math.asin(Math.min(1, R / db)); // body's apparent radius
  const cosc = dot(s, b) / (ds * db);
  const c0 = Math.acos(Math.max(-1, Math.min(1, cosc))); // separation of the centres
  if (c0 >= a + r) return 1;
  if (c0 <= r - a) return 0; // total
  if (c0 <= a - r) return 1 - (r * r) / (a * a); // annular
  // partial overlap of two circles (small-angle, flat)
  const x = (c0 * c0 + a * a - r * r) / (2 * c0);
  const y = Math.sqrt(Math.max(0, a * a - x * x));
  const area = a * a * Math.acos(Math.max(-1, Math.min(1, x / a))) + r * r * Math.acos(Math.max(-1, Math.min(1, (c0 - x) / r))) - c0 * y;
  return 1 - area / (Math.PI * a * a);
}

/** Sunlight fraction at p (0 in umbra, 1 in full Sun), the Earth and the Moon both able to block it. */
export function sunlight(p: Vec3, sun: Vec3, moon: Vec3): number {
  return Math.min(visibleFraction(p, sun, vec3(0, 0, 0), R_EARTH), visibleFraction(p, sun, moon, R_MOON));
}

/** True if the straight line from a to b clears the sphere (centre c, radius R + margin). */
export function clearOf(a: Vec3, b: Vec3, c: Vec3, R: number): boolean {
  const d = sub(b, a);
  const len2 = dot(d, d);
  const u = len2 > 0 ? Math.max(0, Math.min(1, dot(sub(c, a), d) / len2)) : 0;
  const q = vec3(a.x + d.x * u - c.x, a.y + d.y * u - c.y, a.z + d.z * u - c.z);
  return dot(q, q) > R * R;
}

export interface Station {
  id: 'gds' | 'mdscc' | 'cdscc';
  name: string;
  lat: number;
  lon: number;
}

/** The three Deep Space Network complexes, ~120° apart in longitude. */
export const DSN: Station[] = [
  { id: 'gds', name: 'Goldstone', lat: 35.4267 * DEG, lon: -116.89 * DEG },
  { id: 'mdscc', name: 'Madrid', lat: 40.4314 * DEG, lon: -4.2481 * DEG },
  { id: 'cdscc', name: 'Canberra', lat: -35.4014 * DEG, lon: 148.9817 * DEG },
];
/** Elevation mask for tracking (rad). */
export const DSN_MASK = 10 * DEG;

/** Station position and its local "up" in the inertial frame at t (spherical Earth: elevation to ~0.2°). */
export function stationInertial(st: Station, t: number): { r: Vec3; up: Vec3 } {
  const th = gmst(t) + st.lon;
  const up = vec3(Math.cos(st.lat) * Math.cos(th), Math.cos(st.lat) * Math.sin(th), Math.sin(st.lat));
  return { r: vec3(up.x * R_EARTH, up.y * R_EARTH, up.z * R_EARTH), up };
}

export interface StationView {
  station: Station;
  /** Elevation of the spacecraft above the station's horizon (rad). */
  elevation: number;
  range: number;
  /** Above the mask and not behind the Moon. */
  visible: boolean;
}

/** How each DSN station sees the spacecraft at p. */
export function dsnViews(p: Vec3, t: number, moon: Vec3): StationView[] {
  return DSN.map((station) => {
    const { r, up } = stationInertial(station, t);
    const los = sub(p, r);
    const range = norm(los);
    const elevation = Math.asin(dot(los, up) / range);
    return { station, elevation, range, visible: elevation >= DSN_MASK && clearOf(r, p, moon, R_MOON) };
  });
}

/** The best station in view (highest elevation), or null in a blackout. */
export function dsnBest(p: Vec3, t: number, moon: Vec3): StationView | null {
  let best: StationView | null = null;
  for (const v of dsnViews(p, t, moon)) if (v.visible && (!best || v.elevation > best.elevation)) best = v;
  return best;
}

/** A point on the lunar surface (selenographic lat/lon, rad) in the inertial frame at t, with its "up". */
export function lunarSiteInertial(lat: number, lon: number, t: number, moon: MoonModel): { r: Vec3; up: Vec3 } {
  const ax = moon.bodyAxes(t);
  const cl = Math.cos(lat);
  const ux = cl * Math.cos(lon), uy = cl * Math.sin(lon), uz = Math.sin(lat);
  const up = vec3(ax.x.x * ux + ax.y.x * uy + ax.z.x * uz, ax.x.y * ux + ax.y.y * uy + ax.z.y * uz, ax.x.z * ux + ax.y.z * uy + ax.z.z * uz);
  const m = moon.position(t);
  return { r: vec3(m.x + up.x * R_MOON, m.y + up.y * R_MOON, m.z + up.z * R_MOON), up };
}

/** Elevation of p above a lunar site's horizon (rad); the relay link needs it above a few degrees. */
export function lunarSiteElevation(lat: number, lon: number, p: Vec3, t: number, moon: MoonModel): number {
  const { r, up } = lunarSiteInertial(lat, lon, t, moon);
  const los = sub(p, r);
  return Math.asin(dot(los, up) / norm(los));
}
