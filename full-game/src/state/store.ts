import { create } from 'zustand';

export type Focus = 'earth' | 'moon' | 'probe';
export type Screen = 'title' | 'world' | 'sandbox' | 'launch' | 'flight' | 'studio';
export type Quality = '4k' | '8k';

export const WARP_LEVELS = [1, 10, 100, 1_000, 10_000, 100_000] as const;

export interface Telemetry {
  utc: string;
  earthMoonKm: number;
  sunElongationDeg: number;
  probeAltitudeKm: number;
  probeSpeed: number;
  probeApogeeKm: number | null;
  probePerigeeKm: number;
  probeMoonKm: number;
  nodeCountdown: string | null;
  nodeDv: number | null;
  closestMoonAltKm: number | null;
  closestMoonIn: string | null;
  impact: string | null;
}

interface UiState {
  screen: Screen;
  setScreen: (s: Screen) => void;
  warp: number;
  paused: boolean;
  focus: Focus;
  quality: Quality;
  busy: string | null;
  /** Bumped whenever the predicted trajectory changes, so the trajectory lines re-render. */
  pathVersion: number;
  telemetry: Telemetry | null;
  setWarp: (w: number) => void;
  togglePause: () => void;
  setFocus: (f: Focus) => void;
  setQuality: (q: Quality) => void;
  setBusy: (b: string | null) => void;
  bumpPath: () => void;
  setTelemetry: (t: Telemetry) => void;
}

export const useUi = create<UiState>((set) => ({
  // http://host:5173/#studio opens the Mission Design Studio directly (demos, LAN teammates)
  screen: typeof location !== 'undefined' && (location.hash === '#studio' || location.hash.startsWith('#design=') || location.hash.startsWith('#room=')) ? 'studio' : 'title',
  setScreen: (screen) => set({ screen, focus: 'earth' }),
  warp: 1,
  paused: false,
  focus: 'earth',
  quality: '4k',
  busy: null,
  pathVersion: 0,
  telemetry: null,
  setWarp: (warp) => set({ warp, paused: false }),
  togglePause: () => set((s) => ({ paused: !s.paused })),
  setFocus: (focus) => set({ focus }),
  setQuality: (quality) => set({ quality }),
  setBusy: (busy) => set({ busy }),
  bumpPath: () => set((s) => ({ pathVersion: s.pathVersion + 1 })),
  setTelemetry: (telemetry) => set({ telemetry }),
}));
