// CSV exports of a recorded session.

import { toCsv } from '../analysis/session.js';
import { Geometry } from './geometry.js';

function windows(session) {
  const w = [];
  if (session.calibration?.tStart != null) w.push(['calibration', session.calibration.tStart, session.calibration.tEnd]);
  for (const r of session.tasks || []) w.push([r.kind, r.tStart, r.tEnd]);
  return w;
}

/** Every gaze sample, with degrees of visual angle and the task it belongs to. */
export function gazeCsv(session) {
  const geom = new Geometry(session.setup.geometry);
  const g = session.gaze;
  const t0 = g.t[0] ?? 0;
  const win = windows(session);
  const lines = ['time_ms,abs_time_ms,x_px,y_px,x_deg,y_deg,valid,head_move,task'];
  for (let i = 0; i < g.t.length; i++) {
    const t = g.t[i];
    const valid = g.v[i] && g.x[i] != null && Number.isFinite(g.x[i]);
    const d = valid ? geom.toDeg(g.x[i], g.y[i]) : null;
    const task = win.find((w) => t >= w[1] && t <= w[2])?.[0] ?? '';
    const h = g.h?.[i];
    lines.push(
      [
        (t - t0).toFixed(1),
        t.toFixed(1),
        valid ? g.x[i] : '',
        valid ? g.y[i] : '',
        d ? d.x.toFixed(3) : '',
        d ? d.y.toFixed(3) : '',
        valid ? 1 : 0,
        h != null && Number.isFinite(h) ? h : '',
        task,
      ].join(','),
    );
  }
  return lines.join('\n');
}

/** Long-format per-trial results (saccade and visual-search trials). */
export function trialsCsv(session, analysis) {
  const code = session.participant?.code ?? '';
  const rows = [];
  for (const t of analysis.tasks.saccade?.trials || []) {
    rows.push({
      participant_code: code,
      session_id: session.id,
      task: 'saccade',
      trial: t.i,
      condition: t.block,
      side: t.side,
      status: t.status,
      correct: t.correct == null ? '' : t.correct ? 1 : 0,
      latency_ms: round(t.latency, 1),
      amplitude_deg: round(t.amplitude, 2),
      gain: round(t.gain, 3),
      peak_velocity_dps: round(t.peakVelocity, 1),
      duration_ms: round(t.duration, 1),
      corrected: t.corrected == null ? '' : t.corrected ? 1 : 0,
      final_error_deg: round(t.finalError, 2),
    });
  }
  for (const t of analysis.tasks.search?.trials || []) {
    rows.push({
      participant_code: code,
      session_id: session.id,
      task: 'search',
      trial: t.i,
      condition: `set${t.setSize}`,
      practice: t.practice ? 1 : 0,
      correct: t.correct ? 1 : 0,
      rt_ms: round(t.rt, 0),
      ttff_ms: round(t.ttff, 0),
      fixations_before_target: t.fixationsBefore,
      fixations: t.fixations,
      scanpath_deg: round(t.scanpath, 1),
      timeout: t.timeout ? 1 : 0,
    });
  }
  return toCsv(rows);
}

function round(v, d) {
  return Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : '';
}
