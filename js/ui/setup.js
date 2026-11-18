// New-session form: participant details, gaze source, task selection.

import { PASSAGES, fleschReadingEase } from '../content/passages.js';
import { DEFAULT_PX_PER_MM } from '../core/geometry.js';
import { PURSUIT_CONDITIONS } from '../tasks/pursuit.js';
import { esc, setView } from './dom.js';

const minutes = {
  fixation: (s) => s.tasks.fixation.durationS / 60 + 0.3,
  saccade: (s) => ((s.tasks.saccade.proTrials + s.tasks.saccade.antiTrials) * (1.4 + s.tasks.saccade.targetMs / 1000)) / 60 + 0.6,
  pursuit: (s) => s.tasks.pursuit.conditions.reduce((m, id) => m + (PURSUIT_CONDITIONS[id] ? PURSUIT_CONDITIONS[id].cycles / PURSUIT_CONDITIONS[id].freq + 3 : 0), 0) / 60 + 0.3,
  reading: (s, n) => n * 1.6,
  search: (s) => ((s.tasks.search.setSizes.length * s.tasks.search.reps + 1) * 3.5) / 60 + 0.4,
};

export function renderSetup(view, { settings, onStart, defaults = {} }) {
  const s = settings;
  const pxPerMm = s.display.pxPerMm || DEFAULT_PX_PER_MM;
  const pxPerDeg = pxPerMm * s.display.distanceCm * 10 * Math.tan(Math.PI / 180);
  const taskRows = [
    ['fixation', 'Fixation stability', `${s.tasks.fixation.durationS} s steady fixation · BCEA, dispersion`],
    ['saccade', 'Saccades', `${s.tasks.saccade.proTrials} prosaccade + ${s.tasks.saccade.antiTrials} antisaccade trials · latency, gain, errors`],
    ['pursuit', 'Smooth pursuit', `${s.tasks.pursuit.conditions.map((id) => PURSUIT_CONDITIONS[id]?.label).filter(Boolean).join(' · ')} · gain, lag, catch-up saccades`],
    ['reading', 'Reading', 'Silent reading + comprehension · fixations, regressions, words per minute'],
    ['search', 'Visual search', `T among Ls, set sizes ${s.tasks.search.setSizes.join('/')} · RT slope, time to first fixation`],
  ];

  setView(
    view,
    `<form class="panel setup" novalidate>
      <header class="panel-head">
        <h1>New session</h1>
        <p class="lede">One participant, one sitting. Tasks run fullscreen; press <kbd>Esc</kbd> at any time to stop (completed tasks are kept).</p>
      </header>

      <fieldset class="group">
        <legend>Participant</legend>
        <div class="grid">
          <label class="field">Participant code <span class="req">*</span>
            <input name="code" required pattern="[A-Za-z0-9_\\-]{1,24}" placeholder="e.g. P014" autocomplete="off" value="${esc(defaults.code ?? '')}">
            <small>Use a code, never a name. Keep the code-to-identity key separately.</small>
          </label>
          <label class="field">Age<input name="age" type="number" min="5" max="100" inputmode="numeric"></label>
          <label class="field">Sex
            <select name="sex"><option value="">—</option><option>Female</option><option>Male</option><option>Other</option><option>Prefer not to say</option></select>
          </label>
          <label class="field">Group<input name="group" placeholder="e.g. Control, OMD" autocomplete="off"></label>
          <label class="field">Session
            <select name="sessionLabel"><option>Session 1 (test)</option><option>Session 2 (retest)</option><option>Pilot</option><option>Other</option></select>
          </label>
          <label class="field">Examiner<input name="examiner" placeholder="Initials" autocomplete="off"></label>
          <label class="field field--wide">Notes<textarea name="notes" rows="2" placeholder="Refraction worn, BCVA, anything unusual (optional)"></textarea></label>
        </div>
      </fieldset>

      <fieldset class="group">
        <legend>Gaze source</legend>
        <div class="choices">
          <label class="choice"><input type="radio" name="source" value="webcam" checked>
            <span><b>Webcam</b> — real recording. The camera image is processed on this computer and never stored or uploaded.</span></label>
          <label class="choice"><input type="radio" name="source" value="sim">
            <span><b>Simulated participant</b> — runs every task automatically with synthetic eye movements. For demos and checking the analysis.</span></label>
          <label class="choice"><input type="radio" name="source" value="mouse">
            <span><b>Mouse</b> — the pointer stands in for gaze. For trying the tasks without a camera.</span></label>
        </div>
      </fieldset>

      <fieldset class="group">
        <legend>Tasks</legend>
        <div class="choices">
          ${taskRows
            .map(
              ([k, label, desc]) => `<label class="choice"><input type="checkbox" name="task" value="${k}" ${s.tasks[k].enabled ? 'checked' : ''}>
                <span><b>${esc(label)}</b> — ${esc(desc)}</span></label>`,
            )
            .join('')}
          <div class="subchoices" data-for="reading">
            ${PASSAGES.map(
              (p) => `<label class="chip"><input type="checkbox" name="passage" value="${p.id}" ${s.tasks.reading.passages.includes(p.id) ? 'checked' : ''}>
                ${esc(p.level)} — ${esc(p.title)} <small>(Flesch ${fleschReadingEase(p.text).toFixed(0)})</small></label>`,
            ).join('')}
          </div>
          <label class="choice"><input type="checkbox" name="sus" ${s.sus ? 'checked' : ''}>
            <span><b>Usability questionnaire</b> — System Usability Scale, 10 items, at the end</span></label>
        </div>
      </fieldset>

      <fieldset class="group">
        <legend>Setup</legend>
        <ul class="setup-summary">
          <li>${s.display.pxPerMm ? '<span class="ok" aria-hidden="true">✓</span> Screen size measured' : '<span class="warn-icon" aria-hidden="true">!</span> Screen size not measured — degrees will be approximate. <a href="#/settings">Measure in Settings</a>'}</li>
          <li>Viewing distance <b>${s.display.distanceCm} cm</b> (≈ ${pxPerDeg.toFixed(0)} px per degree) — measure it with a tape and keep it fixed; a chin rest helps.</li>
          <li>${s.calibration.points}-point calibration, 5-point validation${s.driftCorrect ? ', drift check before each task' : ''}.</li>
        </ul>
        <label class="choice consent"><input type="checkbox" name="consent">
          <span>Written informed consent has been obtained from the participant.</span></label>
      </fieldset>

      <div class="form-actions">
        <p class="estimate" aria-live="polite"></p>
        <p class="form-error" role="alert"></p>
        <button type="submit" class="btn btn-primary btn-lg">Continue</button>
      </div>
    </form>`,
  );

  const form = view.querySelector('form');
  const estimate = form.querySelector('.estimate');
  const update = () => {
    const tasks = new Set([...form.querySelectorAll('input[name=task]:checked')].map((i) => i.value));
    const passages = [...form.querySelectorAll('input[name=passage]:checked')].length;
    form.querySelector('.subchoices').hidden = !tasks.has('reading');
    let m = 1.5; // calibration + instructions
    for (const k of tasks) m += minutes[k](s, passages);
    if (form.sus.checked) m += 1.5;
    estimate.textContent = `About ${Math.round(m)} minutes`;
    const webcam = form.source.value === 'webcam';
    form.querySelector('.consent').hidden = !webcam;
  };
  form.addEventListener('change', update);
  update();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const err = form.querySelector('.form-error');
    const source = form.source.value;
    const tasks = Object.fromEntries(taskRows.map(([k]) => [k, !!form.querySelector(`input[name=task][value=${k}]`).checked]));
    const passages = [...form.querySelectorAll('input[name=passage]:checked')].map((i) => i.value);
    if (!form.code.checkValidity()) {
      err.textContent = 'Enter a participant code (letters, digits, - or _).';
      form.code.focus();
      return;
    }
    if (tasks.reading && !passages.length) {
      err.textContent = 'Choose at least one reading passage, or untick Reading.';
      return;
    }
    if (source === 'webcam' && !form.consent.checked) {
      err.textContent = 'Confirm that informed consent has been obtained before recording.';
      form.consent.focus();
      return;
    }
    err.textContent = '';
    onStart({
      participant: {
        code: form.code.value.trim(),
        age: form.age.value,
        sex: form.sex.value,
        group: form.group.value.trim(),
        sessionLabel: form.sessionLabel.value,
        examiner: form.examiner.value.trim(),
        notes: form.notes.value.trim(),
      },
      source,
      tasks,
      passages,
      sus: form.sus.checked,
      consent: source === 'webcam' ? true : null,
    });
  });
}
