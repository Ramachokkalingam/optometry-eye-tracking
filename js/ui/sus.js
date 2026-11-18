// System Usability Scale questionnaire, shown after the tasks.

import { SUS_ITEMS } from '../analysis/sus.js';
import { esc, setView } from './dom.js';

const SCALE = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];

/** Resolves { responses } or null if skipped. With `auto`, fills plausible answers (simulation). */
export function renderSus(view, { auto = false } = {}) {
  setView(
    view,
    `<form class="panel sus">
      <header class="panel-head">
        <h1>Usability questionnaire</h1>
        <p class="lede">For the participant: how much do you agree with each statement about the eye-tracking test you just did?</p>
      </header>
      ${SUS_ITEMS.map(
        (q, i) => `<fieldset class="likert">
          <legend>${i + 1}. ${esc(q)}</legend>
          <div class="likert-options">${SCALE.map(
            (label, j) => `<label><input type="radio" name="q${i}" value="${j + 1}" required><span>${j + 1}</span><small>${label}</small></label>`,
          ).join('')}</div>
        </fieldset>`,
      ).join('')}
      <div class="form-actions">
        <button type="button" class="btn" data-act="skip">Skip</button>
        <button type="submit" class="btn btn-primary btn-lg">Finish</button>
      </div>
    </form>`,
  );
  const form = view.querySelector('form');
  if (auto) {
    SUS_ITEMS.forEach((_, i) => {
      const r = i % 2 === 0 ? 4 + Math.round(Math.random()) : 1 + Math.round(Math.random());
      form.querySelector(`input[name=q${i}][value="${r}"]`).checked = true;
    });
  }
  return new Promise((resolve) => {
    form.querySelector('[data-act=skip]').addEventListener('click', () => resolve(null));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      resolve({ responses: SUS_ITEMS.map((_, i) => Number(form.querySelector(`input[name=q${i}]:checked`).value)) });
    });
    if (auto) setTimeout(() => form.requestSubmit(), 1200);
  });
}
