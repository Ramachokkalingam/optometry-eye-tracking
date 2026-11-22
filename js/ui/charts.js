// Minimal SVG charting for the report: one scale per axis, recessive grid, thin marks,
// legends as HTML, native <title> tooltips on point marks. Colours come from CSS classes
// (.s1 = series 1, .s2 = series 2, …) so light/dark/print themes swap in one place.

import { esc } from './dom.js';

let uid = 0;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

export function niceTicks(min, max, count = 5) {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  const step = (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
  return out;
}

function path(points, sx, sy) {
  let d = '';
  let pen = false;
  for (const p of points) {
    const [a, b] = Array.isArray(p) ? p : [p.x, p.y];
    if (!finite(a) || !finite(b)) {
      pen = false;
      continue;
    }
    d += `${pen ? 'L' : 'M'}${sx(a).toFixed(1)},${sy(b).toFixed(1)}`;
    pen = true;
  }
  return d;
}

export function legend(items) {
  if (!items?.length) return '';
  return `<div class="legend">${items
    .map((it) => `<span class="legend-item"><span class="swatch swatch--${it.kind || 'line'} ${it.cls}"></span>${esc(it.label)}</span>`)
    .join('')}</div>`;
}

/**
 * @param o.x / o.y  { min, max, label, ticks?, format?, down? (y grows downward, screen-like) }
 * @param o.equal  equal data units per pixel on both axes (spatial plots)
 * @param o.layers  [{ type: 'line'|'points'|'segments'|'ellipse'|'hline'|'vline'|'rects'|'labels', … }]
 */
export function plot(o) {
  const W = o.width ?? 640;
  const H = o.height ?? 260;
  const m = { t: 12, r: 16, b: 44, l: 56, ...(o.margin || {}) };
  let { x, y } = o;
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  if (o.equal) {
    const k = Math.min(iw / (x.max - x.min), ih / (y.max - y.min));
    const cx = (x.min + x.max) / 2;
    const cy = (y.min + y.max) / 2;
    x = { ...x, min: cx - iw / k / 2, max: cx + iw / k / 2 };
    y = { ...y, min: cy - ih / k / 2, max: cy + ih / k / 2 };
  }
  const sx = (v) => m.l + ((v - x.min) / (x.max - x.min)) * iw;
  const sy = y.down ? (v) => m.t + ((v - y.min) / (y.max - y.min)) * ih : (v) => m.t + ih - ((v - y.min) / (y.max - y.min)) * ih;
  const kx = iw / (x.max - x.min);
  const fx = x.format ?? ((v) => String(v));
  const fy = y.format ?? ((v) => String(v));
  const xt = x.ticks ?? niceTicks(x.min, x.max, x.count ?? 6);
  const yt = y.ticks ?? niceTicks(y.min, y.max, y.count ?? 5);
  const id = `clip${++uid}`;
  const s = [];

  s.push(`<defs><clipPath id="${id}"><rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}"/></clipPath></defs>`);
  for (const v of yt) {
    s.push(`<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${sy(v).toFixed(1)}" y2="${sy(v).toFixed(1)}"/>`);
    s.push(`<text class="tick" x="${m.l - 8}" y="${sy(v).toFixed(1)}" text-anchor="end" dominant-baseline="middle">${esc(fy(v))}</text>`);
  }
  for (const v of xt) {
    if (o.equal || o.xGrid) s.push(`<line class="grid" y1="${m.t}" y2="${m.t + ih}" x1="${sx(v).toFixed(1)}" x2="${sx(v).toFixed(1)}"/>`);
    s.push(`<text class="tick" x="${sx(v).toFixed(1)}" y="${m.t + ih + 18}" text-anchor="middle">${esc(fx(v))}</text>`);
  }
  s.push(`<line class="axis" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/>`);
  if (x.label) s.push(`<text class="axis-label" x="${m.l + iw / 2}" y="${H - 6}" text-anchor="middle">${esc(x.label)}</text>`);
  if (y.label) s.push(`<text class="axis-label" transform="translate(14 ${m.t + ih / 2}) rotate(-90)" text-anchor="middle">${esc(y.label)}</text>`);

  s.push(`<g clip-path="url(#${id})">`);
  for (const L of o.layers || []) {
    const cls = L.cls || 's1';
    if (L.type === 'line') {
      const dash = L.dash ? ` stroke-dasharray="${L.dash}"` : '';
      s.push(`<path class="mark-line ${cls}" d="${path(L.points, sx, sy)}" stroke-width="${L.width ?? 2}" opacity="${L.opacity ?? 1}"${dash}/>`);
    } else if (L.type === 'points') {
      for (const p of L.points) {
        const px = Array.isArray(p) ? p[0] : p.x;
        const py = Array.isArray(p) ? p[1] : p.y;
        if (!finite(px) || !finite(py)) continue;
        const r = (Array.isArray(p) ? null : p.r) ?? L.r ?? 4;
        const t = (Array.isArray(p) ? null : p.title) ?? L.title?.(p);
        const c = (Array.isArray(p) ? null : p.cls) ?? cls;
        s.push(`<circle class="mark-dot ${c}" cx="${sx(px).toFixed(1)}" cy="${sy(py).toFixed(1)}" r="${r}" opacity="${L.opacity ?? 1}">${t ? `<title>${esc(t)}</title>` : ''}</circle>`);
      }
    } else if (L.type === 'crosses') {
      const k = L.size ?? 7;
      for (const p of L.points) {
        const cx = sx(p[0]);
        const cy = sy(p[1]);
        s.push(`<path class="mark-cross ${cls}" d="M${cx - k},${cy}H${cx + k}M${cx},${cy - k}V${cy + k}"/>`);
      }
    } else if (L.type === 'segments') {
      for (const g of L.segments) {
        const c = g.cls ?? cls;
        const dash = g.dash ?? L.dash;
        s.push(`<line class="mark-line ${c}" x1="${sx(g.x1).toFixed(1)}" y1="${sy(g.y1).toFixed(1)}" x2="${sx(g.x2).toFixed(1)}" y2="${sy(g.y2).toFixed(1)}" stroke-width="${L.width ?? 1.5}" opacity="${L.opacity ?? 1}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`);
      }
    } else if (L.type === 'ellipse' && L.e) {
      const e = L.e;
      const deg = ((y.down ? 1 : -1) * e.angle * 180) / Math.PI;
      s.push(`<ellipse class="mark-ellipse ${cls}" cx="${sx(e.cx).toFixed(1)}" cy="${sy(e.cy).toFixed(1)}" rx="${(e.a * kx).toFixed(1)}" ry="${(e.b * kx).toFixed(1)}" transform="rotate(${deg.toFixed(1)} ${sx(e.cx).toFixed(1)} ${sy(e.cy).toFixed(1)})"${L.dash ? ` stroke-dasharray="${L.dash}"` : ''}/>`);
    } else if (L.type === 'hline') {
      s.push(`<line class="mark-rule ${cls}" x1="${m.l}" x2="${W - m.r}" y1="${sy(L.value).toFixed(1)}" y2="${sy(L.value).toFixed(1)}" stroke-dasharray="${L.dash ?? '4 4'}"/>`);
      if (L.label) s.push(`<text class="rule-label" x="${W - m.r - 4}" y="${sy(L.value) - 5}" text-anchor="end">${esc(L.label)}</text>`);
    } else if (L.type === 'vline') {
      s.push(`<line class="mark-rule ${cls}" y1="${m.t}" y2="${m.t + ih}" x1="${sx(L.value).toFixed(1)}" x2="${sx(L.value).toFixed(1)}" stroke-dasharray="${L.dash ?? '4 4'}"/>`);
      if (L.label) s.push(`<text class="rule-label" x="${sx(L.value) + 5}" y="${m.t + 12}">${esc(L.label)}</text>`);
    } else if (L.type === 'rects') {
      for (const r of L.rects) {
        const x0 = sx(r.x);
        const x1 = sx(r.x + r.w);
        const y0 = sy(r.y);
        const y1 = sy(r.y + r.h);
        s.push(`<rect class="${r.cls ?? cls}" x="${Math.min(x0, x1).toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${Math.abs(x1 - x0).toFixed(1)}" height="${Math.abs(y1 - y0).toFixed(1)}" rx="2"/>`);
      }
    } else if (L.type === 'labels') {
      for (const t of L.labels) s.push(`<text class="mark-label" x="${sx(t.x) + (t.dx ?? 0)}" y="${sy(t.y) + (t.dy ?? 0)}" text-anchor="${t.anchor ?? 'start'}">${esc(t.text)}</text>`);
    }
  }
  s.push('</g>');

  const svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || '')}">${s.join('')}</svg>`;
  return `<figure class="chart-fig">${o.title ? `<figcaption class="chart-title">${esc(o.title)}</figcaption>` : ''}${legend(o.legend)}${svg}${o.note ? `<p class="chart-note">${esc(o.note)}</p>` : ''}</figure>`;
}
