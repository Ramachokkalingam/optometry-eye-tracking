// Fullscreen stimulus stage: a canvas for targets plus an HTML layer for text,
// with abort-aware waits (Escape or leaving fullscreen stops the session).

export class StageAbort extends Error {
  constructor() {
    super('Session stopped');
    this.name = 'StageAbort';
  }
}

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export class Stage {
  constructor(root) {
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.dom = root.querySelector('.stage-dom');
    this.g = this.canvas.getContext('2d');
    this.bg = '#c8c8c8';
    this.active = false;
    this.aborted = false;
    this.autoAdvanceMs = 0;
    this.rejecters = new Set();
    this.keyHandlers = new Set();
    this.onKey = (e) => {
      if (e.key === 'Escape') {
        this.abort();
        return;
      }
      for (const h of [...this.keyHandlers]) h(e);
    };
    this.onFullscreen = () => {
      if (!document.fullscreenElement && this.active && this.usingFullscreen) this.abort();
    };
    // A hidden page stops drawing frames and throttles timers, so stimulus timing is no longer valid.
    this.onVisibility = () => {
      if (document.hidden && this.active) this.abort();
    };
  }

  async enter() {
    this.aborted = false;
    this.active = true;
    this.root.hidden = false;
    document.body.classList.add('stage-open');
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('fullscreenchange', this.onFullscreen);
    document.addEventListener('visibilitychange', this.onVisibility);
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      this.usingFullscreen = true;
    } catch {
      this.usingFullscreen = false; // e.g. embedded preview: continue in the window
    }
    if (document.hidden) this.abort();
    for (let i = 0; i < 4; i++) await this.frame();
    this.resize();
    this.clear();
  }

  exit() {
    this.active = false;
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('fullscreenchange', this.onFullscreen);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.keyHandlers.clear();
    this.clearHtml();
    this.root.hidden = true;
    document.body.classList.remove('stage-open');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  abort() {
    if (!this.active || this.aborted) return;
    this.aborted = true;
    for (const reject of [...this.rejecters]) reject(new StageAbort());
    this.rejecters.clear();
  }

  /** Promise that also rejects with StageAbort if the session is stopped. */
  guard(executor) {
    return new Promise((resolve, reject) => {
      if (this.aborted) {
        reject(new StageAbort());
        return;
      }
      const rej = (e) => {
        this.rejecters.delete(rej);
        reject(e);
      };
      this.rejecters.add(rej);
      executor((v) => {
        this.rejecters.delete(rej);
        resolve(v);
      });
    });
  }

  frame() {
    return this.guard((res) => requestAnimationFrame(res));
  }

  sleep(ms) {
    return this.guard((res) => setTimeout(() => res(performance.now()), ms));
  }

  waitKey(keys) {
    return this.guard((res) => {
      const h = (e) => {
        if (keys && !keys.includes(e.key)) return;
        e.preventDefault();
        this.keyHandlers.delete(h);
        res(e.key);
      };
      this.keyHandlers.add(h);
    });
  }

  waitFor(promise) {
    return this.guard((res) => promise.then(res));
  }

  /** Resolves on one of `keys` or when `promise` settles, whichever comes first. */
  waitKeyOr(keys, promise) {
    return this.guard((res) => {
      const h = (e) => {
        if (!keys.includes(e.key)) return;
        e.preventDefault();
        this.keyHandlers.delete(h);
        res(e.key);
      };
      this.keyHandlers.add(h);
      promise.then((v) => {
        this.keyHandlers.delete(h);
        res(v);
      });
    });
  }

  setBackground(color) {
    this.bg = color;
    this.root.style.background = color;
  }

  clear() {
    this.g.fillStyle = this.bg;
    this.g.fillRect(0, 0, this.width, this.height);
  }

  /** "ABC" fixation target (Thaler et al., 2013): disc, cross-hair gap, central dot. */
  target(x, y, diameter, color = '#111') {
    const g = this.g;
    const r = diameter / 2;
    const w = diameter / 3;
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = this.bg;
    g.fillRect(x - r, y - w / 2, diameter, w);
    g.fillRect(x - w / 2, y - r, w, diameter);
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, w / 2, 0, Math.PI * 2);
    g.fill();
  }

  dot(x, y, diameter, color = '#111') {
    this.g.fillStyle = color;
    this.g.beginPath();
    this.g.arc(x, y, diameter / 2, 0, Math.PI * 2);
    this.g.fill();
  }

  ring(x, y, diameter, color, width = 2) {
    this.g.strokeStyle = color;
    this.g.lineWidth = width;
    this.g.beginPath();
    this.g.arc(x, y, diameter / 2, 0, Math.PI * 2);
    this.g.stroke();
  }

  line(x1, y1, x2, y2, color, width = 2) {
    this.g.strokeStyle = color;
    this.g.lineWidth = width;
    this.g.beginPath();
    this.g.moveTo(x1, y1);
    this.g.lineTo(x2, y2);
    this.g.stroke();
  }

  letter(x, y, ch, size, color = '#111') {
    this.g.fillStyle = color;
    this.g.font = `700 ${size}px system-ui, "Segoe UI", sans-serif`;
    this.g.textAlign = 'center';
    this.g.textBaseline = 'middle';
    this.g.fillText(ch, x, y);
  }

  cross(x, y, size, color = '#111', width = 3) {
    this.line(x - size / 2, y, x + size / 2, y, color, width);
    this.line(x, y - size / 2, x, y + size / 2, color, width);
  }

  html(markup) {
    this.dom.innerHTML = markup;
    return this.dom;
  }

  clearHtml() {
    this.dom.innerHTML = '';
  }

  cursor(show) {
    this.root.classList.toggle('show-cursor', show || this.alwaysShowCursor);
  }

  async instructions(title, body, { hint = 'Press <kbd>Space</kbd> to start' } = {}) {
    this.clear();
    this.cursor(false);
    this.html(`<div class="stage-card"><h2>${escapeHtml(title)}</h2>${body}<p class="stage-hint">${hint}</p></div>`);
    if (this.autoAdvanceMs) await this.sleep(this.autoAdvanceMs);
    else await this.waitKey([' ']);
    this.clearHtml();
  }
}
