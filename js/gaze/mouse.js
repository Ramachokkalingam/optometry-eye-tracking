// Mouse pointer as gaze, sampled at 60 Hz. For trying out task flow without a camera.

import { GazeSourceBase } from './source.js';

export class MouseSource extends GazeSourceBase {
  constructor() {
    super('mouse');
    this.x = null;
    this.y = null;
  }

  async init() {
    this.onMove = (e) => {
      this.x = e.clientX;
      this.y = e.clientY;
    };
    window.addEventListener('pointermove', this.onMove);
    this.timer = setInterval(() => {
      const ok = this.x != null;
      this.emit({ t: performance.now(), x: ok ? this.x + this.offset.x : NaN, y: ok ? this.y + this.offset.y : NaN, valid: ok, h: 0 });
    }, 1000 / 60);
  }

  stop() {
    clearInterval(this.timer);
    window.removeEventListener('pointermove', this.onMove);
  }
}
