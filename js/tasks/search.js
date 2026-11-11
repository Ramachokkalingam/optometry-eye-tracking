// Visual search: find the T among rotated Ls and click it. Set size varies across trials,
// so the RT × set-size slope indexes the efficiency of serial attentional search.

import { round, shuffle } from '../core/stats.js';
import { STAGE_BG, driftCheck } from './common.js';

function layoutItems(geom, n) {
  const hx = Math.min(12, 0.8 * geom.halfField.x);
  const hy = Math.min(8, 0.75 * geom.halfField.y);
  let cell = 3.5;
  let cols;
  let rows;
  for (;;) {
    cols = Math.floor((2 * hx) / cell);
    rows = Math.floor((2 * hy) / cell);
    if (cols * rows - 1 >= n || cell < 1.6) break;
    cell *= 0.9;
  }
  const ox = -(cols * cell) / 2;
  const oy = -(rows * cell) / 2;
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = ox + cell * (c + 0.5);
      const y = oy + cell * (r + 0.5);
      if (Math.abs(x) < cell / 2 && Math.abs(y) < cell / 2) continue; // keep the fixation point clear
      cells.push({ x, y });
    }
  }
  return shuffle(cells)
    .slice(0, n)
    .map((c) => {
      const p = geom.toPx(c.x + (Math.random() - 0.5) * 0.4 * cell, c.y + (Math.random() - 0.5) * 0.4 * cell);
      return { x: round(p.x, 1), y: round(p.y, 1), rot: [0, 90, 180, 270][Math.floor(Math.random() * 4)] };
    });
}

export async function runSearch(ctx) {
  const { stage, geom, bus, settings } = ctx;
  const cfg = settings.tasks.search;
  const pxd = geom.pxPerDeg;
  const plan = [
    { setSize: cfg.setSizes[0], practice: true },
    ...shuffle(cfg.setSizes.flatMap((n) => Array.from({ length: cfg.reps }, () => ({ setSize: n, practice: false })))),
  ];
  stage.setBackground(STAGE_BG);
  await stage.instructions(
    'Visual search',
    `<p>Each screen shows several letters <b>L</b> and one letter <b>T</b>. Letters may be rotated.</p>
     <p>Find the <b>T</b> and <b>click it</b> with the mouse as quickly as you can. The first screen is practice.</p>`,
  );
  const drift = await driftCheck(ctx);
  const tStart = performance.now();
  const trials = [];
  for (const [i, tr] of plan.entries()) {
    stage.cursor(false);
    stage.clear();
    stage.cross(geom.cx, geom.cy, 0.8 * pxd, '#111', 3);
    bus.set({ kind: 'point', x: geom.cx, y: geom.cy });
    await stage.sleep(700);

    const items = layoutItems(geom, tr.setSize);
    const targetIndex = Math.floor(Math.random() * items.length);
    const size = Math.max(16, 1.0 * pxd);
    const root = stage.html(`<svg class="search-field" width="${stage.width}" height="${stage.height}" viewBox="0 0 ${stage.width} ${stage.height}">
      ${items
        .map(
          (it, k) =>
            `<text x="${it.x}" y="${it.y}" font-size="${size}" transform="rotate(${it.rot} ${it.x} ${it.y})">${k === targetIndex ? 'T' : 'L'}</text>`,
        )
        .join('')}
    </svg>`);
    let respond;
    const responded = new Promise((r) => (respond = r));
    root.querySelector('svg').addEventListener('pointerdown', (e) => {
      let best = -1;
      let bestD = Infinity;
      items.forEach((it, k) => {
        const d = Math.hypot(it.x - e.clientX, it.y - e.clientY);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      });
      if (bestD <= 1.5 * pxd) respond({ k: best, t: e.timeStamp });
    });
    const onset = await stage.frame();
    stage.clear();
    stage.cursor(true);
    bus.set({ kind: 'search', items, targetIndex, respond: (k) => respond({ k, t: performance.now() }) });
    const timeout = stage.sleep(cfg.timeoutMs).then(() => ({ k: null, t: performance.now(), timeout: true }));
    const res = await stage.waitFor(Promise.race([responded, timeout]));
    stage.clearHtml();
    stage.cursor(false);
    trials.push({
      i,
      practice: tr.practice,
      setSize: tr.setSize,
      onset,
      rt: res.t - onset,
      items,
      targetIndex,
      clicked: res.k,
      correct: res.k === targetIndex,
      timeout: !!res.timeout,
    });
    bus.clear();
    stage.clear();
    await stage.sleep(300);
  }
  return { kind: 'search', tStart, tEnd: performance.now(), trials, drift, params: { setSizes: cfg.setSizes, reps: cfg.reps } };
}
