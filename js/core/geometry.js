// Converts between screen pixels and degrees of visual angle.
//
// All pixel values are CSS pixels of the fullscreen stage. The participant's eye is
// assumed to sit on the normal through the screen centre at `distanceMm`.

const RAD = Math.PI / 180;

export class Geometry {
  constructor({ pxPerMm, distanceMm, width, height }) {
    this.pxPerMm = pxPerMm;
    this.distanceMm = distanceMm;
    this.width = width;
    this.height = height;
    this.cx = width / 2;
    this.cy = height / 2;
  }

  /** Viewing distance expressed in screen pixels. */
  get distancePx() {
    return this.distanceMm * this.pxPerMm;
  }

  /** Pixels per degree at the screen centre. */
  get pxPerDeg() {
    return this.distancePx * Math.tan(RAD);
  }

  /** Horizontal / vertical eccentricity (deg) of a screen point, relative to the centre. */
  toDeg(x, y) {
    const D = this.distancePx;
    return { x: Math.atan((x - this.cx) / D) / RAD, y: Math.atan((y - this.cy) / D) / RAD };
  }

  /** Inverse of toDeg. */
  toPx(dx, dy) {
    const D = this.distancePx;
    return { x: this.cx + Math.tan(dx * RAD) * D, y: this.cy + Math.tan(dy * RAD) * D };
  }

  /** True angle (deg) between the lines of sight to two screen points. */
  angle(x1, y1, x2, y2) {
    const D = this.distancePx;
    const a = [x1 - this.cx, y1 - this.cy, D];
    const b = [x2 - this.cx, y2 - this.cy, D];
    const cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    return Math.atan2(Math.hypot(...cross), dot) / RAD;
  }

  /** Eccentricity of the screen edges (deg). */
  get halfField() {
    return { x: this.toDeg(this.width, this.cy).x, y: this.toDeg(this.cx, this.height).y };
  }

  toJSON() {
    return { pxPerMm: this.pxPerMm, distanceMm: this.distanceMm, width: this.width, height: this.height };
  }
}

/** CSS reference pixel (96 dpi) – only used when the display has not been measured. */
export const DEFAULT_PX_PER_MM = 96 / 25.4;
