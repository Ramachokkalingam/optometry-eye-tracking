// Smooth pursuit analysis for sinusoidal targets: θ(t) = A·cos(2πf·t).
//
//   velocity gain  – desaccaded eye velocity regressed on target velocity (through the origin)
//   position gain  – amplitude of a sinusoid fitted to eye position ÷ target amplitude
//   phase lag      – of that fitted sinusoid, in ms (positive = eye behind target)
//   catch-up saccades – detected on retinal slip (eye − target velocity)

import { isNum, mean, solve } from '../core/stats.js';
import { centralVelocity, fillGaps, slice, smooth, toSeries, validFraction } from './signal.js';

export function analyzePursuitTask(rec, raw, geom, cfg) {
  return { conditions: rec.conditions.map((c) => analyzeCondition(c, raw, geom, cfg)) };
}

export function analyzeCondition(cond, raw, geom, cfg) {
  const rawSeries = toSeries(slice(raw, cond.t0, cond.t1), geom);
  const f = smooth(fillGaps(rawSeries, 100));
  const n = f.t.length;
  const w = 2 * Math.PI * cond.freq;
  const A = cond.ampDeg;
  const axis = cond.axis === 'v' ? 'y' : 'x';
  const crossAxis = axis === 'x' ? 'y' : 'x';
  const discardMs = 500 / cond.freq; // first half cycle: pursuit initiation
  const tau = f.t.map((t) => (t - cond.t0) / 1000);
  const target = tau.map((tt) => A * Math.cos(w * tt));
  const targetVel = tau.map((tt) => -A * w * Math.sin(w * tt));
  const eye = f[axis];
  const cross = f[crossAxis];
  const eyeVel = centralVelocity(f.t, eye);

  // Catch-up saccades: runs of inter-sample intervals whose retinal slip exceeds the threshold.
  const inSaccade = new Array(n).fill(false);
  const saccades = [];
  let k = 0;
  while (k < n - 1) {
    const slip = (j) => {
      const dt = (f.t[j + 1] - f.t[j]) / 1000;
      const ev = (eye[j + 1] - eye[j]) / dt;
      const tv = (targetVel[j] + targetVel[j + 1]) / 2;
      return Math.abs(ev - tv);
    };
    if (!(slip(k) > cfg.velocityThreshold)) {
      k++;
      continue;
    }
    let j = k;
    while (j + 1 < n - 1 && slip(j + 1) > cfg.velocityThreshold) j++;
    const amp = Math.abs(eye[j + 1] - eye[k] - (target[j + 1] - target[k]));
    if (amp >= 1) {
      saccades.push({ t: f.t[k], amplitude: amp });
      for (let m = Math.max(0, k - 1); m <= Math.min(n - 1, j + 2); m++) inSaccade[m] = true;
    }
    k = j + 1;
  }

  const inWindow = (i) => f.t[i] - cond.t0 >= discardMs;
  let num = 0;
  let den = 0;
  const X = [];
  const Y = [];
  const errs = [];
  for (let i = 0; i < n; i++) {
    if (!inWindow(i) || !isNum(eye[i])) continue;
    X.push([Math.cos(w * tau[i]), Math.sin(w * tau[i]), 1]);
    Y.push(eye[i]);
    errs.push(Math.hypot(eye[i] - target[i], isNum(cross[i]) ? cross[i] : 0));
    if (!inSaccade[i] && isNum(eyeVel[i]) && Math.abs(targetVel[i]) >= 0.3 * A * w) {
      num += eyeVel[i] * targetVel[i];
      den += targetVel[i] ** 2;
    }
  }

  let positionGain = NaN;
  let lagMs = NaN;
  if (X.length >= 6) {
    const XtX = [0, 1, 2].map((r) => [0, 1, 2].map((c) => X.reduce((s, row) => s + row[r] * row[c], 0)));
    const XtY = [0, 1, 2].map((r) => X.reduce((s, row, i) => s + row[r] * Y[i], 0));
    try {
      const [a, b] = solve(XtX, XtY);
      positionGain = Math.hypot(a, b) / A;
      lagMs = (Math.atan2(b, a) / w) * 1000;
    } catch {
      // Degenerate (e.g. almost no data) – leave NaN.
    }
  }

  const windowS = Math.max(0, (cond.t1 - cond.t0 - discardMs) / 1000);
  const cus = saccades.filter((sc) => sc.t - cond.t0 >= discardMs);
  const windowRaw = toSeries(slice(raw, cond.t0 + discardMs, cond.t1), geom);
  const step = Math.max(1, Math.ceil(n / 450));
  const plot = [];
  for (let i = 0; i < n; i += step) plot.push([tau[i], rawSeries[axis][i], target[i]]);

  return {
    id: cond.id,
    axis: cond.axis,
    freq: cond.freq,
    ampDeg: A,
    peakTargetVelocity: A * w,
    metrics: {
      velocityGain: den > 0 ? num / den : NaN,
      positionGain,
      lagMs,
      rmse: errs.length ? Math.sqrt(mean(errs.map((e) => e * e))) : NaN,
      onTarget: errs.length ? (errs.filter((e) => e <= cfg.pursuitTolerance).length / errs.length) * 100 : NaN,
      catchUpCount: cus.length,
      catchUpRate: windowS > 0 ? cus.length / windowS : NaN,
      catchUpAmplitude: mean(cus.map((c) => c.amplitude)),
      dataLoss: (1 - validFraction(windowRaw)) * 100,
    },
    plot,
  };
}
