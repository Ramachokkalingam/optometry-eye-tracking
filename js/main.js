// App controller: hash routing between screens and the recording flow
// (setup → camera check → fullscreen calibration and tasks → questionnaire → report).

import { analyzeSession, toCsv } from './analysis/session.js';
import { gazeCsv, trialsCsv } from './core/export.js';
import { DEFAULT_PX_PER_MM, Geometry } from './core/geometry.js';
import { GazeLog } from './core/log.js';
import { download, getSession, loadSettings, newId, saveSession } from './core/store.js';
import { MouseSource } from './gaze/mouse.js';
import { SimulatedSource } from './gaze/simulated.js';
import { WebcamSource } from './gaze/webcam.js';
import { bus } from './stage/bus.js';
import { Stage, StageAbort } from './stage/stage.js';
import { runCalibration } from './tasks/calibration.js';
import { runFixation } from './tasks/fixation.js';
import { runPursuit } from './tasks/pursuit.js';
import { runReading } from './tasks/reading.js';
import { runSaccades } from './tasks/saccade.js';
import { runSearch } from './tasks/search.js';
import { renderCameraCheck } from './ui/camera.js';
import { esc, fileSlug, setView, toast } from './ui/dom.js';
import { APP_VERSION, reportHtml } from './ui/report.js';
import { renderSessions, withRevivedGaze } from './ui/sessions.js';
import { renderSettings } from './ui/settings.js';
import { renderSetup } from './ui/setup.js';
import { renderSus } from './ui/sus.js';
import { renderValidation } from './ui/validation.js';

const TASK_ORDER = [
  ['fixation', runFixation],
  ['saccade', runSaccades],
  ['pursuit', runPursuit],
  ['reading', runReading],
  ['search', runSearch],
];

const view = document.getElementById('view');
const stage = new Stage(document.getElementById('stage'));
let busy = false;

// ---- Recording flow ------------------------------------------------------------

async function startSession(input) {
  const settings = loadSettings();
  for (const [k] of TASK_ORDER) settings.tasks[k].enabled = !!input.tasks[k];
  if (input.passages?.length) settings.tasks.reading.passages = input.passages;

  const session = {
    id: newId(),
    version: APP_VERSION,
    createdAt: new Date().toISOString(),
    participant: input.participant,
    consent: input.consent,
    setup: { source: input.source },
    settingsSnapshot: settings,
    analysisSettings: settings.analysis,
    calibration: null,
    tasks: [],
    completed: false,
  };

  let geom = null;
  let source;
  if (input.source === 'webcam') {
    source = new WebcamSource();
    busy = true;
    const go = await renderCameraCheck(view, source, settings);
    busy = false;
    if (!go) {
      source.stop();
      go('#/new');
      return;
    }
  } else if (input.source === 'sim') {
    source = new SimulatedSource(bus, () => geom);
    await source.init();
  } else {
    source = new MouseSource();
    await source.init();
  }

  busy = true;
  setView(view, '<section class="panel"><p class="lede">Session running in fullscreen. Press <kbd>Esc</kbd> to stop.</p></section>');
  const log = new GazeLog();
  const t0 = performance.now();
  let error = null;
  try {
    await stage.enter();
    stage.autoAdvanceMs = input.source === 'sim' ? 1200 : 0;
    stage.alwaysShowCursor = input.source === 'mouse';
    geom = new Geometry({
      pxPerMm: settings.display.pxPerMm || DEFAULT_PX_PER_MM,
      distanceMm: settings.display.distanceCm * 10,
      width: stage.width,
      height: stage.height,
    });
    session.setup = {
      ...session.setup,
      geometry: geom.toJSON(),
      displayMeasured: !!settings.display.pxPerMm,
      fullscreen: stage.usingFullscreen,
      camera: source.camera ?? null,
      devicePixelRatio: window.devicePixelRatio,
      userAgent: navigator.userAgent,
    };
    log.attach(source);
    log.start();
    const ctx = { stage, source, bus, geom, settings };
    const calStart = performance.now();
    session.calibration = await runCalibration(ctx);
    session.calibration.tStart = calStart;
    session.calibration.tEnd = performance.now();
    for (const [kind, run] of TASK_ORDER) {
      if (!settings.tasks[kind].enabled) continue;
      session.tasks.push(await run(ctx));
    }
    session.completed = true;
  } catch (e) {
    if (!(e instanceof StageAbort)) {
      console.error(e);
      error = e;
    }
  } finally {
    log.stop();
    log.detach();
    stage.exit();
    source.stop();
    bus.clear();
    busy = false;
  }
  session.durationMs = performance.now() - t0;
  session.gaze = log.data;

  if (!session.calibration) {
    toast(error ? `Session failed: ${error.message}` : 'Session stopped before calibration was accepted — nothing was saved.', 6000);
    go('#/new');
    return;
  }
  if (error) toast(`A task failed (${error.message}). Completed tasks were saved.`, 6000);
  if (session.completed && input.sus) {
    busy = true;
    const sus = await renderSus(view, { auto: input.source === 'sim' });
    busy = false;
    if (sus) session.sus = sus;
  }
  const analysis = analyzeSession(withRevivedGaze(session));
  session.summary = { calAccuracy: analysis.calibration?.accuracy ?? null };
  await saveSession(session);
  go(`#/report/${session.id}`);
}

function startDemo() {
  startSession({
    participant: { code: `DEMO-${Math.random().toString(36).slice(2, 6).toUpperCase()}`, sessionLabel: 'Pilot', age: '', sex: '', group: 'Simulation', examiner: '', notes: '' },
    source: 'sim',
    tasks: { fixation: true, saccade: true, pursuit: true, reading: true, search: true },
    passages: ['moderate'],
    sus: true,
    consent: null,
  });
}

// ---- Report --------------------------------------------------------------------

async function showReport(id) {
  const session = await getSession(id);
  if (!session) {
    setView(view, `<section class="panel"><h1>Session not found</h1><p><a href="#/sessions">Back to sessions</a></p></section>`);
    return;
  }
  const analysis = analyzeSession(withRevivedGaze(session));
  setView(view, reportHtml(session, analysis));
  document.title = `${session.participant?.code ?? 'Report'} — Accessible Eye Tracker`;
  const base = `${fileSlug(session.participant?.code)}_${session.id}`;
  const act = {
    print: () => window.print(),
    json: () => download(`session_${base}.json`, JSON.stringify(session), 'application/json'),
    gaze: () => download(`gaze_${base}.csv`, gazeCsv(session), 'text/csv'),
    trials: () => download(`trials_${base}.csv`, trialsCsv(session, analysis), 'text/csv'),
    metrics: () => download(`metrics_${base}.csv`, toCsv([analysis.flat]), 'text/csv'),
    reanalyse: async () => {
      session.analysisSettings = loadSettings().analysis;
      const a = analyzeSession(withRevivedGaze(session));
      session.summary = { calAccuracy: a.calibration?.accuracy ?? null };
      await saveSession(session);
      toast('Re-analysed with the current analysis settings.');
      showReport(id);
    },
  };
  view.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => act[b.dataset.act]?.()));
}

// ---- Routing -------------------------------------------------------------------

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

async function route() {
  if (busy) return;
  const [, name = 'sessions', arg] = location.hash.match(/^#\/([a-z]+)(?:\/(.+))?$/) || [];
  document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === name));
  document.title = 'Accessible Eye Tracker';
  try {
    if (name === 'new') renderSetup(view, { settings: loadSettings(), onStart: startSession });
    else if (name === 'settings') renderSettings(view, { settings: loadSettings() });
    else if (name === 'validation') await renderValidation(view);
    else if (name === 'report' && arg) await showReport(decodeURIComponent(arg));
    else await renderSessions(view, { onDemo: startDemo });
  } catch (e) {
    console.error(e);
    setView(view, `<section class="panel"><h1>Something went wrong</h1><p class="error-text">${esc(e.message)}</p></section>`);
  }
}

window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', (e) => {
  if (busy) e.preventDefault();
});
route();
