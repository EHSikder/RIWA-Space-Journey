/**
 * The flight chapter's UI state (zustand) and the running simulation (a mutable module object, read by
 * the scene every frame). Starting a flight builds the parking orbit in the plane of the day's lunar
 * launch window, the way the ascent left it.
 */
import { create } from 'zustand';
import { DEG, MU_EARTH, R_EARTH } from '../sim/core/constants';
import { simTimeFromUnixMs } from '../sim/core/time';
import { cross, normalize, vec3 } from '../sim/core/vec3';
import { computeBudgets } from '../sim/design/budgets';
import type { Design } from '../sim/design/design';
import { LUNAR_ORBITS } from '../sim/design/mission';
import { Ephemeris } from '../sim/ephem/ephemeris';
import { launchAzimuth, lunarWindows, PADS, siteInertial } from '../sim/fdo/window';
import type { MissionEvent } from '../sim/systems/crew';
import type { EscapedDefect } from '../sim/systems/failures';
import { VEHICLES } from '../sim/ascent/vehicles';
import { FlightSim, type UpperStage } from './flightSim';
import type { Prediction } from './predict';

export type FlightCamera = 'cockpit' | 'chase' | 'map';
export type DuPage = 'flight' | 'traj' | 'burn' | 'sys' | 'comm' | 'timeline' | 'relay' | 'cw';
export const DU_PAGES: DuPage[] = ['flight', 'traj', 'burn', 'sys', 'comm', 'timeline', 'relay', 'cw'];
export const WARP_LEVELS = [1, 10, 100, 1000, 10_000];

/** The live flight (null outside the chapter), the predicted path and when (real ms) it was computed. */
export const flight: { sim: FlightSim | null; pred: Prediction | null; predAt: number } = { sim: null, pred: null, predAt: -Infinity };

interface FlightUi {
  active: boolean;
  warp: number;
  paused: boolean;
  camera: FlightCamera;
  /** Page on each of the three display units (left, centre, right). */
  pages: [DuPage, DuPage, DuPage];
  /** Display unit shown full screen, if any. */
  zoom: number | null;
  /** Bumped a few times a second so the HUD re-reads the simulation. */
  tick: number;
  setWarp: (w: number) => void;
  setPaused: (p: boolean) => void;
  setCamera: (c: FlightCamera) => void;
  setPage: (du: number, page: DuPage) => void;
  setZoom: (du: number | null) => void;
  bump: () => void;
  end: () => void;
}

export const useFlight = create<FlightUi>((set) => ({
  active: false,
  warp: 1,
  paused: false,
  camera: 'cockpit',
  pages: ['flight', 'traj', 'sys'],
  zoom: null,
  tick: 0,
  setWarp: (warp) => set({ warp }),
  setPaused: (paused) => set({ paused }),
  setCamera: (camera) => set({ camera }),
  setPage: (du, page) => set((s) => {
    const pages = [...s.pages] as FlightUi['pages'];
    pages[du] = page;
    return { pages };
  }),
  setZoom: (zoom) => set({ zoom }),
  bump: () => set((s) => ({ tick: s.tick + 1 })),
  end: () => {
    flight.sim = null;
    set({ active: false });
  },
}));

/**
 * The parking orbit as the ascent leaves it: in the plane of the day's first lunar window, at perigee
 * 20° past the pad, `perigeeKm` × `apogeeKm` (SLS: 185 × 1 806 km after the perigee raise; the others
 * circular at 185 km). `liftoffSim` (sim time) sets the plane from the azimuth at liftoff; by default the
 * window's centre.
 */
export function parkingOrbit(dayUtcMs: number, transferDays: number, o: { perigeeKm?: number; apogeeKm?: number; liftoffSim?: number; eph?: Ephemeris } = {}): { t: number; s: Float64Array } {
  const t0 = simTimeFromUnixMs(dayUtcMs);
  const e = o.eph ?? new Ephemeris(t0);
  const tl = o.liftoffSim ?? lunarWindows(PADS.lc39b, t0, t0 + 86_400, e, { transferDays })[0].centre;
  const az = launchAzimuth(PADS.lc39b, tl, e, { transferDays });
  const rs = normalize(siteInertial(PADS.lc39b, tl));
  const along = cross(az.normal, rs);
  const c = Math.cos(20 * DEG), s = Math.sin(20 * DEG);
  const rhat = normalize(vec3(rs.x * c + along.x * s, rs.y * c + along.y * s, rs.z * c + along.z * s));
  const vhat = cross(az.normal, rhat);
  const rp = R_EARTH + (o.perigeeKm ?? 185) * 1000, ra = R_EARTH + (o.apogeeKm ?? o.perigeeKm ?? 185) * 1000;
  const v0 = Math.sqrt(MU_EARTH * (2 / rp - 2 / (rp + ra)));
  return { t: tl + 600, s: Float64Array.of(rhat.x * rp, rhat.y * rp, rhat.z * rp, vhat.x * v0, vhat.y * v0, vhat.z * v0) };
}

/** The parking orbit a launch vehicle reaches (perigee raised to 185 km where it inserts lower). */
export function parkingFor(d: Design): { perigeeKm: number; apogeeKm: number } {
  const ins = VEHICLES[d.launchVehicle].insertion;
  return { perigeeKm: Math.max(185, ins.perigeeKm), apogeeKm: Math.max(185, ins.apogeeKm) };
}

/** The launch vehicle's upper stage with what the ascent left in its tanks (default: all but 3%). */
export function upperStageFor(d: Design, propKg?: number): UpperStage {
  const st = VEHICLES[d.launchVehicle].stages.find((x) => x.role === 'upper')!;
  return {
    name: st.name,
    engine: { thrust: st.engine.thrustVacN * st.engineAt.length, isp: st.engine.ispVac, name: st.engine.name },
    dryKg: st.dryKg,
    propKg: propKg ?? st.propKg * 0.97,
  };
}

export interface StartOptions {
  design: Design;
  /** UTC day of the launch (ms). */
  dayUtcMs: number;
  loaded: { o2Kg: number; n2Kg: number; waterKg: number };
  seed: number;
  defects?: EscapedDefect[];
  events?: MissionEvent[];
}

/** Start the flight chapter in the parking orbit. */
export function startFlight(o: StartOptions): FlightSim {
  const b = computeBudgets(o.design);
  const transfer = LUNAR_ORBITS[o.design.lunarOrbit].transferDays;
  const p = parkingOrbit(o.dayUtcMs, transfer, parkingFor(o.design));
  const sim = new FlightSim({
    design: o.design,
    t: p.t,
    s: p.s,
    massKg: b.mass.stackAtTliKg,
    propellantKg: o.design.propellantKg,
    loaded: o.loaded,
    seed: o.seed,
    defects: o.defects ?? [],
    events: o.events ?? [],
    durationS: (b.timeline.outboundDays + 4) * 86_400,
  });
  flight.sim = sim;
  flight.pred = null;
  flight.predAt = -Infinity;
  useFlight.setState({ active: true, warp: 1, paused: false, camera: 'cockpit', zoom: null });
  return sim;
}
