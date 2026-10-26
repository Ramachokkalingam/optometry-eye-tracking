// Runs every task analysis for a recorded session and flattens the results into one
// row of metrics (the unit of the study's statistical analysis: one row per participant
// per session, ready for SPSS / R / Excel).

import { Geometry } from '../core/geometry.js';
import { isNum, mean, median, round } from '../core/stats.js';
import { validationStats } from './calibration.js';
import { analyzeFixationTask } from './fixation.js';
import { analyzePursuitTask } from './pursuit.js';
import { analyzeReadingTask } from './reading.js';
import { analyzeSaccadeTask } from './saccade.js';
import { analyzeSearchTask } from './search.js';
import { samplingRate, slice, toSeries, validFraction } from './signal.js';
import { susScore } from './sus.js';

export const DEFAULT_ANALYSIS = {
  velocityMode: 'adaptive', // 'adaptive' (Nyström & Holmqvist) or 'fixed'
  velocityThreshold: 30, // deg/s – fixed threshold, and the floor of the adaptive one
  minLatency: 80, // ms – faster responses are anticipatory
  maxLatency: 800, // ms
  latencyOffsetMs: 0, // ms – system latency correction, from validation against a reference tracker
  fixTolerance: 3, // deg – trial rejected if gaze is further than this from fixation at target onset
  idtDispersion: 2, // deg
  idtMinDuration: 100, // ms
  regressionMinDeg: 1, // deg – smaller leftward shifts are treated as noise
  returnSweepFraction: 0.5, // of line width
  pursuitTolerance: 3, // deg
  searchRoiDeg: 2.5, // deg – radius of the target area of interest
};

export function windowQuality(raw, t0, t1, geom) {
  const r = slice(raw, t0, t1);
  const h = r.h.filter(isNum);
  return {
    samples: r.t.length,
    hz: samplingRate(r.t),
    dataLoss: (1 - validFraction(toSeries(r, geom))) * 100,
    headMedian: median(h),
    headMax: h.length ? Math.max(...h) : NaN,
  };
}

export function analyzeSession(session, override = {}) {
  const cfg = { ...DEFAULT_ANALYSIS, ...(session.analysisSettings || {}), ...override };
  const geom = new Geometry(session.setup.geometry);
  const raw = session.gaze;
  const out = { cfg, geometry: geom.toJSON(), pxPerDeg: geom.pxPerDeg, tasks: {}, quality: {}, calibration: null, sus: null };

  const cal = session.calibration;
  if (cal?.validationPoints?.length) {
    out.calibration = validationStats(
      cal.validationPoints.map((p) => ({ target: p.target, samples: slice(raw, p.t0, p.t1) })),
      geom,
    );
  }

  for (const rec of session.tasks || []) {
    out.quality[rec.kind] = windowQuality(raw, rec.tStart, rec.tEnd, geom);
    if (rec.kind === 'fixation') out.tasks.fixation = analyzeFixationTask(rec, raw, geom, cfg);
    if (rec.kind === 'saccade') out.tasks.saccade = analyzeSaccadeTask(rec, raw, geom, cfg);
    if (rec.kind === 'pursuit') out.tasks.pursuit = analyzePursuitTask(rec, raw, geom, cfg);
    if (rec.kind === 'reading') out.tasks.reading = analyzeReadingTask(rec, raw, geom, cfg);
    if (rec.kind === 'search') out.tasks.search = analyzeSearchTask(rec, raw, geom, cfg);
  }
  // Overall quality covers the task periods only: during calibration there is no gaze model
  // yet, so those samples are invalid by construction.
  const tasks = session.tasks || [];
  if (tasks.length && raw?.t?.length) {
    const inTask = (t) => tasks.some((r) => t >= r.tStart && t <= r.tEnd);
    const keep = { t: [], x: [], y: [], v: [], h: [] };
    raw.t.forEach((t, i) => {
      if (!inTask(t)) return;
      for (const k of Object.keys(keep)) keep[k].push(raw[k]?.[i] ?? NaN);
    });
    out.quality.overall = windowQuality(keep, -Infinity, Infinity, geom);
  }
  if (session.sus?.responses) out.sus = { score: susScore(session.sus.responses), responses: session.sus.responses };
  out.flat = flatten(session, out);
  return out;
}

function flatten(session, r) {
  const o = {};
  const put = (k, v, d = 2) => {
    o[k] = typeof v === 'number' ? round(v, d) : v ?? null;
  };
  const p = session.participant || {};
  put('session_id', session.id);
  put('participant_code', p.code);
  put('session_label', p.sessionLabel);
  put('date', session.createdAt);
  put('age', p.age === '' || p.age == null ? null : Number(p.age));
  put('sex', p.sex);
  put('group', p.group);
  put('examiner', p.examiner);
  put('gaze_source', session.setup.source);
  put('completed', session.completed ? 1 : 0);
  put('screen_w_px', r.geometry.width, 0);
  put('screen_h_px', r.geometry.height, 0);
  put('px_per_mm', r.geometry.pxPerMm, 3);
  put('display_measured', session.setup.displayMeasured ? 1 : 0);
  put('distance_cm', r.geometry.distanceMm / 10, 1);
  put('px_per_deg', r.pxPerDeg, 2);
  put('sampling_hz', r.quality.overall?.hz, 1);
  put('data_loss_pct', r.quality.overall?.dataLoss, 1);
  put('head_move_median', r.quality.overall?.headMedian, 3);

  const cal = session.calibration;
  if (cal) {
    put('cal_points', cal.points);
    put('cal_attempts', cal.attempts?.length);
    put('time_to_calibrate_s', cal.timeToCalibrateMs / 1000, 1);
  }
  if (r.calibration) {
    put('cal_accuracy_deg', r.calibration.accuracy);
    put('cal_accuracy_max_deg', r.calibration.accuracyMax);
    put('cal_precision_rms_deg', r.calibration.rms, 3);
    put('cal_precision_sd_deg', r.calibration.sd, 3);
  }

  const fx = r.tasks.fixation?.metrics;
  if (fx) {
    put('fix_bcea68_deg2', fx.bcea68, 3);
    put('fix_bcea95_deg2', fx.bcea95, 3);
    put('fix_sd_x_deg', fx.sdX, 3);
    put('fix_sd_y_deg', fx.sdY, 3);
    put('fix_offset_deg', fx.offset);
    put('fix_within1_pct', fx.within1, 1);
    put('fix_within2_pct', fx.within2, 1);
    put('fix_intrusions', fx.intrusions, 0);
    put('fix_data_loss_pct', fx.dataLoss, 1);
  }

  const sc = r.tasks.saccade;
  if (sc) {
    put('sac_threshold_dps', sc.threshold, 1);
    for (const [b, m] of Object.entries(sc.blocks)) {
      put(`sac_${b}_valid`, m.valid, 0);
      put(`sac_${b}_latency_ms`, m.latencyMean, 1);
      put(`sac_${b}_latency_median_ms`, m.latencyMedian, 1);
      put(`sac_${b}_latency_sd_ms`, m.latencySd, 1);
      put(`sac_${b}_gain`, m.gain, 3);
      put(`sac_${b}_peak_vel_dps`, m.peakVelocity, 1);
      put(`sac_${b}_error_pct`, m.errorRate, 1);
      put(`sac_${b}_final_error_deg`, m.finalError);
      put(`sac_${b}_anticipatory`, m.anticipatory, 0);
      if (b === 'anti') put('sac_anti_corrected_pct', m.correctedErrors, 1);
    }
  }

  for (const c of r.tasks.pursuit?.conditions || []) {
    const k = `pur_${c.id.replace(/-/g, '_')}`;
    put(`${k}_vel_gain`, c.metrics.velocityGain, 3);
    put(`${k}_pos_gain`, c.metrics.positionGain, 3);
    put(`${k}_lag_ms`, c.metrics.lagMs, 1);
    put(`${k}_rmse_deg`, c.metrics.rmse);
    put(`${k}_on_target_pct`, c.metrics.onTarget, 1);
    put(`${k}_cus_per_s`, c.metrics.catchUpRate, 2);
    put(`${k}_data_loss_pct`, c.metrics.dataLoss, 1);
  }

  const rd = r.tasks.reading?.passages || [];
  if (rd.length) {
    const avg = (f) => mean(rd.map((x) => x.metrics[f]));
    put('read_wpm', avg('wpm'), 1);
    put('read_fix_count', avg('fixationCount'), 1);
    put('read_fix_dur_ms', avg('fixationDurationMean'), 1);
    put('read_fix_per_100w', avg('fixationsPer100Words'), 1);
    put('read_regression_pct', avg('regressionRate'), 1);
    put('read_return_sweeps', avg('returnSweeps'), 1);
    put('read_skip_pct', avg('skipRate'), 1);
    put('read_prog_amp_chars', avg('progressiveAmplitudeChars'), 2);
    put('read_comprehension_pct', avg('comprehension'), 1);
    if (rd.length > 1) {
      for (const x of rd) {
        put(`read_${x.passageId}_wpm`, x.metrics.wpm, 1);
        put(`read_${x.passageId}_regression_pct`, x.metrics.regressionRate, 1);
        put(`read_${x.passageId}_fix_dur_ms`, x.metrics.fixationDurationMean, 1);
      }
    }
  }

  const se = r.tasks.search?.metrics;
  if (se) {
    put('search_accuracy_pct', se.accuracy, 1);
    put('search_rt_ms', se.rtMean, 0);
    put('search_slope_ms_per_item', se.slope, 1);
    put('search_ttff_ms', se.ttffMean, 0);
    put('search_fix_before_target', se.fixationsBefore, 2);
    put('search_scanpath_deg', se.scanpathMean, 1);
  }

  if (r.sus) put('sus_score', r.sus.score, 1);
  return o;
}

/** Union of columns over several flattened rows, preserving first-seen order. */
export function toCsv(rows) {
  const cols = [];
  for (const row of rows) for (const k of Object.keys(row)) if (!cols.includes(k)) cols.push(k);
  const cell = (v) => {
    if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
}
