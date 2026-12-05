/**
 * What goes wrong in flight, decided at launch from the seed:
 *  - **random failures** at the design's reliability — the flight-computer strings' failure rate, the
 *    engine's start reliability on every burn, the CO₂ scrubber's reliability — and generic rates for
 *    the rest, all scaled by the test campaign (protoflight ships fail more);
 *  - **escaped build defects**: a defect the build floor did not catch may show up in flight, more
 *    likely the worse it was, early if launch vibration finishes the job (loose fasteners, preload).
 * A failure does not announce itself. It changes the physics — a pump's flow falls, a leak opens, a
 * battery loses cells — over its ramp time; the crew and Houston see the symptoms in the telemetry
 * and the caution-and-warning system fires on the limits.
 */
import type { Rng } from '../core/rng';
import { AVIONICS, CO2_REMOVAL, ENGINES, TEST_CAMPAIGNS } from '../design/catalog';
import type { Design } from '../design/design';

export type FailureMode =
  | 'avionicsString' | 'batteryCell' | 'arrayString' | 'pumpDegrade' | 'radiatorDamage' | 'cabinLeak'
  | 'o2TankLeak' | 'scrubberDegrade' | 'hgaGimbal' | 'transmitter' | 'engineStart' | 'thrusterLeak' | 'relaySep';

export interface FailureInfo {
  system: 'power' | 'thermal' | 'eclss' | 'avionics' | 'comms' | 'propulsion' | 'relay';
  /** What the telemetry shows first. */
  symptom: string;
  /** The malfunction procedure that cures or works round it. */
  procedure: string;
  /** Random rate per hour (before the test-campaign factor), where it is not from the design. */
  ratePerHour?: number;
  /** Time from onset to full effect (s). */
  rampS: number;
}

export const FAILURES: Record<FailureMode, FailureInfo> = {
  avionicsString: { system: 'avionics', symptom: 'A flight computer stops voting; FCM fault light', procedure: 'Power-cycle the string, then run on the others', rampS: 0 },
  batteryCell: { system: 'power', symptom: 'Battery charge falls faster than the loads explain; bus voltage sags in eclipse', procedure: 'Isolate the failed module, re-plan the loads', ratePerHour: 2e-5, rampS: 6 * 3600 },
  arrayString: { system: 'power', symptom: 'Array current down a few amps in full Sun', procedure: 'Bypass the string; check the power margin', ratePerHour: 3e-5, rampS: 60 },
  pumpDegrade: { system: 'thermal', symptom: 'Coolant loop and then cabin temperature creep up', procedure: 'Switch to the backup coolant pump', ratePerHour: 1e-5, rampS: 4 * 3600 },
  radiatorDamage: { system: 'thermal', symptom: 'Loop runs warmer for the same heat load (micrometeoroid hit)', procedure: 'Reduce heat loads; adjust attitude to shade the radiators', ratePerHour: 5e-6, rampS: 0 },
  cabinLeak: { system: 'eclss', symptom: 'Cabin pressure decays slowly; nitrogen use climbs', procedure: 'Isolate and find the leak; suits on if it grows', ratePerHour: 5e-6, rampS: 1800 },
  o2TankLeak: { system: 'eclss', symptom: 'Oxygen tank pressure falling faster than the crew uses it', procedure: 'Isolate the tank, switch to the other', ratePerHour: 4e-6, rampS: 3600 },
  scrubberDegrade: { system: 'eclss', symptom: 'CO₂ partial pressure rising with the crew at rest', procedure: 'Switch beds; emergency LiOH canisters', rampS: 3 * 3600 },
  hgaGimbal: { system: 'comms', symptom: 'High-gain antenna loses lock; data rate drops to the omni', procedure: 'Re-home the gimbal, else fly on the low-gain antenna', ratePerHour: 1e-5, rampS: 0 },
  transmitter: { system: 'comms', symptom: 'Downlink signal 6 dB weak at the station', procedure: 'Switch to the redundant transmitter', ratePerHour: 1e-5, rampS: 600 },
  engineStart: { system: 'propulsion', symptom: 'No chamber pressure at ignition', procedure: 'Safe the engine, recycle; else the auxiliary thrusters', rampS: 0 },
  thrusterLeak: { system: 'propulsion', symptom: 'A thruster fires off-schedule; propellant gauge drops', procedure: 'Isolate the thruster quad', ratePerHour: 1e-5, rampS: 600 },
  relaySep: { system: 'relay', symptom: 'RELAY-1 separation switches do not all open', procedure: 'Re-fire the backup separation pyros', rampS: 0 },
};

export interface Failure {
  id: string;
  mode: FailureMode;
  tOnset: number;
  /** 0…1: how bad at full effect. */
  magnitude: number;
  cause: 'random' | 'defect';
  defectId?: string;
}

/** A build defect as flight sees it: the design group of the part (A–J), its kind and severity (0–1). */
export interface EscapedDefect {
  id: string;
  group: string;
  kind: string;
  sev: number;
}

/** Which failure a defect becomes, by the part's design group and the kind of mistake. */
export function defectMode(d: EscapedDefect): FailureMode | null {
  const k = d.kind;
  switch (d.group) {
    case 'C': return k === 'fod' ? 'scrubberDegrade' : 'cabinLeak';
    case 'D': return k === 'fod' ? 'engineStart' : 'thrusterLeak';
    case 'E': return k === 'esd' || k === 'tim' ? 'batteryCell' : 'arrayString';
    case 'F': return k === 'seam' || k === 'impact' ? 'radiatorDamage' : 'pumpDegrade';
    case 'G': return k === 'rfLoose' ? 'transmitter' : 'hgaGimbal';
    case 'H': return 'avionicsString';
    case 'I': return 'relaySep';
    default: return null;
  }
}

/**
 * The failures this flight will have over [t0, t1). `burns` are the planned burn times (each is an
 * engine start). Escaped defects: probability 0.2 + 0.6·severity; loosening kinds come early (launch
 * and TLI vibration), the rest any time.
 */
export function failureSchedule(d: Design, defects: EscapedDefect[], t0: number, t1: number, burns: number[], rng: Rng): Failure[] {
  const mult = TEST_CAMPAIGNS[d.testCampaign].failureMultiplier;
  const hours = (t1 - t0) / 3600;
  const out: Failure[] = [];
  const at = () => t0 + rng.next() * (t1 - t0);
  const add = (mode: FailureMode, tOnset: number, cause: Failure['cause'], defectId?: string, magnitude = 0.4 + 0.6 * rng.next()) =>
    out.push({ id: `${mode}-${out.length}`, mode, tOnset, magnitude, cause, defectId });
  // flight-computer strings, each at the design's rate
  for (let s = 0; s < d.redundancy; s++) {
    const p = 1 - Math.exp(-AVIONICS[d.avionics].failureRatePerHour * mult * hours);
    if (rng.next() < p) add('avionicsString', at(), 'random');
  }
  // every engine start
  for (const tb of burns) if (rng.next() < (1 - ENGINES[d.mainEngine].startReliability) * mult) add('engineStart', tb, 'random');
  // CO₂ removal at its reliability over the mission
  if (rng.next() < (1 - CO2_REMOVAL[d.co2Removal].reliability) * mult) add('scrubberDegrade', at(), 'random');
  // the rest at generic rates
  for (const [mode, info] of Object.entries(FAILURES) as [FailureMode, FailureInfo][]) {
    if (!info.ratePerHour) continue;
    if (mode === 'relaySep') continue;
    if (rng.next() < 1 - Math.exp(-info.ratePerHour * mult * hours)) add(mode, at(), 'random');
  }
  // escaped defects
  for (const def of defects) {
    const mode = defectMode(def);
    if (!mode) continue;
    if (rng.next() >= 0.2 + 0.6 * def.sev) continue;
    const early = def.kind === 'loose' || def.kind === 'preload' || def.kind === 'lockwire' || def.kind === 'clamp';
    const tOn = mode === 'engineStart' && burns.length ? burns[0] : early ? t0 + rng.next() * 86_400 : at();
    add(mode, Math.min(tOn, t1), 'defect', def.id, Math.min(1, 0.3 + def.sev));
  }
  return out.sort((a, b) => a.tOnset - b.tOnset);
}

/** The physics changes the active failures make at t. */
export interface Effects {
  arrayFactor: number;
  batteryFactor: number;
  pumpFactor: number;
  radiatorFactor: number;
  extraLeakKgDay: number;
  o2TankLeakKgDay: number;
  scrubberFactor: number;
  hgaOk: boolean;
  txLossDb: number;
  stringsDown: number;
  /** Propellant lost to a leaking thruster (kg/day). */
  rcsLeakKgDay: number;
}

export const NO_EFFECTS: Effects = {
  arrayFactor: 1, batteryFactor: 1, pumpFactor: 1, radiatorFactor: 1, extraLeakKgDay: 0, o2TankLeakKgDay: 0,
  scrubberFactor: 1, hgaOk: true, txLossDb: 0, stringsDown: 0, rcsLeakKgDay: 0,
};

/** Effects at t of the failures that have begun and not been worked (`fixed` holds their ids). */
export function effectsAt(failures: Failure[], t: number, fixed: ReadonlySet<string> = new Set()): Effects {
  const e: Effects = { ...NO_EFFECTS };
  for (const f of failures) {
    if (f.tOnset > t || fixed.has(f.id)) continue;
    const info = FAILURES[f.mode];
    const ramp = info.rampS > 0 ? Math.min(1, (t - f.tOnset) / info.rampS) : 1;
    const m = f.magnitude * ramp;
    switch (f.mode) {
      case 'avionicsString': e.stringsDown++; break;
      case 'batteryCell': e.batteryFactor *= 1 - 0.35 * m; break;
      case 'arrayString': e.arrayFactor *= 1 - 0.2 * m; break;
      case 'pumpDegrade': e.pumpFactor *= 1 - 0.85 * m; break;
      case 'radiatorDamage': e.radiatorFactor *= 1 - 0.25 * m; break;
      case 'cabinLeak': e.extraLeakKgDay += 4 * m; break;
      case 'o2TankLeak': e.o2TankLeakKgDay += 8 * m; break;
      case 'scrubberDegrade': e.scrubberFactor *= 1 - 0.85 * m; break;
      case 'hgaGimbal': e.hgaOk = false; break;
      case 'transmitter': e.txLossDb += 6 * m; break;
      case 'thrusterLeak': e.rcsLeakKgDay += 15 * m; break;
      default: break;
    }
  }
  return e;
}
