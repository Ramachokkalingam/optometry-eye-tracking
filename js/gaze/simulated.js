// Simulated observer: a synthetic participant that looks at whatever the running task
// publishes on the stimulus bus, with realistic latencies, main-sequence saccades,
// pursuit with catch-up saccades, reading behaviour, sampling noise and blinks.
//
// Used to demo the full pipeline without a camera and to check that the analysis
// recovers known behaviour (e.g. simulated pursuit gain 0.9 → measured ≈ 0.9).

import { gauss, shuffle } from '../core/stats.js';
import { GazeSourceBase } from './source.js';

export const SIM_DEFAULTS = {
  rate: 30, // Hz, like a typical webcam
  noiseDeg: 0.35, // per-sample Gaussian noise
  bias: { x: 0.4, y: -0.3 }, // constant offset (deg), as from imperfect calibration
  proLatency: [190, 30], // ms, mean and SD
  antiLatency: [280, 45],
  antiErrorRate: 0.2,
  saccadeGain: 0.93,
  pursuitGain: 0.9,
  blinkEveryMs: 4500,
  blinkMs: 150,
  fixationMs: [230, 55],
  regressionRate: 0.08,
  skipShortWords: 0.35,
};

export class SimulatedSource extends GazeSourceBase {
  constructor(bus, getGeometry, opts = {}) {
    super('sim');
    this.bus = bus;
    this.getGeometry = getGeometry;
    this.o = { ...SIM_DEFAULTS, ...opts };
    this.rng = Math.random;
    this.eye = null;
    this.queue = [];
    this.active = null;
    this.freeAt = 0;
    this.callbacks = [];
    this.seen = -1;
    this.lastT = 0;
  }

  async init() {
    this.nextBlink = performance.now() + this.o.blinkEveryMs;
    this.timer = setInterval(() => this.tick(), 1000 / this.o.rate);
  }

  stop() {
    clearInterval(this.timer);
  }

  tick() {
    const now = performance.now();
    const g = this.getGeometry();
    if (!g) return;
    if (!this.eye) this.eye = { x: g.cx, y: g.cy };
    const st = this.bus.current;
    if (st.id !== this.seen) {
      this.seen = st.id;
      this.plan(st, g);
    }
    this.advance(now, g, st);
    const due = this.callbacks.filter((c) => c.t <= now);
    this.callbacks = this.callbacks.filter((c) => c.t > now);
    due.forEach((c) => c.fn());

    let valid = true;
    if (now >= this.nextBlink) {
      if (now < this.nextBlink + this.o.blinkMs) valid = false;
      else this.nextBlink = now + this.o.blinkEveryMs * (0.6 + 0.8 * this.rng());
    }
    const k = g.pxPerDeg;
    const x = this.eye.x + (this.o.bias.x + gauss(this.rng) * this.o.noiseDeg) * k + this.offset.x;
    const y = this.eye.y + (this.o.bias.y + gauss(this.rng) * this.o.noiseDeg) * k + this.offset.y;
    this.emit({ t: now, x: valid ? x : NaN, y: valid ? y : NaN, valid, h: 0 });
    this.lastT = now;
  }

  /** Executes queued saccades (minimum-jerk profile, main-sequence duration) and pursuit. */
  advance(now, g, st) {
    for (;;) {
      if (this.active) {
        const a = this.active;
        const u = Math.min(1, (now - a.t0) / a.dur);
        const s = u * u * u * (10 - 15 * u + 6 * u * u);
        this.eye = { x: a.from.x + (a.to.x - a.from.x) * s, y: a.from.y + (a.to.y - a.from.y) * s };
        if (u < 1) break;
        this.freeAt = a.t0 + a.dur;
        this.active = null;
      }
      if (!this.queue.length || this.queue[0].t0 > now) break;
      const m = this.queue.shift();
      const from = { ...this.eye };
      const to = { x: from.x + m.gain * (m.tx - from.x), y: from.y + m.gain * (m.ty - from.y) };
      const amp = Math.hypot(to.x - from.x, to.y - from.y) / g.pxPerDeg;
      if (amp < 0.3) continue;
      this.active = { t0: Math.max(m.t0, this.freeAt), from, to, dur: 2.2 * amp + 21 };
    }

    if (st.kind === 'pursuit' && !this.active && this.lastT) {
      const dt = now - this.lastT;
      if (dt > 0 && dt < 200) {
        const p1 = st.pos(now);
        const p0 = st.pos(this.lastT);
        this.eye.x += this.o.pursuitGain * (p1.x - p0.x);
        this.eye.y += this.o.pursuitGain * (p1.y - p0.y);
        const err = Math.hypot(p1.x - this.eye.x, p1.y - this.eye.y) / g.pxPerDeg;
        if (err > 1.5 && now > (this.refractory || 0) && !this.queue.length) {
          const lead = st.pos(now + 40);
          this.queue.push({ t0: now, tx: lead.x, ty: lead.y, gain: 1 });
          this.refractory = now + 250;
        }
      }
    }
  }

  plan(st, g) {
    this.queue = [];
    this.callbacks = [];
    const t = st.t;
    const N = ([m, s]) => m + s * gauss(this.rng);
    const go = (t0, x, y, gain = 1) => this.queue.push({ t0, tx: x, ty: y, gain });
    switch (st.kind) {
      case 'point': {
        if (st.anti) {
          if (this.rng() < this.o.antiErrorRate) {
            const lat = Math.max(100, N(this.o.proLatency));
            go(t + lat, st.x, st.y, this.o.saccadeGain);
            go(t + lat + 180 + 100 * this.rng(), st.goalX, st.goalY, 0.95);
          } else {
            const lat = Math.max(120, N(this.o.antiLatency));
            go(t + lat, st.goalX, st.goalY, 0.88);
            go(t + lat + 200, st.goalX, st.goalY);
          }
        } else {
          const lat = Math.max(100, N(this.o.proLatency));
          go(t + lat, st.x, st.y, this.o.saccadeGain);
          go(t + lat + 160 + 60 * this.rng(), st.x, st.y);
        }
        break;
      }
      case 'reading': {
        const ws = st.words;
        const at = (w) => ({ x: w.x + w.w * (0.3 + 0.2 * this.rng()), y: w.y + w.h / 2 });
        const seq = [];
        for (let i = 0; i < ws.length; i++) {
          const w = ws[i];
          const short = w.text.replace(/[^A-Za-z]/g, '').length <= 3;
          if (i > 0 && short && ws[i - 1].line === w.line && this.rng() < this.o.skipShortWords) continue;
          seq.push(at(w));
          const back = ws[i - 2];
          if (back && back.line === w.line && this.rng() < this.o.regressionRate) seq.push(at(back));
        }
        let tt = t + 200;
        for (const p of seq) {
          go(tt, p.x, p.y);
          tt += 30 + Math.min(450, Math.max(110, N(this.o.fixationMs)));
        }
        if (st.finish) this.callbacks.push({ t: tt + 300, fn: st.finish });
        break;
      }
      case 'search': {
        const others = shuffle(
          st.items.map((_, i) => i).filter((i) => i !== st.targetIndex),
          this.rng,
        );
        const k = Math.floor(this.rng() * (st.items.length / 2 + 1));
        let tt = t + Math.max(120, N(this.o.proLatency));
        for (let i = 0; i < k; i++) {
          go(tt, st.items[others[i]].x, st.items[others[i]].y);
          tt += 30 + Math.min(450, Math.max(120, N([240, 50])));
        }
        const tp = st.items[st.targetIndex];
        go(tt, tp.x, tp.y);
        const pick = this.rng() < 0.03 && others.length ? others[0] : st.targetIndex;
        this.callbacks.push({ t: tt + 380, fn: () => st.respond(pick) });
        break;
      }
      case 'questions':
        this.callbacks.push({
          t: t + 1500,
          fn: () => st.answer(st.questions.map((q) => (this.rng() < 0.85 ? q.answer : (q.answer + 1) % q.options.length))),
        });
        break;
      default:
        break;
    }
  }
}
