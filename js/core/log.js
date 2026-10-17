// Continuous session-wide gaze recording (column-wise to keep sessions compact).
// Tasks only note their time windows; analysis slices this log.

import { emptyRaw } from '../analysis/signal.js';

const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);

export class GazeLog {
  constructor() {
    this.data = emptyRaw();
    this.recording = false;
  }

  attach(source) {
    this.detach();
    this.unsub = source.subscribe((s) => {
      if (!this.recording) return;
      const d = this.data;
      d.t.push(Math.round(s.t * 10) / 10);
      d.x.push(s.valid ? r1(s.x) : null);
      d.y.push(s.valid ? r1(s.y) : null);
      d.v.push(s.valid ? 1 : 0);
      d.h.push(r3(s.h));
    });
  }

  detach() {
    this.unsub?.();
    this.unsub = null;
  }

  start() {
    this.recording = true;
  }

  stop() {
    this.recording = false;
  }
}

/** Analysis functions expect numbers; JSON round-trips store missing values as null. */
export function reviveGaze(g) {
  const num = (a) => a.map((v) => (v == null ? NaN : v));
  return { t: g.t, x: num(g.x), y: num(g.y), v: g.v, h: num(g.h || []) };
}
