// Small numeric helpers shared by the gaze model and the analysis modules.
// Everything here is pure so it can be unit-tested under Node.

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const finite = (a) => a.filter(isNum);

export function sum(a) {
  let s = 0;
  for (const v of a) s += v;
  return s;
}

export function mean(a) {
  const f = finite(a);
  return f.length ? sum(f) / f.length : NaN;
}

export function sd(a) {
  const f = finite(a);
  if (f.length < 2) return NaN;
  const m = sum(f) / f.length;
  let s = 0;
  for (const v of f) s += (v - m) ** 2;
  return Math.sqrt(s / (f.length - 1));
}

export function quantile(a, q) {
  const s = finite(a).sort((x, y) => x - y);
  if (!s.length) return NaN;
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export const median = (a) => quantile(a, 0.5);

/** Median absolute deviation, scaled to be consistent with the SD of a normal distribution. */
export function mad(a) {
  const m = median(a);
  return median(finite(a).map((v) => Math.abs(v - m))) * 1.4826;
}

/** Ordinary least-squares line through paired finite values. */
export function linreg(x, y) {
  const px = [];
  const py = [];
  for (let i = 0; i < x.length; i++) {
    if (isNum(x[i]) && isNum(y[i])) {
      px.push(x[i]);
      py.push(y[i]);
    }
  }
  const n = px.length;
  if (n < 2) return { slope: NaN, intercept: NaN, r: NaN, n };
  const mx = sum(px) / n;
  const my = sum(py) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (px[i] - mx) ** 2;
    sxy += (px[i] - mx) * (py[i] - my);
    syy += (py[i] - my) ** 2;
  }
  const slope = sxx > 0 ? sxy / sxx : NaN;
  return { slope, intercept: my - slope * mx, r: sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN, n };
}

/** Solves A·x = b by Gaussian elimination with partial pivoting. A is n×n (array of rows). */
export function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error('Singular matrix');
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

export function round(v, digits = 2) {
  if (!isNum(v)) return null;
  const k = 10 ** digits;
  return Math.round(v * k) / k;
}

/** Deterministic PRNG (for tests and reproducible stimulus sequences). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal deviate (Box–Muller). */
export function gauss(rng = Math.random) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

export function shuffle(a, rng = Math.random) {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
