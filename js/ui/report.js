// Session report: summary tiles, data quality, one section per task, methods.
// Printing the page (Save as PDF) gives the participant report.

import { qualityLabel } from '../analysis/calibration.js';
import { SUS_ITEMS } from '../analysis/sus.js';
import { PASSAGES, fleschReadingEase } from '../content/passages.js';
import { MEDIAPIPE_VERSION } from '../gaze/webcam.js';
import { PURSUIT_CONDITIONS } from '../tasks/pursuit.js';
import { plot } from './charts.js';
import { SOURCE_LABELS, esc, fmt, formatDate } from './dom.js';

export const APP_VERSION = '0.1.0';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const QUALITY_TEXT = { good: 'Good', fair: 'Acceptable', poor: 'Poor' };
const QUALITY_ICON = { good: '✓', fair: '!', poor: '✕' };

function badge(q) {
  return `<span class="badge badge--${q}"><span aria-hidden="true">${QUALITY_ICON[q]}</span> ${QUALITY_TEXT[q]}</span>`;
}

function table(rows, head) {
  const thead = head ? `<thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>` : '';
  const body = rows
    .map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${c ?? '–'}</td>`)).join('')}</tr>`)
    .join('');
  return `<div class="table-wrap"><table class="metrics">${thead}<tbody>${body}</tbody></table></div>`;
}

function tile(label, value, unit, sub) {
  return `<div class="tile"><div class="tile-label">${esc(label)}</div><div class="tile-value">${value}${unit ? `<span class="tile-unit">${esc(unit)}</span>` : ''}</div>${sub ? `<div class="tile-sub">${sub}</div>` : ''}</div>`;
}

function section(id, title, body, intro = '') {
  return `<section class="report-section" id="sec-${id}"><h2>${esc(title)}</h2>${intro ? `<p class="section-intro">${intro}</p>` : ''}${body}</section>`;
}

const pm = (m, s, d = 0) => (isNum(m) ? `${m.toFixed(d)}${isNum(s) ? ` ± ${s.toFixed(d)}` : ''}` : '–');

// ---- Sections -----------------------------------------------------------------

function summaryTiles(session, a) {
  const cal = a.calibration;
  const q = qualityLabel(cal?.accuracy, session.settingsSnapshot?.calibration);
  const pro = a.tasks.saccade?.blocks?.pro;
  const pur = a.tasks.pursuit?.conditions?.[0];
  const fx = a.tasks.fixation?.metrics;
  const rd = a.tasks.reading?.passages?.[0]?.metrics;
  const tiles = [tile('Calibration accuracy', fmt(cal?.accuracy, 2), '°', cal ? badge(q) : '')];
  if (pro) tiles.push(tile('Prosaccade latency', fmt(pro.latencyMean, 0), 'ms', `gain ${fmt(pro.gain, 2)}`));
  if (pur) tiles.push(tile('Pursuit velocity gain', fmt(pur.metrics.velocityGain, 2), '', esc(PURSUIT_CONDITIONS[pur.id]?.label ?? pur.id)));
  if (fx) tiles.push(tile('Fixation BCEA 68%', fmt(fx.bcea68, 2), 'deg²', `${fmt(fx.within2, 0)}% within 2°`));
  if (rd) tiles.push(tile('Reading speed', fmt(rd.wpm, 0), 'wpm', `${fmt(rd.fixationsPer100Words, 0)} fixations / 100 words`));
  if (rd) tiles.push(tile('Regressions', fmt(rd.regressionRate, 1), '%', `${rd.regressionCount} regressive saccades`));
  return `<div class="tiles">${tiles.join('')}</div>`;
}

function qualitySection(session, a) {
  const cal = a.calibration;
  const c = session.calibration || {};
  const g = a.geometry;
  const ov = a.quality.overall || {};
  const cam = session.setup.camera;
  const q = qualityLabel(cal?.accuracy, session.settingsSnapshot?.calibration);
  const rows = [
    ['Gaze source', `${esc(SOURCE_LABELS[session.setup.source] ?? session.setup.source)}${cam ? ` · ${esc(cam.label || 'camera')} ${cam.width ?? ''}×${cam.height ?? ''} (${cam.delegate ?? ''})` : ''}`],
    ['Sampling rate', fmt(ov.hz, 1, ' Hz')],
    ['Data loss (blinks, tracking loss)', fmt(ov.dataLoss, 1, '%')],
    ['Head movement since calibration (median)', isNum(ov.headMedian) ? `≈ ${(ov.headMedian * 6.3).toFixed(1)} cm` : '–'],
    ['Calibration', `${c.points ?? '–'} points · ${c.attempts?.length ?? '–'} attempt(s) · ${fmt((c.timeToCalibrateMs ?? NaN) / 1000, 0, ' s')}`],
    ['Accuracy (5 validation points)', cal ? `${fmt(cal.accuracy, 2)}° mean · ${fmt(cal.accuracyMax, 2)}° worst ${badge(q)}` : '–'],
    ['Precision', cal ? `${fmt(cal.rms, 2)}° RMS sample-to-sample · ${fmt(cal.sd, 2)}° SD` : '–'],
    [
      'Display',
      `${g.width}×${g.height} px · ${fmt(a.pxPerDeg, 1)} px/deg at ${fmt(g.distanceMm / 10, 0)} cm${session.setup.displayMeasured ? '' : ' · <b>screen size assumed (96 dpi)</b>'}`,
    ],
  ];
  let chart = '';
  if (cal?.points?.length) {
    const pts = cal.points;
    chart = plot({
      title: 'Validation: targets and median gaze',
      width: 560,
      height: 330,
      equal: true,
      margin: { l: 16, r: 16, t: 10, b: 16 },
      x: { min: 0, max: g.width, ticks: [] },
      y: { min: 0, max: g.height, down: true, ticks: [] },
      legend: [
        { label: 'Target', cls: 'muted', kind: 'cross' },
        { label: 'Median gaze', cls: 's1', kind: 'dot' },
      ],
      layers: [
        { type: 'rects', rects: [{ x: 0, y: 0, w: g.width, h: g.height, cls: 'screen-outline' }] },
        { type: 'segments', cls: 's1', segments: pts.filter((p) => p.gaze).map((p) => ({ x1: p.target.x, y1: p.target.y, x2: p.gaze.x, y2: p.gaze.y })) },
        { type: 'crosses', cls: 'muted', points: pts.map((p) => [p.target.x, p.target.y]) },
        {
          type: 'points',
          cls: 's1',
          r: 5,
          points: pts.filter((p) => p.gaze).map((p) => ({ x: p.gaze.x, y: p.gaze.y, title: `Error ${p.accuracy.toFixed(2)}° · RMS ${p.rms.toFixed(2)}°` })),
        },
        { type: 'labels', labels: pts.filter((p) => p.gaze).map((p) => ({ x: p.target.x, y: p.target.y, dx: 10, dy: -10, text: `${p.accuracy.toFixed(1)}°` })) },
      ],
    });
  }
  return section('quality', 'Recording quality', `<div class="split">${table(rows)}${chart}</div>`);
}

function fixationSection(a) {
  const r = a.tasks.fixation;
  if (!r) return '';
  const m = r.metrics;
  const rows = [
    ['BCEA 68%', fmt(m.bcea68, 3, ' deg²')],
    ['BCEA 95%', fmt(m.bcea95, 3, ' deg²')],
    ['SD horizontal / vertical', `${fmt(m.sdX, 2)}° / ${fmt(m.sdY, 2)}°`],
    ['Mean offset from target', fmt(m.offset, 2, '°')],
    ['Samples within 1° / 2°', `${fmt(m.within1, 0)}% / ${fmt(m.within2, 0)}%`],
    ['Saccadic intrusions (≥ 2°)', `${m.intrusions} (${fmt(m.intrusionRate, 1)} per min)`],
    ['Data loss', fmt(m.dataLoss, 1, '%')],
    ['Analysed duration', fmt(m.durationS, 1, ' s')],
  ];
  const p = r.plot;
  const ext = Math.max(2, ...(p.e95 ? [p.e95.a * 1.2] : []), ...p.points.map(([x, y]) => Math.max(Math.abs(x - p.target.x), Math.abs(y - p.target.y)) * 1.05));
  const lim = Math.min(ext, 8);
  const chart = plot({
    title: 'Gaze samples with contour ellipses',
    width: 420,
    height: 360,
    equal: true,
    x: { min: p.target.x - lim, max: p.target.x + lim, label: 'Horizontal (deg)' },
    y: { min: p.target.y - lim, max: p.target.y + lim, label: 'Vertical (deg, + = down)', down: true },
    legend: [
      { label: 'Gaze sample', cls: 's1', kind: 'dot' },
      { label: 'BCEA 68%', cls: 's2', kind: 'line' },
      { label: 'BCEA 95%', cls: 's2', kind: 'dash' },
    ],
    layers: [
      { type: 'points', cls: 's1', r: 2.5, opacity: 0.45, points: p.points },
      { type: 'ellipse', cls: 's2', e: p.e68 },
      { type: 'ellipse', cls: 's2', e: p.e95, dash: '5 4' },
      { type: 'crosses', cls: 'ink', points: [[p.target.x, p.target.y]] },
    ],
  });
  return section(
    'fixation',
    'Fixation stability',
    `<div class="split">${table(rows)}${chart}</div>`,
    'Steady fixation on a central target. BCEA (bivariate contour ellipse area) is the area containing 68% / 95% of gaze samples; smaller is more stable.',
  );
}

function saccadeSection(a) {
  const r = a.tasks.saccade;
  if (!r) return '';
  const B = r.blocks;
  const cols = ['pro', 'anti'].filter((b) => B[b]);
  const head = ['', ...cols.map((b) => (b === 'pro' ? 'Prosaccade' : 'Antisaccade'))];
  const row = (label, f) => [label, ...cols.map((b) => f(B[b], b))];
  const rows = [
    row('Valid trials', (m) => `${m.valid} / ${m.trials}`),
    row('Latency, mean ± SD', (m) => `${pm(m.latencyMean, m.latencySd)} ms`),
    row('Latency, median', (m) => fmt(m.latencyMedian, 0, ' ms')),
    row('Primary saccade gain', (m) => pm(m.gain, m.gainSd, 2)),
    row('Peak velocity*', (m) => fmt(m.peakVelocity, 0, ' °/s')),
    row('Duration*', (m) => fmt(m.duration, 0, ' ms')),
    row('Direction errors', (m) => fmt(m.errorRate, 1, '%')),
    row('Errors corrected', (m, b) => (b === 'anti' ? fmt(m.correctedErrors, 0, '%') : '–')),
    row('Final position error', (m) => fmt(m.finalError, 2, '°')),
    row('Corrective saccades / trial', (m) => fmt(m.corrective, 2)),
    row('Anticipatory · no response · excluded', (m) => `${m.anticipatory} · ${m.noResponse} · ${m.excluded}`),
  ];
  const A = r.eccentricity ?? 10;
  const traceChart = (block) => {
    const tr = r.traces.filter((t) => t.block === block && t.status === 'ok');
    if (!tr.length) return '';
    return plot({
      title: block === 'pro' ? 'Prosaccade trials' : 'Antisaccade trials',
      width: 420,
      height: 260,
      x: { min: -200, max: 1000, label: 'Time from target onset (ms)', ticks: [-200, 0, 200, 400, 600, 800, 1000] },
      y: { min: -1.6 * A, max: 1.6 * A, label: 'Position (deg, target side +)' },
      legend: [
        { label: 'Correct', cls: 's1', kind: 'line' },
        { label: 'Direction error', cls: 's2', kind: 'line' },
      ],
      layers: [
        { type: 'hline', value: A, cls: 'muted', label: 'target' },
        ...(block === 'anti' ? [{ type: 'hline', value: -A, cls: 'muted', label: 'goal (mirror)' }] : []),
        { type: 'vline', value: 0, cls: 'muted' },
        ...tr.map((t) => ({ type: 'line', points: t.points, cls: t.correct ? 's1' : 's2', width: 1.5, opacity: 0.6 })),
      ],
    });
  };
  const ms = r.mainSequence;
  const maxAmp = Math.max(A * 1.4, ...ms.map((p) => p[0]));
  const maxVel = Math.max(100, ...ms.map((p) => p[1])) * 1.1;
  const msChart = ms.length
    ? plot({
        title: 'Main sequence',
        width: 420,
        height: 260,
        x: { min: 0, max: maxAmp, label: 'Amplitude (deg)' },
        y: { min: 0, max: maxVel, label: 'Peak velocity (°/s)' },
        legend: cols.length > 1 ? [
          { label: 'Prosaccade', cls: 's1', kind: 'dot' },
          { label: 'Antisaccade', cls: 's3', kind: 'dot' },
        ] : null,
        layers: [
          {
            type: 'points',
            r: 4,
            points: ms.map(([amp, vel, b]) => ({ x: amp, y: vel, cls: b === 'anti' ? 's3' : 's1', title: `${amp.toFixed(1)}° · ${vel.toFixed(0)}°/s` })),
          },
        ],
      })
    : '';
  const hz = a.quality.saccade?.hz;
  return section(
    'saccade',
    'Saccades',
    `${table(rows, head)}
     <div class="charts">${traceChart('pro')}${traceChart('anti')}${msChart}</div>
     <p class="footnote">* Sampled at ${fmt(hz, 0, ' Hz')}: peak velocity and duration are under-resolved at webcam rates and are indicative only. Velocity threshold ${fmt(r.threshold, 0)} °/s (${esc(a.cfg.velocityMode)}). Target eccentricity ±${fmt(A, 1)}°.</p>`,
    'Prosaccades: look at a letter that appears to the left or right. Antisaccades: look to the mirror position instead — errors reflect inhibitory control.',
  );
}

function pursuitSection(a) {
  const r = a.tasks.pursuit;
  if (!r?.conditions.length) return '';
  const C = r.conditions;
  const head = ['', ...C.map((c) => PURSUIT_CONDITIONS[c.id]?.label ?? c.id)];
  const row = (label, f) => [label, ...C.map(f)];
  const rows = [
    row('Velocity gain (desaccaded)', (c) => fmt(c.metrics.velocityGain, 2)),
    row('Position gain (sine fit)', (c) => fmt(c.metrics.positionGain, 2)),
    row('Phase lag', (c) => fmt(c.metrics.lagMs, 0, ' ms')),
    row('RMS position error', (c) => fmt(c.metrics.rmse, 2, '°')),
    row(`Time within ${a.cfg.pursuitTolerance}° of target`, (c) => fmt(c.metrics.onTarget, 0, '%')),
    row('Catch-up saccades', (c) => `${fmt(c.metrics.catchUpRate, 2)} /s (mean ${fmt(c.metrics.catchUpAmplitude, 1)}°)`),
    row('Target amplitude · peak velocity', (c) => `±${fmt(c.ampDeg, 1)}° · ${fmt(c.peakTargetVelocity, 1)} °/s`),
    row('Data loss', (c) => fmt(c.metrics.dataLoss, 1, '%')),
  ];
  const charts = C.map((c) => {
    const lim = c.ampDeg * 1.5;
    return plot({
      title: PURSUIT_CONDITIONS[c.id]?.label ?? c.id,
      width: 420,
      height: 230,
      x: { min: 0, max: c.plot.length ? c.plot[c.plot.length - 1][0] : 1, label: 'Time (s)' },
      y: { min: -lim, max: lim, label: `${c.axis === 'v' ? 'Vertical' : 'Horizontal'} position (deg)` },
      legend: [
        { label: 'Target', cls: 's2', kind: 'line' },
        { label: 'Eye', cls: 's1', kind: 'line' },
      ],
      layers: [
        { type: 'line', cls: 's2', points: c.plot.map((p) => [p[0], p[2]]), width: 2 },
        { type: 'line', cls: 's1', points: c.plot.map((p) => [p[0], p[1]]), width: 1.5 },
      ],
    });
  }).join('');
  return section(
    'pursuit',
    'Smooth pursuit',
    `${table(rows, head)}<div class="charts">${charts}</div>
     <p class="footnote">The first half cycle (pursuit initiation) is excluded. Gain 1.0 = eye matches the target exactly. Catch-up saccades are detected on retinal slip above ${fmt(a.cfg.velocityThreshold, 0)} °/s.</p>`,
    'Following a dot moving sinusoidally. Low gain with frequent catch-up saccades indicates saccadic (jerky) pursuit.',
  );
}

function readingSection(a) {
  const r = a.tasks.reading;
  if (!r?.passages.length) return '';
  return section(
    'reading',
    'Reading',
    r.passages
      .map((p) => {
        const m = p.metrics;
        const src = PASSAGES.find((x) => x.id === p.passageId);
        const fre = src ? fleschReadingEase(src.text) : NaN;
        const rows = [
          ['Passage', `${esc(src?.title ?? p.passageId)} · ${esc(src?.level ?? '')} · Flesch reading ease ${fmt(fre, 0)}`],
          ['Reading time · words', `${fmt(m.readingTimeS, 1, ' s')} · ${m.words} words`],
          ['Reading speed', fmt(m.wpm, 0, ' words/min')],
          ['Fixations', `${m.fixationCount} (${fmt(m.fixationsPer100Words, 0)} per 100 words)`],
          ['Fixation duration, mean · median', `${fmt(m.fixationDurationMean, 0, ' ms')} · ${fmt(m.fixationDurationMedian, 0, ' ms')}`],
          ['Regressions', `${fmt(m.regressionRate, 1, '%')} of within-line saccades (${m.regressionCount})`],
          ['Return sweeps detected · lines', `${m.returnSweeps} · ${m.lines}${m.lineTrackingOk ? '' : ' <span class="warn">(line tracking uncertain)</span>'}`],
          ['Words skipped', fmt(m.skipRate, 0, '%')],
          ['Progressive saccade amplitude', `${fmt(m.progressiveAmplitudeDeg, 2, '°')} · ${fmt(m.progressiveAmplitudeChars, 1, ' characters')}`],
          ['Comprehension', fmt(m.comprehension, 0, '%')],
          ['Data loss', fmt(m.dataLoss, 1, '%')],
        ];
        return `<h3>${esc(src?.title ?? p.passageId)}</h3>${table(rows)}<div class="scanpath">${scanpath(p)}</div>`;
      })
      .join(''),
    'Silent reading of a short passage followed by comprehension questions. Fixations are mapped onto lines by counting return sweeps, because webcam vertical accuracy is coarser than the line spacing.',
  );
}

function scanpath(p) {
  const { words, fixations } = p.plot;
  if (!words.length) return '';
  const pad = 30;
  const x0 = Math.min(...words.map((w) => w.x)) - pad;
  const x1 = Math.max(...words.map((w) => w.x + w.w)) + pad;
  const y0 = Math.min(...words.map((w) => w.y)) - pad;
  const y1 = Math.max(...words.map((w) => w.y + w.h)) + pad;
  const segs = [];
  for (let i = 1; i < fixations.length; i++) {
    const f = fixations[i];
    const prev = fixations[i - 1];
    segs.push({ x1: prev.x, y1: prev.y, x2: f.x, y2: f.y, cls: f.move === 'regression' ? 's2' : 'muted', dash: f.move === 'sweep' ? '4 4' : null });
  }
  const W = 1000;
  return plot({
    title: 'Scanpath over the passage',
    width: W,
    height: Math.round(Math.min(560, Math.max(240, (W * (y1 - y0)) / (x1 - x0)))),
    equal: true,
    margin: { l: 8, r: 8, t: 8, b: 8 },
    x: { min: x0, max: x1, ticks: [] },
    y: { min: y0, max: y1, down: true, ticks: [] },
    legend: [
      { label: 'Fixation (size = duration)', cls: 's1', kind: 'dot' },
      { label: 'Regression', cls: 's2', kind: 'line' },
      { label: 'Progressive / return sweep', cls: 'muted', kind: 'line' },
    ],
    layers: [
      { type: 'rects', rects: words.map((w) => ({ x: w.x, y: w.y, w: w.w, h: w.h, cls: 'word-box' })) },
      { type: 'segments', segments: segs, width: 1.5 },
      {
        type: 'points',
        cls: 's1',
        opacity: 0.55,
        points: fixations.map((f) => ({ x: f.x, y: f.y, r: Math.max(4, Math.sqrt(f.dur) * 0.5), title: `${Math.round(f.dur)} ms · line ${f.line + 1}` })),
      },
    ],
  });
}

function searchSection(a) {
  const r = a.tasks.search;
  if (!r) return '';
  const m = r.metrics;
  const rows = [
    ['Accuracy', `${fmt(m.accuracy, 0, '%')} of ${m.trials} trials`],
    ['Response time, mean · median', `${fmt(m.rtMean, 0, ' ms')} · ${fmt(m.rtMedian, 0, ' ms')}`],
    ['Search slope', fmt(m.slope, 1, ' ms per item')],
    ['Time to first fixation on target', fmt(m.ttffMean, 0, ' ms')],
    ['Fixations before reaching target', fmt(m.fixationsBefore, 1)],
    ['Target fixated before response', fmt(m.targetFound, 0, '% of trials')],
    ['Scanpath length', fmt(m.scanpathMean, 1, '°')],
  ];
  const sizeRows = r.bySize.map((b) => [`Set size ${b.setSize}`, fmt(b.rt, 0, ' ms'), fmt(b.ttff, 0, ' ms'), String(b.n)]);
  const good = r.trials.filter((t) => !t.practice && t.correct);
  const sizes = r.bySize.map((b) => b.setSize);
  const xmax = Math.max(...sizes, 1) + 3;
  const ymax = Math.max(1000, ...good.map((t) => t.rt)) * 1.1;
  const fitLine = isNum(m.slope)
    ? [{ type: 'line', cls: 's2', points: [[0, m.intercept], [xmax, m.intercept + m.slope * xmax]], width: 2, dash: '6 4' }]
    : [];
  const chart = plot({
    title: 'Response time by set size',
    width: 420,
    height: 260,
    x: { min: 0, max: xmax, label: 'Set size (items)', ticks: sizes },
    y: { min: 0, max: ymax, label: 'Response time (ms)' },
    legend: [
      { label: 'Trial', cls: 's1', kind: 'dot' },
      { label: 'Linear fit (slope)', cls: 's2', kind: 'dash' },
    ],
    layers: [...fitLine, { type: 'points', cls: 's1', r: 4, opacity: 0.8, points: good.map((t) => ({ x: t.setSize, y: t.rt, title: `${Math.round(t.rt)} ms` })) }],
  });
  return section(
    'search',
    'Visual search',
    `<div class="split">${table(rows)}${chart}</div>${table(sizeRows, ['', 'Mean RT', 'Time to first target fixation', 'Correct trials'])}`,
    'Find the T among rotated Ls. The slope of response time against the number of items indexes the efficiency of serial visual attention.',
  );
}

function susSection(a) {
  if (!a.sus) return '';
  const rows = SUS_ITEMS.map((q, i) => [`${i + 1}. ${q}`, String(a.sus.responses[i])]);
  return section(
    'sus',
    'Usability (SUS)',
    `<p class="big-number">${fmt(a.sus.score, 1)} <span>/ 100</span></p>${table(rows, ['Item', 'Response (1 = strongly disagree, 5 = strongly agree)'])}`,
  );
}

function methodsSection(session, a) {
  const c = a.cfg;
  const rows = [
    ['Saccade detection', `I-VT, ${c.velocityMode === 'adaptive' ? `adaptive threshold (floor ${c.velocityThreshold} °/s)` : `${c.velocityThreshold} °/s`}; latency window ${c.minLatency}–${c.maxLatency} ms; latency offset ${c.latencyOffsetMs} ms`],
    ['Fixation detection', `I-DT, dispersion ${c.idtDispersion}°, minimum ${c.idtMinDuration} ms`],
    ['Reading', `regression = leftward saccade > ${c.regressionMinDeg}°; return sweep = leftward > ${c.returnSweepFraction * 100}% of line width`],
    ['Visual search', `target region ${c.searchRoiDeg}° radius`],
    [
      'Gaze estimation',
      session.setup.source === 'webcam'
        ? `MediaPipe Face Landmarker ${MEDIAPIPE_VERSION} (iris landmarks, blendshapes, head pose) → ridge regression (λ = ${session.calibration?.model?.lambda ?? '–'}, chosen by leave-one-point-out cross-validation)`
        : session.setup.source === 'sim'
          ? 'Simulated observer (synthetic eye movements, 30 Hz, 0.35° noise) — no camera'
          : 'Mouse pointer position (60 Hz) — no camera',
    ],
    ['Software', `Accessible Eye Tracker ${esc(session.version ?? APP_VERSION)} · session ${esc(session.id)}`],
  ];
  return section(
    'methods',
    'Methods and notes',
    `${table(rows)}<p class="footnote">This is a research instrument under validation, not a diagnostic device. No normative thresholds are applied. Webcam eye tracking has lower spatial accuracy and sampling rate than research-grade trackers; interpret saccade dynamics and word-level reading measures accordingly.</p>`,
  );
}

// ---- Page ----------------------------------------------------------------------

export function reportHtml(session, a) {
  const p = session.participant || {};
  const meta = [
    ['Participant', p.code],
    ['Session', p.sessionLabel],
    ['Date', formatDate(session.createdAt)],
    ['Age', p.age],
    ['Group', p.group],
    ['Examiner', p.examiner],
    ['Gaze source', SOURCE_LABELS[session.setup.source] ?? session.setup.source],
    ['Duration', isNum(session.durationMs) ? `${(session.durationMs / 60000).toFixed(1)} min` : null],
  ].filter(([, v]) => v !== '' && v != null);
  return `
  <div class="report">
    <div class="report-actions no-print">
      <a class="btn" href="#/sessions">← Sessions</a>
      <span class="spacer"></span>
      <button class="btn" data-act="reanalyse" title="Recompute every metric with the analysis settings currently saved in Settings">Re-analyse</button>
      <button class="btn" data-act="json">Session JSON</button>
      <button class="btn" data-act="gaze">Gaze CSV</button>
      <button class="btn" data-act="trials">Trials CSV</button>
      <button class="btn" data-act="metrics">Metrics CSV</button>
      <button class="btn btn-primary" data-act="print">Print / PDF</button>
    </div>
    <header class="report-head">
      <p class="eyebrow">Eye-movement assessment</p>
      <h1>Visuomotor and perceptual skills report</h1>
      <dl class="meta">${meta.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${session.completed ? '' : '<p class="banner banner--warn"><span aria-hidden="true">!</span> Incomplete session — stopped before all tasks finished. Metrics cover the completed tasks only.</p>'}
      ${session.setup.source !== 'webcam' ? `<p class="banner"><span aria-hidden="true">i</span> Recorded with the ${esc(SOURCE_LABELS[session.setup.source])} source — demonstration data, not a real participant.</p>` : ''}
      ${p.notes ? `<p class="notes"><b>Notes:</b> ${esc(p.notes)}</p>` : ''}
    </header>
    ${summaryTiles(session, a)}
    ${qualitySection(session, a)}
    ${fixationSection(a)}
    ${saccadeSection(a)}
    ${pursuitSection(a)}
    ${readingSection(a)}
    ${searchSection(a)}
    ${susSection(a)}
    ${methodsSection(session, a)}
  </div>`;
}
