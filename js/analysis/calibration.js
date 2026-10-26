// Spatial accuracy and precision from validation targets, reported in degrees of visual angle.
//
//   accuracy  – angle between the target and the median gaze position
//   RMS-S2S   – root mean square of sample-to-sample angular distances (noise)
//   SD        – spatial standard deviation of samples around their own centroid

import { isNum, mean, median, sd } from '../core/stats.js';

export function pointStats(point, geom) {
  const xs = [];
  const ys = [];
  let total = 0;
  for (let i = 0; i < point.samples.t.length; i++) {
    total++;
    if (point.samples.v[i] && isNum(point.samples.x[i]) && isNum(point.samples.y[i])) {
      xs.push(point.samples.x[i]);
      ys.push(point.samples.y[i]);
    }
  }
  if (xs.length < 3) {
    return { target: point.target, n: xs.length, loss: total ? 1 - xs.length / total : 1, accuracy: NaN, rms: NaN, sd: NaN, gaze: null };
  }
  const gaze = { x: median(xs), y: median(ys) };
  let s2s = 0;
  for (let i = 1; i < xs.length; i++) s2s += geom.angle(xs[i - 1], ys[i - 1], xs[i], ys[i]) ** 2;
  const deg = xs.map((x, i) => geom.toDeg(x, ys[i]));
  const sdx = sd(deg.map((d) => d.x));
  const sdy = sd(deg.map((d) => d.y));
  return {
    target: point.target,
    gaze,
    n: xs.length,
    loss: 1 - xs.length / total,
    accuracy: geom.angle(gaze.x, gaze.y, point.target.x, point.target.y),
    rms: Math.sqrt(s2s / (xs.length - 1)),
    sd: Math.sqrt(sdx ** 2 + sdy ** 2),
  };
}

export function validationStats(points, geom) {
  const per = points.map((p) => pointStats(p, geom));
  const ok = per.filter((p) => isNum(p.accuracy));
  return {
    points: per,
    accuracy: mean(ok.map((p) => p.accuracy)),
    accuracyMax: ok.length ? Math.max(...ok.map((p) => p.accuracy)) : NaN,
    rms: mean(ok.map((p) => p.rms)),
    sd: mean(ok.map((p) => p.sd)),
    loss: mean(per.map((p) => p.loss)) * 100,
    pointsMissing: per.length - ok.length,
  };
}

export function qualityLabel(accuracyDeg, { goodDeg = 2, fairDeg = 3.5 } = {}) {
  if (!isNum(accuracyDeg)) return 'poor';
  if (accuracyDeg <= goodDeg) return 'good';
  if (accuracyDeg <= fairDeg) return 'fair';
  return 'poor';
}
