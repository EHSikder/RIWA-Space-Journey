/** Small dense linear algebra for the targeting solvers (row-major Float64Array matrices). */

/** Solves A x = b (A n×n, row-major) by Gaussian elimination with partial pivoting. */
export function solve(A: Float64Array, b: Float64Array, n: number): Float64Array {
  const M = Float64Array.from(A);
  const x = Float64Array.from(b);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r * n + c]) > Math.abs(M[p * n + c])) p = r;
    if (Math.abs(M[p * n + c]) < 1e-300) throw new Error('singular matrix');
    if (p !== c) {
      for (let k = 0; k < n; k++) {
        const t = M[c * n + k];
        M[c * n + k] = M[p * n + k];
        M[p * n + k] = t;
      }
      const t = x[c];
      x[c] = x[p];
      x[p] = t;
    }
    const d = M[c * n + c];
    for (let r = c + 1; r < n; r++) {
      const f = M[r * n + c] / d;
      if (f === 0) continue;
      for (let k = c; k < n; k++) M[r * n + k] -= f * M[c * n + k];
      x[r] -= f * x[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r];
    for (let k = r + 1; k < n; k++) s -= M[r * n + k] * x[k];
    x[r] = s / M[r * n + r];
  }
  return x;
}

/**
 * Minimum-norm solution of the underdetermined J δ = −F (J m×n, m ≤ n): δ = −Jᵀ (J Jᵀ)⁻¹ F, with
 * optional column weights (larger weight = that unknown moves less).
 */
export function minNormStep(J: Float64Array, F: Float64Array, m: number, n: number, w?: Float64Array): Float64Array {
  const JJ = new Float64Array(m * m);
  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++) {
      let s = 0;
      for (let k = 0; k < n; k++) s += (J[i * n + k] * J[j * n + k]) / (w ? w[k] * w[k] : 1);
      JJ[i * m + j] = s;
    }
  const y = solve(JJ, F, m);
  const d = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let s = 0;
    for (let i = 0; i < m; i++) s += J[i * n + k] * y[i];
    d[k] = -s / (w ? w[k] * w[k] : 1);
  }
  return d;
}
