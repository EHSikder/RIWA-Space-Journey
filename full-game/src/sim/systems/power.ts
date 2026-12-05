/**
 * Electrical power in flight: the arrays the player sized (cells, area, gimbals) in the sunlight the
 * geometry says is there, a Li-ion battery, and the load lines from the design budget switched by what
 * the crew and the ship are doing. When the battery runs low the bus sheds loads in priority order —
 * crew comfort first, the flight computers last. The same coefficients as the design budget, so the
 * design bay's power margin is what flight gives.
 */
import { SOLAR_FLUX_1AU } from '../core/constants';
import { computeBudgets } from '../design/budgets';
import { ARRAY_INHERENT_FACTOR, ARRAY_PACKING, GIMBALS, SOLAR_CELLS } from '../design/catalog';
import type { Design } from '../design/design';

export type LoadId = 'avionics' | 'gnc' | 'eclss' | 'crew' | 'pumps' | 'heaters' | 'comms';

export interface Load {
  id: LoadId;
  name: string;
  /** Design power (W) with everything on. */
  watts: number;
  /** Shed order: higher goes first when the battery runs low (0 = never shed). */
  shed: number;
}

export interface PowerSpec {
  /** Array output at 1 AU, sun-pointed, beginning of life (W). */
  arrayW: number;
  /** Average pointing factor of the gimbal type (cosine losses while tracking). */
  pointing: number;
  gimbal: Design['gimbal'];
  batteryWh: number;
  loads: Load[];
}

export function powerSpec(d: Design): PowerSpec {
  const b = computeBudgets(d);
  const byName = (prefix: string) => b.power.loads.find((l) => l.name.startsWith(prefix))?.watts ?? 0;
  const loads: Load[] = [
    { id: 'avionics', name: 'Flight computers', watts: byName('Avionics'), shed: 0 },
    { id: 'gnc', name: 'GNC sensors', watts: byName('GNC sensors'), shed: 0 },
    { id: 'eclss', name: 'Life support', watts: byName('Life support'), shed: 0 },
    { id: 'pumps', name: 'Coolant pumps', watts: byName('Thermal-control pumps'), shed: 0 },
    { id: 'heaters', name: 'Heaters', watts: byName('Heaters'), shed: 2 },
    { id: 'comms', name: 'Communications', watts: byName('Communications'), shed: 1 },
    { id: 'crew', name: 'Crew systems', watts: byName('Crew systems'), shed: 3 },
  ];
  const cell = SOLAR_CELLS[d.cells];
  return {
    arrayW: SOLAR_FLUX_1AU * cell.efficiency * d.arrayAreaM2 * ARRAY_PACKING * ARRAY_INHERENT_FACTOR,
    pointing: GIMBALS[d.gimbal].pointingFactor,
    gimbal: d.gimbal,
    batteryWh: d.batteryKwh * 1000,
    loads,
  };
}

/** Battery charge and discharge efficiency, charge-rate limit (fraction of capacity per hour). */
export const BATTERY_FLIGHT = { chargeEff: 0.95, dischargeEff: 0.95, maxChargeC: 0.5 };
/** State-of-charge thresholds: shed loads below `shed`, caution below `caution`, warning below `warning`. */
export const SOC_LIMITS = { shed: 0.3, caution: 0.4, warning: 0.25 };

export interface PowerState {
  /** Battery energy (Wh). */
  socWh: number;
  /** Loads the bus has shed (in order). */
  shed: LoadId[];
}

export interface PowerInput {
  /** 0 in umbra … 1 in full Sun. */
  sunlight: number;
  /** Distance from the Sun (AU). */
  au: number;
  /** Arrays locked for a main-engine burn (gimbals parked: about half the output). */
  arraysLocked: boolean;
  /** Fraction of each load drawn now (heaters from the thermostats, comms by transmitter state). */
  duty: Partial<Record<LoadId, number>>;
  /** Failure effects: array output factor, battery capacity factor, extra load (W). */
  arrayFactor?: number;
  batteryFactor?: number;
  extraW?: number;
}

export interface PowerOut {
  state: PowerState;
  genW: number;
  loadW: number;
  /** Into (+) or out of (−) the battery (W). */
  batteryW: number;
  soc: number;
  /** Bus voltage (V, 28 V nominal sagging as the battery drains). */
  busV: number;
  /** Per-load draw now (W). */
  draws: Record<LoadId, number>;
}

/** One power step of dt seconds. */
export function powerStep(spec: PowerSpec, st: PowerState, inp: PowerInput, dt: number): PowerOut {
  const capWh = spec.batteryWh * (inp.batteryFactor ?? 1);
  const pointing = inp.arraysLocked ? 0.5 : spec.pointing;
  const genW = (spec.arrayW * pointing * inp.sunlight * (inp.arrayFactor ?? 1)) / (inp.au * inp.au);
  const soc0 = capWh > 0 ? st.socWh / capWh : 0;
  // shed below the threshold, restore with hysteresis once the battery has recovered
  let shed = [...st.shed];
  if (soc0 < SOC_LIMITS.shed) {
    const next = spec.loads.filter((l) => l.shed > 0 && !shed.includes(l.id)).sort((a, b) => b.shed - a.shed)[0];
    if (next) shed.push(next.id);
  } else if (soc0 > SOC_LIMITS.caution + 0.1 && shed.length) shed = shed.slice(0, -1);
  const draws = {} as Record<LoadId, number>;
  let loadW = inp.extraW ?? 0;
  for (const l of spec.loads) {
    const w = shed.includes(l.id) ? 0 : l.watts * (inp.duty[l.id] ?? 1);
    draws[l.id] = w;
    loadW += w;
  }
  const net = genW - loadW;
  const batteryW = net >= 0 ? Math.min(net * BATTERY_FLIGHT.chargeEff, capWh * BATTERY_FLIGHT.maxChargeC) : net / BATTERY_FLIGHT.dischargeEff;
  const socWh = Math.max(0, Math.min(capWh, st.socWh + (batteryW * dt) / 3600));
  const soc = capWh > 0 ? socWh / capWh : 0;
  return { state: { socWh, shed }, genW, loadW, batteryW, soc, busV: 26 + 6 * soc - (net < 0 ? 0.6 : 0), draws };
}
