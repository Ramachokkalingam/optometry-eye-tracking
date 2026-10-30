// Turns one MediaPipe Face Landmarker result into a gaze feature vector.
//
// Landmark indices follow the MediaPipe face mesh (478 points with refined irises).
// "Right" / "left" are the participant's own eyes; in the raw (unmirrored) camera
// image the right eye appears on the image's left.

export const LM = {
  rightEye: { a: 33, b: 133, up: 159, low: 145, iris: 468, ring: [469, 471] }, // a = image-left corner
  leftEye: { a: 362, b: 263, up: 386, low: 374, iris: 473, ring: [474, 476] },
  noseTip: 1,
};

export const FEATURE_NAMES = ['irisX', 'irisY', 'lookH', 'lookV', 'yaw', 'pitch', 'headX', 'headY', 'lidOpen'];

function eyeFeatures(P, e) {
  const A = P(e.a);
  const B = P(e.b);
  const I = P(e.iris);
  const ux = B.x - A.x;
  const uy = B.y - A.y;
  const w = Math.hypot(ux, uy);
  const nx = ux / w;
  const ny = uy / w;
  const mx = (A.x + B.x) / 2;
  const my = (A.y + B.y) / 2;
  const dx = I.x - mx;
  const dy = I.y - my;
  const U = P(e.up);
  const L = P(e.low);
  const r0 = P(e.ring[0]);
  const r1 = P(e.ring[1]);
  return {
    ix: (dx * nx + dy * ny) / w, // iris offset along the eye axis, in eye widths
    iy: (-dx * ny + dy * nx) / w, // perpendicular offset (positive = down in the image)
    open: Math.hypot(U.x - L.x, U.y - L.y) / w,
    width: w,
    irisPx: Math.hypot(r1.x - r0.x, r1.y - r0.y),
    cx: mx,
    cy: my,
  };
}

/**
 * @param landmarks  normalised landmarks [{x, y, z}] for one face
 * @param blendshapes  [{categoryName, score}] (optional)
 * @param matrix  4×4 facial transformation matrix, column-major (optional)
 * @param vw, vh  video size in pixels (so x and y share one scale)
 */
export function extractFeatures(landmarks, blendshapes, matrix, vw, vh) {
  const P = (i) => ({ x: landmarks[i].x * vw, y: landmarks[i].y * vh });
  const r = eyeFeatures(P, LM.rightEye);
  const l = eyeFeatures(P, LM.leftEye);

  const bs = {};
  for (const c of blendshapes || []) bs[c.categoryName] = c.score;
  const g = (k) => bs[k] ?? 0;
  // Both terms are positive when looking towards the participant's right.
  const lookH = (g('eyeLookInLeft') - g('eyeLookOutLeft') + (g('eyeLookOutRight') - g('eyeLookInRight'))) / 2;
  const lookV = (g('eyeLookUpLeft') + g('eyeLookUpRight') - g('eyeLookDownLeft') - g('eyeLookDownRight')) / 2;
  const blinkScore = Math.max(g('eyeBlinkLeft'), g('eyeBlinkRight'));

  let yaw = 0;
  let pitch = 0;
  let roll = 0;
  if (matrix && matrix.length >= 16) {
    // Third column = the face's forward axis in camera coordinates.
    yaw = Math.atan2(matrix[8], matrix[10]);
    pitch = Math.atan2(-matrix[9], Math.hypot(matrix[8], matrix[10]));
    roll = Math.atan2(matrix[1], matrix[0]);
  }

  const faceX = (r.cx + l.cx) / 2;
  const faceY = (r.cy + l.cy) / 2;
  const iod = Math.hypot(l.cx - r.cx, l.cy - r.cy);
  const open = (r.open + l.open) / 2;

  return {
    f: [(r.ix + l.ix) / 2, (r.iy + l.iy) / 2, lookH, lookV, yaw, pitch, faceX / vw - 0.5, faceY / vh - 0.5, open],
    blink: blinkScore > 0.5 || open < 0.12,
    blinkScore,
    open,
    yaw,
    pitch,
    roll,
    faceX,
    faceY,
    iod,
    irisPx: (r.irisPx + l.irisPx) / 2,
    eyes: { r, l },
  };
}

/**
 * Rough viewing-distance estimate from the iris diameter (≈11.7 mm in adults) and an
 * assumed 60° horizontal camera field of view. Only used to coach positioning.
 */
export function estimateDistanceCm(irisPx, videoWidth, hfovDeg = 60) {
  if (!(irisPx > 0)) return NaN;
  const focalPx = videoWidth / 2 / Math.tan((hfovDeg / 2) * (Math.PI / 180));
  return (focalPx * 11.7) / irisPx / 10;
}
