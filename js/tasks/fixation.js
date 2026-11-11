// Fixation stability: steady fixation on a central target.

import { STAGE_BG, driftCheck, targetSize } from './common.js';

export async function runFixation(ctx) {
  const { stage, geom, bus, settings } = ctx;
  const durationMs = settings.tasks.fixation.durationS * 1000;
  stage.setBackground(STAGE_BG);
  await stage.instructions(
    'Fixation stability',
    `<p>Look steadily at the centre of the target for <b>${settings.tasks.fixation.durationS} seconds</b>.</p><p>Keep your head still and try not to blink more than you need to.</p>`,
  );
  const drift = await driftCheck(ctx);
  const target = { x: geom.cx, y: geom.cy };
  stage.clear();
  stage.target(target.x, target.y, targetSize(ctx));
  bus.set({ kind: 'point', ...target });
  const tStart = await stage.frame();
  await stage.sleep(durationMs);
  const tEnd = performance.now();
  bus.clear();
  return { kind: 'fixation', tStart, tEnd, target, drift, params: { durationMs, settleMs: 500 } };
}
