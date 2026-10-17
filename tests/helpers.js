// Synthetic gaze data with known ground truth, sampled like a webcam.

import { Geometry } from '../js/core/geometry.js';
import { gauss, mulberry32 } from '../js/core/stats.js';

export const geom = () => new Geometry({ pxPerMm: 4, distanceMm: 600, width: 1600, height: 900 });

export { mulberry32 };

/** Sample times at `hz` with small frame-to-frame jitter, as from a webcam. */
export function times(t0, t1, hz, rng, jitterMs = 2) {
  const out = [];
  const dt = 1000 / hz;
  for (let t = t0 + rng() * dt; t < t1; t += dt) out.push(t + (rng() - 0.5) * 2 * jitterMs);
  return out;
}

/** Columnar raw samples (px) from a gaze function returning degrees (or null for loss). */
export function raw(ts, gazeDeg, g, rng, noiseDeg = 0.3) {
  const r = { t: [], x: [], y: [], v: [], h: [] };
  for (const t of ts) {
    const d = gazeDeg(t);
    r.t.push(t);
    r.h.push(0);
    if (!d) {
      r.x.push(NaN);
      r.y.push(NaN);
      r.v.push(0);
      continue;
    }
    const p = g.toPx(d.x + gauss(rng) * noiseDeg, d.y + gauss(rng) * noiseDeg);
    r.x.push(p.x);
    r.y.push(p.y);
    r.v.push(1);
  }
  return r;
}

/** Minimum-jerk saccade position at time t (deg), main-sequence duration. */
export function saccadePos(t, onset, from, to) {
  const amp = Math.hypot(to.x - from.x, to.y - from.y);
  const dur = 2.2 * amp + 21;
  const u = Math.min(1, Math.max(0, (t - onset) / dur));
  const s = u * u * u * (10 - 15 * u + 6 * u * u);
  return { x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s };
}
