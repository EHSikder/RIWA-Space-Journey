/**
 * ODE integrators over flat Float64Array state vectors.
 *  - rk4Step: classic fixed-step Runge–Kutta 4 (used for burns and ascent, where the step is chosen by us).
 *  - Dopri5: Dormand–Prince 5(4) with adaptive step-size control (used for coasting flight).
 */

export type Derivative = (t: number, y: Float64Array, dydt: Float64Array) => void;

export function rk4Step(f: Derivative, t: number, y: Float64Array, h: number, out: Float64Array): void {
  const n = y.length;
  const k1 = new Float64Array(n);
  const k2 = new Float64Array(n);
  const k3 = new Float64Array(n);
  const k4 = new Float64Array(n);
  const tmp = new Float64Array(n);
  f(t, y, k1);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k1[i];
  f(t + 0.5 * h, tmp, k2);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + 0.5 * h * k2[i];
  f(t + 0.5 * h, tmp, k3);
  for (let i = 0; i < n; i++) tmp[i] = y[i] + h * k3[i];
  f(t + h, tmp, k4);
  for (let i = 0; i < n; i++) out[i] = y[i] + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
}

export interface Dopri5Options {
  /** Relative tolerance. */
  rtol: number;
  /** Absolute tolerance per state component (or one value for all). */
  atol: number | Float64Array;
  /** Largest allowed step (s). */
  hMax: number;
  /** First trial step (s). */
  hInit: number;
}

/** Called after every accepted step; return true to stop the integration early. */
export type StepCallback = (t: number, y: Float64Array) => boolean | void;

// Dormand–Prince 5(4) Butcher tableau.
const C2 = 1 / 5, C3 = 3 / 10, C4 = 4 / 5, C5 = 8 / 9;
const A21 = 1 / 5;
const A31 = 3 / 40, A32 = 9 / 40;
const A41 = 44 / 45, A42 = -56 / 15, A43 = 32 / 9;
const A51 = 19372 / 6561, A52 = -25360 / 2187, A53 = 64448 / 6561, A54 = -212 / 729;
const A61 = 9017 / 3168, A62 = -355 / 33, A63 = 46732 / 5247, A64 = 49 / 176, A65 = -5103 / 18656;
const A71 = 35 / 384, A73 = 500 / 1113, A74 = 125 / 192, A75 = -2187 / 6784, A76 = 11 / 84;
const E1 = 71 / 57600, E3 = -71 / 16695, E4 = 71 / 1920, E5 = -17253 / 339200, E6 = 22 / 525, E7 = -1 / 40;

export class Dopri5 {
  private readonly n: number;
  private readonly k = Array.from({ length: 7 }, () => new Float64Array(0));
  private readonly tmp: Float64Array;
  private readonly yNew: Float64Array;
  private readonly atol: Float64Array;
  /** Step size carried between calls so repeated short integrations stay efficient. */
  private hNext: number;
  /** Total accepted steps (diagnostics). */
  steps = 0;

  constructor(n: number, private readonly f: Derivative, private readonly opts: Dopri5Options) {
    this.n = n;
    for (let i = 0; i < 7; i++) this.k[i] = new Float64Array(n);
    this.tmp = new Float64Array(n);
    this.yNew = new Float64Array(n);
    this.atol = typeof opts.atol === 'number' ? new Float64Array(n).fill(opts.atol) : opts.atol;
    this.hNext = opts.hInit;
  }

  /**
   * Integrates y (in place) from t0 to t1 (t1 > t0) and returns the time reached
   * (t1, or earlier if onStep asked to stop).
   */
  integrate(t0: number, y: Float64Array, t1: number, onStep?: StepCallback): number {
    const { n, k, tmp, yNew, atol, f } = this;
    const { rtol, hMax } = this.opts;
    let t = t0;
    if (t1 <= t0) return t0;
    f(t, y, k[0]);
    let hProposed = Math.min(this.hNext, hMax);
    for (let guard = 0; guard < 1_000_000; guard++) {
      let h = hProposed;
      let lastStep = false;
      if (t + h >= t1) {
        h = t1 - t;
        lastStep = true;
      }
      for (let i = 0; i < n; i++) tmp[i] = y[i] + h * A21 * k[0][i];
      f(t + C2 * h, tmp, k[1]);
      for (let i = 0; i < n; i++) tmp[i] = y[i] + h * (A31 * k[0][i] + A32 * k[1][i]);
      f(t + C3 * h, tmp, k[2]);
      for (let i = 0; i < n; i++) tmp[i] = y[i] + h * (A41 * k[0][i] + A42 * k[1][i] + A43 * k[2][i]);
      f(t + C4 * h, tmp, k[3]);
      for (let i = 0; i < n; i++)
        tmp[i] = y[i] + h * (A51 * k[0][i] + A52 * k[1][i] + A53 * k[2][i] + A54 * k[3][i]);
      f(t + C5 * h, tmp, k[4]);
      for (let i = 0; i < n; i++)
        tmp[i] = y[i] + h * (A61 * k[0][i] + A62 * k[1][i] + A63 * k[2][i] + A64 * k[3][i] + A65 * k[4][i]);
      f(t + h, tmp, k[5]);
      for (let i = 0; i < n; i++)
        yNew[i] = y[i] + h * (A71 * k[0][i] + A73 * k[2][i] + A74 * k[3][i] + A75 * k[4][i] + A76 * k[5][i]);
      f(t + h, yNew, k[6]);

      let errSq = 0;
      for (let i = 0; i < n; i++) {
        const e =
          h * (E1 * k[0][i] + E3 * k[2][i] + E4 * k[3][i] + E5 * k[4][i] + E6 * k[5][i] + E7 * k[6][i]);
        const sc = atol[i] + rtol * Math.max(Math.abs(y[i]), Math.abs(yNew[i]));
        errSq += (e / sc) ** 2;
      }
      const err = Math.sqrt(errSq / n);
      const factor = err === 0 ? 5 : Math.min(5, Math.max(0.2, 0.9 * err ** -0.2));

      if (err <= 1) {
        t += h;
        y.set(yNew);
        k[0].set(k[6]); // first-same-as-last
        this.steps++;
        const stop = onStep?.(t, y) === true;
        // A step shortened only to land on t1 says nothing about the right step size: keep the proposal.
        const next = Math.min(h * factor, hMax);
        if (lastStep || stop) {
          this.hNext = lastStep && h < hProposed ? Math.max(hProposed, next) : next;
          return t;
        }
        hProposed = next;
      } else {
        hProposed = h * Math.max(0.2, factor);
      }
    }
    throw new Error('Dopri5: step limit exceeded');
  }
}
