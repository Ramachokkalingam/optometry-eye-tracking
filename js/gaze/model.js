// Calibration mapping from eye/head features to screen coordinates.
//
// Model: ridge regression on a second-order polynomial of the iris position plus linear
// head-pose, blendshape and eyelid terms. The ridge penalty is chosen by
// leave-one-target-out cross-validation, so the model is judged on calibration points
// it has not seen (the same thing the validation step measures).

import { median, solve } from '../core/stats.js';
import { FEATURE_NAMES } from './features.js';

export const DEFAULT_LAMBDAS = [1e-4, 1e-3, 3e-3, 1e-2, 3e-2, 0.1, 0.3, 1, 3];

export function expand(f) {
  const [ex, ey, ...rest] = f;
  return [ex, ey, ex * ex, ey * ey, ex * ey, ...rest];
}

function fitRidge(Z, y, lambda) {
  const n = Z.length;
  const p = Z[0].length;
  let ym = 0;
  for (const v of y) ym += v;
  ym /= n;
  const A = Array.from({ length: p }, () => new Array(p).fill(0));
  const b = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    const z = Z[i];
    const r = y[i] - ym;
    for (let j = 0; j < p; j++) {
      b[j] += z[j] * r;
      for (let k = j; k < p; k++) A[j][k] += z[j] * z[k];
    }
  }
  for (let j = 0; j < p; j++) {
    for (let k = 0; k < j; k++) A[j][k] = A[k][j];
    A[j][j] += lambda * n;
  }
  return { beta: solve(A, b), intercept: ym };
}

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

export class GazeModel {
  constructor(params) {
    Object.assign(this, params);
  }

  /**
   * @param samples [{ f: number[], x, y, target }] – features with the on-screen target
   *   position (px) and an id of the calibration point they belong to.
   */
  static fit(samples, { lambdas = DEFAULT_LAMBDAS } = {}) {
    if (samples.length < 10) throw new Error('Not enough calibration samples');
    const rows = samples.map((s) => expand(s.f));
    const p = rows[0].length;
    const mu = new Array(p).fill(0);
    const sigma = new Array(p).fill(0);
    for (const r of rows) r.forEach((v, j) => (mu[j] += v / rows.length));
    for (const r of rows) r.forEach((v, j) => (sigma[j] += (v - mu[j]) ** 2 / rows.length));
    for (let j = 0; j < p; j++) sigma[j] = Math.sqrt(sigma[j]) > 1e-9 ? Math.sqrt(sigma[j]) : 1;
    const Z = rows.map((r) => r.map((v, j) => (v - mu[j]) / sigma[j]));
    const xs = samples.map((s) => s.x);
    const ys = samples.map((s) => s.y);
    const targets = [...new Set(samples.map((s) => s.target))];

    let best = null;
    if (targets.length >= 4) {
      for (const lam of lambdas) {
        let err = 0;
        for (const k of targets) {
          const tr = [];
          const te = [];
          samples.forEach((s, i) => (s.target === k ? te : tr).push(i));
          const mx = fitRidge(
            tr.map((i) => Z[i]),
            tr.map((i) => xs[i]),
            lam,
          );
          const my = fitRidge(
            tr.map((i) => Z[i]),
            tr.map((i) => ys[i]),
            lam,
          );
          const px = median(te.map((i) => mx.intercept + dot(mx.beta, Z[i])));
          const py = median(te.map((i) => my.intercept + dot(my.beta, Z[i])));
          err += Math.hypot(px - xs[te[0]], py - ys[te[0]]);
        }
        const cv = err / targets.length;
        if (!best || cv < best.cv) best = { lambda: lam, cv };
      }
    } else {
      best = { lambda: 0.1, cv: NaN };
    }

    const mx = fitRidge(Z, xs, best.lambda);
    const my = fitRidge(Z, ys, best.lambda);
    return new GazeModel({
      features: FEATURE_NAMES,
      mu,
      sigma,
      bx: mx.beta,
      ix: mx.intercept,
      by: my.beta,
      iy: my.intercept,
      lambda: best.lambda,
      cvErrorPx: best.cv,
      n: samples.length,
      targets: targets.length,
    });
  }

  predict(f) {
    const r = expand(f);
    let x = this.ix;
    let y = this.iy;
    for (let j = 0; j < r.length; j++) {
      const z = (r[j] - this.mu[j]) / this.sigma[j];
      x += this.bx[j] * z;
      y += this.by[j] * z;
    }
    return { x, y };
  }

  toJSON() {
    const { features, mu, sigma, bx, ix, by, iy, lambda, cvErrorPx, n, targets } = this;
    return { features, mu, sigma, bx, ix, by, iy, lambda, cvErrorPx, n, targets };
  }
}
