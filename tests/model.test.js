import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gauss } from '../js/core/stats.js';
import { GazeModel } from '../js/gaze/model.js';
import { calibrationLayout } from '../js/tasks/calibration.js';
import { geom, mulberry32 } from './helpers.js';

// A plausible eye: iris offset is a mildly non-linear function of gaze angle, with noise.
function features(gx, gy, rng, noise = 0.003) {
  const ex = 0.02 * gx + 0.00015 * gx * gx * Math.sign(gx) + noise * gauss(rng);
  const ey = 0.012 * gy + 0.0001 * gx * gy + noise * gauss(rng);
  const lookH = 0.03 * gx + 0.05 * gauss(rng);
  const lookV = -0.03 * gy + 0.05 * gauss(rng);
  const open = 0.28 - 0.004 * gy + 0.01 * gauss(rng);
  return [ex, ey, lookH, lookV, 0.01 * gauss(rng), 0.01 * gauss(rng), 0.002 * gauss(rng), 0.002 * gauss(rng), open];
}

test('gaze model recovers screen position on unseen points to well under a degree', () => {
  const g = geom();
  const rng = mulberry32(3);
  const samples = [];
  calibrationLayout(9, g.width, g.height).forEach((p, k) => {
    const d = g.toDeg(p.x, p.y);
    for (let i = 0; i < 30; i++) samples.push({ f: features(d.x, d.y, rng), x: p.x, y: p.y, target: k });
  });
  const model = GazeModel.fit(samples);
  assert.ok(model.lambda > 0);

  const errors = [[0.5, 0.5], [0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]].map(([fx, fy]) => {
    const t = { x: fx * g.width, y: fy * g.height };
    const d = g.toDeg(t.x, t.y);
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < 30; i++) {
      const p = model.predict(features(d.x, d.y, rng));
      sx += p.x / 30;
      sy += p.y / 30;
    }
    return g.angle(sx, sy, t.x, t.y);
  });
  const mean = errors.reduce((a, b) => a + b, 0) / errors.length;
  assert.ok(mean < 0.6, `mean validation error ${mean.toFixed(2)}°`);

  const restored = new GazeModel(JSON.parse(JSON.stringify(model.toJSON())));
  const f = features(5, 3, rng, 0);
  assert.deepEqual(restored.predict(f), model.predict(f));
});
