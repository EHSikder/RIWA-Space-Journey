/**
 * Launch-day weather at the Cape, seeded, and the launch commit criteria the Launch Weather Officer
 * evaluates against it.
 *
 * A day is a set of convective cells (Florida summer afternoons build them along the sea breeze; winter
 * brings few) plus slowly varying ground winds, temperature and sea state. Each cell grows as cumulus,
 * matures with an anvil, lightning and charged clouds overhead, then decays, while passing the pad at
 * its own closest distance. Winter days may bring a front: strong gusty winds, a cold morning, a thick
 * cloud layer and a rough sea in the abort-recovery zone.
 *
 * The rules are the real ones in simplified form (NASA/45th Weather Squadron launch commit criteria):
 * cumulus within 10 nmi, attached anvil within 10 nmi, lightning within 10 nmi in the last 30 min, a
 * field mill above 1.5 kV/m, a thick cloud layer through the freezing level, peak ground winds, the
 * temperature limit of the cryogenic stack, the sea state for crew recovery after an abort, and the
 * upper-level winds from Flight Dynamics.
 */
import { createRng } from '../../sim/core/rng';

export interface Weather {
  /** Nearest cumulus with tops colder than −20 °C (nmi; Infinity when none). */
  cumulusNmi: number;
  /** Nearest attached anvil (nmi). */
  anvilNmi: number;
  /** Minutes since the last strike within 10 nmi (Infinity when none today). */
  lightningMin: number;
  /** Electric field at the nearest field mill (kV/m, magnitude). */
  fieldKvm: number;
  /** Ground winds at 60 ft: mean and peak (kn), and where they come from (deg). */
  windKn: number;
  peakKn: number;
  windFromDeg: number;
  tempF: number;
  /** Significant wave height in the abort-recovery zone (ft). */
  seaFt: number;
  /** A cloud layer at least 4,500 ft thick through the freezing level within 5 nmi. */
  thickCloud: boolean;
  /** Sky condition, for the briefings. */
  sky: string;
}

export type RuleId = 'cumulus' | 'anvil' | 'lightning' | 'fieldMill' | 'thickCloud' | 'groundWinds' | 'temperature' | 'seaState' | 'upperWinds';

export interface Rule {
  id: RuleId;
  name: string;
  limit: string;
}

export const LCC_RULES: Rule[] = [
  { id: 'cumulus', name: 'Cumulus cloud rule', limit: 'no cumulus with tops colder than −20 °C within 10 nmi' },
  { id: 'anvil', name: 'Anvil cloud rule', limit: 'no attached anvil within 10 nmi' },
  { id: 'lightning', name: 'Lightning rule', limit: 'no strike within 10 nmi in the last 30 min' },
  { id: 'fieldMill', name: 'Field mill rule', limit: 'electric field under 1.5 kV/m' },
  { id: 'thickCloud', name: 'Thick cloud layer rule', limit: 'no layer ≥ 4,500 ft thick through the freezing level' },
  { id: 'groundWinds', name: 'Ground winds', limit: 'peak wind at 60 ft ≤ 34 kn' },
  { id: 'temperature', name: 'Temperature', limit: 'at least 40 °F at the pad' },
  { id: 'seaState', name: 'Abort-zone sea state', limit: 'waves ≤ 7 ft for crew recovery' },
  { id: 'upperWinds', name: 'Upper-level winds', limit: 'Flight Dynamics: loads within limits (q·α margin ≥ 0)' },
];

export const RULE_LIMITS = { cumulusNmi: 10, anvilNmi: 10, lightningMin: 30, fieldKvm: 1.5, peakKn: 34, tempF: 40, seaFt: 7 };

interface Cell {
  /** Peak (mature) time, UTC hours of the day. */
  tPeak: number;
  /** Life: growth before the peak and decay after it (h). */
  grow: number;
  decay: number;
  /** Closest distance to the pad (nmi), the time of closest approach (UTC h) and the drift speed (nmi/h). */
  dMin: number;
  tMin: number;
  speed: number;
  /** Strength 0…1: whether it produces lightning and how far its anvil reaches. */
  strength: number;
}

interface Day {
  cells: Cell[];
  front: number;
  windBase: number;
  windFrom: number;
  tempMin: number;
  tempMax: number;
  seaBase: number;
  phases: number[];
}

const dayCache = new Map<string, Day>();

/** The weather systems of one calendar day. `month` is 1–12. */
function dayOf(seed: number, attempt: number, month: number): Day {
  const key = `${seed}:${attempt}:${month}`;
  const hit = dayCache.get(key);
  if (hit) return hit;
  const rng = createRng((seed ^ 0x77e4_1a2b) + attempt * 7919);
  const summer = 0.5 - 0.5 * Math.cos(((month - 1) / 12) * 2 * Math.PI); // 0 in January, 1 in July
  const stormDay = rng.next() < 0.15 + 0.55 * summer;
  const n = stormDay ? 2 + Math.floor(rng.next() * (2 + 4 * summer)) : rng.next() < 0.3 ? 1 : 0;
  const cells: Cell[] = [];
  for (let i = 0; i < n; i++) {
    // sea-breeze storms build in the afternoon (local 13–19 h = 18–24 UTC); a few at other times
    const afternoon = rng.next() < 0.8;
    const tPeak = afternoon ? 18 + rng.next() * 6 : rng.next() * 24;
    cells.push({
      tPeak,
      grow: 0.6 + rng.next() * 0.8,
      decay: 0.8 + rng.next() * 1.2,
      dMin: rng.next() < 0.45 ? rng.next() * 8 : 8 + rng.next() * 30,
      tMin: tPeak + (rng.next() - 0.5) * 2,
      speed: 6 + rng.next() * 14,
      strength: 0.4 + rng.next() * 0.6,
    });
  }
  const winter = 1 - summer;
  const front = rng.next() < 0.25 * winter ? 0.5 + rng.next() * 0.5 : 0;
  const day: Day = {
    cells,
    front,
    windBase: 6 + rng.next() * 8 + front * 14,
    windFrom: front ? 300 + rng.next() * 50 : rng.next() * 360,
    tempMin: 48 + summer * 24 + (rng.next() - 0.5) * 8 - front * 14,
    tempMax: 66 + summer * 22 + (rng.next() - 0.5) * 6 - front * 8,
    seaBase: 2 + rng.next() * 2.5 + winter * 1.5 + front * 4,
    phases: Array.from({ length: 6 }, () => rng.next() * Math.PI * 2),
  };
  dayCache.set(key, day);
  return day;
}

/** Cell maturity at time t (0 = not there; 0…1 growing; 1 mature; decaying to 0). */
function maturity(c: Cell, t: number): { m: number; mature: boolean } {
  if (t < c.tPeak - c.grow || t > c.tPeak + c.decay) return { m: 0, mature: false };
  if (t <= c.tPeak) return { m: (t - (c.tPeak - c.grow)) / c.grow, mature: t > c.tPeak - c.grow * 0.35 };
  return { m: 1 - (t - c.tPeak) / c.decay, mature: t < c.tPeak + c.decay * 0.6 };
}

const distance = (c: Cell, t: number) => Math.hypot(c.dMin, c.speed * (t - c.tMin));

/**
 * The weather at a moment. `utcMs` is the time; `attempt` selects the calendar day's systems (each
 * recycle is a new day), `month` the season.
 */
export function weatherAt(seed: number, attempt: number, month: number, utcMs: number): Weather {
  const d = dayOf(seed, attempt, month);
  const t = ((utcMs / 3_600_000) % 24 + 24) % 24;
  let cumulus = Infinity;
  let anvil = Infinity;
  let lightningMin = Infinity;
  let field = 0.1;
  for (const c of d.cells) {
    const { m, mature } = maturity(c, t);
    const dist = distance(c, t);
    if (m > 0.15) cumulus = Math.min(cumulus, dist);
    if (mature) {
      // the anvil spreads downwind ahead of the core
      anvil = Math.min(anvil, Math.max(0, dist - 4 - 10 * c.strength));
      field = Math.max(field, Math.min(6, (c.strength * 4) / Math.max(1, dist / 3)));
    }
    // minutes since this cell last struck within 10 nmi
    if (c.strength > 0.55) {
      for (let k = 0; k <= 180; k += 5) {
        const tk = t - k / 60;
        const mk = maturity(c, tk);
        if (mk.mature && distance(c, tk) <= 10) {
          lightningMin = Math.min(lightningMin, k);
          break;
        }
      }
    }
  }
  const p = d.phases;
  // ground winds: a sea breeze in the afternoon, gusts that come and go
  const seaBreeze = Math.max(0, Math.sin(((t - 14) / 12) * Math.PI)) * 4;
  const windKn = Math.max(1, d.windBase + seaBreeze + 2.5 * Math.sin(t * 0.9 + p[0]) + 1.5 * Math.sin(t * 2.3 + p[1]));
  const gust = 1.25 + 0.15 * Math.sin(t * 1.7 + p[2]) + 0.1 * Math.sin(t * 5.1 + p[3]) + d.front * 0.25;
  const peakKn = windKn * gust + (anvil < 5 ? 12 : 0);
  // temperature: warmest in the mid-afternoon (20 UTC), coldest before dawn
  const tempF = (d.tempMin + d.tempMax) / 2 + ((d.tempMax - d.tempMin) / 2) * Math.cos(((t - 20) / 24) * 2 * Math.PI);
  const seaFt = Math.max(1, d.seaBase + 0.8 * Math.sin(t * 0.4 + p[4]));
  const thickCloud = d.front > 0.4 && Math.sin(t * 0.5 + p[5]) > -0.2;
  const sky = thickCloud ? 'overcast, thick layer' : cumulus < 15 ? (anvil < 20 ? 'thunderstorms nearby' : 'building cumulus') : cumulus < 40 ? 'scattered cumulus' : 'mostly clear';
  return { cumulusNmi: cumulus, anvilNmi: anvil, lightningMin, fieldKvm: field, windKn, peakKn, windFromDeg: d.windFrom, tempF, seaFt, thickCloud, sky };
}

export interface Violation {
  rule: RuleId;
  text: string;
}

/** Which launch commit criteria the weather (and the upper-level winds call) violates right now. */
export function violations(w: Weather, upperWindsGo = true): Violation[] {
  const v: Violation[] = [];
  const nmi = (x: number) => `${x.toFixed(0)} nmi`;
  if (w.cumulusNmi < RULE_LIMITS.cumulusNmi) v.push({ rule: 'cumulus', text: `cumulus ${nmi(w.cumulusNmi)} away` });
  if (w.anvilNmi < RULE_LIMITS.anvilNmi) v.push({ rule: 'anvil', text: `attached anvil ${nmi(w.anvilNmi)} away` });
  if (w.lightningMin < RULE_LIMITS.lightningMin) v.push({ rule: 'lightning', text: `lightning within 10 nmi ${w.lightningMin.toFixed(0)} min ago` });
  if (w.fieldKvm >= RULE_LIMITS.fieldKvm) v.push({ rule: 'fieldMill', text: `field mill ${w.fieldKvm.toFixed(1)} kV/m` });
  if (w.thickCloud) v.push({ rule: 'thickCloud', text: 'thick cloud layer through the freezing level' });
  if (w.peakKn > RULE_LIMITS.peakKn) v.push({ rule: 'groundWinds', text: `peak winds ${w.peakKn.toFixed(0)} kn` });
  if (w.tempF < RULE_LIMITS.tempF) v.push({ rule: 'temperature', text: `${w.tempF.toFixed(0)} °F at the pad` });
  if (w.seaFt > RULE_LIMITS.seaFt) v.push({ rule: 'seaState', text: `${w.seaFt.toFixed(0)} ft seas in the abort zone` });
  if (!upperWindsGo) v.push({ rule: 'upperWinds', text: 'upper-level winds NO-GO from Flight Dynamics' });
  return v;
}

/**
 * The Launch Weather Officer's forecast for a window: the chance the weather is acceptable at some point
 * in it, and the concerns. Forecasts are imperfect: the probability carries seeded error.
 */
export function forecast(seed: number, attempt: number, month: number, openMs: number, closeMs: number, issuedAtMs: number): { goPct: number; concerns: RuleId[] } {
  const counts = new Map<RuleId, number>();
  let good = 0;
  let n = 0;
  for (let t = openMs; t <= closeMs; t += 10 * 60_000) {
    const v = violations(weatherAt(seed, attempt, month, t));
    if (!v.length) good++;
    for (const x of v) counts.set(x.rule, (counts.get(x.rule) ?? 0) + 1);
    n++;
  }
  // the further ahead, the less sure
  const leadH = Math.max(0, (openMs - issuedAtMs) / 3_600_000);
  const rng = createRng((seed ^ 0x3c6e_f372) + attempt * 131 + Math.round(leadH));
  const err = (rng.next() - 0.5) * Math.min(40, 6 + leadH * 0.8);
  const raw = good > 0 ? 55 + (45 * good) / n : 15 + (rng.next() * 20);
  const goPct = Math.round(Math.max(5, Math.min(95, raw + err)) / 5) * 5;
  const concerns = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 3);
  return { goPct, concerns };
}
