import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bcea, contourEllipse } from '../js/analysis/fixation.js';
import { susScore } from '../js/analysis/sus.js';
import { fleschReadingEase, PASSAGES } from '../js/content/passages.js';
import { gauss, linreg, median, mulberry32, solve } from '../js/core/stats.js';
import { geom } from './helpers.js';

test('geometry: degrees and pixels round-trip, angles are true visual angles', () => {
  const g = geom();
  const p = g.toPx(10, -5);
  const d = g.toDeg(p.x, p.y);
  assert.ok(Math.abs(d.x - 10) < 1e-9 && Math.abs(d.y + 5) < 1e-9);
  assert.ok(Math.abs(g.angle(g.cx, g.cy, p.x, g.cy) - 10) < 1e-9);
  // ~41.9 px/deg for 4 px/mm at 60 cm
  assert.ok(Math.abs(g.pxPerDeg - 4 * 600 * Math.tan(Math.PI / 180)) < 1e-9);
});

test('stats: solve, median, linreg', () => {
  const x = solve(
    [
      [2, 1],
      [1, 3],
    ],
    [3, 5],
  );
  assert.ok(Math.abs(x[0] - 0.8) < 1e-12 && Math.abs(x[1] - 1.4) < 1e-12);
  assert.equal(median([5, 1, 3, NaN]), 3);
  const fit = linreg([6, 12, 18], [550, 700, 850]);
  assert.ok(Math.abs(fit.slope - 25) < 1e-9 && Math.abs(fit.intercept - 400) < 1e-9);
});

test('BCEA matches the analytic value for a bivariate normal', () => {
  const rng = mulberry32(7);
  const xs = [];
  const ys = [];
  for (let i = 0; i < 40000; i++) {
    xs.push(0.5 * gauss(rng));
    ys.push(0.3 * gauss(rng));
  }
  const k = -Math.log(1 - 0.682);
  const expected = 2 * k * Math.PI * 0.5 * 0.3;
  assert.ok(Math.abs(bcea(xs, ys, 0.682) / expected - 1) < 0.03, `${bcea(xs, ys)} vs ${expected}`);
  const e = contourEllipse(xs, ys, 0.682);
  assert.ok(Math.abs((Math.PI * e.a * e.b) / expected - 1) < 0.03);
  // ~68% of samples fall inside the 68% ellipse
  const inside = xs.filter((x, i) => (x / (e.a)) ** 2 + (ys[i] / e.b) ** 2 <= 1).length / xs.length;
  assert.ok(Math.abs(inside - 0.682) < 0.02, `inside ${inside}`);
});

test('SUS scoring', () => {
  assert.equal(susScore([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]), 50);
  assert.equal(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1]), 100);
  assert.ok(Number.isNaN(susScore([5, 1])));
});

test('reading passages are graded by Flesch reading ease', () => {
  const [easy, moderate, difficult] = PASSAGES.map((p) => fleschReadingEase(p.text));
  assert.ok(easy > moderate && moderate > difficult, `${easy} ${moderate} ${difficult}`);
  for (const p of PASSAGES) for (const q of p.questions) assert.ok(q.answer >= 0 && q.answer < q.options.length);
});
