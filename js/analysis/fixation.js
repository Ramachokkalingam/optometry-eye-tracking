// Fixation stability: bivariate contour ellipse area (BCEA) and related dispersion metrics.

import { isNum, mean, sd } from '../core/stats.js';
import { detectSaccades, slice, toSeries, validFraction } from './signal.js';

function pairs(xs, ys) {
  const px = [];
  const py = [];
  for (let i = 0; i < xs.length; i++) {
    if (isNum(xs[i]) && isNum(ys[i])) {
      px.push(xs[i]);
      py.push(ys[i]);
    }
  }
  return [px, py];
}

function moments(xs, ys) {
  const [px, py] = pairs(xs, ys);
  const n = px.length;
  if (n < 3) return null;
  const mx = mean(px);
  const my = mean(py);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (px[i] - mx) ** 2;
    syy += (py[i] - my) ** 2;
    sxy += (px[i] - mx) * (py[i] - my);
  }
  sxx /= n - 1;
  syy /= n - 1;
  sxy /= n - 1;
  return { n, mx, my, sxx, syy, sxy };
}

/**
 * BCEA = 2kπ·σx·σy·√(1−ρ²), with k = −ln(1−P).
 * P = 0.682 and 0.954 give the commonly reported 68% and 95% areas (deg²).
 */
export function bcea(xs, ys, P = 0.682) {
  const m = moments(xs, ys);
  if (!m) return NaN;
  const k = -Math.log(1 - P);
  const det = Math.max(0, m.sxx * m.syy - m.sxy * m.sxy);
  return 2 * k * Math.PI * Math.sqrt(det);
}

/** The P-probability contour ellipse (centre, semi-axes, orientation in radians). */
export function contourEllipse(xs, ys, P = 0.682) {
  const m = moments(xs, ys);
  if (!m) return null;
  const k = -Math.log(1 - P);
  const tr = (m.sxx + m.syy) / 2;
  const disc = Math.sqrt(((m.sxx - m.syy) / 2) ** 2 + m.sxy ** 2);
  const l1 = tr + disc;
  const l2 = Math.max(0, tr - disc);
  return {
    cx: m.mx,
    cy: m.my,
    a: Math.sqrt(2 * k * l1),
    b: Math.sqrt(2 * k * l2),
    angle: 0.5 * Math.atan2(2 * m.sxy, m.sxx - m.syy),
  };
}

export function analyzeFixationTask(rec, raw, geom, cfg) {
  const settle = rec.params?.settleMs ?? 500;
  const s = toSeries(slice(raw, rec.tStart + settle, rec.tEnd), geom);
  const target = geom.toDeg(rec.target.x, rec.target.y);
  const [xs, ys] = pairs(s.x, s.y);
  const within = (r) => (xs.length ? (xs.filter((x, i) => Math.hypot(x - target.x, ys[i] - target.y) <= r).length / xs.length) * 100 : NaN);
  const m = moments(xs, ys);
  const sacs = detectSaccades(s, { threshold: cfg.velocityThreshold, minAmplitude: 2 });
  const seconds = (rec.tEnd - rec.tStart - settle) / 1000;
  const step = Math.max(1, Math.ceil(xs.length / 600));
  return {
    metrics: {
      bcea68: bcea(xs, ys, 0.682),
      bcea95: bcea(xs, ys, 0.954),
      sdX: m ? Math.sqrt(m.sxx) : NaN,
      sdY: m ? Math.sqrt(m.syy) : NaN,
      offset: m ? Math.hypot(m.mx - target.x, m.my - target.y) : NaN,
      within1: within(1),
      within2: within(2),
      intrusions: sacs.length,
      intrusionRate: seconds > 0 ? (sacs.length / seconds) * 60 : NaN,
      dataLoss: (1 - validFraction(s)) * 100,
      samples: xs.length,
      durationS: seconds,
    },
    plot: {
      target,
      points: xs.filter((_, i) => i % step === 0).map((x, i) => [x, ys[i * step]]),
      e68: contourEllipse(xs, ys, 0.682),
      e95: contourEllipse(xs, ys, 0.954),
    },
  };
}
