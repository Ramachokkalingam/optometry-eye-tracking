// Settings: display measurement (credit-card method), viewing distance, calibration,
// task parameters and analysis thresholds.

import { DEFAULT_SETTINGS, saveSettings } from '../core/store.js';
import { PURSUIT_CONDITIONS } from '../tasks/pursuit.js';
import { esc, setView, toast } from './dom.js';

const CARD_W_MM = 85.6;
const CARD_H_MM = 53.98;

function num(name, label, value, { min, max, step = 1, unit = '', hint = '' } = {}) {
  return `<label class="field">${esc(label)}
    <span class="with-unit"><input type="number" name="${name}" value="${value}" min="${min}" max="${max}" step="${step}">${unit ? `<span>${esc(unit)}</span>` : ''}</span>
    ${hint ? `<small>${hint}</small>` : ''}</label>`;
}

export function renderSettings(view, { settings }) {
  const s = structuredClone(settings);
  const cardPx = s.display.pxPerMm ? s.display.pxPerMm * CARD_W_MM : 324;

  setView(
    view,
    `<form class="panel settings" novalidate>
      <header class="panel-head">
        <h1>Settings</h1>
        <p class="lede">Saved in this browser. Each session stores a copy of the settings it used.</p>
      </header>

      <fieldset class="group">
        <legend>Screen size</legend>
        <p>Hold a bank card (or any ID-1 card, 85.6 × 54 mm) flat against the screen and drag the slider until the outline matches the card exactly. Needed to convert pixels to degrees of visual angle.</p>
        <div class="card-measure"><div class="card-outline"><span>85.6 × 54 mm</span></div></div>
        <input type="range" name="cardPx" min="150" max="1000" step="0.5" value="${cardPx.toFixed(1)}" aria-label="Card outline width">
        <p class="measure-readout" aria-live="polite"></p>
      </fieldset>

      <fieldset class="group">
        <legend>Viewing and calibration</legend>
        <div class="grid">
          ${num('distanceCm', 'Viewing distance', s.display.distanceCm, { min: 30, max: 120, unit: 'cm', hint: 'Eye to screen, measured with a tape.' })}
          <label class="field">Calibration points
            <select name="points">${[5, 9, 13].map((n) => `<option ${s.calibration.points === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
            <small>9 is a good default; 13 can improve accuracy at the cost of ~10 s.</small></label>
          ${num('goodDeg', '“Good” accuracy up to', s.calibration.goodDeg, { min: 0.5, max: 5, step: 0.1, unit: '°' })}
          ${num('fairDeg', '“Acceptable” accuracy up to', s.calibration.fairDeg, { min: 1, max: 8, step: 0.1, unit: '°' })}
          <label class="choice"><input type="checkbox" name="driftCorrect" ${s.driftCorrect ? 'checked' : ''}><span>Drift check and correction before each task</span></label>
        </div>
      </fieldset>

      <fieldset class="group">
        <legend>Tasks</legend>
        <div class="grid">
          ${num('fixDuration', 'Fixation duration', s.tasks.fixation.durationS, { min: 5, max: 60, unit: 's' })}
          ${num('sacAmp', 'Saccade target eccentricity', s.tasks.saccade.amplitudeDeg, { min: 3, max: 20, step: 0.5, unit: '°' })}
          ${num('proTrials', 'Prosaccade trials', s.tasks.saccade.proTrials, { min: 0, max: 60 })}
          ${num('antiTrials', 'Antisaccade trials', s.tasks.saccade.antiTrials, { min: 0, max: 60 })}
          ${num('purAmp', 'Pursuit amplitude', s.tasks.pursuit.amplitudeDeg, { min: 3, max: 20, step: 0.5, unit: '°' })}
          ${num('fontDeg', 'Reading font size', s.tasks.reading.fontDeg, { min: 0.3, max: 1.5, step: 0.05, unit: '°', hint: 'Shrunk automatically if the passage does not fit.' })}
          ${num('searchReps', 'Search trials per set size', s.tasks.search.reps, { min: 1, max: 10 })}
          <label class="field">Search set sizes<input name="setSizes" value="${s.tasks.search.setSizes.join(', ')}" pattern="[0-9 ,]+"></label>
        </div>
        <div class="choices">
          ${Object.entries(PURSUIT_CONDITIONS)
            .map(([id, c]) => `<label class="chip"><input type="checkbox" name="pursuit" value="${id}" ${s.tasks.pursuit.conditions.includes(id) ? 'checked' : ''}> Pursuit: ${esc(c.label)}</label>`)
            .join('')}
          <label class="chip"><input type="checkbox" name="distractors" ${s.tasks.pursuit.distractors ? 'checked' : ''}> Static distractor dots during pursuit</label>
          <label class="chip"><input type="checkbox" name="questions" ${s.tasks.reading.questions ? 'checked' : ''}> Comprehension questions after reading</label>
        </div>
      </fieldset>

      <fieldset class="group">
        <legend>Analysis</legend>
        <p>Changes apply to new sessions, and to old ones when you press <b>Re-analyse</b> on their report.</p>
        <div class="grid">
          <label class="field">Saccade velocity threshold
            <select name="velocityMode">
              <option value="adaptive" ${s.analysis.velocityMode === 'adaptive' ? 'selected' : ''}>Adaptive (noise-based)</option>
              <option value="fixed" ${s.analysis.velocityMode === 'fixed' ? 'selected' : ''}>Fixed</option>
            </select></label>
          ${num('velocityThreshold', 'Fixed threshold / adaptive floor', s.analysis.velocityThreshold, { min: 10, max: 200, unit: '°/s' })}
          ${num('minLatency', 'Anticipation cut-off', s.analysis.minLatency, { min: 0, max: 200, unit: 'ms' })}
          ${num('latencyOffsetMs', 'System latency correction', s.analysis.latencyOffsetMs, { min: -200, max: 200, unit: 'ms', hint: 'Subtracted from saccade latencies; estimate it against a reference tracker.' })}
          ${num('idtDispersion', 'Fixation dispersion (I-DT)', s.analysis.idtDispersion, { min: 0.5, max: 5, step: 0.1, unit: '°' })}
          ${num('idtMinDuration', 'Minimum fixation duration', s.analysis.idtMinDuration, { min: 50, max: 300, unit: 'ms' })}
          ${num('regressionMinDeg', 'Minimum regression size', s.analysis.regressionMinDeg, { min: 0.2, max: 5, step: 0.1, unit: '°' })}
          ${num('pursuitTolerance', 'Pursuit on-target tolerance', s.analysis.pursuitTolerance, { min: 0.5, max: 8, step: 0.5, unit: '°' })}
        </div>
      </fieldset>

      <div class="form-actions">
        <button type="button" class="btn" data-act="reset">Restore defaults</button>
        <button type="submit" class="btn btn-primary btn-lg">Save settings</button>
      </div>
    </form>`,
  );

  const form = view.querySelector('form');
  const outline = form.querySelector('.card-outline');
  const readout = form.querySelector('.measure-readout');
  let measured = !!s.display.pxPerMm;
  const showCard = () => {
    const w = Number(form.cardPx.value);
    outline.style.width = `${w}px`;
    outline.style.height = `${(w * CARD_H_MM) / CARD_W_MM}px`;
    const pxPerMm = w / CARD_W_MM;
    const wcm = window.screen.width / pxPerMm / 10;
    const diag = Math.hypot(window.screen.width, window.screen.height) / pxPerMm / 25.4;
    readout.textContent = `${measured ? '' : 'Not yet measured. '}${pxPerMm.toFixed(2)} px/mm → screen ≈ ${wcm.toFixed(1)} cm wide, ${diag.toFixed(1)}″ diagonal.`;
  };
  form.cardPx.addEventListener('input', () => {
    measured = true;
    showCard();
  });
  showCard();

  form.querySelector('[data-act=reset]').addEventListener('click', () => {
    const d = structuredClone(DEFAULT_SETTINGS);
    d.display.pxPerMm = s.display.pxPerMm; // keep the screen measurement
    saveSettings(d);
    renderSettings(view, { settings: d });
    toast('Defaults restored.');
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const n = (name) => Number(form[name].value);
    const sizes = form.setSizes.value
      .split(/[ ,]+/)
      .map(Number)
      .filter((v) => v >= 2 && v <= 40);
    if (measured) s.display.pxPerMm = Number(form.cardPx.value) / CARD_W_MM;
    s.display.distanceCm = n('distanceCm');
    s.calibration.points = n('points');
    s.calibration.goodDeg = n('goodDeg');
    s.calibration.fairDeg = n('fairDeg');
    s.driftCorrect = form.driftCorrect.checked;
    s.tasks.fixation.durationS = n('fixDuration');
    s.tasks.saccade.amplitudeDeg = n('sacAmp');
    s.tasks.saccade.proTrials = n('proTrials');
    s.tasks.saccade.antiTrials = n('antiTrials');
    s.tasks.pursuit.amplitudeDeg = n('purAmp');
    s.tasks.pursuit.conditions = [...form.querySelectorAll('input[name=pursuit]:checked')].map((i) => i.value);
    s.tasks.pursuit.distractors = form.distractors.checked;
    s.tasks.reading.fontDeg = n('fontDeg');
    s.tasks.reading.questions = form.questions.checked;
    s.tasks.search.reps = n('searchReps');
    if (sizes.length) s.tasks.search.setSizes = [...new Set(sizes)].sort((a, b) => a - b);
    s.analysis.velocityMode = form.velocityMode.value;
    for (const k of ['velocityThreshold', 'minLatency', 'latencyOffsetMs', 'idtDispersion', 'idtMinDuration', 'regressionMinDeg', 'pursuitTolerance']) s.analysis[k] = n(k);
    toast(saveSettings(s) ? 'Settings saved.' : 'Could not save settings in this browser (storage blocked).');
  });
}
