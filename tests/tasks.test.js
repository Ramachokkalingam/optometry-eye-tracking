// Task analyses on synthetic recordings with known behaviour.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeCondition } from '../js/analysis/pursuit.js';
import { classifyTransitions } from '../js/analysis/reading.js';
import { analyzeSaccadeTask } from '../js/analysis/saccade.js';
import { analyzeSearchTask } from '../js/analysis/search.js';
import { analyzeSession, DEFAULT_ANALYSIS, toCsv } from '../js/analysis/session.js';
import { gauss, mean } from '../js/core/stats.js';
import { geom, mulberry32, raw, saccadePos, times } from './helpers.js';

const cfg = { ...DEFAULT_ANALYSIS };

function saccadeSession(rng) {
  const g = geom();
  const c = { x: g.cx, y: g.cy };
  const trials = [];
  const truth = [];
  let t = 500;
  for (let i = 0; i < 30; i++) {
    const block = i < 20 ? 'pro' : 'anti';
    const side = i % 2 ? 1 : -1;
    const target = g.toPx(10 * side, 0);
    const goal = block === 'pro' ? target : g.toPx(-10 * side, 0);
    const onset = t + 1200;
    const error = block === 'anti' && (i === 22 || i === 27);
    const latency = (block === 'pro' ? 200 : 290) + 20 * gauss(rng);
    const land = (error ? 10 * side : block === 'pro' ? 10 * side : -10 * side) * 0.95;
    trials.push({ i, block, side, onset, offset: onset + 1100, center: c, target, goal });
    truth.push({ onset, sOnset: onset + latency, land, error, block, side, end: onset + 1100 });
    t = onset + 1100;
  }
  const ts = times(0, t + 500, 30, rng);
  const gaze = (tt) => {
    const tr = truth.find((x) => tt >= x.onset - 1200 && tt < x.end);
    if (!tr) return { x: 0, y: 0 };
    if (tt < tr.sOnset) return { x: 0, y: 0 };
    let p = saccadePos(tt, tr.sOnset, { x: 0, y: 0 }, { x: tr.land, y: 0 });
    if (tr.error) p = saccadePos(tt, tr.sOnset + 250, { x: tr.land, y: 0 }, { x: -tr.land, y: 0 });
    return p;
  };
  return { g, trials, truth, raw: raw(ts, gaze, g, rng, 0.3), tEnd: t };
}

test('saccade task: latency, gain and antisaccade errors are recovered', () => {
  const rng = mulberry32(21);
  const { g, trials, truth, raw: r, tEnd } = saccadeSession(rng);
  const res = analyzeSaccadeTask({ tStart: 0, tEnd, trials, params: { amplitudeDeg: 10 } }, r, g, cfg);
  const pro = res.blocks.pro;
  const trueLatency = mean(truth.filter((t) => t.block === 'pro').map((t) => t.sOnset - t.onset));
  assert.equal(pro.valid, 20);
  assert.ok(Math.abs(pro.latencyMean - trueLatency) < 12, `latency ${pro.latencyMean.toFixed(1)} vs ${trueLatency.toFixed(1)}`);
  assert.ok(Math.abs(pro.gain - 0.95) < 0.06, `gain ${pro.gain.toFixed(3)}`);
  assert.equal(pro.errorRate, 0);
  const anti = res.blocks.anti;
  assert.equal(anti.valid, 10);
  assert.ok(Math.abs(anti.errorRate - 20) < 1e-9, `anti errors ${anti.errorRate}`);
  assert.equal(anti.correctedErrors, 100);
});

test('pursuit: velocity gain, position gain and lag are recovered', () => {
  const g = geom();
  const rng = mulberry32(4);
  const A = 10;
  const f = 0.25;
  const w = 2 * Math.PI * f;
  const t0 = 1000;
  const lag = 60;
  const gain = 0.85;
  const ts = times(t0, t0 + 12000, 30, rng);
  const r = raw(ts, (t) => ({ x: gain * A * Math.cos((w * (t - t0 - lag)) / 1000), y: 0 }), g, rng, 0.3);
  const res = analyzeCondition({ id: 'h-slow', axis: 'h', freq: f, ampDeg: A, t0, t1: t0 + 12000 }, r, g, cfg);
  assert.ok(Math.abs(res.metrics.positionGain - gain) < 0.03, `position gain ${res.metrics.positionGain}`);
  assert.ok(Math.abs(res.metrics.lagMs - lag) < 15, `lag ${res.metrics.lagMs}`);
  assert.ok(Math.abs(res.metrics.velocityGain - gain * Math.cos((w * lag) / 1000)) < 0.05, `velocity gain ${res.metrics.velocityGain}`);
  assert.equal(res.metrics.catchUpCount, 0);
});

test('reading: return sweeps and regressions are classified', () => {
  const fix = [];
  const line = (y, xs) => xs.forEach((x) => fix.push({ x, y, duration: 220 }));
  line(-4, [-12, -9, -6, -8, -3, 0, 4, 8, 12]); // one regression (-6 → -8)
  line(-2, [-12, -8, -4, 0, 3, 1, 6, 10]); // one regression (3 → 1)
  line(0, [-11, -7, -2, 3, 9]);
  const out = classifyTransitions(fix, { lineWidthDeg: 25, regressionMinDeg: 1, lines: 3 });
  assert.equal(out.filter((f) => f.move === 'sweep').length, 2);
  assert.equal(out.filter((f) => f.move === 'regression').length, 2);
  assert.equal(out[out.length - 1].line, 2);
});

test('visual search: RT slope and time to first target fixation', () => {
  const g = geom();
  const rng = mulberry32(8);
  const trials = [];
  const segments = [];
  let t = 500;
  let i = 0;
  for (const n of [6, 12, 18, 6, 12, 18]) {
    const rt = 400 + 25 * n;
    const tp = g.toPx(6, -3);
    trials.push({ i: i++, setSize: n, onset: t, rt, items: [tp, g.toPx(-6, 3)], targetIndex: 0, correct: true, timeout: false });
    segments.push({ t0: t, t1: t + rt - 250, x: -6, y: 3 }, { t0: t + rt - 250, t1: t + rt + 400, x: 6, y: -3 });
    t += rt + 400;
  }
  const r = raw(times(0, t, 30, rng), (tt) => segments.find((s) => tt >= s.t0 && tt < s.t1) ?? { x: 0, y: 0 }, g, rng, 0.25);
  const res = analyzeSearchTask({ tStart: 0, tEnd: t, trials }, r, g, cfg);
  assert.ok(Math.abs(res.metrics.slope - 25) < 1e-6);
  assert.equal(res.metrics.accuracy, 100);
  assert.ok(res.trials.every((tr) => Math.abs(tr.ttff - (tr.rt - 250)) < 70), res.trials.map((x) => x.ttff).join(','));
});

test('session analysis flattens to one CSV row', () => {
  const rng = mulberry32(2);
  const { g, trials, raw: r, tEnd } = saccadeSession(rng);
  const session = {
    id: 'x1',
    createdAt: '2026-10-14T10:00:00Z',
    participant: { code: 'P001', sessionLabel: 'Session 1 (test)', age: '22' },
    setup: { source: 'sim', geometry: g.toJSON() },
    calibration: { points: 9, attempts: [{}], timeToCalibrateMs: 40000, validationPoints: [{ target: { x: g.cx, y: g.cy }, t0: 0, t1: 900 }] },
    tasks: [{ kind: 'saccade', tStart: 0, tEnd, trials, params: { amplitudeDeg: 10 } }],
    gaze: r,
    completed: true,
  };
  const a = analyzeSession(session);
  assert.equal(a.flat.participant_code, 'P001');
  assert.equal(a.flat.age, 22);
  assert.ok(a.flat.sac_pro_latency_ms > 150 && a.flat.sac_pro_latency_ms < 250);
  assert.ok(a.flat.cal_accuracy_deg < 1.5);
  const csv = toCsv([a.flat, { ...a.flat, participant_code: 'P002, "B"' }]);
  assert.equal(csv.split('\n').length, 3);
  assert.ok(csv.includes('"P002, ""B"""'));
});
