// Reading efficiency from fixations over a passage with known word layout.
//
// Webcam vertical accuracy is usually coarser than the line spacing, so fixations are
// assigned to lines by counting return sweeps (large leftward saccades) rather than by
// their raw y position. Within a line, horizontal position picks the nearest word.

import { mean, median } from '../core/stats.js';
import { detectFixations, slice, toSeries, validFraction } from './signal.js';

export function analyzeReadingTask(rec, raw, geom, cfg) {
  return { passages: rec.passages.map((p) => analyzePassage(p, raw, geom, cfg)) };
}

export function classifyTransitions(fixations, { lineWidthDeg, regressionMinDeg = 1, returnSweepFraction = 0.5, lines = Infinity }) {
  let line = 0;
  const out = fixations.map((f) => ({ ...f, line: 0, move: 'first' }));
  for (let k = 1; k < out.length; k++) {
    const dx = out[k].x - out[k - 1].x;
    if (dx < -returnSweepFraction * lineWidthDeg) {
      out[k].move = 'sweep';
      line = Math.min(line + 1, lines - 1);
    } else if (dx < -regressionMinDeg) {
      out[k].move = 'regression';
    } else {
      out[k].move = 'progressive';
    }
    out[k].line = line;
    out[k].dx = dx;
  }
  return out;
}

export function analyzePassage(p, raw, geom, cfg) {
  const s = toSeries(slice(raw, p.tStart, p.tEnd), geom);
  const L = p.layout;
  const nWords = L.words.length;
  const lineWidthDeg = mean(L.lines.map((l) => geom.toDeg(l.x1, geom.cy).x - geom.toDeg(l.x0, geom.cy).x));
  const charDeg = L.charPx / geom.pxPerDeg;
  const fix = classifyTransitions(detectFixations(s, { dispersion: cfg.idtDispersion, minDuration: cfg.idtMinDuration }), {
    lineWidthDeg,
    regressionMinDeg: cfg.regressionMinDeg,
    returnSweepFraction: cfg.returnSweepFraction,
    lines: L.lines.length,
  });

  const prog = fix.filter((f) => f.move === 'progressive');
  const regr = fix.filter((f) => f.move === 'regression');
  const sweeps = fix.filter((f) => f.move === 'sweep').length;
  const lineTrackingOk = fix.length > 0 && Math.abs(sweeps - (L.lines.length - 1)) <= 1;

  // Map fixations onto words (only trusted when the line count adds up).
  const fixated = new Set();
  const placed = fix.map((f) => {
    const px = geom.toPx(f.x, f.y);
    let best = -1;
    let bestD = Infinity;
    L.words.forEach((w, i) => {
      if (w.line !== f.line) return;
      const d = px.x < w.x ? w.x - px.x : px.x > w.x + w.w ? px.x - (w.x + w.w) : 0;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best >= 0 && bestD <= 2 * L.charPx) fixated.add(best);
    return { x: px.x, y: px.y, dur: f.duration, move: f.move, line: f.line, word: best };
  });

  const readingTimeS = (p.tEnd - p.tStart) / 1000;
  const answered = p.answers || [];
  const progAmp = mean(prog.map((f) => Math.abs(f.dx)));
  return {
    passageId: p.passageId,
    title: p.title,
    metrics: {
      readingTimeS,
      words: nWords,
      wpm: readingTimeS > 0 ? nWords / (readingTimeS / 60) : NaN,
      fixationCount: fix.length,
      fixationDurationMean: mean(fix.map((f) => f.duration)),
      fixationDurationMedian: median(fix.map((f) => f.duration)),
      fixationsPer100Words: nWords ? (fix.length / nWords) * 100 : NaN,
      regressionCount: regr.length,
      regressionRate: prog.length + regr.length ? (regr.length / (prog.length + regr.length)) * 100 : NaN,
      returnSweeps: sweeps,
      lines: L.lines.length,
      lineTrackingOk,
      skipRate: lineTrackingOk ? (1 - fixated.size / nWords) * 100 : NaN,
      progressiveAmplitudeDeg: progAmp,
      progressiveAmplitudeChars: progAmp / charDeg,
      comprehension: answered.length ? (answered.filter((a) => a.correct).length / answered.length) * 100 : NaN,
      dataLoss: (1 - validFraction(s)) * 100,
    },
    plot: { fixations: placed, words: L.words, lines: L.lines, width: geom.width, height: geom.height },
  };
}
