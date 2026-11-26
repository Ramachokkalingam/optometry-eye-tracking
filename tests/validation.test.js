// Validation statistics against published worked examples and hand calculations.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blandAltman,
  concurrentValidity,
  fCdf,
  fInv,
  icc21,
  iccLabel,
  metricColumns,
  pairSessions,
  parseCsv,
  pearson,
  pickSessions,
  tInv,
  testRetest,
} from '../js/analysis/validation.js';

const near = (actual, expected, tol, what = '') => assert.ok(Math.abs(actual - expected) <= tol, `${what} ${actual} vs ${expected}`);

test('F and t quantiles match statistical tables', () => {
  near(fInv(0.975, 5, 15), 3.576, 0.001, 'F.975(5,15)');
  near(fInv(0.95, 2, 10), 4.103, 0.001, 'F.95(2,10)');
  near(fInv(0.95, 1, 30), 4.171, 0.001, 'F.95(1,30)');
  near(fCdf(fInv(0.9, 3.7, 12.4), 3.7, 12.4), 0.9, 1e-9, 'non-integer df round trip');
  near(tInv(0.975, 16), 2.120, 0.001, 't.975(16)');
  near(tInv(0.975, 3), 3.182, 0.001, 't.975(3)');
  near(tInv(0.025, 10), -2.228, 0.001, 't.025(10)');
});

// Shrout & Fleiss (1979), Table 2: 6 targets rated by 4 judges. Published ANOVA mean
// squares BMS 11.24, JMS 32.49, EMS 1.02 and ICC(2,1) = .29; the 95 % CI (.02, .76) is the
// McGraw & Wong interval reported for these data by SPSS and R psych::ICC.
test('ICC(2,1) reproduces the Shrout & Fleiss (1979) example', () => {
  const sf = [
    [9, 2, 5, 8],
    [6, 1, 3, 2],
    [8, 4, 6, 8],
    [7, 1, 2, 6],
    [10, 5, 6, 9],
    [6, 2, 4, 7],
  ];
  const r = icc21(sf);
  near(r.msr, 11.24, 0.005, 'BMS');
  near(r.msc, 32.49, 0.005, 'JMS');
  near(r.mse, 1.02, 0.005, 'EMS');
  near(r.icc, 0.29, 0.005, 'ICC(2,1)');
  near(r.lower, 0.02, 0.005, 'lower');
  near(r.upper, 0.76, 0.005, 'upper');
  near(r.f, 11.03, 0.005, 'F');
  assert.equal(r.df1, 5);
  assert.equal(r.df2, 15);
  near(r.p, 0.00013, 0.000005, 'p');
});

test('ICC(2,1) is absolute agreement: a constant retest offset lowers it', () => {
  const same = icc21([
    [10, 10.5],
    [12, 11.5],
    [15, 15.2],
    [18, 17.6],
    [20, 20.3],
  ]);
  const shifted = icc21([
    [10, 12.5],
    [12, 13.5],
    [15, 17.2],
    [18, 19.6],
    [20, 22.3],
  ]);
  assert.ok(same.icc > 0.98, `${same.icc}`);
  assert.ok(same.lower < same.icc && same.icc < same.upper);
  assert.ok(shifted.icc < same.icc - 0.1, `${shifted.icc}`);
  near(shifted.f, same.f, 1e-9, 'F (consistency) is unchanged by the offset');
  assert.equal(icc21([[1, 1], [2, 2], [3, 3]]).icc, 1);
  assert.ok(Number.isNaN(icc21([[1, 2]]).icc), 'one subject gives no ICC');
  assert.equal(icc21([[1, 2], [3, NaN], [5, 6], [7, 9]]).n, 3, 'incomplete pairs are dropped');
  assert.deepEqual([0.3, 0.6, 0.8, 0.95].map(iccLabel), ['poor', 'moderate', 'good', 'excellent']);
});

// Bland & Altman (1986), Lancet, Table 1: first readings of the Wright and mini Wright
// peak flow meters in 17 subjects. Published: mean difference −2.1 l/min, SD 38.8,
// r = 0.94, and limits −79.7 to 75.5 (the paper used ±2 SD; we use ±1.96 SD).
test('Bland–Altman and Pearson r reproduce the Bland & Altman (1986) PEFR example', () => {
  const wright = [494, 395, 516, 434, 476, 557, 413, 442, 650, 433, 417, 656, 267, 478, 178, 423, 427];
  const mini = [512, 430, 520, 428, 500, 600, 364, 380, 658, 445, 432, 626, 260, 477, 259, 350, 451];
  const ba = blandAltman(wright, mini);
  assert.equal(ba.n, 17);
  near(ba.bias, -2.1, 0.05, 'bias');
  near(ba.sd, 38.8, 0.05, 'SD');
  // the paper rounded bias and SD to 1 dp before computing the limits
  const r1 = (v) => Math.round(v * 10) / 10;
  near(r1(ba.bias) - 2 * r1(ba.sd), -79.7, 1e-9, 'published lower limit');
  near(r1(ba.bias) + 2 * r1(ba.sd), 75.5, 1e-9, 'published upper limit');
  near(ba.lower, ba.bias - 1.96 * ba.sd, 1e-12);
  near(ba.upper, ba.bias + 1.96 * ba.sd, 1e-12);
  const r = pearson(wright, mini);
  near(r.r, 0.94, 0.005, 'r');
  assert.ok(r.p < 0.001 && r.lower < r.r && r.r < r.upper && r.upper < 1);
});

test('Bland–Altman on a hand-computed example', () => {
  // differences 1, −1, 2, 1 → bias 0.75; Σ(d − d̄)² = 4.75, SD = √(4.75/3) = 1.258306
  // LoA = 0.75 ± 1.96 × 1.258306 = −1.716279 … 3.216279
  // bias CI = 0.75 ± t(0.975, 3) × 1.258306 / 2 = 0.75 ± 3.182446 × 0.629153 = −1.252245 … 2.752245
  // LoA CI half-width = 3.182446 × 1.258306 × √(3/4) = 3.467990
  const ba = blandAltman([10, 12, 14, 16, NaN], [9, 13, 12, 15, 11]);
  assert.equal(ba.n, 4);
  near(ba.bias, 0.75, 1e-12, 'bias');
  near(ba.sd, 1.258306, 1e-6, 'SD');
  near(ba.lower, -1.716279, 1e-6, 'lower');
  near(ba.upper, 3.216279, 1e-6, 'upper');
  near(ba.biasCi[0], -1.252245, 1e-6, 'bias CI');
  near(ba.biasCi[1], 2.752245, 1e-6, 'bias CI');
  near(ba.upperCi[1] - ba.upper, 3.46799, 1e-5, 'LoA CI');
  assert.deepEqual(
    ba.points.map((p) => [p.mean, p.diff]),
    [
      [9.5, 1],
      [12.5, -1],
      [13, 2],
      [15.5, 1],
    ],
  );
});

const row = (code, label, extra = {}) => ({ session_id: `${code}-${label}`, participant_code: code, session_label: label, date: '2026-10-01T10:00:00Z', completed: 1, age: 30, ...extra });

test('sessions pair by participant code and label; repeats keep the completed, latest one', () => {
  const rows = [
    row('P01', 'Session 1 (test)', { sac_pro_latency_ms: 180 }),
    row('p01 ', 'Session 2 (retest)', { sac_pro_latency_ms: 190 }),
    row('P02', 'Session 1 (test)', { sac_pro_latency_ms: 200, date: '2026-10-01' }),
    row('P02', 'Session 1 (test)', { sac_pro_latency_ms: 999, date: '2026-10-02', completed: 0 }),
    row('P02', 'Session 1 (test)', { sac_pro_latency_ms: 205, date: '2026-10-03' }),
    row('P02', 'Session 2 (retest)', { sac_pro_latency_ms: 210 }),
    row('P03', 'Session 1 (test)', { sac_pro_latency_ms: 220 }),
    row('P04', 'Pilot', { sac_pro_latency_ms: 230 }),
  ];
  const { pairs, unpaired, duplicates } = pairSessions(rows);
  assert.deepEqual(
    pairs.map((p) => [p.code, p.test.sac_pro_latency_ms, p.retest.sac_pro_latency_ms]),
    [
      ['P01', 180, 190],
      ['P02', 205, 210],
    ],
  );
  assert.deepEqual(unpaired, ['P03']);
  assert.equal(duplicates, 2);
  assert.equal(pickSessions(rows).byCode.size, 4);
  assert.deepEqual(metricColumns(rows), ['sac_pro_latency_ms'], 'identifying and setup columns are not metrics');
});

test('test–retest gives one ICC per metric over complete pairs', () => {
  const lat = [180, 200, 240, 260, 300];
  const rows = lat.flatMap((v, i) => [
    row(`P${i}`, 'Session 1 (test)', { sac_pro_latency_ms: v, fix_bcea68_deg2: i === 0 ? null : 1 + i }),
    row(`P${i}`, 'Session 2 (retest)', { sac_pro_latency_ms: v + (i % 2 ? 6 : -6), fix_bcea68_deg2: 1.2 + i }),
  ]);
  const { results } = testRetest(rows);
  assert.deepEqual(
    results.map((r) => [r.metric, r.n]),
    [
      ['sac_pro_latency_ms', 5],
      ['fix_bcea68_deg2', 4],
    ],
  );
  const sac = results[0];
  near(sac.meanTest, 236, 1e-9);
  assert.ok(sac.icc > 0.98 && sac.label === 'excellent', `${sac.icc}`);
});

test('reference CSV parsing: quotes, BOM, CRLF, semicolons with decimal commas', () => {
  const a = parseCsv('﻿Participant_Code,sac_pro_latency_ms,note\r\n"007",181.5,"a, ""quoted"" note"\r\nP02,,x\r\n\r\n');
  assert.deepEqual(a.header, ['participant_code', 'sac_pro_latency_ms', 'note']);
  assert.deepEqual(a.rows, [
    { participant_code: '007', sac_pro_latency_ms: 181.5, note: 'a, "quoted" note' },
    { participant_code: 'P02', sac_pro_latency_ms: null, note: 'x' },
  ]);
  const b = parseCsv('participant_code;fix_bcea68_deg2;sac_pro_latency_ms\nP01;0,85;-1.5e2');
  assert.deepEqual(b.rows, [{ participant_code: 'P01', fix_bcea68_deg2: 0.85, sac_pro_latency_ms: -150 }]);
  const c = parseCsv('participant_code\tsearch_rt_ms\nP01\t812');
  assert.equal(c.rows[0].search_rt_ms, 812);
});

test('concurrent validity matches participants and shared metrics', () => {
  const app = [
    row('P01', 'Session 1 (test)', { sac_pro_latency_ms: 200, fix_bcea68_deg2: 1.1, read_wpm: 210 }),
    row('P02', 'Session 1 (test)', { sac_pro_latency_ms: 220, fix_bcea68_deg2: 1.6, read_wpm: 190 }),
    row('P03', 'Session 1 (test)', { sac_pro_latency_ms: 250, fix_bcea68_deg2: 0.9, read_wpm: 230 }),
    row('P04', 'Session 1 (test)', { sac_pro_latency_ms: 270, fix_bcea68_deg2: 2.0, read_wpm: 170 }),
  ];
  const ref = parseCsv(['participant_code,sac_pro_latency_ms,fix_bcea68_deg2,tobii_only', 'p01,190,1.0,1', 'P02,212,1.5,2', 'P03,239,0.7,3', 'P04,262,1.9,4', 'P09,300,3,5'].join('\n')).rows;
  const v = concurrentValidity(app, ref);
  assert.equal(v.matched, 4);
  assert.deepEqual(v.refOnly, ['P09']);
  assert.deepEqual(
    v.results.map((r) => r.metric),
    ['sac_pro_latency_ms', 'fix_bcea68_deg2'],
  );
  const sac = v.results[0];
  // differences 10, 8, 11, 8 → bias 9.25
  near(sac.bias, 9.25, 1e-12, 'bias');
  near(sac.meanApp - sac.meanRef, sac.bias, 1e-12);
  assert.ok(sac.pearson.r > 0.99);
  assert.deepEqual(
    sac.points.map((p) => p.code),
    ['P01', 'P02', 'P03', 'P04'],
  );
});
