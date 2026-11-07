// Helpers shared by the task modules.
//
// A task receives ctx = { stage, source, bus, geom, settings } and returns a record with
// its time window (tStart, tEnd) and stimulus events; gaze comes from the session log.

import { isNum, median } from '../core/stats.js';
import { emptyRaw } from '../analysis/signal.js';

export const STAGE_BG = '#c8c8c8';

export const targetSize = (ctx) => Math.max(14, 0.6 * ctx.geom.pxPerDeg);

/** Gaze samples emitted by the source during the next `ms` milliseconds. */
export async function collect(ctx, ms) {
  const samples = emptyRaw();
  const off = ctx.source.subscribe((s) => {
    samples.t.push(s.t);
    samples.x.push(s.x);
    samples.y.push(s.y);
    samples.v.push(s.valid ? 1 : 0);
    samples.h.push(s.h);
  });
  const t0 = performance.now();
  try {
    await ctx.stage.sleep(ms);
  } finally {
    off();
  }
  return { samples, t0, t1: performance.now() };
}

/** Raw webcam frames (with features) during the next `ms` milliseconds. */
export async function collectFrames(ctx, ms) {
  const frames = [];
  const off = ctx.source.subscribeFrames((f) => frames.push(f));
  try {
    await ctx.stage.sleep(ms);
  } finally {
    off();
  }
  return frames;
}

/**
 * Drift check: brief central fixation; if gaze is within `driftMaxDeg` of the target, the
 * remaining offset is removed from all later samples (as with a research tracker's drift correction).
 */
export async function driftCheck(ctx) {
  if (!ctx.settings.driftCorrect) return null;
  const { stage, geom, bus, source } = ctx;
  const c = { x: geom.cx, y: geom.cy };
  stage.clear();
  stage.target(c.x, c.y, targetSize(ctx));
  bus.set({ kind: 'point', x: c.x, y: c.y });
  await stage.sleep(600);
  const { samples } = await collect(ctx, 700);
  const xs = samples.x.filter((v, i) => samples.v[i] && isNum(v));
  const ys = samples.y.filter((v, i) => samples.v[i] && isNum(v));
  if (xs.length < 5) return { applied: false, reason: 'no-data' };
  const mx = median(xs);
  const my = median(ys);
  const errorDeg = geom.angle(mx, my, c.x, c.y);
  if (errorDeg > (ctx.settings.driftMaxDeg ?? 4)) return { applied: false, errorDeg };
  source.addOffset(c.x - mx, c.y - my);
  return { applied: true, errorDeg, dx: c.x - mx, dy: c.y - my };
}

export function fitAmplitude(requestedDeg, availableDeg, fraction = 0.8) {
  return Math.max(2, Math.min(requestedDeg, availableDeg * fraction));
}
