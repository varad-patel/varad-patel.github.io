// Day 96: Gerrymandering Metrics. The model, with no DOM code.
// Compactness of district shapes (on an equal-area projection) and partisan measures of a state's vote distribution.

import { rng } from "../kit/kit.js";

export const QUANTUM = 100; // stored coordinates are in units of 100 m

/** Rings stored as [x0, y0, dx1, dy1, ...] in 100 m units, decoded to arrays of [x, y] in metres. */
export function decode(rings) {
  return rings.map((flat) => {
    const pts = [];
    let x = flat[0], y = flat[1];
    pts.push([x * QUANTUM, y * QUANTUM]);
    for (let i = 2; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; pts.push([x * QUANTUM, y * QUANTUM]); }
    return pts;
  });
}

/** Signed area by the shoelace formula: positive for an anticlockwise ring, negative for a clockwise one (a hole). */
export function signedArea(ring) {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % n]; s += x1 * y2 - x2 * y1; }
  return s / 2;
}
export const ringLength = (ring) => { let s = 0; for (let i = 0, n = ring.length; i < n; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % n]; s += Math.hypot(x2 - x1, y2 - y1); } return s; };

/** Convex hull by Andrew's monotone chain; returns the hull's corners anticlockwise. */
export function convexHull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Smallest circle containing all points (Welzl's randomised incremental algorithm, seeded so it is repeatable). */
export function minCircle(points) {
  const r = rng(7);
  const p = r.shuffle(points);
  const inside = (c, q) => Math.hypot(q[0] - c.x, q[1] - c.y) <= c.r * (1 + 1e-12) + 1e-9;
  const two = (a, b) => ({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, r: Math.hypot(a[0] - b[0], a[1] - b[1]) / 2 });
  const three = (a, b, c) => {
    const ax = a[0], ay = a[1], bx = b[0] - ax, by = b[1] - ay, cx = c[0] - ax, cy = c[1] - ay;
    const d = 2 * (bx * cy - by * cx);
    if (Math.abs(d) < 1e-12) { // collinear: the widest pair
      const cands = [two(a, b), two(a, c), two(b, c)];
      return cands.reduce((m, q) => (q.r > m.r ? q : m));
    }
    const ux = (cy * (bx * bx + by * by) - by * (cx * cx + cy * cy)) / d, uy = (bx * (cx * cx + cy * cy) - cx * (bx * bx + by * by)) / d;
    return { x: ax + ux, y: ay + uy, r: Math.hypot(ux, uy) };
  };
  let c = { x: p[0][0], y: p[0][1], r: 0 };
  for (let i = 1; i < p.length; i++) {
    if (inside(c, p[i])) continue;
    c = { x: p[i][0], y: p[i][1], r: 0 };
    for (let j = 0; j < i; j++) {
      if (inside(c, p[j])) continue;
      c = two(p[i], p[j]);
      for (let k = 0; k < j; k++) if (!inside(c, p[k])) c = three(p[i], p[j], p[k]);
    }
  }
  return c;
}

/**
 * Compactness of a district given as rings (exteriors anticlockwise, holes clockwise), all parts together:
 * A = sum of signed ring areas, P = sum of all ring lengths, Polsby-Popper = 4 pi A / P^2,
 * Reock = A / (area of the smallest circle around every point), convex hull ratio = A / (area of the hull).
 */
export function compactness(rings) {
  let A = 0, P = 0;
  const pts = [];
  for (const r of rings) { A += signedArea(r); P += ringLength(r); for (const q of r) pts.push(q); }
  const hull = convexHull(pts);
  const H = signedArea(hull);
  const c = minCircle(pts);
  return { area: A, perim: P, pp: (4 * Math.PI * A) / (P * P), reock: A / (Math.PI * c.r * c.r), hull: A / H, circle: c, hullPts: hull };
}

/* ------------------------------------------------------------- partisan */

/**
 * Each district's Democratic share of the two-party vote. Uncontested districts get `imputed` for the party that ran
 * (and 1 - imputed for the other), or, with { imputed: null }, the votes as recorded (100% to the party that ran).
 */
export function shares(districts, { imputed = 0.75 } = {}) {
  return districts.map((d) => {
    if (d.unc) {
      const ran = imputed == null ? 1 : imputed;
      return d.unc === "D" ? ran : 1 - ran;
    }
    const [D, R] = d.votes;
    return D / (D + R);
  });
}

const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

/**
 * Partisan measures of a vector of Democratic shares, as defined by Warrington (2019, section 3). Positive values
 * favour the Republicans for every measure, negative values the Democrats.
 *   efficiency gap   EG = (1/N) sum (wD(i) - wR(i)), wasted share wD = p - 1/2 where D wins, p where D loses
 *   mean-median      MM = mean(p) - median(p)
 *   partisan bias    Bias = 1/2 - #{i : p_i > mean(p)} / N   (uniform swing to a 50-50 vote)
 *   declination      Dec = 2 (thetaD - thetaR) / pi, thetaD = atan(2z / (k'/N)), thetaR = atan(2y / (k/N)),
 *                    y, z = half the average winning margins of R and D; undefined if one party wins every seat
 * A district at exactly 50% counts as won by the Republicans, as in Warrington's ordering (p_i <= 1/2).
 */
export function measures(p) {
  const N = p.length;
  if (!N) return null;
  const mean = p.reduce((a, b) => a + b, 0) / N;
  const wD = (x) => (x > 0.5 ? x - 0.5 : x);
  const wR = (x) => (x > 0.5 ? 1 - x : 0.5 - x);
  const eg = p.reduce((s, x) => s + wD(x) - wR(x), 0) / N;
  const mm = mean - median(p);
  const bias = 0.5 - p.filter((x) => x > mean).length / N;
  const lost = p.filter((x) => x <= 0.5), won = p.filter((x) => x > 0.5);
  const k = lost.length, k2 = won.length;
  let dec = null;
  if (k && k2) {
    const y = lost.reduce((s, x) => s + (0.5 - x), 0) / k;
    const z = won.reduce((s, x) => s + (x - 0.5), 0) / k2;
    dec = (2 * (Math.atan((2 * z) / (k2 / N)) - Math.atan((2 * y) / (k / N)))) / Math.PI;
  }
  return { N, dSeats: k2, rSeats: k, mean, median: median(p), eg, mm, bias, dec };
}

/**
 * Seats-votes curve under uniform swing: add the same shift s to every district's share; the Democrats' mean share
 * becomes V = mean + s and they win the districts with p_i + s > 1/2. Returns [V, seat share] at V = 0 and at every
 * V where a district changes hands (the seat share just above it), ending at V = 1, for drawing as steps.
 */
export function seatsVotes(p) {
  const N = p.length, mean = p.reduce((a, b) => a + b, 0) / N;
  const seatsAtShift = (s) => p.filter((x) => x + s > 0.5).length / N;
  const pts = [[0, seatsAtShift(-mean)]];
  for (const b of [...new Set(p.map((x) => mean + 0.5 - x))].sort((a, c) => a - c)) {
    if (b <= 0 || b >= 1) continue;
    pts.push([b, seatsAtShift(b - mean + 1e-12)]);
  }
  pts.push([1, seatsAtShift(1 - mean)]);
  return pts;
}

/** Words for a measure's sign: which party it favours, by this measure's reading. */
export const favours = (x, eps = 1e-12) => (x == null ? null : x > eps ? "Republicans" : x < -eps ? "Democrats" : "neither party");
