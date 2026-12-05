/**
 * Asking the FDO worker for a plan: `fdo(request)` resolves with the solver's result. One shared worker;
 * requests queue in order. `fdoBusy()` tells the HUD that Houston is working a plan.
 */
export type FdoKind = 'tli' | 'freeReturn' | 'mcc' | 'nrhoArrival' | 'lambert' | 'relayHalo' | 'relayElfo' | 'finiteBurn';

export interface FdoRequest {
  id: number;
  kind: FdoKind;
  /** Ephemeris epoch to build (the worker keeps one per day). */
  epoch: number;
  s: Float64Array;
  t: number;
  tc?: number;
  target?: unknown;
  opts?: unknown;
  returnPerigeeAlt?: number;
  periodS?: number;
  burn?: unknown;
  engine?: unknown;
  massKg?: number;
  propellantKg?: number;
  goal?: { kind: 'lunarOrbit'; altM: number } | { kind: 'apsides'; periM: number; apoM: number } | { kind: 'match'; tCheck: number; r: number[]; v?: number[] } | { kind: 'arrival'; target: unknown; tPeri: number };
}

interface Reply {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
  ms?: number;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function get(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./fdo.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<Reply>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.result);
      else p.reject(new Error(e.data.error));
    };
  }
  return worker;
}

export function fdo<T>(req: Omit<FdoRequest, 'id'>): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    get().postMessage({ ...req, id });
  });
}

export const fdoBusy = () => pending.size > 0;
