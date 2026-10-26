// Visual search (T among Ls): response time, set-size slope and gaze-based attention measures.

import { isNum, linreg, mean, median } from '../core/stats.js';
import { detectFixations, slice, toSeries } from './signal.js';

export function analyzeSearchTask(rec, raw, geom, cfg) {
  const s = toSeries(slice(raw, rec.tStart, rec.tEnd), geom);
  const fix = detectFixations(s, { dispersion: cfg.idtDispersion, minDuration: cfg.idtMinDuration });

  const trials = rec.trials.map((tr) => {
    const inTrial = fix.filter((f) => f.tStart >= tr.onset && f.tStart <= tr.onset + tr.rt);
    const tp = tr.items[tr.targetIndex];
    const tg = geom.toDeg(tp.x, tp.y);
    const k = inTrial.findIndex((f) => Math.hypot(f.x - tg.x, f.y - tg.y) <= cfg.searchRoiDeg);
    let scanpath = 0;
    for (let i = 1; i < inTrial.length; i++) scanpath += Math.hypot(inTrial[i].x - inTrial[i - 1].x, inTrial[i].y - inTrial[i - 1].y);
    return {
      i: tr.i,
      practice: !!tr.practice,
      setSize: tr.setSize,
      rt: tr.rt,
      correct: tr.correct,
      timeout: tr.timeout,
      ttff: k >= 0 ? inTrial[k].tStart - tr.onset : NaN,
      fixationsBefore: k >= 0 ? k : NaN,
      fixations: inTrial.length,
      scanpath,
    };
  });

  const main = trials.filter((t) => !t.practice);
  const good = main.filter((t) => t.correct);
  const sizes = [...new Set(main.map((t) => t.setSize))].sort((a, b) => a - b);
  const fit = linreg(
    good.map((t) => t.setSize),
    good.map((t) => t.rt),
  );
  return {
    trials,
    bySize: sizes.map((n) => {
      const ts = good.filter((t) => t.setSize === n);
      return { setSize: n, rt: mean(ts.map((t) => t.rt)), ttff: mean(ts.map((t) => t.ttff)), n: ts.length };
    }),
    metrics: {
      trials: main.length,
      accuracy: main.length ? (good.length / main.length) * 100 : NaN,
      rtMean: mean(good.map((t) => t.rt)),
      rtMedian: median(good.map((t) => t.rt)),
      slope: fit.slope,
      intercept: fit.intercept,
      ttffMean: mean(good.map((t) => t.ttff)),
      targetFound: good.length ? (good.filter((t) => isNum(t.ttff)).length / good.length) * 100 : NaN,
      fixationsBefore: mean(good.map((t) => t.fixationsBefore)),
      scanpathMean: mean(good.map((t) => t.scanpath)),
    },
  };
}
