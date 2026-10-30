// Common shape of a gaze source. Samples are { t, x, y, valid, h }:
//   t – ms on the performance.now() timeline, x/y – stage CSS pixels,
//   h – head displacement since calibration, in inter-ocular distances (NaN if unknown).

export class GazeSourceBase {
  constructor(kind) {
    this.kind = kind;
    this.needsCalibration = false;
    this.subs = new Set();
    this.offset = { x: 0, y: 0 };
  }

  subscribe(fn) {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  emit(sample) {
    for (const fn of this.subs) fn(sample);
  }

  /** Drift correction: shift all later samples by (dx, dy) px. */
  addOffset(dx, dy) {
    this.offset.x += dx;
    this.offset.y += dy;
  }

  resetOffset() {
    this.offset = { x: 0, y: 0 };
  }

  async init() {}

  stop() {}
}
