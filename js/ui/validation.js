// Validation page: test–retest reliability (ICC) between Session 1 and Session 2, and
// concurrent validity against a reference tracker imported as CSV (Pearson r, Bland–Altman).

import { analyzeSession, toCsv } from '../analysis/session.js';
import { concurrentValidity, metricColumns, parseCsv, pickSessions, RETEST_LABEL, TEST_LABEL, testRetest } from '../analysis/validation.js';
import { isNum, round } from '../core/stats.js';
import { download, listSessions } from '../core/store.js';
import { plot } from './charts.js';
import { esc, fileSlug, fmt, setView, toast } from './dom.js';
import { withRevivedGaze } from './sessions.js';

const ANY = '__any__';
const LABEL_TEXT = { poor: 'Poor', moderate: 'Moderate', good: 'Good', excellent: 'Excellent' };
const LABEL_BADGE = { poor: 'poor', moderate: 'fair', good: 'good', excellent: 'good' };
const UNITS = [
  [/_per_s$/, '/s'],
  [/_ms$/, 'ms'],
  [/_deg2$/, 'deg²'],
  [/_deg$/, '°'],
  [/_dps$/, '°/s'],
  [/_pct$/, '%'],
  [/_hz$/, 'Hz'],
  [/_s$/, 's'],
  [/_wpm$/, 'words/min'],
];

// Reference-tracker data stays in memory only (it is participant data): re-import after a reload.
let reference = null; // { name, rows }
const agreement = { label: null, metric: null, sort: { key: null, dir: 1 } };

const unitOf = (metric) => UNITS.find(([re]) => re.test(metric))?.[1] ?? '';
const today = () => new Date().toISOString().slice(0, 10);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function num(v) {
  if (!isNum(v)) return '–';
  const a = Math.abs(v);
  return v.toFixed(a >= 100 ? 1 : a >= 10 ? 2 : 3);
}

const ci = (lo, hi, d = 3) => (isNum(lo) && isNum(hi) ? `${fmt(lo, d)} to ${fmt(hi, d)}` : '–');
const pval = (p) => (!isNum(p) ? '–' : p < 0.001 ? '< 0.001' : p.toFixed(3));
const pText = (p) => (isNum(p) && p < 0.001 ? 'p < 0.001' : `p = ${pval(p)}`);

function reliabilityBadge(label) {
  return label ? `<span class="badge badge--${LABEL_BADGE[label]}">${LABEL_TEXT[label]}</span>` : '–';
}

/**
 * Sortable table: header buttons sort by a column (again to reverse); missing values sort last.
 * @param cols  [{ key, label, cell(row), value?(row), num?, sortable? }]
 */
function sortableTable(host, cols, rows, state, after) {
  const col = cols.find((c) => c.key === state.key);
  const sorted = [...rows];
  if (col) {
    const val = col.value ?? ((r) => r[col.key]);
    const missing = (v) => v == null || (typeof v === 'number' && !Number.isFinite(v));
    sorted.sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      if (missing(va) || missing(vb)) return missing(va) - missing(vb);
      return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * state.dir;
    });
  }
  const th = (c) => {
    const cls = c.num ? ' class="num"' : '';
    if (c.sortable === false) return `<th scope="col"${cls}>${esc(c.label)}</th>`;
    const on = state.key === c.key;
    const sort = on ? (state.dir > 0 ? 'ascending' : 'descending') : 'none';
    return `<th scope="col"${cls} aria-sort="${sort}"><button type="button" class="th-sort" data-sort="${c.key}">${esc(c.label)}<span class="sort-mark" aria-hidden="true">${on ? (state.dir > 0 ? '▲' : '▼') : ''}</span></button></th>`;
  };
  host.innerHTML = `<div class="table-wrap"><table class="list stats-table">
    <thead><tr>${cols.map(th).join('')}</tr></thead>
    <tbody>${sorted.map((r) => `<tr${r.selected ? ' class="is-selected"' : ''}>${cols.map((c) => `<td${c.num ? ' class="num"' : ''}>${c.cell(r)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
  host.querySelectorAll('[data-sort]').forEach((b) =>
    b.addEventListener('click', () => {
      const key = b.dataset.sort;
      state.dir = state.key === key ? -state.dir : 1;
      state.key = key;
      sortableTable(host, cols, rows, state, after);
      host.querySelector(`[data-sort="${key}"]`).focus();
    }),
  );
  after?.(host);
}

// ---- Test–retest ------------------------------------------------------------------

const ICC_COLS = [
  { key: 'metric', label: 'Metric', cell: (r) => `<span class="metric-name">${esc(r.metric)}</span>` },
  { key: 'n', label: 'Pairs', num: true, cell: (r) => r.n },
  { key: 'meanTest', label: 'Test mean', num: true, cell: (r) => num(r.meanTest) },
  { key: 'meanRetest', label: 'Retest mean', num: true, cell: (r) => num(r.meanRetest) },
  { key: 'icc', label: 'ICC(2,1)', num: true, cell: (r) => `<b>${fmt(r.icc, 3)}</b>` },
  { key: 'lower', label: '95% CI', num: true, cell: (r) => ci(r.lower, r.upper) },
  { key: 'p', label: 'p', num: true, cell: (r) => pval(r.p) },
  { key: 'label', label: 'Reliability', value: (r) => r.icc, cell: (r) => reliabilityBadge(r.label) },
];

function iccCsv(results) {
  return toCsv(
    results.map((r) => ({
      metric: r.metric,
      n_pairs: r.n,
      mean_test: round(r.meanTest, 4),
      mean_retest: round(r.meanRetest, 4),
      icc_2_1: round(r.icc, 4),
      icc_ci95_lower: round(r.lower, 4),
      icc_ci95_upper: round(r.upper, 4),
      f: round(r.f, 4),
      df1: r.df1,
      df2: r.df2,
      p: round(r.p, 6),
      ms_subjects: round(r.msr, 6),
      ms_sessions: round(r.msc, 6),
      ms_error: round(r.mse, 6),
      reliability_koo_li: r.label,
    })),
  );
}

function renderIcc(host, flats) {
  const tr = testRetest(flats);
  const usable = tr.results.filter((r) => isNum(r.icc));
  const labels = new Map();
  for (const f of flats) labels.set(f.session_label || '(none)', (labels.get(f.session_label || '(none)') ?? 0) + 1);
  const labelList = [...labels].map(([l, n]) => `${esc(l)} (${n})`).join(', ');

  const status = [
    `<b>${plural(tr.pairs.length, 'participant')}</b> with both a “${esc(TEST_LABEL)}” and a “${esc(RETEST_LABEL)}” session`,
    tr.unpaired.length ? `${tr.unpaired.length} with only one of them (${esc(tr.unpaired.slice(0, 8).join(', '))}${tr.unpaired.length > 8 ? ', …' : ''})` : '',
    tr.duplicates ? `${plural(tr.duplicates, 'repeated session')} not used (the completed, most recent one counts)` : '',
  ].filter(Boolean);

  host.innerHTML = `
    <header class="panel-head panel-head--row">
      <div>
        <h2>Test–retest reliability</h2>
        <p class="section-intro">ICC(2,1): two-way random effects, absolute agreement, single measures (Shrout &amp; Fleiss, 1979), with the
        95% confidence interval of McGraw &amp; Wong (1996), as SPSS reports it. Sessions are paired by participant code.</p>
      </div>
      <div class="head-actions"><button class="btn" data-act="icc-csv" ${usable.length ? '' : 'disabled'}>Export ICC table (CSV)</button></div>
    </header>
    <p>${status.join(' · ')}.</p>
    ${
      tr.pairs.length
        ? `<div data-table></div>
           <p class="footnote">Reliability wording follows Koo &amp; Li (2016): below 0.5 poor, 0.5–0.75 moderate, 0.75–0.9 good, above 0.9 excellent. Judge it from the
           confidence interval as well as the estimate; Koo &amp; Li recommend at least 30 participants. ICC needs at least 2 pairs; a metric with no
           variation between participants has no ICC. <i>p</i> tests ICC = 0 (F = MS<sub>subjects</sub> / MS<sub>error</sub>).</p>`
        : `<div class="empty"><h3>No test–retest pairs yet</h3>
            <p>Record each participant twice with the same participant code, choosing <b>${esc(TEST_LABEL)}</b> and then <b>${esc(RETEST_LABEL)}</b>
            under <i>Session</i> on the <a href="#/new">New session</a> page.</p>
            ${flats.length ? `<p>Session labels in this browser: ${labelList}.</p>` : ''}</div>`
    }`;

  if (tr.pairs.length) sortableTable(host.querySelector('[data-table]'), ICC_COLS, tr.results, { key: null, dir: 1 });
  host.querySelector('[data-act=icc-csv]').addEventListener('click', () => download(`icc-test-retest-${today()}.csv`, iccCsv(tr.results), 'text/csv'));
}

// ---- Concurrent validity --------------------------------------------------------

const AGREE_COLS = [
  { key: 'metric', label: 'Metric', cell: (r) => `<button type="button" class="link-btn metric-name" data-pick="${esc(r.metric)}">${esc(r.metric)}</button>` },
  { key: 'n', label: 'n', num: true, cell: (r) => r.n },
  { key: 'meanApp', label: 'App mean', num: true, cell: (r) => num(r.meanApp) },
  { key: 'meanRef', label: 'Ref. mean', num: true, cell: (r) => num(r.meanRef) },
  { key: 'r', label: 'Pearson r', num: true, value: (r) => r.pearson.r, cell: (r) => `<b>${fmt(r.pearson.r, 3)}</b>` },
  { key: 'rci', label: 'r 95% CI', num: true, sortable: false, cell: (r) => ci(r.pearson.lower, r.pearson.upper) },
  { key: 'bias', label: 'Bias', num: true, cell: (r) => `<b>${num(r.bias)}</b>` },
  { key: 'biasci', label: 'Bias 95% CI', num: true, sortable: false, cell: (r) => (isNum(r.biasCi[0]) ? `${num(r.biasCi[0])} to ${num(r.biasCi[1])}` : '–') },
  { key: 'loa', label: '95% limits', num: true, value: (r) => r.upper - r.lower, cell: (r) => (isNum(r.lower) ? `${num(r.lower)} to ${num(r.upper)}` : '–') },
];

function agreementCsv(results) {
  return toCsv(
    results.map((r) => ({
      metric: r.metric,
      n: r.n,
      mean_app: round(r.meanApp, 4),
      mean_reference: round(r.meanRef, 4),
      pearson_r: round(r.pearson.r, 4),
      r_ci95_lower: round(r.pearson.lower, 4),
      r_ci95_upper: round(r.pearson.upper, 4),
      r_p: round(r.pearson.p, 6),
      bias_app_minus_ref: round(r.bias, 4),
      bias_ci95_lower: round(r.biasCi[0], 4),
      bias_ci95_upper: round(r.biasCi[1], 4),
      sd_diff: round(r.sd, 4),
      loa_lower: round(r.lower, 4),
      loa_upper: round(r.upper, 4),
      loa_lower_ci95_lower: round(r.lowerCi[0], 4),
      loa_lower_ci95_upper: round(r.lowerCi[1], 4),
      loa_upper_ci95_lower: round(r.upperCi[0], 4),
      loa_upper_ci95_upper: round(r.upperCi[1], 4),
    })),
  );
}

function span(values) {
  const v = values.filter(isNum);
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const pad = hi > lo ? (hi - lo) * 0.08 : Math.abs(lo) * 0.1 || 1;
  return { min: lo - pad, max: hi + pad };
}

function blandAltmanPlot(r) {
  const unit = unitOf(r.metric);
  const u = unit ? ` (${unit})` : '';
  const pts = r.points;
  const rules = [
    [r.upper, 's2', '4 4', `+1.96 SD  ${num(r.upper)}`],
    [r.bias, 's2', 'none', `bias  ${num(r.bias)}`],
    [r.lower, 's2', '4 4', `−1.96 SD  ${num(r.lower)}`],
  ].filter(([v]) => isNum(v));
  return plot({
    title: `Bland–Altman: ${r.metric}`,
    width: 720,
    height: 320,
    x: { ...span(pts.map((p) => p.mean)), label: `Mean of app and reference${u}` },
    y: { ...span([...pts.map((p) => p.diff), 0, ...rules.map(([v]) => v)]), label: `App − reference${u}` },
    legend: [
      { kind: 'dot', cls: 's1', label: 'Participant' },
      { cls: 's2', label: 'Mean difference (bias)' },
      { kind: 'dash', cls: 's2', label: '95% limits of agreement' },
    ],
    layers: [
      { type: 'hline', value: 0, cls: 'muted', dash: '2 3' },
      ...rules.map(([value, cls, dash, label]) => ({ type: 'hline', value, cls, dash, label })),
      { type: 'points', cls: 's1', r: 4.5, points: pts.map((p) => ({ x: p.mean, y: p.diff, title: `${p.code}: app ${num(p.a)}, reference ${num(p.b)}, difference ${num(p.diff)}` })) },
    ],
    note: `n = ${r.n}. Pearson r = ${fmt(r.pearson.r, 3)} (95% CI ${ci(r.pearson.lower, r.pearson.upper)}), ${pText(r.pearson.p)}. Bias 95% CI ${num(r.biasCi[0])} to ${num(r.biasCi[1])}.`,
  });
}

function renderAgreement(host, flats) {
  const labels = [...new Set(flats.map((f) => f.session_label).filter(Boolean))];
  const state = agreement;
  if (state.label == null || (state.label !== ANY && !labels.includes(state.label))) state.label = labels.includes(TEST_LABEL) ? TEST_LABEL : ANY;
  const appRows = [...pickSessions(flats, state.label === ANY ? null : state.label).byCode.values()];
  const v = reference ? concurrentValidity(appRows, reference.rows) : null;
  const results = v?.results ?? [];
  if (!results.some((r) => r.metric === state.metric)) state.metric = (results.find((r) => r.n >= 2) ?? results[0])?.metric ?? null;
  const picked = results.find((r) => r.metric === state.metric);

  const labelOptions = [...labels.map((l) => [l, l]), [ANY, 'Most recent session, any label']]
    .map(([value, text]) => `<option value="${esc(value)}" ${state.label === value ? 'selected' : ''}>${esc(text)}</option>`)
    .join('');

  let body;
  if (!reference) {
    body = `<div class="empty"><h3>No reference data imported</h3>
      <p>Export the reference tracker's per-participant results as CSV with a <b>participant_code</b> column and one column per metric, named as in this
      app's metrics CSV (e.g. <span class="metric-name">sac_pro_latency_ms</span>, <span class="metric-name">fix_bcea68_deg2</span>). One row per participant;
      comma, semicolon or tab separated. The template has every column and the participant codes recorded here.</p></div>`;
  } else {
    const notes = [
      `<b>${plural(v.matched, 'participant')}</b> in both <i>${esc(reference.name)}</i> (${reference.rows.length} rows) and the app sessions`,
      v.refOnly.length ? `${v.refOnly.length} reference ${v.refOnly.length === 1 ? 'row has' : 'rows have'} no app session (${esc(v.refOnly.slice(0, 8).join(', '))}${v.refOnly.length > 8 ? ', …' : ''})` : '',
      v.duplicates ? `${plural(v.duplicates, 'duplicate code')} in the reference file (the last row was used)` : '',
      `${plural(results.length, 'shared metric')}`,
    ].filter(Boolean);
    body = `<p>${notes.join(' · ')}.</p>
      ${
        results.length && !v.matched
          ? `<p class="error-text">No participant code in the reference file matches an app session with this label. Check the codes, or compare with another session.</p>`
          : results.length
          ? `<div class="ba-controls"><label class="field">Bland–Altman plot for
               <select data-act="metric">${results.map((r) => `<option ${r.metric === state.metric ? 'selected' : ''}>${esc(r.metric)}</option>`).join('')}</select></label></div>
             <div class="ba-plot" data-plot>${picked && picked.n >= 2 ? blandAltmanPlot(picked) : '<p class="chart-note">This metric has fewer than 2 matched participants.</p>'}</div>
             <div data-table></div>
             <p class="footnote">Bias is the mean of app − reference (Ref. = reference tracker); limits of agreement are bias ± 1.96 SD of the differences (Bland &amp; Altman, 1986).
             The exported CSV adds the 95% CIs of both limits (Bland &amp; Altman, 1999). A consistent saccade-latency bias can be entered under
             <a href="#/settings">Settings → Analysis → System latency correction</a>.</p>`
          : `<p class="error-text">No column in the reference file matches an app metric. Columns found: ${esc(metricColumns(reference.rows).slice(0, 12).join(', ') || 'none')}.</p>`
      }`;
  }

  host.innerHTML = `
    <header class="panel-head panel-head--row">
      <div>
        <h2>Concurrent validity</h2>
        <p class="section-intro">Agreement with a reference tracker (e.g. Tobii) for the same participants: Pearson correlation, mean difference (bias) and
        95% limits of agreement. The reference file stays in this page's memory only and is not saved.</p>
      </div>
      <div class="head-actions">
        <button class="btn" data-act="template" ${flats.length ? '' : 'disabled'}>Template CSV</button>
        <label class="btn ${reference ? '' : 'btn-primary'}">${reference ? 'Replace reference CSV' : 'Import reference CSV'}<input type="file" accept=".csv,.tsv,.txt,text/csv" hidden data-act="import"></label>
        <button class="btn" data-act="agree-csv" ${results.length ? '' : 'disabled'}>Export agreement table (CSV)</button>
      </div>
    </header>
    <div class="ba-controls"><label class="field">Compare reference with the app session
      <select data-act="label">${labelOptions}</select></label></div>
    ${body}`;

  const rerender = () => renderAgreement(host, flats);
  host.querySelector('[data-act=label]').addEventListener('change', (e) => {
    state.label = e.target.value;
    rerender();
  });
  host.querySelector('[data-act=metric]')?.addEventListener('change', (e) => {
    state.metric = e.target.value;
    rerender();
  });
  host.querySelector('[data-act=template]').addEventListener('click', () => {
    const cols = metricColumns(flats);
    const rows = [...pickSessions(flats).byCode.values()].map((f) => Object.fromEntries([['participant_code', f.participant_code], ...cols.map((c) => [c, null])]));
    download(`reference-template-${today()}.csv`, toCsv(rows.length ? rows : [{ participant_code: null }]), 'text/csv');
  });
  host.querySelector('[data-act=agree-csv]').addEventListener('click', () => download(`agreement-${fileSlug(reference.name.replace(/\.[^.]+$/, ''))}-${today()}.csv`, agreementCsv(results), 'text/csv'));
  host.querySelector('[data-act=import]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const { header, rows } = parseCsv(await file.text());
      if (!header.includes('participant_code')) throw new Error('no participant_code column');
      if (!rows.length) throw new Error('no data rows');
      reference = { name: file.name, rows };
      state.metric = null;
      toast(`Imported ${plural(rows.length, 'reference row')} from ${file.name}.`);
    } catch (err) {
      toast(`${file.name}: ${err.message}`, 6000);
    }
    rerender();
  });

  const table = host.querySelector('[data-table]');
  if (!table) return;
  const rows = results.map((r) => ({ ...r, selected: r.metric === state.metric }));
  sortableTable(table, AGREE_COLS, rows, state.sort, (el) =>
    el.querySelectorAll('[data-pick]').forEach((b) =>
      b.addEventListener('click', () => {
        state.metric = b.dataset.pick;
        rerender();
        host.querySelector('[data-plot]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }),
    ),
  );
}

// ---- Page -------------------------------------------------------------------------

export async function renderValidation(view) {
  setView(view, '<section class="panel"><h1>Validation</h1><p class="lede">Analysing sessions…</p></section>');
  const sessions = await listSessions();
  await new Promise((r) => setTimeout(r, 0)); // let the placeholder paint before the analysis
  const flats = [];
  let failed = 0;
  for (const s of sessions) {
    try {
      flats.push(analyzeSession(withRevivedGaze(s)).flat);
    } catch (e) {
      console.error(e);
      failed++;
    }
  }
  if (!location.hash.startsWith('#/validation')) return; // navigated away meanwhile

  setView(
    view,
    `<section class="panel validation">
      <header class="panel-head">
        <h1>Validation</h1>
        <p class="lede">Reliability and agreement statistics for the study's efficacy objective, computed from the ${plural(sessions.length, 'session')} in this
        browser with the analysis settings each was saved with (use <b>Re-analyse</b> on a report to update one).${failed ? ` <b>${plural(failed, 'session')} could not be analysed and ${failed === 1 ? 'is' : 'are'} left out.</b>` : ''}</p>
      </header>
      <section class="val-section" id="sec-icc"></section>
      <section class="val-section" id="sec-agreement"></section>
    </section>`,
  );
  renderIcc(view.querySelector('#sec-icc'), flats);
  renderAgreement(view.querySelector('#sec-agreement'), flats);
}
