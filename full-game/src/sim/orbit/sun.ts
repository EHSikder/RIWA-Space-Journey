import { AU, DEG } from '../core/constants';
import { centuriesTT } from '../core/time';
import { vec3, type Vec3 } from '../core/vec3';

/**
 * Geocentric Sun position, Meeus "Astronomical Algorithms" chapter 25 (low accuracy, ~0.01°).
 * Geometric position, mean equator and equinox of date; nutation and aberration (< 0.006°) are ignored.
 * Returned in the simulation's Earth-centred inertial frame (equatorial), metres.
 */
export function sunPosition(t: number): Vec3 {
  const T = centuriesTT(t);
  const L0 = 280.466_46 + 36_000.769_83 * T + 0.000_303_2 * T * T;
  const M = (357.529_11 + 35_999.050_29 * T - 0.000_153_7 * T * T) * DEG;
  const e = 0.016_708_634 - 0.000_042_037 * T - 0.000_000_126_7 * T * T;
  const C =
    (1.914_602 - 0.004_817 * T - 0.000_014 * T * T) * Math.sin(M) +
    (0.019_993 - 0.000_101 * T) * Math.sin(2 * M) +
    0.000_289 * Math.sin(3 * M);
  const lambda = (L0 + C) * DEG;
  const nu = M + C * DEG;
  const R = (1.000_001_018 * (1 - e * e)) / (1 + e * Math.cos(nu));
  const eps = (23.439_291_1 - 0.013_004_2 * T) * DEG;
  const r = R * AU;
  return vec3(r * Math.cos(lambda), r * Math.sin(lambda) * Math.cos(eps), r * Math.sin(lambda) * Math.sin(eps));
}
