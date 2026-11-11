// Reading: silent reading of a passage (Space when finished), then comprehension questions.
// Word boxes are measured from the rendered page so fixations can be mapped onto the text.

import { round } from '../core/stats.js';
import { PASSAGES, words as splitWords } from '../content/passages.js';
import { escapeHtml } from '../stage/stage.js';
import { STAGE_BG, driftCheck, targetSize } from './common.js';

const PAGE_BG = '#f7f7f5';

function layoutPassage(stage, geom, passage, fontDeg) {
  const maxW = Math.min(0.84 * stage.width, 34 * geom.pxPerDeg);
  const markup = splitWords(passage.text)
    .map((w) => `<span class="w">${escapeHtml(w)}</span>`)
    .join(' ');
  const root = stage.html(`<div class="reading-page"><div class="reading-text" style="visibility:hidden;max-width:${maxW}px">${markup}</div></div>`);
  const txt = root.querySelector('.reading-text');
  let fontPx = Math.max(14, fontDeg * geom.pxPerDeg);
  for (let k = 0; k < 40; k++) {
    txt.style.fontSize = `${fontPx}px`;
    if (txt.getBoundingClientRect().height <= 0.84 * stage.height || fontPx <= 14) break;
    fontPx *= 0.95;
  }

  const words = [];
  const lines = [];
  let lastTop = null;
  for (const span of txt.querySelectorAll('.w')) {
    const r = span.getBoundingClientRect();
    if (lastTop === null || r.top - lastTop > r.height * 0.5) {
      lines.push({ x0: r.left, x1: r.right, top: r.top, bottom: r.bottom });
      lastTop = r.top;
    }
    const L = lines[lines.length - 1];
    L.x0 = Math.min(L.x0, r.left);
    L.x1 = Math.max(L.x1, r.right);
    L.bottom = Math.max(L.bottom, r.bottom);
    words.push({ text: span.textContent, x: round(r.left, 1), y: round(r.top, 1), w: round(r.width, 1), h: round(r.height, 1), line: lines.length - 1 });
  }
  const chars = words.reduce((a, w) => a + w.text.length, 0);
  const charPx = words.reduce((a, w) => a + w.w, 0) / Math.max(1, chars);
  return {
    textEl: txt,
    layout: {
      words,
      lines: lines.map((l) => ({ x0: round(l.x0, 1), x1: round(l.x1, 1), top: round(l.top, 1), bottom: round(l.bottom, 1) })),
      charPx: round(charPx, 2),
      fontPx: round(fontPx, 1),
    },
  };
}

async function askQuestions(ctx, passage) {
  const { stage, bus } = ctx;
  stage.cursor(true);
  const qs = passage.questions;
  const root = stage.html(`<form class="stage-card stage-card--wide questions">
    <h2>Questions</h2>
    ${qs
      .map(
        (q, i) => `<fieldset><legend>${i + 1}. ${escapeHtml(q.q)}</legend>
        ${q.options.map((o, j) => `<label><input type="radio" name="q${i}" value="${j}"> ${escapeHtml(o)}</label>`).join('')}
      </fieldset>`,
      )
      .join('')}
    <button type="submit" class="btn btn-primary" disabled>Continue</button>
  </form>`);
  const form = root.querySelector('form');
  const btn = form.querySelector('button');
  const chosen = (i) => form.querySelector(`input[name=q${i}]:checked`);
  form.addEventListener('change', () => (btn.disabled = qs.some((_, i) => !chosen(i))));
  const answers = await stage.waitFor(
    new Promise((resolve) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        resolve(qs.map((_, i) => Number(chosen(i).value)));
      });
      bus.set({ kind: 'questions', questions: qs, answer: resolve });
    }),
  );
  stage.clearHtml();
  stage.cursor(false);
  return answers.map((c, i) => ({ q: i, chosen: c, correct: c === qs[i].answer }));
}

export async function runReading(ctx) {
  const { stage, geom, bus, settings } = ctx;
  const cfg = settings.tasks.reading;
  const list = cfg.passages.map((id) => PASSAGES.find((p) => p.id === id)).filter(Boolean);
  stage.setBackground(STAGE_BG);
  const tStart = performance.now();
  await stage.instructions(
    'Reading',
    `<p>A short passage will appear. Read it <b>silently</b>, once, at your normal pace.</p>
     <p>Press <kbd>Space</kbd> as soon as you have finished.${cfg.questions ? ' A few questions follow.' : ''}</p>`,
  );
  const passages = [];
  for (const p of list) {
    const drift = await driftCheck(ctx);
    stage.setBackground(PAGE_BG);
    stage.clear();
    const { textEl, layout } = layoutPassage(stage, geom, p, cfg.fontDeg);
    const first = layout.words[0];
    const marker = { x: first.x + first.w * 0.4, y: first.y + first.h / 2 };
    stage.target(marker.x, marker.y, targetSize(ctx));
    bus.set({ kind: 'point', ...marker });
    await stage.sleep(900);

    const shown = await stage.frame();
    stage.clear();
    textEl.style.visibility = 'visible';
    let finish;
    const finished = new Promise((r) => (finish = r));
    bus.set({ kind: 'reading', words: layout.words, finish });
    await stage.waitKeyOr([' '], finished);
    const tEnd = performance.now();
    stage.clearHtml();
    bus.clear();
    stage.setBackground(STAGE_BG);
    stage.clear();
    const answers = cfg.questions ? await askQuestions(ctx, p) : [];
    passages.push({ passageId: p.id, title: p.title, level: p.level, tStart: shown, tEnd, layout, answers, drift });
  }
  return { kind: 'reading', tStart, tEnd: performance.now(), passages, params: { fontDeg: cfg.fontDeg } };
}
