/**
 * Houston's flight dynamics officer, off the main thread: the targeting solvers take from a fraction
 * of a second (a midcourse correction) to most of a minute (an Artemis-style NRHO arrival), so they run
 * here while the scene keeps flying. One request at a time per message; results go back by id.
 */
import type { FdoRequest } from './fdoClient';
import { runFdo } from './fdoRun';

const ctx = self as unknown as { onmessage: ((e: MessageEvent<FdoRequest>) => void) | null; postMessage: (m: unknown) => void };
ctx.onmessage = (e) => {
  const req = e.data;
  try {
    const t = performance.now();
    const result = runFdo(req);
    ctx.postMessage({ id: req.id, ok: true, result, ms: performance.now() - t });
  } catch (err) {
    ctx.postMessage({ id: req.id, ok: false, error: (err as Error).message });
  }
};
