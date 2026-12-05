/**
 * Caution and warning: limits on the telemetry, not knowledge of the failures. An annunciation comes on
 * when its parameter crosses the limit, sounds the master alarm until acknowledged, and goes out when
 * the parameter is back inside (with a little hysteresis so it does not chatter).
 */
import { ECLSS_LIMITS } from './eclss';
import { SOC_LIMITS } from './power';
import { THERMAL_LIMITS } from './thermal';

export interface Telemetry {
  t: number;
  soc: number;
  busV: number;
  cabinK: number;
  loopK: number;
  tankK: number;
  co2Kpa: number;
  o2Kpa: number;
  totalKpa: number;
  /** Rate of change of cabin pressure (kPa/h). */
  dpdtKpaH: number;
  o2TankFrac: number;
  n2TankFrac: number;
  waterFrac: number;
  doseRateMSvH: number;
  /** Flight-computer strings working, of the design's `strings`. */
  stringsUp: number;
  strings: number;
  blackout: boolean;
  shed: string[];
}

export type Level = 'caution' | 'warning';

interface Rule {
  id: string;
  level: Level;
  text: string;
  on: (m: Telemetry) => boolean;
  off: (m: Telemetry) => boolean;
}

const E = ECLSS_LIMITS, T = THERMAL_LIMITS;
export const CW_RULES: Rule[] = [
  { id: 'co2-w', level: 'warning', text: 'CO₂ HIGH', on: (m) => m.co2Kpa > E.co2WarnKpa, off: (m) => m.co2Kpa < E.co2WarnKpa * 0.9 },
  { id: 'co2-c', level: 'caution', text: 'CO₂ PP', on: (m) => m.co2Kpa > E.co2CautionKpa, off: (m) => m.co2Kpa < E.co2CautionKpa * 0.9 },
  { id: 'o2-w', level: 'warning', text: 'O₂ PP LOW', on: (m) => m.o2Kpa < E.o2WarnKpa, off: (m) => m.o2Kpa > E.o2WarnKpa + 0.5 },
  { id: 'o2-c', level: 'caution', text: 'O₂ PP', on: (m) => m.o2Kpa < E.o2LowKpa || m.o2Kpa > E.o2HighKpa, off: (m) => m.o2Kpa > E.o2LowKpa + 0.3 && m.o2Kpa < E.o2HighKpa - 0.3 },
  { id: 'p-w', level: 'warning', text: 'CABIN PRESS', on: (m) => m.totalKpa < E.pWarnKpa, off: (m) => m.totalKpa > E.pWarnKpa + 1 },
  { id: 'p-c', level: 'caution', text: 'CABIN P / dP', on: (m) => m.totalKpa < E.pLowKpa || m.dpdtKpaH < -0.3, off: (m) => m.totalKpa > E.pLowKpa + 0.5 && m.dpdtKpaH > -0.15 },
  { id: 'o2t-c', level: 'caution', text: 'O₂ TANK QTY', on: (m) => m.o2TankFrac < 0.2, off: (m) => m.o2TankFrac > 0.22 },
  { id: 'n2t-c', level: 'caution', text: 'N₂ TANK QTY', on: (m) => m.n2TankFrac < 0.3, off: (m) => m.n2TankFrac > 0.32 },
  { id: 'h2o-c', level: 'caution', text: 'POTABLE H₂O', on: (m) => m.waterFrac < 0.2, off: (m) => m.waterFrac > 0.22 },
  { id: 'cab-w', level: 'warning', text: 'CABIN TEMP HIGH', on: (m) => m.cabinK > T.cabinWarnK, off: (m) => m.cabinK < T.cabinWarnK - 1 },
  { id: 'cab-c', level: 'caution', text: 'CABIN TEMP', on: (m) => m.cabinK > T.cabinHighK || m.cabinK < T.cabinLowK, off: (m) => m.cabinK < T.cabinHighK - 0.5 && m.cabinK > T.cabinLowK + 0.5 },
  { id: 'loop-c', level: 'caution', text: 'COOLANT TEMP', on: (m) => m.loopK > T.loopHighK, off: (m) => m.loopK < T.loopHighK - 1 },
  { id: 'tank-w', level: 'warning', text: 'PROP TEMP LOW', on: (m) => m.tankK < T.tankWarnK, off: (m) => m.tankK > T.tankWarnK + 1 },
  { id: 'tank-c', level: 'caution', text: 'PROP TEMP', on: (m) => m.tankK < T.tankLowK, off: (m) => m.tankK > T.tankLowK + 1 },
  { id: 'bat-w', level: 'warning', text: 'BATTERY LOW', on: (m) => m.soc < SOC_LIMITS.warning, off: (m) => m.soc > SOC_LIMITS.warning + 0.05 },
  { id: 'bat-c', level: 'caution', text: 'BATTERY', on: (m) => m.soc < SOC_LIMITS.caution, off: (m) => m.soc > SOC_LIMITS.caution + 0.05 },
  { id: 'shed-c', level: 'caution', text: 'LOAD SHED', on: (m) => m.shed.length > 0, off: (m) => m.shed.length === 0 },
  { id: 'fcm-w', level: 'warning', text: 'GNC NO COMPUTER', on: (m) => m.stringsUp < 1, off: (m) => m.stringsUp >= 1 },
  { id: 'fcm-c', level: 'caution', text: 'FCM FAULT', on: (m) => m.stringsUp < m.strings, off: (m) => m.stringsUp >= m.strings },
  // above belt-crossing rates (≈ 2 mSv/h): a solar particle event
  { id: 'rad-c', level: 'caution', text: 'RADIATION', on: (m) => m.doseRateMSvH > 5, off: (m) => m.doseRateMSvH < 3 },
];

export interface Annunciation {
  id: string;
  level: Level;
  text: string;
  since: number;
  acked: boolean;
}

/** New annunciation list from the telemetry. Returns the ones that just came on, for the alarm tone. */
export function cwUpdate(prev: Annunciation[], m: Telemetry): { list: Annunciation[]; fired: Annunciation[] } {
  const list: Annunciation[] = [];
  const fired: Annunciation[] = [];
  for (const r of CW_RULES) {
    const was = prev.find((a) => a.id === r.id);
    if (was) {
      if (!r.off(m)) list.push(was);
    } else if (r.on(m)) {
      const a = { id: r.id, level: r.level, text: r.text, since: m.t, acked: false };
      list.push(a);
      fired.push(a);
    }
  }
  return { list, fired };
}

export const masterAlarm = (list: Annunciation[]) => list.some((a) => !a.acked);
export const acknowledge = (list: Annunciation[]) => list.map((a) => ({ ...a, acked: true }));
