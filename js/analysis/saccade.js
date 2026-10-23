// Prosaccade / antisaccade analysis: latency, gain, peak velocity, directional errors.

import { isNum, mean, median, sd } from '../core/stats.js';
import { detectSaccades, slice, toSeries, velocityThreshold } from './signal.js';

export function analyzeSaccadeTask(rec, raw, geom, cfg) {
  const s = toSeries(slice(raw, rec.tStart, rec.tEnd), geom);
  const threshold = velocityThreshold(s, cfg);
  const sacs = detectSaccades(s, { threshold, minAmplitude: 1 });
  const trials = rec.trials.map((tr) => analyzeTrial(s, sacs, tr, geom, cfg));
  const blocks = {};
  for (const b of ['pro', 'anti']) {
    const tb = trials.filter((t) => t.block === b);
    if (tb.length) blocks[b] = summarize(tb);
  }
  return {
    threshold,
    trials,
    blocks,
    traces: rec.trials.map((tr, k) => trace(s, tr, trials[k], geom)),
    mainSequence: trials.filter((t) => t.status === 'ok' && t.correct).map((t) => [t.amplitude, t.peakVelocity, t.block]),
    eccentricity: rec.params?.amplitudeDeg,
  };
}

function analyzeTrial(s, sacs, tr, geom, cfg) {
  const c = geom.toDeg(tr.center.x, tr.center.y);
  const tg = geom.toDeg(tr.target.x, tr.target.y);
  const goal = geom.toDeg(tr.goal.x, tr.goal.y);
  const dir = Math.sign(tg.x - c.x);
  const base = {
    i: tr.i,
    block: tr.block,
    side: dir,
    status: 'ok',
    latency: NaN,
    amplitude: NaN,
    gain: NaN,
    peakVelocity: NaN,
    duration: NaN,
    correct: null,
    corrected: null,
    corrective: 0,
    finalError: NaN,
  };

  const pre = [];
  let winTotal = 0;
  let winValid = 0;
  for (let i = 0; i < s.t.length; i++) {
    const t = s.t[i];
    if (t >= tr.onset - 300 && t < tr.onset && isNum(s.x[i])) pre.push(s.x[i]);
    if (t >= tr.onset && t <= tr.onset + 1000) {
      winTotal++;
      if (isNum(s.x[i])) winValid++;
    }
  }
  if (pre.length < 3 || !winTotal || winValid / winTotal < 0.5) return { ...base, status: 'no-data' };
  const startX = median(pre);
  if (Math.abs(startX - c.x) > cfg.fixTolerance) return { ...base, status: 'not-fixating' };

  // Primary saccade: first mainly-horizontal movement of a meaningful size after onset.
  const minAmp = Math.max(1.5, 0.25 * Math.abs(tg.x - c.x));
  const first = sacs.find(
    (sc) =>
      sc.onset >= tr.onset - 40 &&
      sc.onset <= tr.onset + cfg.maxLatency &&
      Math.abs(sc.dx) >= minAmp &&
      Math.abs(sc.dx) >= Math.abs(sc.dy),
  );
  if (!first) return { ...base, status: 'no-response' };
  const latency = first.onset - tr.onset - (cfg.latencyOffsetMs || 0);
  if (latency < cfg.minLatency) return { ...base, latency, status: 'anticipatory' };

  const toward = Math.sign(first.dx) === dir;
  const correct = tr.block === 'anti' ? !toward : toward;
  const goalSide = Math.sign(goal.x - c.x);
  const later = sacs.filter((sc) => sc.onset > first.end && sc.onset <= tr.onset + 1000 && sc.amplitude >= 1);
  const corrected = correct ? null : later.some((sc) => Math.sign(sc.dx) === goalSide);

  const settled = [];
  const finalEnd = Math.min(tr.onset + 1000, tr.offset ?? Infinity);
  for (let i = 0; i < s.t.length; i++) {
    if (s.t[i] >= tr.onset + 700 && s.t[i] <= finalEnd && isNum(s.x[i])) settled.push(s.x[i]);
  }
  return {
    ...base,
    latency,
    amplitude: Math.abs(first.dx),
    gain: correct ? Math.abs(first.dx) / Math.abs(goal.x - startX) : NaN,
    peakVelocity: first.peakVelocity,
    duration: first.duration,
    correct,
    corrected,
    corrective: later.length,
    finalError: (correct || corrected) && settled.length ? Math.abs(median(settled) - goal.x) : NaN,
  };
}

function summarize(trials) {
  const ok = trials.filter((t) => t.status === 'ok');
  const good = ok.filter((t) => t.correct);
  const errors = ok.filter((t) => !t.correct);
  const count = (st) => trials.filter((t) => t.status === st).length;
  return {
    trials: trials.length,
    valid: ok.length,
    latencyMean: mean(good.map((t) => t.latency)),
    latencyMedian: median(good.map((t) => t.latency)),
    latencySd: sd(good.map((t) => t.latency)),
    gain: mean(good.map((t) => t.gain)),
    gainSd: sd(good.map((t) => t.gain)),
    peakVelocity: mean(good.map((t) => t.peakVelocity)),
    duration: mean(good.map((t) => t.duration)),
    errorRate: ok.length ? (errors.length / ok.length) * 100 : NaN,
    correctedErrors: errors.length ? (errors.filter((t) => t.corrected).length / errors.length) * 100 : NaN,
    errorLatency: mean(errors.map((t) => t.latency)),
    corrective: mean(good.map((t) => t.corrective)),
    finalError: mean(good.map((t) => t.finalError)),
    anticipatory: count('anticipatory'),
    noResponse: count('no-response'),
    excluded: count('no-data') + count('not-fixating'),
  };
}

/** Horizontal position relative to fixation, signed so the target side is positive. */
function trace(s, tr, result, geom) {
  const c = geom.toDeg(tr.center.x, tr.center.y);
  const side = Math.sign(geom.toDeg(tr.target.x, tr.target.y).x - c.x) || 1;
  const pts = [];
  for (let i = 0; i < s.t.length; i++) {
    const rel = s.t[i] - tr.onset;
    if (rel < -200 || rel > 1000) continue;
    pts.push([rel, isNum(s.x[i]) ? (s.x[i] - c.x) * side : NaN]);
  }
  return { block: tr.block, status: result.status, correct: result.correct, points: pts };
}
