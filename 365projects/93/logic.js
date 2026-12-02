// Day 93: Condorcet Cycle Probability. The model, with no DOM code.
// How often do majority preferences fail to produce a Condorcet winner, and how often do they cycle, for a chosen
// number of voters and candidates? Exact where a calculation is feasible, by seeded simulation otherwise.

import { rng, stats } from "../kit/kit.js";

export const CULTURES = [
  { value: "ic", label: "Impartial culture", short: "impartial culture" },
  { value: "iac", label: "Impartial anonymous culture", short: "impartial anonymous culture" },
  { value: "spatial", label: "Voters and candidates on a map", short: "the two-dimensional spatial model" },
];
export const LIMITS = { minM: 3, maxM: 10, maxMIac: 6, maxN: 10001, budget: 1e7, work: 1.5e9 };

/* ------------------------------------------------------------------ the majority relation */

/**
 * margin[x][y] is the number of voters ranking x above y minus the number ranking y above x. Returns whether some
 * candidate beats every other by a strict majority (a Condorcet winner), and whether the strict majority relation
 * contains a cycle anywhere (x beats y beats ... beats x), found by peeling off candidates who beat no one still left.
 */
export function majorityFacts(margin, m) {
  let cw = false;
  for (let x = 0; x < m && !cw; x++) {
    let all = true;
    for (let y = 0; y < m; y++) if (y !== x && !(margin[x][y] > 0)) { all = false; break; }
    cw = all;
  }
  const left = new Set(Array.from({ length: m }, (_, i) => i));
  let removed = true;
  while (removed && left.size) {
    removed = false;
    for (const x of left) {
      let beatsSomeone = false;
      for (const y of left) if (y !== x && margin[x][y] > 0) { beatsSomeone = true; break; }
      if (!beatsSomeone) { left.delete(x); removed = true; }
    }
  }
  return { cw, cycle: left.size > 0 };
}

/* ------------------------------------------------------------------ exact: impartial culture */

/** log n! for n = 0..N, by summing logs (exact enough: the error grows like N times the rounding of one log). */
function logFactorials(N) {
  const f = new Float64Array(N + 1);
  for (let i = 2; i <= N; i++) f[i] = f[i - 1] + Math.log(i);
  return f;
}

/**
 * Three candidates, impartial culture: the probability that candidate A beats both others, as a generator (it
 * yields after every row). Classify each voter by where A stands: first (probability 1/3), last (1/3), between
 * with B above (1/6), between with C above (1/6). With b voters putting A last, c putting B > A > C and d putting
 * C > A > B, A beats B and C exactly when b + c and b + d are both at most T = ceil(N/2) - 1. Given b, the t = c + d
 * middle voters are Binomial(N - b, 1/2) and c given t is Binomial(t, 1/2), so
 *   P = sum over b of Bin(N, 1/3)(b) * sum over t of Bin(N - b, 1/2)(t) * P(t - (T - b) <= c <= T - b),
 * a double sum of about N^2 / 2 terms.
 */
function* icThreeWins(N) {
  const T = Math.ceil(N / 2) - 1;
  const lf = logFactorials(N);
  const lc = (n, k) => lf[n] - lf[k] - lf[n - k];
  const pB = Float64Array.from({ length: T + 1 }, (_, b) => Math.exp(lc(N, b) + b * Math.log(1 / 3) + (N - b) * Math.log(2 / 3)));
  let total = 0;
  const cdf = new Float64Array(N + 2);
  for (let t = 0; t <= Math.min(N, 2 * T); t++) {
    // CDF of Binomial(t, 1/2), shifted by one so that cdf[k + 1] = P(c <= k).
    let acc = 0;
    const lh = -t * Math.LN2;
    cdf[0] = 0;
    for (let k = 0; k <= t; k++) { acc += Math.exp(lc(t, k) + lh); cdf[k + 1] = acc; }
    for (let b = 0; b <= T && b <= N - t; b++) {
      const h = T - b;
      const lo = Math.max(0, t - h), hi = Math.min(t, h);
      if (lo > hi) continue;
      const pt = Math.exp(lc(N - b, t) - (N - b) * Math.LN2);
      total += pB[b] * pt * (cdf[hi + 1] - cdf[lo]);
    }
    yield;
  }
  return total;
}

/** Binomial coefficient as a float (exact for the small values used here). */
function choose(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** Upper bound on the work of the dynamic programme below: states times subsets times voters. */
export function icDpCost(m, N) {
  const T = Math.ceil(N / 2) - 1;
  return choose(T + m - 1, m - 1) * 2 ** (m - 1) * N;
}

/**
 * Any number of candidates, impartial culture: the probability that candidate 1 beats every other. Under impartial
 * culture a voter puts candidate 1 in each place with probability 1/m, and the set S of rivals above them is then a
 * uniformly random set of that size, so P(S) = 1 / (m * C(m - 1, |S|)). Candidate 1 beats rival j when X_j, the
 * number of voters ranking j above 1, is at most T = ceil(N/2) - 1. The rivals are interchangeable, so the state after
 * each voter is the sorted list of the X_j; states with any X_j above T can never recover and are dropped. A generator.
 */
function* icDpWins(m, N) {
  const T = Math.ceil(N / 2) - 1;
  const r = m - 1;
  // Probability of one particular set of s rivals above candidate 1.
  const pSet = Array.from({ length: r + 1 }, (_, s) => 1 / (m * choose(r, s)));
  const base = T + 1;
  const encode = (v) => { let k = 0; for (let j = r - 1; j >= 0; j--) k = k * base + v[j]; return k; };
  let cur = new Map([[0, { v: new Array(r).fill(0), p: 1 }]]);
  let work = 0;
  for (let voter = 0; voter < N; voter++) {
    const next = new Map();
    for (const { v, p } of cur.values()) {
      // Rivals with equal counts are interchangeable: which of them the voter puts above candidate 1 does not matter,
      // only how many. So for each run of equal values choose how many to raise (the last ones, keeping the list
      // sorted), weighted by the number of ways to pick them.
      const runs = [];
      for (let j = 0; j < r; j++) if (j === 0 || v[j] !== v[j - 1]) runs.push({ start: j, len: 1, val: v[j] }); else runs.at(-1).len++;
      const pick = new Array(runs.length).fill(0);
      for (;;) {
        // A step is a few hundred of these choices, wherever it falls, so that no step runs long.
        if (++work % 300 === 0) yield;
        let size = 0, ways = 1, ok = true;
        for (let q = 0; q < runs.length; q++) {
          if (pick[q]) { if (runs[q].val + 1 > T) { ok = false; break; } size += pick[q]; ways *= choose(runs[q].len, pick[q]); }
        }
        if (ok) {
          const w = v.slice();
          for (let q = 0; q < runs.length; q++) for (let i = 0; i < pick[q]; i++) w[runs[q].start + runs[q].len - 1 - i]++;
          const k = encode(w), add = p * ways * pSet[size];
          const e = next.get(k);
          if (e) e.p += add; else next.set(k, { v: w, p: add });
        }
        let q = 0;
        while (q < runs.length && pick[q] === runs[q].len) pick[q++] = 0;
        if (q === runs.length) break;
        pick[q]++;
      }
    }
    cur = next;
  }
  let total = 0;
  for (const { p } of cur.values()) total += p;
  return total;
}

/* ------------------------------------------------------------------ exact: impartial anonymous culture */

/**
 * Three candidates, impartial anonymous culture: every way of splitting N voters among the six rankings is equally
 * likely, so the probability is a count divided by C(N + 5, 5). Write a for the voters ranking A first (split
 * between A > B > C and A > C > B in a + 1 ways), b for A last (b + 1 ways), c for B > A > C and d for C > A > B.
 * A beats both rivals when b + c and b + d are at most T; the sum over d is an arithmetic series, so the count takes
 * about N^2 / 4 steps.
 */
function* iacThreeWins(N) {
  const T = Math.ceil(N / 2) - 1;
  let count = 0;
  for (let b = 0; b <= T; b++) {
    for (let c = 0; c <= T - b && b + c <= N; c++) {
      const D = Math.min(T - b, N - b - c);
      const K = N - b - c + 1;
      count += (b + 1) * ((D + 1) * K - (D * (D + 1)) / 2);
    }
    if (b % 10 === 9) yield;
  }
  return { count, total: choose(N + 5, 5) };
}

/* ------------------------------------------------------------------ exact: which method, and the limits */

/** Is there an exact method for this setting, and which? */
export function exactMethod(culture, m, N) {
  if (culture === "ic" && m === 3) return "formula";
  if (culture === "ic" && icDpCost(m, N) <= LIMITS.budget) return "dp";
  if (culture === "iac" && m === 3) return "count";
  return null;
}

/**
 * The exact probability that there is a Condorcet winner, as a generator; its return value is the probability, or
 * null when no exact method is feasible. At most one candidate can beat all the others, so the events "candidate i
 * is the Condorcet winner" are disjoint and, by symmetry, equally likely: P = m * P(candidate 1 is).
 */
export function* exactWinner(culture, m, N) {
  const method = exactMethod(culture, m, N);
  if (N === 1) return 1;
  if (method === "formula") return 3 * (yield* icThreeWins(N));
  if (method === "dp") return m * (yield* icDpWins(m, N));
  if (method === "count") { const r = yield* iacThreeWins(N); return (3 * r.count) / r.total; }
  return null;
}

/** exactWinner run to the end in one go. */
export function exactNow(culture, m, N) {
  const it = exactWinner(culture, m, N);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/**
 * The limit, as the number of voters grows, of the probability of a Condorcet winner under impartial culture. Each
 * voter's contributions to candidate 1's margins over two rivals have correlation 1/3, so the margins tend to
 * normal variables Z_j with that correlation, which can be written Z_j = sqrt(1/3) U + sqrt(2/3) E_j with U and the
 * E_j independent standard normals. Then P(all Z_j > 0) = integral of phi(u) Phi(u / sqrt 2)^(m - 1) du, and the
 * probability of a Condorcet winner is m times that. Integrated by Simpson's rule on [-10, 10].
 */
export function icLimit(m) {
  const f = (u) => stats.normalPdf(u) * stats.normalCdf(u / Math.SQRT2) ** (m - 1);
  const steps = 4000, a = -10, b = 10, h = (b - a) / steps;
  let s = f(a) + f(b);
  for (let i = 1; i < steps; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return (m * s * h) / 3;
}

/** Guilbaud's closed form for three candidates. */
export const GUILBAUD = 3 / 4 + (3 / (2 * Math.PI)) * Math.asin(1 / 3);

/** Known limits under impartial anonymous culture: 15/16 for three candidates, 1717/2048 for four. */
export const IAC_LIMIT = { 3: 15 / 16, 4: 1717 / 2048 };

/* ------------------------------------------------------------------ simulation */

function rankings(m) {
  const out = [];
  const go = (prefix, rest) => {
    if (!rest.length) { out.push(prefix); return; }
    rest.forEach((c, i) => go([...prefix, c], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  go([], Array.from({ length: m }, (_, i) => i));
  return out;
}

/** Work units for one simulation run, for the page's limit on how long a run may take. */
export function workOf(culture, m, N, trials) {
  const pairs = (m * (m - 1)) / 2;
  if (culture === "iac") { let f = 1; for (let i = 2; i <= m; i++) f *= i; return trials * (f * pairs + f); }
  return trials * N * (pairs + m * 2);
}

/**
 * Draw one electorate and return the margins. Impartial culture: each voter's ranking is uniform over the m!
 * rankings, independently. Impartial anonymous culture: every way of splitting N voters among the m! rankings is
 * equally likely; it is drawn by choosing m! - 1 of the N + m! - 1 places in a row as dividers. Spatial: candidates
 * and voters are drawn from a standard two-dimensional normal distribution, and each voter ranks the candidates from
 * nearest to furthest.
 */
function makeDraw(culture, m, N, r) {
  const margin = Array.from({ length: m }, () => new Int32Array(m));
  const reset = () => { for (const row of margin) row.fill(0); };
  const pos = new Int32Array(m);
  const addRanking = (order, weight) => {
    for (let i = 0; i < m; i++) pos[order[i]] = i;
    for (let x = 0; x < m; x++) for (let y = x + 1; y < m; y++) {
      if (pos[x] < pos[y]) { margin[x][y] += weight; margin[y][x] -= weight; } else { margin[y][x] += weight; margin[x][y] -= weight; }
    }
  };
  if (culture === "ic") {
    const order = Array.from({ length: m }, (_, i) => i);
    return () => {
      reset();
      for (let v = 0; v < N; v++) {
        for (let i = m - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
        addRanking(order, 1);
      }
      return margin;
    };
  }
  if (culture === "iac") {
    const all = rankings(m);
    const K = all.length;
    const slots = N + K - 1;
    return () => {
      reset();
      // K - 1 distinct places out of `slots`, by Floyd's method, sorted; the gaps between them are the counts.
      const chosen = new Set();
      for (let j = slots - (K - 1); j < slots; j++) { const t = Math.floor(r() * (j + 1)); chosen.add(chosen.has(t) ? j : t); }
      const bars = [...chosen].sort((a, b) => a - b);
      let prev = -1;
      for (let k = 0; k < K; k++) {
        const bar = k < K - 1 ? bars[k] : slots;
        const count = bar - prev - 1;
        prev = bar;
        if (count) addRanking(all[k], count);
      }
      return margin;
    };
  }
  // Spatial.
  const cx = new Float64Array(m), cy = new Float64Array(m), dist = new Float64Array(m);
  const order = Array.from({ length: m }, (_, i) => i);
  return () => {
    reset();
    for (let c = 0; c < m; c++) { cx[c] = r.normal(); cy[c] = r.normal(); }
    for (let v = 0; v < N; v++) {
      const vx = r.normal(), vy = r.normal();
      for (let c = 0; c < m; c++) dist[c] = (vx - cx[c]) ** 2 + (vy - cy[c]) ** 2;
      order.sort((a, b) => dist[a] - dist[b]);
      addRanking(order, 1);
    }
    return margin;
  };
}

/**
 * Simulate `trials` electorates in slices: a generator that yields { done } now and then and returns the counts.
 * Electorate k uses its own generator seeded with seed + k, so a run can be repeated exactly and stopped at any point
 * without changing the electorates already drawn.
 */
export function* simulate({ culture, m, N, trials, seed }) {
  const out = { trials: 0, cw: 0, cycle: 0, noCwNoCycle: 0 };
  for (let k = 0; k < trials; k++) {
    const r = rng((seed + k) >>> 0);
    const draw = makeDraw(culture, m, N, r);
    const f = majorityFacts(draw(), m);
    out.trials++;
    if (f.cw) out.cw++;
    if (f.cycle) out.cycle++;
    if (!f.cw && !f.cycle) out.noCwNoCycle++;
    yield out;
  }
  return out;
}

/** simulate run to the end in one go (for tests). */
export function simulateNow(opts) {
  const it = simulate(opts);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/** 95% interval for a share by Wilson's method. */
export function wilson(k, n, z = 1.959964) {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/* ------------------------------------------------------------------ published values */

/**
 * Probability of a Condorcet winner under impartial culture, as tabulated in Table 1 of Harrison-Trainor (2022),
 * which compiles the values computed by Gehrlein and Fishburn and others (n voters across, m candidates). The limit
 * row is from Niemi and Weisberg (1968) and Garman and Kamien (1968), via the same table.
 */
export const PUBLISHED = {
  3: { 3: 0.94444, 5: 0.93056, 7: 0.92498, 9: 0.92202, 11: 0.92019, 13: 0.91893, 15: 0.91802, Infinity: 0.9123 },
  4: { 3: 0.88889, 5: 0.86111, 7: 0.84997, 9: 0.84405, 11: 0.84037, 13: 0.83786, 15: 0.83604, Infinity: 0.8245 },
  5: { 3: 0.84000, 5: 0.80048, 7: 0.78467, 9: 0.77628, 11: 0.77108, 13: 0.76753, 15: 0.76496, Infinity: 0.7487 },
  6: { 3: 0.79778, 5: 0.74865, 7: 0.72908, 9: 0.71873, 11: 0.71231, 13: 0.70194, 15: 0.70476, Infinity: 0.6848 },
  7: { 3: 0.76120, 5: 0.70424, 7: 0.68168, 9: 0.66976, 11: 0.66238, 13: 0.65736, 15: 0.65372, Infinity: 0.6308 },
  8: { 3: 0.72925, 5: 0.66588, 7: 0.64090, Infinity: 0.5849 },
  9: { Infinity: 0.5455 },
  10: { Infinity: 0.5113 },
};
