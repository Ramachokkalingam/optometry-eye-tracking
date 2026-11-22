// Session list: open reports, export every session's metrics as one CSV, import/delete.

import { qualityLabel } from '../analysis/calibration.js';
import { analyzeSession, toCsv } from '../analysis/session.js';
import { reviveGaze } from '../core/log.js';
import { deleteSession, download, listSessions, saveSession, storage } from '../core/store.js';
import { SOURCE_LABELS, esc, fmt, formatDate, setView, toast } from './dom.js';

export function withRevivedGaze(session) {
  return { ...session, gaze: reviveGaze(session.gaze) };
}

export async function renderSessions(view, { onDemo }) {
  const sessions = (await listSessions()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const rows = sessions.map((s) => {
    let acc = NaN;
    try {
      acc = s.summary?.calAccuracy ?? NaN;
    } catch {
      // older record
    }
    const q = qualityLabel(acc);
    return `<tr>
      <td>${esc(formatDate(s.createdAt))}</td>
      <td><b>${esc(s.participant?.code)}</b></td>
      <td>${esc(s.participant?.sessionLabel ?? '')}</td>
      <td>${esc(SOURCE_LABELS[s.setup?.source] ?? s.setup?.source)}</td>
      <td>${Number.isFinite(acc) ? `${fmt(acc, 2)}° <span class="dot dot--${q}" title="${q}"></span>` : '–'}</td>
      <td>${(s.tasks || []).length}${s.completed ? '' : ' <span class="tag">incomplete</span>'}</td>
      <td class="row-actions">
        <a class="btn btn-sm" href="#/report/${encodeURIComponent(s.id)}">Report</a>
        <button class="btn btn-sm btn-ghost" data-del="${esc(s.id)}" aria-label="Delete session ${esc(s.participant?.code)}">Delete</button>
      </td>
    </tr>`;
  });

  setView(
    view,
    `<section class="panel">
      <header class="panel-head panel-head--row">
        <div>
          <h1>Sessions</h1>
          <p class="lede">${sessions.length} recorded in this browser.${storage.persistent ? '' : ' <b>Storage is unavailable — sessions will be lost when the page closes. Export them.</b>'}</p>
        </div>
        <div class="head-actions">
          <label class="btn">Import JSON<input type="file" accept="application/json,.json" multiple hidden data-act="import"></label>
          <button class="btn" data-act="export" ${sessions.length ? '' : 'disabled'}>Export all metrics (CSV)</button>
          <a class="btn btn-primary" href="#/new">New session</a>
        </div>
      </header>
      ${
        sessions.length
          ? `<div class="table-wrap"><table class="list">
              <thead><tr><th>Date</th><th>Participant</th><th>Session</th><th>Source</th><th>Accuracy</th><th>Tasks</th><th><span class="sr-only">Actions</span></th></tr></thead>
              <tbody>${rows.join('')}</tbody></table></div>`
          : `<div class="empty">
              <h2>No sessions yet</h2>
              <p>Start with the screen measurement in <a href="#/settings">Settings</a>, then record a participant with <b>New session</b>.</p>
              <p>To see the whole pipeline first, run a simulated participant: it goes through every task on its own (about 7 minutes) and produces a full report.</p>
              <button class="btn btn-primary" data-act="demo">Run simulated demo</button>
            </div>`
      }
    </section>`,
  );

  view.querySelector('[data-act=demo]')?.addEventListener('click', onDemo);
  view.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      const s = sessions.find((x) => x.id === b.dataset.del);
      if (!confirm(`Delete session ${s.participant?.code} (${formatDate(s.createdAt)})? This cannot be undone. Export it first if you need the data.`)) return;
      await deleteSession(s.id);
      renderSessions(view, { onDemo });
    }),
  );
  view.querySelector('[data-act=export]')?.addEventListener('click', () => {
    const rows = sessions.map((s) => analyzeSession(withRevivedGaze(s)).flat);
    download(`metrics-all-sessions-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows), 'text/csv');
  });
  view.querySelector('[data-act=import]').addEventListener('change', async (e) => {
    let n = 0;
    for (const file of e.target.files) {
      try {
        const s = JSON.parse(await file.text());
        if (!s.id || !s.setup?.geometry || !s.gaze?.t) throw new Error('not a session file');
        await saveSession(s);
        n++;
      } catch (err) {
        toast(`${file.name}: ${err.message}`);
      }
    }
    if (n) toast(`Imported ${n} session${n > 1 ? 's' : ''}.`);
    renderSessions(view, { onDemo });
  });
}
