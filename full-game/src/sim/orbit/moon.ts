import {
  DEG,
  EARTH_MOON_DISTANCE,
  MOON_EQUATOR_INCLINATION,
  MOON_ORBIT_INCLINATION,
  MU_EARTH,
  MU_MOON,
  OBLIQUITY_J2000,
} from '../core/constants';
import { centuriesTT } from '../core/time';
import { cross, dot, normalize, rotX, scale, sub, vec3, type Vec3 } from '../core/vec3';

/**
 * Moon model for the MVP: a circular orbit that is exactly consistent with the Circular Restricted
 * Three-Body Problem (CR3BP), so NRHO/halo orbits computed in the CR3BP stay periodic in the game.
 *
 *  - Radius 384,400 km, mean motion n = sqrt((μ⊕ + μ☾) / a³)  (period ≈ 27.28 d; real sidereal 27.32 d)
 *  - Orbit plane inclined 5.145° to the ecliptic; ascending node and starting phase from Meeus mean
 *    elements (ch. 47) at the mission epoch, so the Moon is where it really is (± ~6°, the equation of centre).
 *  - The node is frozen at the epoch (real regression is 19.3°/yr, ~1.6° per month) to keep the CR3BP exact.
 *  - Orientation follows Cassini's laws: spin axis 1.5427° from the ecliptic pole, coplanar with the orbit
 *    normal and the ecliptic pole; prime meridian on the mean sub-Earth point. This reproduces the real
 *    ±6.7° latitude libration.
 * See docs/02-game-design.md section 6.1 for why this model was chosen.
 */
export interface MoonModel {
  readonly epoch: number;
  readonly radius: number;
  readonly meanMotion: number;
  readonly period: number;
  /** Unit orbit normal and unit spin axis (equatorial inertial frame). */
  readonly orbitNormal: Vec3;
  readonly spinAxis: Vec3;
  position(t: number): Vec3;
  velocity(t: number): Vec3;
  /** Body-fixed axes: x toward mean Earth (0° lon), z spin axis (north), y = z × x (90° E). */
  bodyAxes(t: number): { x: Vec3; y: Vec3; z: Vec3 };
}

const eclipticToEquatorial = (v: Vec3): Vec3 => rotX(v, OBLIQUITY_J2000);

export function meanLunarElements(t: number): { meanLongitude: number; ascendingNode: number } {
  const T = centuriesTT(t);
  const L = 218.316_447_7 + 481_267.881_234_21 * T - 0.001_578_6 * T * T;
  const node = 125.044_547_9 - 1_934.136_289_1 * T + 0.002_075_4 * T * T;
  return { meanLongitude: L * DEG, ascendingNode: node * DEG };
}

export function createMoonModel(epoch: number): MoonModel {
  const a = EARTH_MOON_DISTANCE;
  const n = Math.sqrt((MU_EARTH + MU_MOON) / (a * a * a));
  const { meanLongitude, ascendingNode: node } = meanLunarElements(epoch);
  const u0 = meanLongitude - node;
  const i = MOON_ORBIT_INCLINATION;
  const cO = Math.cos(node), sO = Math.sin(node), ci = Math.cos(i), si = Math.sin(i);

  // In-plane basis (ecliptic frame): P points to the ascending node, Q is 90° ahead in the orbit.
  const P = eclipticToEquatorial(vec3(cO, sO, 0));
  const Q = eclipticToEquatorial(vec3(-sO * ci, cO * ci, si));
  const orbitNormal = normalize(cross(P, Q));

  // Cassini state: spin axis tilted from the ecliptic pole away from the orbit normal.
  const I = MOON_EQUATOR_INCLINATION;
  const spinAxis = normalize(eclipticToEquatorial(vec3(-Math.sin(I) * sO, Math.sin(I) * cO, Math.cos(I))));

  const position = (t: number): Vec3 => {
    const u = u0 + n * (t - epoch);
    const cu = Math.cos(u), su = Math.sin(u);
    return vec3(a * (P.x * cu + Q.x * su), a * (P.y * cu + Q.y * su), a * (P.z * cu + Q.z * su));
  };
  const velocity = (t: number): Vec3 => {
    const u = u0 + n * (t - epoch);
    const cu = Math.cos(u), su = Math.sin(u);
    const s = a * n;
    return vec3(s * (-P.x * su + Q.x * cu), s * (-P.y * su + Q.y * cu), s * (-P.z * su + Q.z * cu));
  };
  const bodyAxes = (t: number) => {
    const toEarth = normalize(scale(position(t), -1));
    const x = normalize(sub(toEarth, scale(spinAxis, dot(toEarth, spinAxis))));
    const z = spinAxis;
    return { x, y: cross(z, x), z };
  };

  return {
    epoch,
    radius: a,
    meanMotion: n,
    period: (2 * Math.PI) / n,
    orbitNormal,
    spinAxis,
    position,
    velocity,
    bodyAxes,
  };
}
