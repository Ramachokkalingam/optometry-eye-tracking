// Prosaccade and antisaccade blocks (step paradigm).
// Each trial: central fixation for a random foreperiod, then the fixation target is
// replaced by a letter at ±A° horizontally. Prosaccade: look at the letter.
// Antisaccade: look at the mirror position on the other side.

import { shuffle } from '../core/stats.js';
import { STAGE_BG, driftCheck, fitAmplitude, targetSize } from './common.js';

const LETTERS = 'ABDEHKMNRSXZ';

function balancedSides(n) {
  const sides = [];
  for (let i = 0; i < n; i++) sides.push(i % 2 ? 1 : -1);
  return shuffle(sides);
}

export async function runSaccades(ctx) {
  const { stage, geom, bus, settings } = ctx;
  const cfg = settings.tasks.saccade;
  const amp = fitAmplitude(cfg.amplitudeDeg, geom.halfField.x);
  const letterPx = Math.max(16, 1.0 * geom.pxPerDeg);
  const trials = [];
  const drifts = [];
  stage.setBackground(STAGE_BG);
  const tStart = performance.now();

  const blocks = [
    {
      block: 'pro',
      n: cfg.proTrials,
      title: 'Saccades — look at the letter',
      text: `<p>Look at the centre target. When a <b>letter</b> appears to the left or right, move your eyes to it <b>as quickly as you can</b>.</p><p>Then return to the centre when the target comes back.</p>`,
    },
    {
      block: 'anti',
      n: cfg.antiTrials,
      title: 'Antisaccades — look the opposite way',
      text: `<p>This time, when a letter appears, look <b>away from it</b> — to the same distance on the <b>opposite side</b> of the screen.</p><p>Do not look at the letter. Be as quick and accurate as you can.</p>`,
    },
  ].filter((b) => b.n > 0);

  for (const b of blocks) {
    await stage.instructions(b.title, b.text);
    drifts.push(await driftCheck(ctx));
    const sides = balancedSides(b.n);
    for (let i = 0; i < b.n; i++) {
      const center = { x: geom.cx, y: geom.cy };
      stage.clear();
      stage.target(center.x, center.y, targetSize(ctx));
      bus.set({ kind: 'point', ...center });
      await stage.sleep(1000 + Math.random() * 800);

      const side = sides[i];
      const target = geom.toPx(side * amp, 0);
      const goal = b.block === 'pro' ? target : geom.toPx(-side * amp, 0);
      const ch = LETTERS[Math.floor(Math.random() * LETTERS.length)];
      // Draw inside the frame callback so the logged onset is the frame that shows the letter.
      const onset = await stage.frame();
      stage.clear();
      stage.letter(target.x, target.y, ch, letterPx);
      const drawn = bus.set({ kind: 'point', x: target.x, y: target.y, anti: b.block === 'anti', goalX: goal.x, goalY: goal.y }).t;
      await stage.sleep(cfg.targetMs);
      trials.push({ i: trials.length, block: b.block, side, letter: ch, onset, drawn, offset: performance.now(), center, target, goal });
    }
  }
  stage.clear();
  bus.clear();
  return {
    kind: 'saccade',
    tStart,
    tEnd: performance.now(),
    trials,
    drift: drifts,
    params: { amplitudeDeg: amp, targetMs: cfg.targetMs, proTrials: cfg.proTrials, antiTrials: cfg.antiTrials },
  };
}
