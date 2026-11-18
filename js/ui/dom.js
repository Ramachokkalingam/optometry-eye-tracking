// Small DOM / formatting helpers for the app screens.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function fmt(v, digits = 1, unit = '') {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '–';
  return `${v.toFixed(digits)}${unit}`;
}

export function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fileSlug(s) {
  return String(s || 'session').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 40);
}

export function toast(message, ms = 4000) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), ms);
}

export function setView(view, markup) {
  view.innerHTML = markup;
  view.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

export const SOURCE_LABELS = { webcam: 'Webcam', sim: 'Simulated participant', mouse: 'Mouse (test)' };
