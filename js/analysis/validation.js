// Validation statistics for the study's efficacy objective: test–retest reliability
// (ICC) between Session 1 and Session 2, and concurrent validity against a reference
// tracker (Pearson r and Bland–Altman agreement). Pure functions on flattened metric
// rows (analyzeSession(...).flat), so they run under Node as well as in the browser.

import { isNum, mean, sd, sum } from '../core/stats.js';

export const TEST_LABEL = 'Session 1 (test)';
export const RETEST_LABEL = 'Session 2 (retest)';

// Columns of the metrics row that describe the participant or the setup, not an outcome.
export const NON_METRICS = new Set([
  'session_id',
  'participant_code',
  'session_label',
  'date',
  'age',
  'sex',
  'group',
  'examiner',
  'gaze_source',
  'completed',
  'screen_w_px',
  'screen_h_px',
  'px_per_mm',
  'display_measured',
  'distance_cm',
  'px_per_deg',
  'cal_points',
]);

const Z975 = 1.959963984540054;

// ---- Distributions ------------------------------------------------------------

/** ln Γ(x), Lanczos approximation (g = 7, n = 9), ~15 significant digits. */
export function lgamma(x) {
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

// Continued fraction for the incomplete beta function (modified Lentz).
function betacf(a, b, x) {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 500; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}

/** Regularised incomplete beta function I_x(a, b). */
export function ibeta(x, a, b) {
  if (!(x > 0)) return 0;
  if (!(x < 1)) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

// Inverse of I_x(a, b) in x, by bisection (monotone, bounded, plenty fast here).
function ibetaInv(p, a, b) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (ibeta(mid, a, b) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** P(F ≤ f) for the F distribution with d1, d2 degrees of freedom (non-integer allowed). */
export function fCdf(f, d1, d2) {
  return f > 0 ? ibeta((d1 * f) / (d1 * f + d2), d1 / 2, d2 / 2) : 0;
}

/** Quantile of the F distribution. */
export function fInv(p, d1, d2) {
  if (!(d1 > 0 && d2 > 0 && p > 0 && p < 1)) return NaN;
  const x = ibetaInv(p, d1 / 2, d2 / 2);
  return (d2 * x) / (d1 * (1 - x));
}

/** P(T ≤ t) for Student's t with df degrees of freedom. */
export function tCdf(t, df) {
  const tail = 0.5 * ibeta(df / (df + t * t), df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}

/** Quantile of Student's t. */
export function tInv(p, df) {
  if (!(df > 0 && p > 0 && p < 1)) return NaN;
  if (p === 0.5) return 0;
  const tail = p < 0.5 ? p : 1 - p;
  const x = ibetaInv(2 * tail, df / 2, 0.5);
  const t = Math.sqrt((df * (1 - x)) / x);
  return p < 0.5 ? -t : t;
}

// ---- Test–retest reliability ----------------------------------------------------

/**
 * ICC(2,1): two-way random effects, absolute agreement, single measures
 * (Shrout & Fleiss 1979; "ICC(A,1)" in McGraw & Wong 1996, as reported by SPSS).
 * @param rows  n subjects × k sessions (or raters); rows with any non-finite value are dropped
 * @returns { icc, lower, upper (95 % CI, McGraw & Wong), f, df1, df2, p (F test of ICC = 0), msr, msc, mse, n, k }
 */
export function icc21(rows, alpha = 0.05) {
  const Y = rows.filter((r) => r.length && r.every(isNum));
  const n = Y.length;
  const k = Y[0]?.length ?? 0;
  const out = { icc: NaN, lower: NaN, upper: NaN, f: NaN, df1: n - 1, df2: (n - 1) * (k - 1), p: NaN, msr: NaN, msc: NaN, mse: NaN, n, k };
  if (n < 2 || k < 2) return out;

  const grand = sum(Y.map((r) => sum(r))) / (n * k);
  const rowMeans = Y.map((r) => sum(r) / k);
  const colMeans = Array.from({ length: k }, (_, j) => sum(Y.map((r) => r[j])) / n);
  let sst = 0;
  for (const r of Y) for (const v of r) sst += (v - grand) ** 2;
  const ssr = k * sum(rowMeans.map((m) => (m - grand) ** 2));
  const ssc = n * sum(colMeans.map((m) => (m - grand) ** 2));
  const sse = Math.max(0, sst - ssr - ssc);
  const msr = ssr / (n - 1);
  const msc = ssc / (k - 1);
  const mse = sse / ((n - 1) * (k - 1));
  Object.assign(out, { msr, msc, mse });

  const icc = (msr - mse) / (msr + (k - 1) * mse + (k * (msc - mse)) / n);
  if (!Number.isFinite(icc)) return out;
  out.icc = icc;
  out.f = msr / mse;
  out.p = mse > 0 ? 1 - fCdf(out.f, out.df1, out.df2) : 0;

  // Confidence interval: Satterthwaite df v for the mixture of MSC and MSE.
  const a = (k * icc) / (n * (1 - icc));
  const b = 1 + (k * icc * (n - 1)) / (n * (1 - icc));
  const v = (a * msc + b * mse) ** 2 / ((a * msc) ** 2 / (k - 1) + (b * mse) ** 2 / ((n - 1) * (k - 1)));
  if (icc < 1 && v > 0) {
    const fl = fInv(1 - alpha / 2, n - 1, v);
    const fu = fInv(1 - alpha / 2, v, n - 1);
    const c = k * msc + (k * n - k - n) * mse;
    out.lower = (n * (msr - fl * mse)) / (fl * c + n * msr);
    out.upper = (n * (fu * msr - mse)) / (c + n * fu * msr);
  }
  return out;
}

/** Koo & Li (2016) wording for an ICC estimate. */
export function iccLabel(icc) {
  if (!isNum(icc)) return null;
  return icc < 0.5 ? 'poor' : icc < 0.75 ? 'moderate' : icc < 0.9 ? 'good' : 'excellent';
}

export const codeKey = (code) => String(code ?? '').trim().toUpperCase();

// The session to use when a participant has several with the same label (e.g. a
// restarted recording): a completed one if any, otherwise the most recent.
function better(a, b) {
  if (!b) return a;
  if (!!a.completed !== !!b.completed) return a.completed ? a : b;
  return String(a.date ?? '') > String(b.date ?? '') ? a : b;
}

/** One metrics row per participant code among rows with this session label (null = any label). */
export function pickSessions(rows, label = null) {
  const by = new Map();
  let duplicates = 0;
  for (const r of rows) {
    const key = codeKey(r.participant_code);
    if (!key || (label != null && r.session_label !== label)) continue;
    if (by.has(key)) duplicates++;
    by.set(key, better(r, by.get(key)));
  }
  return { byCode: by, duplicates };
}

/** Pairs test and retest rows by participant code. */
export function pairSessions(rows, testLabel = TEST_LABEL, retestLabel = RETEST_LABEL) {
  const test = pickSessions(rows, testLabel);
  const retest = pickSessions(rows, retestLabel);
  const pairs = [];
  const unpaired = [];
  for (const [key, t] of test.byCode) {
    const r = retest.byCode.get(key);
    if (r) pairs.push({ code: t.participant_code, test: t, retest: r });
    else unpaired.push(t.participant_code);
  }
  for (const [key, r] of retest.byCode) if (!test.byCode.has(key)) unpaired.push(r.participant_code);
  return { pairs, unpaired, duplicates: test.duplicates + retest.duplicates };
}

/** Numeric outcome columns, in first-seen order. */
export function metricColumns(rows) {
  const cols = [];
  const seen = new Set();
  for (const row of rows) {
    for (const [k, v] of Object.entries(row)) {
      if (seen.has(k) || NON_METRICS.has(k) || !isNum(v)) continue;
      seen.add(k);
      cols.push(k);
    }
  }
  return cols;
}

/** ICC(2,1) per metric over test/retest pairs. */
export function testRetest(rows, opts = {}) {
  const paired = pairSessions(rows, opts.testLabel, opts.retestLabel);
  const flats = paired.pairs.flatMap((p) => [p.test, p.retest]);
  const results = metricColumns(flats).map((metric) => {
    const m = paired.pairs.map((p) => [p.test[metric], p.retest[metric]]).filter((r) => r.every(isNum));
    const s = icc21(m);
    return {
      metric,
      n: m.length,
      meanTest: mean(m.map((r) => r[0])),
      meanRetest: mean(m.map((r) => r[1])),
      ...s,
      label: iccLabel(s.icc),
    };
  });
  return { ...paired, results };
}

// ---- Concurrent validity --------------------------------------------------------

/** Pearson r with a Fisher-z 95 % CI (n ≥ 4) and a two-sided t-test p value. */
export function pearson(x, y) {
  const px = [];
  const py = [];
  for (let i = 0; i < x.length; i++) {
    if (isNum(x[i]) && isNum(y[i])) {
      px.push(x[i]);
      py.push(y[i]);
    }
  }
  const n = px.length;
  const out = { r: NaN, lower: NaN, upper: NaN, p: NaN, n };
  if (n < 3) return out;
  const mx = mean(px);
  const my = mean(py);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (px[i] - mx) ** 2;
    syy += (py[i] - my) ** 2;
    sxy += (px[i] - mx) * (py[i] - my);
  }
  if (!(sxx > 0 && syy > 0)) return out;
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  out.r = r;
  if (Math.abs(r) < 1) {
    const t = r * Math.sqrt((n - 2) / (1 - r * r));
    out.p = 2 * (1 - tCdf(Math.abs(t), n - 2));
  } else out.p = 0;
  if (n >= 4) {
    const z = Math.atanh(r);
    const se = 1 / Math.sqrt(n - 3);
    out.lower = Math.tanh(z - Z975 * se);
    out.upper = Math.tanh(z + Z975 * se);
  }
  return out;
}

/**
 * Bland & Altman (1986) agreement of method a with method b (difference = a − b).
 * Limits of agreement are bias ± 1.96 SD; their 95 % CIs use SE = SD·√(3/n) (Bland & Altman 1999).
 */
export function blandAltman(a, b) {
  const points = [];
  for (let i = 0; i < a.length; i++) {
    if (isNum(a[i]) && isNum(b[i])) points.push({ i, a: a[i], b: b[i], mean: (a[i] + b[i]) / 2, diff: a[i] - b[i] });
  }
  const n = points.length;
  const d = points.map((p) => p.diff);
  const bias = mean(d);
  const s = sd(d);
  const lower = bias - 1.96 * s;
  const upper = bias + 1.96 * s;
  const t = n > 1 ? tInv(0.975, n - 1) : NaN;
  const seBias = s / Math.sqrt(n);
  const seLoa = s * Math.sqrt(3 / n);
  return {
    n,
    bias,
    sd: s,
    lower,
    upper,
    biasCi: [bias - t * seBias, bias + t * seBias],
    lowerCi: [lower - t * seLoa, lower + t * seLoa],
    upperCi: [upper - t * seLoa, upper + t * seLoa],
    points,
  };
}

/**
 * Agreement of the app (a) with a reference tracker (b) for every metric present in both.
 * @param appRows  one metrics row per participant (e.g. from pickSessions)
 * @param refRows  reference rows with participant_code and metric columns
 */
export function concurrentValidity(appRows, refRows) {
  const ref = new Map();
  let duplicates = 0;
  for (const r of refRows) {
    const key = codeKey(r.participant_code);
    if (!key) continue;
    if (ref.has(key)) duplicates++;
    ref.set(key, r); // the last row wins
  }
  const matched = [];
  for (const app of appRows) {
    const r = ref.get(codeKey(app.participant_code));
    if (r) matched.push({ code: app.participant_code, app, ref: r });
  }
  const appCodes = new Set(appRows.map((r) => codeKey(r.participant_code)));
  const refOnly = [...ref.keys()].filter((k) => !appCodes.has(k)).map((k) => ref.get(k).participant_code);
  const refCols = new Set(metricColumns(refRows));
  const results = metricColumns(appRows)
    .filter((m) => refCols.has(m))
    .map((metric) => {
      const a = matched.map((x) => x.app[metric]);
      const b = matched.map((x) => x.ref[metric]);
      const ba = blandAltman(a, b);
      return {
        metric,
        n: ba.n,
        meanApp: mean(ba.points.map((p) => p.a)),
        meanRef: mean(ba.points.map((p) => p.b)),
        pearson: pearson(a, b),
        ...ba,
        points: ba.points.map((p) => ({ ...p, code: matched[p.i].code })),
      };
    });
  return { matched: matched.length, refOnly, duplicates, results };
}

// ---- Reference CSV --------------------------------------------------------------

/**
 * Parses a CSV/TSV export (RFC 4180 quoting; comma, semicolon or tab, detected from the
 * header line). Headers are trimmed and lower-cased; numeric-looking cells become numbers,
 * accepting a decimal comma when the delimiter is not a comma, except in identifying
 * columns (so code "007" stays "007"). Empty cells become null.
 */
export function parseCsv(text) {
  const src = String(text).replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const count = (ch) => firstLine.split(ch).length - 1;
  const delim = [',', ';', '\t'].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',');

  const records = [];
  let rec = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      rec.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      rec.push(cell);
      records.push(rec);
      rec = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || rec.length) {
    rec.push(cell);
    records.push(rec);
  }

  const rows = records.filter((r) => r.some((c) => c.trim() !== ''));
  const header = (rows.shift() || []).map((h) => h.trim().toLowerCase());
  const value = (c, h) => {
    const s = c.trim();
    if (s === '') return null;
    if (NON_METRICS.has(h)) return s;
    const num = delim !== ',' ? s.replace(/^(-?\d+),(\d+)$/, '$1.$2') : s;
    return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(num) ? Number(num) : s;
  };
  return {
    header,
    rows: rows.map((r) => Object.fromEntries(header.map((h, j) => [h, value(r[j] ?? '', h)]))),
  };
}
