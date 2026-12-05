/**
 * The crew's day, as a flight plan: 8.5 hours of sleep in every 24, post-sleep, meals, a 45-minute
 * exercise slot each on the one flywheel device, work blocks, a daily public-affairs event, pre-sleep —
 * and the mission events laid over it: burn preps (crew strapped in, the ship configured), the burns,
 * RELAY-1's release, LiOH canister changes every 12 hours on a canister design. Sleep never overlaps a
 * burn or its prep: the sleep period moves, and the days after it with it.
 */
import type { Activity } from './eclss';

export interface CrewMember {
  role: 'CDR' | 'PLT' | 'MS1' | 'MS2';
  name: string;
  /** The player flies as commander. */
  player: boolean;
}

export const ROSTER: CrewMember[] = [
  { role: 'CDR', name: 'You', player: true },
  { role: 'PLT', name: 'Maya Okafor', player: false },
  { role: 'MS1', name: 'Luis Ferreira', player: false },
  { role: 'MS2', name: 'Anika Sato', player: false },
];

export const crewFor = (size: number) => ROSTER.slice(0, size);

export type TimelineKind =
  | 'sleep' | 'postSleep' | 'meal' | 'exercise' | 'work' | 'pao' | 'preSleep'
  | 'burnPrep' | 'burn' | 'release' | 'scrubber';

export interface TimelineItem {
  t0: number;
  t1: number;
  kind: TimelineKind;
  title: string;
  /** Crew indices taking part. */
  crew: number[];
  /** Mission event this belongs to. */
  eventId?: string;
}

export interface MissionEvent {
  id: string;
  title: string;
  t: number;
  kind: 'burn' | 'release';
  /** Preparation before the event (h). */
  prepH: number;
  /** Duration of the event itself (h). */
  durH: number;
}

const H = 3600;
const SLEEP_H = 8.5, AWAKE_H = 15.5;

/**
 * The flight plan from t0 (crew awake, `awakeSinceH` hours into their day) to t1. `lioh` adds the
 * canister changes.
 */
export function buildTimeline(events: MissionEvent[], crewSize: number, t0: number, t1: number, opts: { lioh: boolean; awakeSinceH?: number }): TimelineItem[] {
  const all = Array.from({ length: crewSize }, (_, i) => i);
  const protectedWin = events.map((e) => [e.t - e.prepH * H - 0.5 * H, e.t + (e.durH + 0.5) * H] as const);
  const clash = (a: number, b: number) => protectedWin.find(([p, q]) => a < q && b > p);
  const items: TimelineItem[] = [];
  let wake = t0 - (opts.awakeSinceH ?? 2) * H;
  while (wake < t1) {
    // the next sleep period, moved clear of any protected window
    let s = wake + AWAKE_H * H;
    for (let guard = 0; guard < 4; guard++) {
      const c = clash(s, s + SLEEP_H * H);
      if (!c) break;
      // earlier if that keeps a sensible day, otherwise after the window
      const early = c[0] - SLEEP_H * H;
      s = early - wake >= 10 * H ? early : c[1];
    }
    const day = (a: number, b: number, kind: TimelineKind, title: string, crew = all) => {
      const x0 = Math.max(a, t0), x1 = Math.min(b, t1);
      if (x1 > x0 && b <= s + 1) items.push({ t0: x0, t1: x1, kind, title, crew });
    };
    day(wake, wake + 1 * H, 'postSleep', 'Post-sleep: hygiene, status check');
    day(wake + 1 * H, wake + 1.5 * H, 'meal', 'Breakfast');
    for (let i = 0; i < crewSize; i++) day(wake + (2 + i) * H, wake + (2.75 + i) * H, 'exercise', 'Exercise (flywheel)', [i]);
    day(wake + 6 * H, wake + 7 * H, 'meal', 'Lunch');
    day(wake + 8 * H, wake + 8.5 * H, 'pao', 'Public-affairs event', all.slice(0, 2));
    day(wake + 11 * H, wake + 12 * H, 'meal', 'Dinner');
    day(s - 1.5 * H, s, 'preSleep', 'Pre-sleep: stow, status report');
    if (opts.lioh) {
      day(wake + 0.5 * H, wake + 0.75 * H, 'scrubber', 'Change a LiOH canister', [items.length % crewSize]);
      day(wake + 12.5 * H, wake + 12.75 * H, 'scrubber', 'Change a LiOH canister', [(items.length + 1) % crewSize]);
    }
    if (s < t1) items.push({ t0: Math.max(s, t0), t1: Math.min(s + SLEEP_H * H, t1), kind: 'sleep', title: 'Sleep', crew: all });
    wake = s + SLEEP_H * H;
  }
  // mission events override routine items they overlap (sleep has already been moved clear)
  for (const e of events) {
    const a = e.t - e.prepH * H, b = e.t + e.durH * H;
    for (let k = items.length - 1; k >= 0; k--) {
      const it = items[k];
      if (it.kind !== 'sleep' && it.kind !== 'scrubber' && it.t0 < b && it.t1 > a) items.splice(k, 1);
    }
    items.push({ t0: a, t1: e.t, kind: 'burnPrep', title: `${e.title}: preparation`, crew: all, eventId: e.id });
    items.push({ t0: e.t, t1: b, kind: e.kind === 'burn' ? 'burn' : 'release', title: e.title, crew: all, eventId: e.id });
  }
  return items.sort((p, q) => p.t0 - q.t0);
}

/** What crew member i is doing at t, for metabolism. Gaps between items are work. */
export function activityAt(items: TimelineItem[], i: number, t: number): Activity {
  let kind: TimelineKind | null = null;
  for (const it of items) {
    if (it.t0 > t) break;
    if (t < it.t1 && it.crew.includes(i)) kind = it.kind;
  }
  if (kind === 'sleep') return 'sleep';
  if (kind === 'exercise') return 'exercise';
  if (kind === 'meal' || kind === 'pao' || kind === 'postSleep' || kind === 'preSleep') return 'rest';
  return 'work';
}

/** The items running at t (for the timeline page). */
export const itemsAt = (items: TimelineItem[], t: number) => items.filter((it) => it.t0 <= t && t < it.t1);
