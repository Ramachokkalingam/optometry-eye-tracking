import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adaptiveThreshold, detectFixations, detectSaccades, intervalSpeeds, smooth, toSeries } from '../js/analysis/signal.js';
import { mean, sd } from '../js/core/stats.js';
import { geom, mulberry32, raw, saccadePos, times } from './helpers.js';

test('I-VT finds 10° saccades at 30 Hz with sub-frame onset estimates', () => {
  const g = geom();
  const rng = mulberry32(11);
  const errs = [];
  const amps = [];
  for (let k = 0; k < 120; k++) {
    const onset = 1000 + rng() * 33;
    const ts = times(0, 2200, 30, rng);
    const r = raw(ts, (t) => saccadePos(t, onset, { x: 0, y: 0 }, { x: 10, y: 0 }), g, rng, 0.3);
    const s = toSeries(r, g);
    const sacs = detectSaccades(s, { threshold: 30, minAmplitude: 1 });
    const main = sacs.filter((x) => x.amplitude > 5);
    assert.equal(main.length, 1, `trial ${k}: ${main.length} large saccades`);
    // Noise can cross a fixed 30 °/s threshold at webcam rates; such events stay small,
    // below the 1.5° minimum the saccade-task analysis requires of a primary saccade.
    assert.ok(sacs.every((x) => x === main[0] || x.amplitude < 1.5), `trial ${k}: large spurious event`);
    errs.push(main[0].onset - onset);
    amps.push(main[0].amplitude);
  }
  assert.ok(Math.abs(mean(errs)) < 8, `onset bias ${mean(errs).toFixed(1)} ms`);
  assert.ok(sd(errs) < 14, `onset SD ${sd(errs).toFixed(1)} ms`);
  assert.ok(Math.abs(mean(amps) - 10) < 0.5, `amplitude ${mean(amps).toFixed(2)}`);
});

test('saccade amplitude is not truncated when noise raises the threshold', () => {
  const g = geom();
  const rng = mulberry32(13);
  const amps = [];
  for (let k = 0; k < 150; k++) {
    const onset = 1000 + rng() * 33;
    const r = raw(times(0, 2000, 30, rng), (t) => saccadePos(t, onset, { x: 0, y: 0 }, { x: 9.3, y: 0 }), g, rng, 0.35);
    const main = detectSaccades(toSeries(r, g), { threshold: 60, minAmplitude: 1 }).filter((x) => x.amplitude > 4);
    assert.equal(main.length, 1, `trial ${k}`);
    amps.push(main[0].amplitude);
  }
  assert.ok(Math.abs(mean(amps) / 9.3 - 1) < 0.04, `mean amplitude ${mean(amps).toFixed(2)} for 9.3°`);
});

test('adaptive threshold never drops below the floor and rises with noise', () => {
  const g = geom();
  const rng = mulberry32(5);
  const quiet = toSeries(raw(times(0, 5000, 30, rng), () => ({ x: 0, y: 0 }), g, rng, 0.1), g);
  const noisy = toSeries(raw(times(0, 5000, 30, rng), () => ({ x: 0, y: 0 }), g, rng, 1.2), g);
  const a = adaptiveThreshold(intervalSpeeds(smooth(quiet)), { floor: 30 });
  const b = adaptiveThreshold(intervalSpeeds(smooth(noisy)), { floor: 30 });
  assert.equal(a, 30);
  assert.ok(b > 40, `noisy threshold ${b.toFixed(1)}`);
});

test('I-DT recovers a sequence of fixations', () => {
  const g = geom();
  const rng = mulberry32(9);
  const plan = [
    { t0: 0, t1: 250, x: -8 },
    { t0: 280, t1: 520, x: -5 },
    { t0: 550, t1: 800, x: -2 },
    { t0: 830, t1: 1100, x: 1 },
    { t0: 1130, t1: 1400, x: 4 },
  ];
  const at = (t) => plan.find((p) => t >= p.t0 && t < p.t1 + 30);
  const r = raw(times(0, 1400, 30, rng), (t) => ({ x: at(t)?.x ?? 0, y: 0 }), g, rng, 0.25);
  const fix = detectFixations(toSeries(r, g), { dispersion: 1.5, minDuration: 100 });
  assert.equal(fix.length, plan.length);
  fix.forEach((f, i) => assert.ok(Math.abs(f.x - plan[i].x) < 0.5, `fixation ${i} at ${f.x.toFixed(2)}`));
});
