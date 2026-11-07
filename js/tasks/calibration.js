// Calibration (fit the gaze model on N points) followed by validation on 5 new points,
// which yields spatial accuracy and precision in degrees. Repeats until accepted.

import { qualityLabel, validationStats } from '../analysis/calibration.js';
import { isNum, mad, median, round, shuffle } from '../core/stats.js';
import { GazeModel } from '../gaze/model.js';
import { escapeHtml } from '../stage/stage.js';
import { STAGE_BG, collect, collectFrames, targetSize } from './common.js';

export const VALIDATION_LAYOUT = [
  [0.5, 0.5],
  [0.3, 0.3],
  [0.7, 0.3],
  [0.3, 0.7],
  [0.7, 0.7],
];

export function calibrationLayout(n, w, h) {
  const m = 0.1;
  let pts;
  if (n <= 5) {
    pts = [[0.5, 0.5], [m, m], [1 - m, m], [m, 1 - m], [1 - m, 1 - m]];
  } else {
    pts = [];
    for (const fy of [m, 0.5, 1 - m]) for (const fx of [m, 0.5, 1 - m]) pts.push([fx, fy]);
    if (n >= 13) pts.push([0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]);
  }
  return pts.map(([fx, fy]) => ({ x: fx * w, y: fy * h }));
}

/** Shrinking target draws the eyes to its centre before samples are taken. */
async function showPoint(ctx, p) {
  const { stage, bus } = ctx;
  const size = targetSize(ctx);
  bus.set({ kind: 'point', x: p.x, y: p.y });
  const t0 = performance.now();
  for (;;) {
    const ts = await stage.frame();
    const u = Math.min(1, (ts - t0) / 600);
    stage.clear();
    stage.target(p.x, p.y, size * (2.6 - 1.6 * u));
    if (u >= 1) break;
  }
}

function cleanFrames(frames) {
  const ok = frames.filter((f) => f.face && !f.feat.blink);
  if (ok.length < 5) return ok;
  const keep = [0, 1].map((j) => {
    const v = ok.map((f) => f.feat.f[j]);
    const m = median(v);
    const d = mad(v);
    return (f) => !(d > 0) || Math.abs(f.feat.f[j] - m) <= 3.5 * d;
  });
  return ok.filter((f) => keep[0](f) && keep[1](f));
}

async function calibrate(ctx) {
  const { source, geom, settings, stage } = ctx;
  const pts = calibrationLayout(settings.calibration.points, geom.width, geom.height);
  const centre = pts.reduce((b, p, i) => (Math.hypot(p.x - geom.cx, p.y - geom.cy) < Math.hypot(pts[b].x - geom.cx, pts[b].y - geom.cy) ? i : b), 0);
  const order = [pts[centre], ...shuffle(pts.filter((_, i) => i !== centre))];
  const data = [];
  const perPoint = [];
  for (const [k, p] of order.entries()) {
    await showPoint(ctx, p);
    if (source.needsCalibration) {
      const frames = await collectFrames(ctx, 900);
      const good = cleanFrames(frames);
      perPoint.push({ target: p, frames: frames.length, used: good.length });
      for (const fr of good) {
        data.push({ f: fr.feat.f, x: p.x, y: p.y, target: k, faceX: fr.feat.faceX, faceY: fr.feat.faceY, iod: fr.feat.iod });
      }
    } else {
      await stage.sleep(900);
      perPoint.push({ target: p });
    }
  }
  if (!source.needsCalibration) return { perPoint, model: null, data: [] };

  const missing = perPoint.filter((p) => p.used < 5).length;
  if (missing > 1 || data.length < 30) {
    return { perPoint, error: 'The eyes were not detected reliably at several points. Check that the face is evenly lit, glasses are not reflecting the screen, and the head stays still.' };
  }
  const model = GazeModel.fit(data);
  source.setModel(model);
  source.resetOffset();
  source.setReference({ faceX: median(data.map((d) => d.faceX)), faceY: median(data.map((d) => d.faceY)), iod: median(data.map((d) => d.iod)) });
  return { perPoint, model, data };
}

async function validate(ctx) {
  const { geom } = ctx;
  const pts = shuffle(VALIDATION_LAYOUT).map(([fx, fy]) => ({ x: fx * geom.width, y: fy * geom.height }));
  const out = [];
  for (const p of pts) {
    await showPoint(ctx, p);
    const w = await collect(ctx, 900);
    out.push({ target: p, t0: w.t0, t1: w.t1, samples: w.samples });
  }
  return { points: out, stats: validationStats(out, geom) };
}

function drawResult(ctx, val) {
  const { stage } = ctx;
  stage.clear();
  for (const p of val.stats.points) {
    stage.target(p.target.x, p.target.y, targetSize(ctx), '#555');
    if (!p.gaze) continue;
    stage.line(p.target.x, p.target.y, p.gaze.x, p.gaze.y, '#1c5cab', 2);
    stage.dot(p.gaze.x, p.gaze.y, 12, '#1c5cab');
    stage.g.fillStyle = '#111';
    stage.g.font = '600 14px system-ui, sans-serif';
    stage.g.textAlign = 'left';
    stage.g.fillText(`${p.accuracy.toFixed(1)}°`, p.target.x + 16, p.target.y - 16);
  }
}

async function liveGaze(ctx) {
  const { stage, source, geom } = ctx;
  let pos = null;
  const off = source.subscribe((s) => {
    if (!s.valid) return;
    pos = pos ? { x: pos.x + 0.35 * (s.x - pos.x), y: pos.y + 0.35 * (s.y - pos.y) } : { x: s.x, y: s.y };
  });
  stage.html('<div class="stage-banner">Live gaze — look at the dots and around the screen. Press <kbd>Space</kbd> to go back.</div>');
  let done = false;
  stage.waitKey([' ']).then(
    () => (done = true),
    () => (done = true),
  );
  const ref = calibrationLayout(9, geom.width, geom.height);
  try {
    while (!done) {
      await stage.frame();
      stage.clear();
      for (const p of ref) stage.dot(p.x, p.y, 10, '#666');
      if (pos) {
        stage.ring(pos.x, pos.y, geom.pxPerDeg * 2, 'rgba(28,92,171,0.9)', 3);
        stage.dot(pos.x, pos.y, 8, '#1c5cab');
      }
    }
  } finally {
    off();
    stage.clearHtml();
  }
}

async function decide(ctx, val) {
  const { stage, settings } = ctx;
  const st = val.stats;
  const q = qualityLabel(st.accuracy, settings.calibration);
  const label = { good: 'Good', fair: 'Acceptable', poor: 'Poor — recalibration recommended' }[q];
  for (;;) {
    drawResult(ctx, val);
    stage.html(`<div class="stage-card stage-card--top">
      <h2>Validation result</h2>
      <p class="quality quality--${q}"><span class="quality-icon" aria-hidden="true">${q === 'good' ? '✓' : q === 'fair' ? '!' : '✕'}</span> ${escapeHtml(label)}</p>
      <p>Accuracy <b>${isNum(st.accuracy) ? st.accuracy.toFixed(2) : '–'}°</b> · Precision <b>${isNum(st.rms) ? st.rms.toFixed(2) : '–'}°</b> RMS · Data loss <b>${isNum(st.loss) ? st.loss.toFixed(0) : '–'}%</b></p>
      <p class="stage-hint"><kbd>Space</kbd> accept &nbsp; <kbd>R</kbd> recalibrate &nbsp; <kbd>L</kbd> live gaze view</p>
    </div>`);
    if (stage.autoAdvanceMs) {
      await stage.sleep(stage.autoAdvanceMs);
      stage.clearHtml();
      return 'accept';
    }
    const key = (await stage.waitKey([' ', 'r', 'R', 'l', 'L'])).toLowerCase();
    stage.clearHtml();
    if (key === ' ') return 'accept';
    if (key === 'r') return 'retry';
    await liveGaze(ctx);
  }
}

export async function runCalibration(ctx) {
  const { stage, settings } = ctx;
  const t0 = performance.now();
  const attempts = [];
  stage.setBackground(STAGE_BG);
  stage.cursor(false);
  await stage.instructions(
    'Calibration',
    `<p>Sit about <b>${settings.display.distanceCm} cm</b> from the screen and keep your head as still as you can.</p>
     <p>Look at the <b>centre</b> of each dot until it disappears. ${settings.calibration.points} dots, then ${VALIDATION_LAYOUT.length} more to check accuracy.</p>`,
  );
  for (;;) {
    const cal = await calibrate(ctx);
    if (cal.error) {
      attempts.push({ error: cal.error });
      await stage.instructions('Calibration did not work', `<p>${escapeHtml(cal.error)}</p>`, { hint: 'Press <kbd>Space</kbd> to try again' });
      continue;
    }
    const val = await validate(ctx);
    attempts.push({
      accuracy: round(val.stats.accuracy, 3),
      rms: round(val.stats.rms, 3),
      cvErrorPx: round(cal.model?.cvErrorPx, 1),
      lambda: cal.model?.lambda ?? null,
      perPoint: cal.perPoint.map((p) => ({ x: round(p.target.x, 1), y: round(p.target.y, 1), frames: p.frames ?? null, used: p.used ?? null })),
    });
    if ((await decide(ctx, val)) === 'accept') {
      return {
        points: settings.calibration.points,
        model: cal.model ? cal.model.toJSON() : null,
        trainingData: cal.data.map((d) => ({ f: d.f.map((v) => round(v, 5)), x: round(d.x, 1), y: round(d.y, 1), target: d.target })),
        reference: ctx.source.reference ?? null,
        validationPoints: val.points.map((p) => ({ target: p.target, t0: p.t0, t1: p.t1 })),
        attempts,
        timeToCalibrateMs: performance.now() - t0,
      };
    }
  }
}
