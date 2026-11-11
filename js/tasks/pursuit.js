// Smooth pursuit: a target moving sinusoidally, θ(t) = A·cos(2πf·t), horizontally or
// vertically. Starting at the turning point means the target begins at rest.

import { STAGE_BG, driftCheck, fitAmplitude } from './common.js';

export const PURSUIT_CONDITIONS = {
  'h-slow': { axis: 'h', freq: 0.25, cycles: 3, label: 'Horizontal, 0.25 Hz' },
  'h-fast': { axis: 'h', freq: 0.5, cycles: 5, label: 'Horizontal, 0.5 Hz' },
  'v-slow': { axis: 'v', freq: 0.25, cycles: 3, label: 'Vertical, 0.25 Hz' },
};

export async function runPursuit(ctx) {
  const { stage, geom, bus, settings } = ctx;
  const cfg = settings.tasks.pursuit;
  const ids = cfg.conditions.filter((id) => PURSUIT_CONDITIONS[id]);
  const ampH = fitAmplitude(cfg.amplitudeDeg, geom.halfField.x);
  const ampV = fitAmplitude(cfg.amplitudeDeg, geom.halfField.y, 0.75);
  const dotPx = Math.max(12, 0.5 * geom.pxPerDeg);
  const distractors = cfg.distractors
    ? [geom.toPx(0.6 * ampH, -0.6 * ampV), geom.toPx(0.6 * ampH, 0.6 * ampV), geom.toPx(-0.6 * ampH, 0.6 * ampV)]
    : [];
  stage.setBackground(STAGE_BG);
  const tStart = performance.now();
  await stage.instructions(
    'Smooth pursuit',
    `<p>A dot will move back and forth. <b>Follow it smoothly</b> with your eyes, keeping your head still.</p>
     ${distractors.length ? '<p>Ignore the grey dots that do not move.</p>' : ''}<p>${ids.length} short runs.</p>`,
  );

  const conditions = [];
  for (const id of ids) {
    const c = PURSUIT_CONDITIONS[id];
    const drift = await driftCheck(ctx);
    const A = c.axis === 'h' ? ampH : ampV;
    const w = 2 * Math.PI * c.freq;
    let t0 = Infinity;
    const pos = (t) => {
      const th = A * Math.cos(w * Math.max(0, (t - t0) / 1000));
      return c.axis === 'h' ? geom.toPx(th, 0) : geom.toPx(0, th);
    };
    const draw = (p) => {
      stage.clear();
      for (const d of distractors) stage.dot(d.x, d.y, dotPx, '#8a8a8a');
      stage.target(p.x, p.y, dotPx * 1.2);
    };

    draw(pos(0));
    bus.set({ kind: 'pursuit', pos });
    await stage.sleep(1000);

    t0 = await stage.frame();
    const durationMs = (c.cycles / c.freq) * 1000;
    const trace = { t: [], x: [], y: [] };
    let ts = t0;
    while (ts - t0 < durationMs) {
      const p = pos(ts);
      draw(p);
      trace.t.push(Math.round(ts * 10) / 10);
      trace.x.push(Math.round(p.x * 10) / 10);
      trace.y.push(Math.round(p.y * 10) / 10);
      ts = await stage.frame();
    }
    conditions.push({ id, ...c, ampDeg: A, t0, t1: ts, drift, trace });
  }
  stage.clear();
  bus.clear();
  return { kind: 'pursuit', tStart, tEnd: performance.now(), conditions, params: { amplitudeDeg: cfg.amplitudeDeg, distractors: !!cfg.distractors } };
}
