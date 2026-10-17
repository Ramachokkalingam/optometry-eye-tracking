// Gaze signal processing: unit conversion, filtering, and event detection
// (I-VT saccades with an optional adaptive threshold, I-DT fixations).
//
// Raw gaze is stored column-wise: { t: [], x: [], y: [], v: [] } with t in ms
// (performance.now timeline), x/y in stage CSS pixels and v = 1 for valid samples.
// A "series" is the same data in degrees of visual angle with NaN for invalid samples.

import { isNum, mean, median, sd } from '../core/stats.js';

export function emptyRaw() {
  return { t: [], x: [], y: [], v: [], h: [] };
}

/** Samples with t0 <= t <= t1. */
export function slice(raw, t0, t1) {
  const out = emptyRaw();
  for (let i = 0; i < raw.t.length; i++) {
    const t = raw.t[i];
    if (t < t0) continue;
    if (t > t1) break;
    out.t.push(t);
    out.x.push(raw.x[i]);
    out.y.push(raw.y[i]);
    out.v.push(raw.v[i]);
    out.h.push(raw.h ? raw.h[i] : NaN);
  }
  return out;
}

export function toSeries(raw, geom) {
  const n = raw.t.length;
  const t = new Array(n);
  const x = new Array(n);
  const y = new Array(n);
  for (let i = 0; i < n; i++) {
    t[i] = raw.t[i];
    if (raw.v[i] && isNum(raw.x[i]) && isNum(raw.y[i])) {
      const d = geom.toDeg(raw.x[i], raw.y[i]);
      x[i] = d.x;
      y[i] = d.y;
    } else {
      x[i] = NaN;
      y[i] = NaN;
    }
  }
  return { t, x, y };
}

export function samplingRate(t) {
  const dts = [];
  for (let i = 1; i < t.length; i++) dts.push(t[i] - t[i - 1]);
  const m = median(dts);
  return m > 0 ? 1000 / m : NaN;
}

export function validFraction(series) {
  if (!series.t.length) return 0;
  let k = 0;
  for (let i = 0; i < series.t.length; i++) if (isNum(series.x[i])) k++;
  return k / series.t.length;
}

/** Linear interpolation across short gaps (lost frames, partial blinks). */
export function fillGaps(s, maxGapMs = 100) {
  const x = [...s.x];
  const y = [...s.y];
  let last = -1;
  for (let i = 0; i < s.t.length; i++) {
    if (!isNum(x[i])) continue;
    if (last >= 0 && i - last > 1 && s.t[i] - s.t[last] <= maxGapMs) {
      for (let k = last + 1; k < i; k++) {
        const f = (s.t[k] - s.t[last]) / (s.t[i] - s.t[last]);
        x[k] = x[last] + f * (x[i] - x[last]);
        y[k] = y[last] + f * (y[i] - y[last]);
      }
    }
    last = i;
  }
  return { t: s.t, x, y };
}

/** 3-sample running median: removes single-sample spikes but keeps step edges. */
export function median3(a) {
  const out = [...a];
  for (let i = 1; i < a.length - 1; i++) {
    const p = a[i - 1];
    const q = a[i];
    const r = a[i + 1];
    if (isNum(p) && isNum(q) && isNum(r)) out[i] = Math.max(Math.min(p, q), Math.min(Math.max(p, q), r));
  }
  return out;
}

export function smooth(s) {
  return { t: s.t, x: median3(s.x), y: median3(s.y) };
}

/** Speed (deg/s) over each inter-sample interval i → i+1. Length n-1. */
export function intervalSpeeds(s) {
  const v = new Array(Math.max(0, s.t.length - 1)).fill(NaN);
  for (let i = 0; i < v.length; i++) {
    const dt = (s.t[i + 1] - s.t[i]) / 1000;
    const d = Math.hypot(s.x[i + 1] - s.x[i], s.y[i + 1] - s.y[i]);
    if (dt > 0 && isNum(d)) v[i] = d / dt;
  }
  return v;
}

/** Signed velocity (deg/s) of one coordinate at each sample, by central difference. */
export function centralVelocity(t, a) {
  const n = a.length;
  const v = new Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - 1);
    const hi = Math.min(n - 1, i + 1);
    const dt = (t[hi] - t[lo]) / 1000;
    if (hi > lo && dt > 0 && isNum(a[hi]) && isNum(a[lo])) v[i] = (a[hi] - a[lo]) / dt;
  }
  return v;
}

/**
 * Data-driven velocity threshold (Nyström & Holmqvist, 2010): iterate
 * PT = mean + k·SD of the velocities below PT until it converges.
 * Never returns less than `floor`, so clean data falls back to the classic fixed threshold.
 */
export function adaptiveThreshold(speeds, { start = 100, floor = 30, k = 6 } = {}) {
  const v = speeds.filter(isNum);
  let pt = start;
  for (let it = 0; it < 100; it++) {
    const below = v.filter((s) => s < pt);
    if (below.length < 10) break;
    const next = mean(below) + k * sd(below);
    const done = Math.abs(next - pt) < 0.5;
    pt = next;
    if (done) break;
  }
  return Math.max(floor, pt);
}

/** The saccade velocity threshold for a series under the analysis settings. */
export function velocityThreshold(s, cfg) {
  if (cfg.velocityMode === 'fixed') return cfg.velocityThreshold;
  return adaptiveThreshold(intervalSpeeds(smooth(s)), { floor: cfg.velocityThreshold });
}

// Main-sequence duration estimate (Carpenter, 1988), used for sub-sample timing.
const mainSequenceDuration = (amplitudeDeg) => 2.2 * amplitudeDeg + 21;

/**
 * Velocity-threshold (I-VT) saccade detection.
 *
 * At webcam sampling rates (25–60 Hz) a saccade often spans only one or two inter-sample
 * intervals, so onset is estimated below the sample period: the fraction of the total
 * displacement completed in the first supra-threshold interval, together with the
 * main-sequence duration, says how late in that interval the movement began.
 */
export function detectSaccades(s, { threshold = 30, minAmplitude = 1, prefiltered = false } = {}) {
  const f = prefiltered ? s : smooth(s);
  const v = intervalSpeeds(f);
  const out = [];
  let i = 0;
  while (i < v.length) {
    if (!(v[i] > threshold)) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < v.length && v[j + 1] > threshold) j++;

    // The slow start and end of a saccade can fall below a noise-raised threshold; extend
    // the run while the eye keeps moving in the saccade's direction above a lower threshold.
    let cx = f.x[j + 1] - f.x[i];
    let cy = f.y[j + 1] - f.y[i];
    const cn = Math.hypot(cx, cy);
    if (cn > 0) {
      cx /= cn;
      cy /= cn;
      const low = 0.4 * threshold;
      const moving = (k) => {
        const ddx = f.x[k + 1] - f.x[k];
        const ddy = f.y[k + 1] - f.y[k];
        const al = ddx * cx + ddy * cy;
        return v[k] > low && al / ((f.t[k + 1] - f.t[k]) / 1000) > low && al >= 0.7 * Math.hypot(ddx, ddy);
      };
      while (i > 0 && (out.length === 0 || i - 1 >= out[out.length - 1].iEnd) && moving(i - 1)) i--;
      while (j + 1 < v.length && moving(j + 1)) j++;
    }

    const a = i;
    const b = j + 1;
    // Endpoints one sample further out: next to a step the median filter keeps the less
    // extreme neighbour (shrinking amplitudes by ~1σ of noise), but the median windows of
    // samples a−1 and b+1 lie wholly inside the fixations before and after.
    const n = f.t.length;
    const pa = a > 0 && isNum(f.x[a - 1]) ? a - 1 : a;
    const pb = b + 1 < n && isNum(f.x[b + 1]) ? b + 1 : b;
    const x0 = f.x[pa];
    const y0 = f.y[pa];
    const x1 = f.x[pb];
    const y1 = f.y[pb];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const amplitude = Math.hypot(dx, dy);
    if (isNum(amplitude) && amplitude >= minAmplitude) {
      let peak = 0;
      for (let k = i; k <= j; k++) peak = Math.max(peak, v[k]);
      const dur = mainSequenceDuration(amplitude);
      const ux = dx / amplitude;
      const uy = dy / amplitude;
      const along = (k) => (f.x[k + 1] - f.x[k]) * ux + (f.y[k + 1] - f.y[k]) * uy;
      let onset;
      let end;
      if (i === j) {
        // Whole movement inside one interval: centre it there.
        const dt = f.t[b] - f.t[a];
        const slack = Math.max(0, dt - dur);
        onset = f.t[a] + slack / 2;
        end = Math.min(f.t[b], onset + dur);
      } else {
        const first = Math.max(0, Math.min(1, along(i) / amplitude));
        const last = Math.max(0, Math.min(1, along(j) / amplitude));
        onset = Math.max(f.t[a], f.t[a + 1] - first * dur);
        end = Math.min(f.t[b], f.t[b - 1] + last * dur);
      }
      out.push({
        iStart: a,
        iEnd: b,
        onset,
        end,
        duration: end - onset,
        amplitude,
        dx,
        dy,
        x0,
        y0,
        x1,
        y1,
        peakVelocity: peak,
      });
    }
    i = j + 1;
  }
  return out;
}

/**
 * Dispersion-threshold (I-DT) fixation detection (Salvucci & Goldberg, 2000).
 * Dispersion = (max x − min x) + (max y − min y), in degrees.
 */
export function detectFixations(s, { dispersion = 2, minDuration = 100, maxGapMs = 100 } = {}) {
  const f = smooth(fillGaps(s, maxGapMs));
  const n = f.t.length;
  const dts = [];
  for (let i = 1; i < n; i++) dts.push(f.t[i] - f.t[i - 1]);
  const dt = median(dts) || 33;
  const spanOf = (a, b) => f.t[b] - f.t[a] + dt;
  const out = [];
  let i = 0;
  while (i < n) {
    if (!isNum(f.x[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && isNum(f.x[j + 1]) && spanOf(i, j) < minDuration) j++;
    if (spanOf(i, j) < minDuration) {
      i = j + 1;
      continue;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = i; k <= j; k++) {
      minX = Math.min(minX, f.x[k]);
      maxX = Math.max(maxX, f.x[k]);
      minY = Math.min(minY, f.y[k]);
      maxY = Math.max(maxY, f.y[k]);
    }
    if (maxX - minX + (maxY - minY) > dispersion) {
      i++;
      continue;
    }
    while (j + 1 < n && isNum(f.x[j + 1])) {
      const nx0 = Math.min(minX, f.x[j + 1]);
      const nx1 = Math.max(maxX, f.x[j + 1]);
      const ny0 = Math.min(minY, f.y[j + 1]);
      const ny1 = Math.max(maxY, f.y[j + 1]);
      if (nx1 - nx0 + (ny1 - ny0) > dispersion) break;
      [minX, maxX, minY, maxY] = [nx0, nx1, ny0, ny1];
      j++;
    }
    let sx = 0;
    let sy = 0;
    for (let k = i; k <= j; k++) {
      sx += f.x[k];
      sy += f.y[k];
    }
    const m = j - i + 1;
    out.push({ iStart: i, iEnd: j, tStart: f.t[i], tEnd: f.t[j] + dt, duration: spanOf(i, j), x: sx / m, y: sy / m });
    i = j + 1;
  }
  return out;
}
