/**
 * Rollout to the pad, in the launch-site scene (pad-centred metres, x east, z south).
 *
 *  - SLS: Crawler-Transporter 2 carries Mobile Launcher 1 and the rocket 6.8 km from the VAB at up to
 *    1 mph, up the 5% ramp to Pad 39B, keeping the vehicle within ±10 arcmin of vertical with its jacking,
 *    equalization and leveling (JEL) cylinders, then sets the launcher down on its pad mounts.
 *  - Falcon Heavy: the transporter-erector rolls the horizontal rocket from the hangar up the ramp and
 *    raises it vertical at Pad 39A.
 *  - Vulcan: the mobile launch platform rides rails from the VIF up a gentle grade to SLC-41.
 *
 * Guided drives itself. In Expert you drive (W/S), steer (A/D), level (Q/E) and raise (R).
 */
import type { LaunchVehicleId } from '../sim/design/catalog';
import { llToXZ, ROLLOUT_ROUTES } from './scene/terrainTex';

export type RolloutKind = 'crawler' | 'te' | 'rail';

const DEG = Math.PI / 180;
/** Level ground around the pads (scene y), the pad deck is at 0. */
export const GROUND = -13;
const RAMP_LEN = 280;
/** Vertical curves at the foot and the top of a ramp: the grade builds up and eases off over this distance. */
const CURVE = 40;

export interface RolloutPath {
  kind: RolloutKind;
  /** Polyline in the scene (x, z). */
  pts: [number, number][];
  /** Cumulative length at each point. */
  cum: number[];
  length: number;
  rampStart: number;
  vmax: number;
}

function buildPath(kind: RolloutKind, pts: [number, number][], vmax: number, ramp = RAMP_LEN): RolloutPath {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const length = cum[cum.length - 1];
  return { kind, pts, cum, length, rampStart: Math.max(0, length - ramp), vmax };
}

/** The route in the current pad's scene frame (set the pad first). */
export function rolloutPath(lv: LaunchVehicleId): RolloutPath {
  // Falcon Heavy: from the hangar, then straight north up the ramp to the launch mount
  if (lv === 'falcon_heavy') return buildPath('te', ROLLOUT_ROUTES.te.map(llToXZ), 0.5, 240);
  // Vulcan: rails from the VIF, climbing at about 2.5% the whole way
  if (lv === 'vulcan_vc6') return buildPath('rail', ROLLOUT_ROUTES.rail.map(llToXZ), 0.3, 1e9);
  // SLS: the 39B crawlerway, two curves, then straight north up the 5% ramp
  return buildPath('crawler', ROLLOUT_ROUTES.crawler.map(llToXZ), 0.447);
}

/** Point, heading and slope at distance s. */
export function pathAt(p: RolloutPath, s: number): { x: number; z: number; y: number; heading: number; slope: number } {
  const c = Math.max(0, Math.min(p.length, s));
  let i = 1;
  while (i < p.pts.length - 1 && p.cum[i] < c) i++;
  const [x0, z0] = p.pts[i - 1];
  const [x1, z1] = p.pts[i];
  const segLen = p.cum[i] - p.cum[i - 1] || 1;
  const f = (c - p.cum[i - 1]) / segLen;
  const { y, slope } = rampAt(p, c);
  return { x: x0 + (x1 - x0) * f, z: z0 + (z1 - z0) * f, y, heading: Math.atan2(x1 - x0, -(z1 - z0)), slope };
}

/**
 * Height and grade along the ramp: a trapezoidal grade profile (the vertical curves at either end) whose
 * full grade is set so the ramp climbs exactly from the ground to the pad deck.
 */
function rampAt(p: RolloutPath, c: number): { y: number; slope: number } {
  const len = p.length - p.rampStart;
  if (len <= 0 || c <= p.rampStart) return { y: GROUND, slope: 0 };
  const T = Math.min(CURVE, len / 3);
  const g = -GROUND / (len - T);
  const u = c - p.rampStart;
  let rise: number;
  let grade: number;
  if (u < T) {
    grade = (g * u) / T;
    rise = (g * u * u) / (2 * T);
  } else if (u < len - T) {
    grade = g;
    rise = g * (u - T / 2);
  } else {
    const w = Math.min(T, len - u);
    grade = (g * w) / T;
    rise = -GROUND - (g * w * w) / (2 * T);
  }
  return { y: GROUND + rise, slope: Math.atan(grade) };
}

export interface RolloutState {
  path: RolloutPath;
  s: number;
  v: number;
  /** Commanded speed (m/s). */
  vCmd: number;
  /** Offset from the centreline (m) and steering rate (m/s). */
  lateral: number;
  steer: number;
  /** JEL leveling correction (deg) and the vehicle's tilt from vertical (deg). */
  level: number;
  tilt: number;
  /** Transporter-erector angle (0 horizontal, 90 vertical). */
  erect: number;
  /** Final set-down of the launcher on its pad mounts (0…1). */
  setDown: number;
  phase: 'drive' | 'erect' | 'setdown' | 'done';
  /** Elapsed game seconds. */
  t: number;
  stops: number;
  incidents: string[];
  hold: number;
  /** Seconds spent driving beyond the ±10′ tilt limit. */
  overTilt: number;
}

/** ±10 arcmin keeps the stack within its load limits. */
export const TILT_LIMIT = 10 / 60;
const TILT_STOP = 0.5;
const LANE_LIMIT = 1.5;

export function newRollout(lv: LaunchVehicleId): RolloutState {
  const path = rolloutPath(lv);
  return { path, s: 0, v: 0, vCmd: 0, lateral: 0, steer: 0, level: 0, tilt: 0, erect: path.kind === 'te' ? 0 : 90, setDown: 0, phase: 'drive', t: 0, stops: 0, incidents: [], hold: 0, overTilt: 0 };
}

export interface RolloutInput {
  /** −1…1 throttle (W/S), steering (A/D), leveling (Q/E), erect (R held). */
  throttle: number;
  steer: number;
  level: number;
  erect: boolean;
}

/** Advance by dt game seconds. Guided flies it; Expert takes `inp`. */
export function stepRollout(r: RolloutState, dt: number, guided: boolean, inp: RolloutInput): RolloutState {
  const p = r.path;
  const n = { ...r, incidents: r.incidents };
  n.t += dt;
  if (n.hold > 0) {
    n.hold = Math.max(0, n.hold - dt);
    n.v = 0;
    return n;
  }
  if (n.phase === 'drive') {
    const toGo = p.length - n.s;
    const here = pathAt(p, n.s);
    const limit = here.slope > 0 ? p.vmax * 0.8 : p.vmax;
    // slow to a creep for the final metres
    const approach = Math.max(0.03, Math.min(limit, toGo * 0.02));
    if (guided) n.vCmd = Math.min(limit, approach);
    else n.vCmd = Math.max(0, Math.min(limit, n.vCmd + inp.throttle * 0.05 * dt));
    n.v += Math.sign(n.vCmd - n.v) * Math.min(Math.abs(n.vCmd - n.v), 0.02 * dt);
    n.s = Math.min(p.length + 2, n.s + n.v * dt);
    // steering: the crawler drifts off the line unless corrected
    if (p.kind === 'crawler') {
      const drift = Math.sin(n.s / 90) * 0.0015 + Math.sin(n.s / 37) * 0.001;
      if (guided) n.steer = -n.lateral * 0.02;
      else n.steer += inp.steer * 0.002 * dt;
      n.steer = Math.max(-0.03, Math.min(0.03, n.steer));
      n.lateral += (n.steer + drift) * n.v * dt * 4;
      if (Math.abs(n.lateral) > LANE_LIMIT) {
        n.incidents = [...n.incidents, 'Crawler drifted off its lane: stopped and re-aligned'];
        n.stops++;
        n.hold = 2 * 3600;
        n.lateral = Math.sign(n.lateral) * 0.5;
        n.steer = 0;
        n.vCmd = 0;
      }
      // leveling: the ramp tilts the crawler; the JEL cylinders keep the launcher level
      const slopeDeg = here.slope / DEG;
      if (guided) n.level += Math.sign(slopeDeg - n.level) * Math.min(Math.abs(slopeDeg - n.level), 0.05 * dt);
      else n.level += inp.level * 0.05 * dt;
      n.level = Math.max(-1, Math.min(4, n.level));
      n.tilt = slopeDeg - n.level + Math.sin(n.t * 0.7) * 0.01;
      if (Math.abs(n.tilt) > TILT_LIMIT && n.v > 0) {
        n.overTilt += dt;
        if (n.overTilt > 60 && !n.incidents.some((i) => i.startsWith('Tilt beyond'))) {
          n.incidents = [...n.incidents, 'Tilt beyond ±10′ for over a minute: the stack loads must be reviewed before launch'];
        }
      }
      if (Math.abs(n.tilt) > TILT_STOP && n.v > 0) {
        n.incidents = [...n.incidents, `Tilt ${Math.abs(n.tilt).toFixed(2)}° exceeded the vehicle limit: stopped for a structural inspection`];
        n.stops++;
        n.hold = 12 * 3600;
        n.vCmd = 0;
        n.level = slopeDeg;
        n.tilt = 0;
      }
    }
    if (p.kind === 'rail' && n.s > p.length + 0.6) {
      n.incidents = [...n.incidents, 'Overran the pad mounts: backed up and re-indexed'];
      n.hold = 3600;
      n.s = p.length;
    }
    if (n.s >= p.length - 0.15 && n.v < 0.05) {
      n.s = Math.min(n.s, p.length);
      n.v = 0;
      n.phase = p.kind === 'te' ? 'erect' : p.kind === 'crawler' ? 'setdown' : 'done';
    }
  } else if (n.phase === 'erect') {
    const rate = 90 / 600; // about ten minutes, horizontal to vertical
    if (guided || inp.erect) n.erect = Math.min(90, n.erect + rate * dt);
    if (n.erect >= 90) n.phase = 'done';
  } else if (n.phase === 'setdown') {
    n.setDown = Math.min(1, n.setDown + dt / 1800);
    if (n.setDown >= 1) n.phase = 'done';
  }
  return n;
}

/** Program hours the rollout took (driving, holds, set-down). */
export const rolloutHours = (r: RolloutState) => r.t / 3600;
