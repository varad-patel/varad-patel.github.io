// Day 116: P-Hacking Game. The model, with no DOM code.
//
// A fictional experiment in which nothing works: three groups of students (no walk, a 10-minute walk, a 20-minute
// walk before a test), two test scores that are pure noise, and a gender recorded for each student. Every analysis
// the visitor can choose is an ordinary least-squares regression with a t-test of one coefficient, so every p-value
// is exact under the stated model. The second half of the file simulates many such studies, and many independent
// tests, and applies the corrections for multiple comparisons.

import { rng, stats } from "../kit/kit.js";

/* =================================================================== distributions */

/** Continued fraction for the regularised incomplete beta function (modified Lentz). */
function betacf(a, b, x) {
  const TINY = 1e-300;
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < TINY) d = TINY;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 400; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c; if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}

/** Regularised incomplete beta function I_x(a, b). */
export function ibeta(x, a, b) {
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(stats.logGamma(a + b) - stats.logGamma(a) - stats.logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  return x < (a + 1) / (a + b + 2) ? (front * betacf(a, b, x)) / a : 1 - (front * betacf(b, a, 1 - x)) / b;
}

/** Two-sided p-value of Student's t with df degrees of freedom: P(|T| >= |t|) = I_{df/(df+t^2)}(df/2, 1/2). */
export function pTwoSided(t, df) {
  if (!Number.isFinite(t)) return Number.isNaN(t) ? NaN : 0;
  return ibeta(df / (df + t * t), df / 2, 0.5);
}

/** The positive t with two-sided p-value alpha (bisection on pTwoSided, which falls as t grows). */
export function tCritical(alpha, df) {
  let lo = 0, hi = 2;
  while (pTwoSided(hi, df) > alpha) hi *= 2;
  for (let i = 0; i < 200 && hi - lo > 1e-12 * hi; i++) {
    const mid = (lo + hi) / 2;
    if (pTwoSided(mid, df) > alpha) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

const SQRT2PI = Math.sqrt(2 * Math.PI);
const phi = (z) => Math.exp(-0.5 * z * z) / SQRT2PI;
/** Standard normal distribution function, from the Chebyshev fit to erfc in Numerical Recipes (erfcc), fractional error below 1.2e-7. */
export function normalCdf(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * x);
  const erfc = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return z >= 0 ? 1 - erfc / 2 : erfc / 2;
}

/**
 * E[f(S)] where S = sqrt(V / df) and V has a chi-squared distribution with df degrees of freedom: the denominator
 * of a t statistic. Simpson's rule on log S, over a range that holds all but a negligible part of the distribution.
 */
export function overS(df, f, points = 2000) {
  const sd = Math.sqrt(1 / (2 * df));
  const lo = Math.max(-12, -24 * sd - 0.5 / df), hi = Math.min(3.5, 24 * sd);
  const k = df / 2;
  const logConst = Math.log(2) + Math.log(df) - k * Math.log(2) - stats.logGamma(k);
  const n = points % 2 ? points + 1 : points;
  const h = (hi - lo) / n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const u = lo + i * h, s = Math.exp(u), v = df * s * s;
    // density of S at s, times ds/du = s
    const dens = Math.exp(logConst + Math.log(s) + (k - 1) * Math.log(v) - v / 2) * s;
    const w = i === 0 || i === n ? 1 : i % 2 ? 4 : 2;
    sum += w * dens * f(s);
  }
  return (sum * h) / 3;
}

/**
 * Power of a two-sided two-sample t-test with n per group and standardised effect d: P(|T| > c) where T has a
 * noncentral t distribution with 2n - 2 degrees of freedom and noncentrality d sqrt(n / 2).
 */
export function power(d, n, alpha) {
  const df = 2 * n - 2;
  const delta = d * Math.sqrt(n / 2);
  const c = tCritical(alpha, df);
  return overS(df, (s) => 1 - normalCdf(c * s - delta) + normalCdf(-c * s - delta));
}

/* ====================================================================== the study */

export const DESIGN = {
  groups: ["No walk", "10-minute walk", "20-minute walk"],
  first: 20, extra: 10, perGroup: 30,
  rho: 0.5, mean: 50, sd: 10,
  outcomes: ["Memory test", "Puzzle test", "Average of the two tests"],
};

/**
 * One study of pure noise. Students 0..29 are in group 0, 30..59 in group 1, 60..89 in group 2; in each group the
 * first 20 are recruited at the start and the last 10 only if the researcher recruits more. Each student has a
 * gender (1 man, 0 woman, a fair coin) and two scores with mean 50, SD 10 and correlation 0.5. Nothing depends on
 * the group.
 */
export function makeStudy(seed) {
  const r = rng(seed);
  const N = DESIGN.groups.length * DESIGN.perGroup;
  const man = new Uint8Array(N), y1 = new Float64Array(N), y2 = new Float64Array(N), y3 = new Float64Array(N);
  const b = Math.sqrt(1 - DESIGN.rho ** 2);
  for (let i = 0; i < N; i++) {
    man[i] = r() < 0.5 ? 1 : 0;
    const z1 = r.normal(), z2 = r.normal();
    y1[i] = DESIGN.mean + DESIGN.sd * z1;
    y2[i] = DESIGN.mean + DESIGN.sd * (DESIGN.rho * z1 + b * z2);
    y3[i] = (y1[i] + y2[i]) / 2;
  }
  return { seed, man, y1, y2, y3 };
}

export const COMPARISONS = [
  { id: "2v0", label: "20-minute walk against no walk", groups: [0, 2] },
  { id: "1v0", label: "10-minute walk against no walk", groups: [0, 1] },
  { id: "2v1", label: "20-minute walk against 10-minute walk", groups: [1, 2] },
  { id: "trend", label: "Trend across all three groups", groups: [0, 1, 2] },
];
export const WHO = [
  { id: "all", label: "Everyone" },
  { id: "women", label: "Women only" },
  { id: "men", label: "Men only" },
];
export const COVARIATES = [
  { id: "none", label: "No adjustment" },
  { id: "gender", label: "Adjust for gender" },
  { id: "interaction", label: "Gender and its interaction with the walk" },
];

/** The analysis written down before the data were seen. */
export const PREREGISTERED = { outcome: 0, compare: "2v0", n: 20, who: "all", covariate: "none", outliers: false };

export const specKey = (s) => `${s.outcome}|${s.compare}|${s.n}|${s.who}|${s.covariate}|${s.outliers ? 1 : 0}`;
export const sameSpec = (a, b) => specKey(a) === specKey(b);

/** A covariate needs both genders, so it is only offered when everyone is analysed. */
export const validSpec = (s) => s.who === "all" || s.covariate === "none";

/** Every distinct analysis, the preregistered one first: 3 outcomes x 4 comparisons x 2 sample sizes x 5 (who, covariate) x 2 = 240. */
export function allSpecs() {
  const out = [];
  for (const outcome of [0, 1, 2]) for (const c of COMPARISONS) for (const n of [20, 30])
    for (const w of WHO) for (const cov of COVARIATES) for (const outliers of [false, true]) {
      const s = { outcome, compare: c.id, n, who: w.id, covariate: cov.id, outliers };
      if (validSpec(s)) out.push(s);
    }
  const k = out.findIndex((s) => sameSpec(s, PREREGISTERED));
  return [out[k], ...out.slice(0, k), ...out.slice(k + 1)];
}

export function describe(s) {
  const c = COMPARISONS.find((x) => x.id === s.compare);
  const parts = [DESIGN.outcomes[s.outcome], c.label.charAt(0).toLowerCase() + c.label.slice(1), `${s.n} per group`];
  if (s.who !== "all") parts.push(WHO.find((w) => w.id === s.who).label.toLowerCase());
  if (s.covariate === "gender") parts.push("adjusted for gender");
  if (s.covariate === "interaction") parts.push("with a gender interaction");
  if (s.outliers) parts.push("outliers dropped");
  return parts.join(", ");
}

/**
 * Least squares for a handful of predictors. X is a flat row-major array (n rows, p columns). Returns the
 * coefficient j, its standard error and the residual degrees of freedom, or null if the design is singular.
 */
export function olsCoef(X, y, n, p, j) {
  return fitInto(X, y, n, p, j, FIT) ? { estimate: FIT[0], se: FIT[1], df: FIT[2] } : null;
}

// Scratch space for up to four predictors, reused by every fit so the simulation allocates nothing.
const FIT = new Float64Array(3);
const SA = new Float64Array(16), SB = new Float64Array(4), SL = new Float64Array(16), SZ = new Float64Array(4), SBETA = new Float64Array(4), SINV = new Float64Array(4), SE = new Float64Array(4);

/** Solve (L L') x = rhs into x, using the Cholesky factor in SL. */
function cholSolve(p, rhs, x) {
  for (let a = 0; a < p; a++) { let s = rhs[a]; for (let k = 0; k < a; k++) s -= SL[a * p + k] * SZ[k]; SZ[a] = s / SL[a * p + a]; }
  for (let a = p - 1; a >= 0; a--) { let s = SZ[a]; for (let k = a + 1; k < p; k++) s -= SL[k * p + a] * x[k]; x[a] = s / SL[a * p + a]; }
}

/** The fit itself: writes [estimate, se, df] into out and returns true, or returns false if the design is singular. */
function fitInto(X, y, n, p, j, out) {
  const A = SA, b = SB, L = SL;
  A.fill(0, 0, p * p); b.fill(0, 0, p); L.fill(0, 0, p * p);
  for (let i = 0; i < n; i++) {
    const o = i * p;
    for (let a = 0; a < p; a++) {
      const xa = X[o + a];
      b[a] += xa * y[i];
      for (let c = a; c < p; c++) A[a * p + c] += xa * X[o + c];
    }
  }
  for (let a = 0; a < p; a++) for (let c = 0; c < a; c++) A[a * p + c] = A[c * p + a];
  // Cholesky A = L L'.
  for (let a = 0; a < p; a++) {
    for (let c = 0; c <= a; c++) {
      let s = A[a * p + c];
      for (let k = 0; k < c; k++) s -= L[a * p + k] * L[c * p + k];
      if (a === c) {
        if (!(s > 1e-9 * Math.max(1, A[a * p + a]))) return false;
        L[a * p + a] = Math.sqrt(s);
      } else L[a * p + c] = s / L[c * p + c];
    }
  }
  cholSolve(p, b, SBETA);
  SE.fill(0, 0, p); SE[j] = 1;
  cholSolve(p, SE, SINV);
  let rss = 0;
  for (let i = 0; i < n; i++) {
    let f = 0;
    for (let a = 0; a < p; a++) f += X[i * p + a] * SBETA[a];
    rss += (y[i] - f) ** 2;
  }
  const df = n - p;
  if (df < 1) return false;
  out[0] = SBETA[j]; out[1] = Math.sqrt((rss / df) * SINV[j]); out[2] = df;
  return true;
}

export const outcomeOf = (study, k, outcome) => (outcome === 0 ? study.y1[k] : outcome === 1 ? study.y2[k] : study.y3[k]);
const groupOf = (k) => Math.floor(k / DESIGN.perGroup);
const COMP = Object.fromEntries(COMPARISONS.map((c) => [c.id, c]));
const MAXN = DESIGN.groups.length * DESIGN.perGroup;
const IDX = new Int32Array(MAXN), XB = new Float64Array(MAXN * 4), YB = new Float64Array(MAXN);

/**
 * Run one analysis. The coefficient tested is the walk effect: the difference between the two groups' means
 * (later group minus earlier group) or, for the trend, the change per step from no walk to 10 to 20 minutes.
 * With a gender interaction, gender is coded -1 and +1 so the walk coefficient is the average of the effects in
 * women and men. Outliers: values more than 2 sample SDs from their own group's mean are dropped, once.
 * With detail false (the simulation) the lists of students used and dropped are left out.
 */
export function analyse(study, s, detail = true) {
  const dropped = detail ? [] : null;
  const code = core(study, s, dropped);
  const base = { spec: s, perGroup: Array.from(PER.subarray(0, COMP[s.compare].groups.length)) };
  if (detail) { base.rows = Array.from(IDX.subarray(0, NUSED)); base.dropped = dropped; }
  if (code === 1) return { ...base, error: "Too few students in a group for this analysis." };
  if (code === 2) return { ...base, error: "This analysis cannot be fitted to these students (for example, one group has only one gender)." };
  const t = FIT[0] / FIT[1];
  return { ...base, estimate: FIT[0], se: FIT[1], df: FIT[2], t, p: pTwoSided(t, FIT[2]) };
}

/** The p-value of one analysis, or NaN if it cannot be fitted. The same arithmetic as analyse(), with nothing allocated. */
export function pValue(study, s) {
  if (core(study, s, null) !== 0) return NaN;
  return pTwoSided(FIT[0] / FIT[1], FIT[2]);
}

const PER = new Int32Array(3);
let NUSED = 0;
/** Pick the students, apply the outlier rule and fit. Returns 0 (fitted, result in FIT), 1 (too few) or 2 (singular). */
function core(study, s, dropped) {
  const G = COMP[s.compare].groups, P = DESIGN.perGroup;
  const Y = s.outcome === 0 ? study.y1 : s.outcome === 1 ? study.y2 : study.y3;
  const man = study.man, who = s.who === "women" ? 1 : s.who === "men" ? 0 : -1;
  let n = 0, few = false;
  for (let gi = 0; gi < G.length; gi++) {
    const g = G[gi], start = n;
    for (let i = 0; i < s.n; i++) {
      const k = g * P + i;
      if (man[k] === who) continue;
      IDX[n++] = k;
    }
    const m0 = n - start;
    if (s.outliers && m0 >= 3) {
      let sum = 0;
      for (let j = start; j < n; j++) sum += Y[IDX[j]];
      const m = sum / m0;
      let ss = 0;
      for (let j = start; j < n; j++) ss += (Y[IDX[j]] - m) ** 2;
      const lim = 2 * Math.sqrt(ss / (m0 - 1));
      let w = start;
      for (let j = start; j < n; j++) {
        const k = IDX[j];
        if (Math.abs(Y[k] - m) > lim) { if (dropped) dropped.push(k); } else IDX[w++] = k;
      }
      n = w;
    }
    PER[gi] = n - start;
    if (n - start < 2) few = true;
  }
  NUSED = n;
  if (few) return 1;
  const p = s.covariate === "none" ? 2 : s.covariate === "gender" ? 3 : 4;
  const trend = s.compare === "trend", later = G[1];
  for (let i = 0; i < n; i++) {
    const k = IDX[i], grp = groupOf(k);
    const x = trend ? grp - 1 : grp === later ? 1 : 0, g = man[k] ? 1 : -1;
    XB[i * p] = 1; XB[i * p + 1] = x;
    if (p >= 3) XB[i * p + 2] = g;
    if (p === 4) XB[i * p + 3] = x * g;
    YB[i] = Y[k];
  }
  return fitInto(XB, YB, n, p, 1, FIT) ? 0 : 2;
}

/* =================================================================== corrections */

/**
 * Adjusted p-values for k tests. Bonferroni: min(1, k p). Holm (1979): the step-down version of Bonferroni.
 * Benjamini and Hochberg (1995): the step-up procedure that controls the false discovery rate. A test is
 * declared significant when its adjusted p-value is below alpha, which is the same as running the procedure.
 */
export function adjust(ps, method) {
  const k = ps.length;
  if (method === "none" || k === 0) return [...ps];
  if (method === "bonferroni") return ps.map((p) => Math.min(1, p * k));
  const order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = new Array(k);
  if (method === "holm") {
    let run = 0;
    order.forEach(([p, i], j) => { run = Math.max(run, Math.min(1, (k - j) * p)); out[i] = run; });
    return out;
  }
  if (method === "bh") {
    let run = 1;
    for (let j = k - 1; j >= 0; j--) { const [p, i] = order[j]; run = Math.min(run, (k * p) / (j + 1)); out[i] = Math.min(1, run); }
    return out;
  }
  throw new Error(`unknown correction ${method}`);
}
export const METHODS = [
  { id: "none", label: "None" },
  { id: "bonferroni", label: "Bonferroni" },
  { id: "holm", label: "Holm" },
  { id: "bh", label: "Benjamini–Hochberg" },
];

/* ===================================================== many studies: the forking paths */

/**
 * The researcher's forks. Each one widens the set of analyses that are tried on the same data; a study counts
 * as a "finding" if any analysis in the set reaches p < alpha.
 */
export const FORKS = [
  { id: "outcome", label: "Try both tests and their average", short: "Two tests and their average", base: (s) => s.outcome === 0 },
  { id: "n", label: "If nothing is significant, recruit 10 more per group and test again", short: "Recruit 10 more", base: (s) => s.n === 20 },
  { id: "covariate", label: "Adjust for gender, with or without an interaction", short: "Adjust for gender", base: (s) => s.covariate === "none" },
  { id: "compare", label: "Compare any two groups, or test the trend", short: "Any two groups or the trend", base: (s) => s.compare === "2v0" },
  { id: "outliers", label: "Drop outliers, or keep them", short: "Drop outliers", base: (s) => !s.outliers },
  { id: "who", label: "Look at women and men separately", short: "Women and men separately", base: (s) => s.who === "all" },
];

/** Indices into allSpecs() of the analyses a researcher with these forks switched on would try. */
export function strategyIndex(specs, on) {
  const set = new Set(on);
  return specs.map((s, i) => [s, i]).filter(([s]) => FORKS.every((f) => set.has(f.id) || f.base(s))).map(([, i]) => i);
}

export const LIMITS = { studiesMin: 100, studiesMax: 10000, roundsMin: 100, roundsMax: 20000, kMax: 100, nMin: 5, nMax: 500 };

/** Gamma(shape, 1) for shape >= 1, by Marsaglia and Tsang (2000). */
export function gammaDraw(r, shape) {
  const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x, v;
    do { x = r.normal(); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = r();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/**
 * Simulate many studies of pure noise, each analysed every possible way. Yields after every `chunk` studies so the
 * page can draw progress; returns a matrix of p-values (studies x 240, NaN where an analysis could not be fitted).
 */
export function* simulateStudies({ studies, seed }, chunk = 1) {
  const specs = allSpecs();
  const P = new Float64Array(studies * specs.length);
  const master = rng(seed);
  for (let i = 0; i < studies; i++) {
    const study = makeStudy(Math.floor(master() * 4294967296));
    for (let j = 0; j < specs.length; j++) P[i * specs.length + j] = pValue(study, specs[j]);
    if ((i + 1) % chunk === 0 && i + 1 < studies) yield { done: i + 1, of: studies };
  }
  return { specs, studies, P };
}
export function finish(gen) { for (;;) { const s = gen.next(); if (s.done) return s.value; } }

/** Wilson 95% interval for a proportion. */
export function wilson(x, n, z = 1.959963984540054) {
  if (!n) return [NaN, NaN];
  const p = x / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/**
 * The share of studies in which a researcher trying the analyses in `idx` finds p < alpha somewhere, with no
 * correction and with a Bonferroni correction over those analyses (p < alpha / k). Analyses that could not be
 * fitted in a study are skipped, and Bonferroni then divides by the number that could.
 */
export function strategyRate(sim, idx, alpha) {
  const m = sim.specs.length;
  let hits = 0, hitsBonf = 0, used = 0;
  for (let i = 0; i < sim.studies; i++) {
    let min = Infinity, k = 0;
    for (const j of idx) { const p = sim.P[i * m + j]; if (Number.isNaN(p)) continue; k++; if (p < min) min = p; }
    if (!k) continue;
    used++;
    if (min < alpha) hits++;
    if (min < alpha / k) hitsBonf++;
  }
  return { k: idx.length, studies: used, hits, rate: hits / used, ci: wilson(hits, used), hitsBonf, rateBonf: hitsBonf / used, ciBonf: wilson(hitsBonf, used) };
}

/** Chance of at least one p < alpha among k independent tests of true null hypotheses. */
export const anyFalse = (k, alpha) => 1 - (1 - alpha) ** k;

/* ============================================================ many independent tests */

/**
 * Rounds of k independent two-sample t-tests with n per group. The first `real` hypotheses have a true effect of
 * d standard deviations; the rest are pure noise. For each test the difference between the two group means and the
 * pooled variance are drawn from their exact sampling distributions (a normal and an independent scaled chi-squared),
 * which gives the same t statistic as drawing every student. Each round records, for each correction, how many true
 * and false hypotheses were declared significant.
 */
export function* simulateTests({ k, real, d, n, alpha, rounds, seed }, chunk = 50) {
  const r = rng(seed);
  const methods = METHODS.map((m) => m.id);
  const tally = Object.fromEntries(methods.map((m) => [m, { anyFalse: 0, falsePos: 0, truePos: 0, discoveries: 0, fdp: 0, fdp2: 0 }]));
  const df = 2 * n - 2;
  const hist = new Array(20).fill(0);
  let nullCount = 0;
  const ps = new Array(k);
  for (let round = 0; round < rounds; round++) {
    for (let h = 0; h < k; h++) {
      const shift = h < real ? d : 0;
      // Difference in means ~ N(shift, 2/n); pooled variance ~ chi-squared(df) / df, independent of it.
      const diff = shift + r.normal() * Math.sqrt(2 / n);
      const pooled = (2 * gammaDraw(r, df / 2)) / df;
      const t = diff / Math.sqrt(pooled * (2 / n));
      ps[h] = pTwoSided(t, df);
      if (h >= real) { nullCount++; hist[Math.min(19, Math.floor(ps[h] * 20))]++; }
    }
    for (const m of methods) {
      const adj = adjust(ps, m);
      let fp = 0, tp = 0;
      for (let h = 0; h < k; h++) if (adj[h] < alpha) { if (h < real) tp++; else fp++; }
      const t = tally[m];
      t.falsePos += fp; t.truePos += tp; t.discoveries += fp + tp;
      if (fp > 0) t.anyFalse++;
      if (fp + tp > 0) { const q = fp / (fp + tp); t.fdp += q; t.fdp2 += q * q; }
    }
    if ((round + 1) % chunk === 0 && round + 1 < rounds) yield { done: round + 1, of: rounds };
  }
  const out = {};
  for (const m of methods) {
    const t = tally[m];
    out[m] = {
      fwer: t.anyFalse / rounds, fwerCi: wilson(t.anyFalse, rounds),
      falsePerRound: t.falsePos / rounds,
      power: real ? t.truePos / (rounds * real) : NaN,
      fdr: t.fdp / rounds,
      // Standard error of the average false discovery proportion, for judging it against the bound.
      fdrSe: Math.sqrt(Math.max(0, t.fdp2 / rounds - (t.fdp / rounds) ** 2) / rounds),
    };
  }
  return { k, real, d, n, alpha, rounds, results: out, nullHist: hist, nullCount };
}

/**
 * What theory says for the same settings. Without a correction each true null is rejected with probability alpha;
 * Bonferroni tests each at alpha / k. Under the complete null (no real effects) Holm rejects something exactly
 * when Bonferroni does, and Benjamini-Hochberg rejects something with probability exactly alpha for independent
 * tests (Simes 1986). With real effects, Holm controls the familywise error at alpha and Benjamini-Hochberg the
 * false discovery rate at (k0 / k) alpha, where k0 is the number of true nulls.
 */
export function testsTheory({ k, real, d, n, alpha }) {
  const k0 = k - real;
  const out = {
    none: { fwer: anyFalse(k0, alpha), falsePerRound: k0 * alpha, power: real ? power(d, n, alpha) : NaN },
    bonferroni: { fwer: anyFalse(k0, alpha / k), falsePerRound: (k0 * alpha) / k, power: real ? power(d, n, alpha / k) : NaN },
    holm: { fwerAtMost: alpha },
    bh: { fdrAtMost: (k0 / k) * alpha },
  };
  if (real === 0) { out.holm.fwer = out.bonferroni.fwer; out.bh.fwer = alpha; }
  return out;
}

export function checkTests({ k, share, d, n, rounds, alpha }) {
  const problems = [];
  if (!Number.isInteger(k) || k < 1 || k > LIMITS.kMax) problems.push(`Number of hypotheses: give a whole number from 1 to ${LIMITS.kMax}.`);
  if (!Number.isInteger(n) || n < LIMITS.nMin || n > LIMITS.nMax) problems.push(`Students per group: give a whole number from ${LIMITS.nMin} to ${LIMITS.nMax}.`);
  if (!(share >= 0 && share <= 1)) problems.push("Share with a real effect must be between 0% and 100%.");
  if (!(d > 0 && d <= 2)) problems.push("Effect size must be above 0 and at most 2.");
  if (!Number.isInteger(rounds) || rounds < LIMITS.roundsMin || rounds > LIMITS.roundsMax) problems.push(`Rounds: give a whole number from ${LIMITS.roundsMin} to ${LIMITS.roundsMax.toLocaleString("en-GB")}.`);
  if (![0.05, 0.01, 0.005].includes(alpha)) problems.push("Significance level must be 0.05, 0.01 or 0.005.");
  return problems;
}
