// Day 117: Replication Crisis Simulator. The model, with no DOM code.
//
// Part 1 simulates a field of research: many two-group experiments, some of real effects and most of none, each
// tested with Student's t-test, then filtered by bias and by what journals publish, then replicated. Part 2
// simulates many studies of one effect and pools the published ones in a meta-analysis. Every simulated quantity
// that has a closed form or a one-dimensional integral is also computed exactly, so the page can show the two
// side by side.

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
    const dens = Math.exp(logConst + Math.log(s) + (k - 1) * Math.log(v) - v / 2) * s;
    const w = i === 0 || i === n ? 1 : i % 2 ? 4 : 2;
    sum += w * dens * f(s);
  }
  return (sum * h) / 3;
}

/**
 * For a two-sample t-test with n per group and true standardised effect d, T = (Z + delta) / S with
 * delta = d sqrt(n / 2). Returns the chances that T lands beyond +c, beyond -c, in (0, c) and in (-c, 0), and the
 * partial means E[T; T > c] and E[T; T < -c], where c is the two-sided critical value at alpha.
 */
export function tails(d, n, alpha, points = 2000) {
  const df = 2 * n - 2, delta = d * Math.sqrt(n / 2), c = tCritical(alpha, df);
  const up = overS(df, (s) => 1 - normalCdf(c * s - delta), points);
  const down = overS(df, (s) => normalCdf(-c * s - delta), points);
  const pos = 1 - normalCdf(-delta);
  const mUp = overS(df, (s) => (delta * (1 - normalCdf(c * s - delta)) + phi(c * s - delta)) / s, points);
  const mDown = overS(df, (s) => (delta * normalCdf(-c * s - delta) - phi(-c * s - delta)) / s, points);
  return { df, c, delta, up, down, power: up + down, inUp: Math.max(0, pos - up), inDown: Math.max(0, 1 - pos - down), mUp, mDown };
}

/** Power of the two-sided two-sample t-test: the chance of p < alpha when the true effect is d. */
export const power = (d, n, alpha) => tails(d, n, alpha).power;

/* ======================================================================= bias */

/**
 * A biased study reports a result that was not significant as if it were. This simulation assumes the reported
 * p-value is spread evenly between alpha / 2 and alpha ("just significant"), in the direction the data pointed.
 * The table holds the matching |t| at 65 evenly spaced p-values; mean is their average by Simpson's rule.
 */
const BIAS_TABLES = new Map();
export function biasTable(alpha, df) {
  const key = `${alpha}|${df}`;
  if (BIAS_TABLES.has(key)) return BIAS_TABLES.get(key);
  const m = 64, t = new Float64Array(m + 1);
  for (let j = 0; j <= m; j++) t[j] = tCritical(alpha / 2 + (alpha / 2) * (j / m), df);
  let s = 0;
  for (let j = 0; j <= m; j++) s += (j === 0 || j === m ? 1 : j % 2 ? 4 : 2) * t[j];
  const table = {
    t, mean: s / (3 * m),
    /** |t| for a reported p of alpha/2 + u alpha/2, u in [0, 1). */
    at(u) { const x = u * m, j = Math.min(m - 1, Math.floor(x)), f = x - j; return t[j] + f * (t[j + 1] - t[j]); },
  };
  if (BIAS_TABLES.size > 200) BIAS_TABLES.clear();
  BIAS_TABLES.set(key, table);
  return table;
}

/* ============================================================= a field of research */

export const LIMITS = {
  piMin: 0.01, piMax: 0.9, dMin: 0.05, dMax: 1.5, nMin: 5, nMax: 1000, uMax: 0.8, repMin: 1, repMax: 10,
  studiesMin: 1000, studiesMax: 200000, metaKMin: 10, metaKMax: 600, metaNMin: 5, metaNMax: 2000, d0Min: -1, d0Max: 1,
};
export const ALPHAS = [0.05, 0.01, 0.005];

/**
 * Ioannidis (2005): the positive predictive value of a claimed research finding, with R the pre-study odds that a
 * tested relationship is true, 1 - beta the power, u the bias and alpha the significance level:
 * PPV = ([1 - beta] R + u beta R) / (R + alpha - beta R + u - u alpha + u beta R).
 */
export function ioannidisPPV(R, pow, u, alpha) {
  const beta = 1 - pow;
  return ((1 - beta) * R + u * beta * R) / (R + alpha - beta * R + u - u * alpha + u * beta * R);
}

/**
 * Exact values for a field. pi is the share of tested hypotheses that are true, d the true effect when there is
 * one, n the size of each group, u the bias, q the share of non-findings that are published, rep the size of a
 * replication as a multiple of n. A finding is a reported p < alpha, real or produced by bias; every finding is
 * published and replicated once, without bias, and a replication succeeds if it is significant in the same
 * direction as the finding.
 */
export function fieldTheory({ pi, d, n, alpha, u, q, rep }, { exaggeration = true, points = 2000 } = {}) {
  const m = tails(d, n, alpha, points);
  const pw = m.power, beta = 1 - pw;
  const findTrue = pw + u * beta;
  const findNull = alpha + u * (1 - alpha);
  const F = pi * findTrue + (1 - pi) * findNull;
  const ppv = (pi * findTrue) / F;
  const posTrue = m.up + u * m.inUp, negTrue = m.down + u * m.inDown;
  const nRep = Math.round(rep * n);
  const r = tails(d, nRep, alpha, points);
  const repTrue = (posTrue * r.up + negTrue * r.down) / findTrue;
  const repRate = (pi * (posTrue * r.up + negTrue * r.down) + (1 - pi) * findNull * (alpha / 2)) / F;
  const out = {
    power: pw, ppv, falseShare: 1 - ppv, typeS: negTrue / findTrue, findingRate: F, pubSig: F / (F + q * (1 - F)),
    nRep, repPower: r.power, repTrue, repRate, ppvIoannidis: pi < 1 ? ioannidisPPV(pi / (1 - pi), pw, u, alpha) : 1,
  };
  if (exaggeration) {
    const tq = u > 0 ? biasTable(alpha, m.df).mean : 0;
    // Gelman and Carlin's exaggeration ratio is about size, so the estimate's sign is ignored: E[|T|; |T| > c] is
    // mUp - mDown, and a biased report has |t| = tq whichever way the data pointed.
    out.meanAbsEst = (Math.sqrt(2 / n) * (m.mUp - m.mDown + u * tq * (m.inUp + m.inDown))) / findTrue;
    out.exaggeration = out.meanAbsEst / d;
  }
  return out;
}

export function checkField(p) {
  const L = LIMITS, problems = [];
  if (!(p.pi >= L.piMin && p.pi <= L.piMax)) problems.push("Share of true hypotheses must be between 1% and 90%.");
  if (!(p.d >= L.dMin && p.d <= L.dMax)) problems.push(`True effect size must be between ${L.dMin} and ${L.dMax}.`);
  if (!Number.isInteger(p.n) || p.n < L.nMin || p.n > L.nMax) problems.push(`Group size: give a whole number from ${L.nMin} to ${L.nMax.toLocaleString("en-GB")}.`);
  if (!ALPHAS.includes(p.alpha)) problems.push("Significance level must be 0.05, 0.01 or 0.005.");
  if (!(p.u >= 0 && p.u <= L.uMax)) problems.push("Bias must be between 0% and 80%.");
  if (!(p.q >= 0 && p.q <= 1)) problems.push("Share of other results published must be between 0% and 100%.");
  if (!(p.rep >= L.repMin && p.rep <= L.repMax)) problems.push(`Replication size must be between ${L.repMin} and ${L.repMax} times the original.`);
  if (p.studies !== undefined && (!Number.isInteger(p.studies) || p.studies < L.studiesMin || p.studies > L.studiesMax)) problems.push(`Studies: give a whole number from ${L.studiesMin.toLocaleString("en-GB")} to ${L.studiesMax.toLocaleString("en-GB")}.`);
  if (p.seed !== undefined && (!Number.isInteger(p.seed) || p.seed < 0 || p.seed > 4294967295)) problems.push("Random seed: give a whole number from 0 to 4,294,967,295.");
  return problems;
}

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

/** Wilson 95% interval for a proportion. */
export function wilson(x, n, z = 1.959963984540054) {
  if (!n) return [NaN, NaN];
  const p = x / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/** Bins for the histograms of estimates: from well below zero to well above the true effect. */
export function binsFor(d, n) {
  const se = Math.sqrt(2 / n);
  const lo = Math.floor((-4.5 * se) * 20) / 20, hi = Math.ceil((d + 4.5 * se) * 20) / 20;
  const count = 48;
  return { lo, hi, count, width: (hi - lo) / count };
}

/**
 * Simulate a field. Each study draws the difference in means and the pooled standard deviation from their exact
 * sampling distributions (a normal and an independent scaled chi-squared variable), which gives the same t
 * statistic as drawing every participant. Yields every `chunk` studies.
 */
export function* simulateField(p, chunk = 2000) {
  const { pi, d, n, alpha, u, q, rep, studies, seed } = p;
  const r = rng(seed);
  const df = 2 * n - 2, c = tCritical(alpha, df), se = Math.sqrt(2 / n);
  const nr = Math.round(rep * n), dfr = 2 * nr - 2, cr = tCritical(alpha, dfr), ser = Math.sqrt(2 / nr);
  const tq = u > 0 ? biasTable(alpha, df) : null;
  const B = binsFor(d, n);
  const histAll = new Array(B.count).fill(0), histPub = new Array(B.count).fill(0);
  const bin = (x) => Math.min(B.count - 1, Math.max(0, Math.floor((x - B.lo) / B.width)));
  const k = { real: 0, findings: 0, findingsTrue: 0, biased: 0, published: 0, wrongSign: 0, sumAbsEst: 0, reps: 0, repOk: 0, repsTrue: 0, repOkTrue: 0, honestSig: 0, realSig: 0 };
  for (let i = 0; i < studies; i++) {
    const real = r() < pi;
    const shift = real ? d : 0;
    const diff = shift + r.normal() * se;
    const s = Math.sqrt((2 * gammaDraw(r, df / 2)) / df);
    const t = diff / (s * se);
    const sig = Math.abs(t) > c;
    let reported = sig, est = t * se;
    if (!sig && r() < u) { reported = true; k.biased++; const tt = tq.at(r()); est = (t >= 0 ? tt : -tt) * se; }
    const published = reported || r() < q;
    if (real) k.real++;
    if (sig) { k.honestSig++; if (real) k.realSig++; }
    histAll[bin(t * se)]++;
    if (published) { k.published++; histPub[bin(est)]++; }
    if (reported) {
      k.findings++;
      // One replication, the same design with nr per group, no bias.
      const diff2 = shift + r.normal() * ser;
      const s2 = Math.sqrt((2 * gammaDraw(r, dfr / 2)) / dfr);
      const t2 = diff2 / (s2 * ser);
      const ok = Math.abs(t2) > cr && (t2 > 0) === (est > 0);
      k.reps++; if (ok) k.repOk++;
      if (real) {
        k.findingsTrue++; k.sumAbsEst += Math.abs(est); if (est < 0) k.wrongSign++;
        k.repsTrue++; if (ok) k.repOkTrue++;
      }
    }
    if ((i + 1) % chunk === 0 && i + 1 < studies) yield { done: i + 1, of: studies };
  }
  const ppv = k.findingsTrue / k.findings;
  return {
    params: p, nRep: nr, bins: B, histAll, histPub, counts: k,
    falseShare: 1 - ppv, falseCi: wilson(k.findings - k.findingsTrue, k.findings),
    repRate: k.repOk / k.reps, repCi: wilson(k.repOk, k.reps),
    repTrue: k.repOkTrue / k.repsTrue,
    power: k.realSig / k.real,
    typeS: k.wrongSign / k.findingsTrue,
    exaggeration: k.sumAbsEst / k.findingsTrue / d,
    pubSig: k.findings / k.published,
  };
}
export function finish(gen) { for (;;) { const s = gen.next(); if (s.done) return s.value; } }

/** Group sizes for the chart of power, findings that are true and replication against n: 5 to 1,000, evenly on a log scale. */
export function sweepSizes() {
  const out = new Set();
  for (let i = 0; i <= 40; i++) out.add(Math.round(5 * 200 ** (i / 40)));
  return [...out];
}

/** The same exact values at every group size in sweepSizes(), one size per step (600-point integrals are ample for a chart). */
export function* sweepTheory(params) {
  const rows = [];
  for (const n of sweepSizes()) {
    const t = fieldTheory({ ...params, n }, { exaggeration: false, points: 600 });
    rows.push({ n, power: t.power, ppv: t.ppv, repRate: t.repRate });
    yield { done: rows.length };
  }
  return rows;
}

/* =========================================================== a meta-analysis of one effect */

export const RULES = [
  { id: "all", label: "Everything" },
  { id: "sig", label: "Significant either way" },
  { id: "pos", label: "Significant and positive" },
];

/**
 * K studies of one true effect d0. Each has n per group drawn evenly on a log scale between nMin and nMax. A study
 * passes the journal's rule (everything; p < alpha; or p < alpha with a positive estimate); a study that fails is
 * published anyway with probability q. The estimate is Cohen's d (difference in means over the pooled SD) and its
 * standard error is taken as sqrt(2 / n), its value when the true effect is small.
 */
export function simulateMeta({ d0, K, nMin, nMax, alpha, rule, q, seed }) {
  const r = rng(seed);
  const studies = [];
  const lo = Math.log(nMin), hi = Math.log(nMax);
  for (let i = 0; i < K; i++) {
    const n = Math.round(Math.exp(lo + r() * (hi - lo)));
    const df = 2 * n - 2, se = Math.sqrt(2 / n);
    const diff = d0 + r.normal() * se;
    const s = Math.sqrt((2 * gammaDraw(r, df / 2)) / df);
    const est = diff / s, t = est / se;
    const p = pTwoSided(t, df);
    const sig = p < alpha;
    const passes = rule === "all" || (sig && (rule === "sig" || t > 0));
    const published = passes || r() < q;
    studies.push({ n, est, se, t, p, sig, published });
  }
  const pub = studies.filter((x) => x.published);
  return { studies, all: fixedEffect(studies), pub: fixedEffect(pub), egger: egger(pub), eggerAll: egger(studies), published: pub.length };
}

/** Fixed-effect (inverse-variance) pooled estimate with its standard error, 95% interval and two-sided z-test. */
export function fixedEffect(list) {
  if (!list.length) return null;
  let sw = 0, swd = 0;
  for (const x of list) { const w = 1 / (x.se * x.se); sw += w; swd += w * x.est; }
  const est = swd / sw, se = 1 / Math.sqrt(sw), z = est / se;
  return { est, se, lo: est - 1.959963984540054 * se, hi: est + 1.959963984540054 * se, z, p: 2 * (1 - normalCdf(Math.abs(z))), k: list.length };
}

/**
 * Egger's regression test (Egger et al., 1997): regress each study's standard normal deviate, est / se, on its
 * precision, 1 / se. With no small-study effect the line passes through the origin; the intercept measures the
 * asymmetry of the funnel and is tested with a t-test on k - 2 degrees of freedom. The slope is the effect a study
 * with no sampling error would show (divide the line through by the precision: est = slope + intercept x se).
 */
export function egger(list) {
  const k = list.length;
  if (k < 3) return { error: "Egger's test needs at least three published studies." };
  let sx = 0, sy = 0;
  const xs = list.map((s) => 1 / s.se), ys = list.map((s) => s.est / s.se);
  for (let i = 0; i < k; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / k, my = sy / k;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < k; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  if (!(sxx > 1e-12 * k)) return { error: "Egger's test needs studies of different sizes." };
  const slope = sxy / sxx, intercept = my - slope * mx;
  let rss = 0;
  for (let i = 0; i < k; i++) rss += (ys[i] - intercept - slope * xs[i]) ** 2;
  const df = k - 2, s2 = rss / df;
  const seSlope = Math.sqrt(s2 / sxx), seInt = Math.sqrt(s2 * (1 / k + (mx * mx) / sxx));
  const tc = tCritical(0.05, df);
  return { k, df, intercept, seInt, tInt: intercept / seInt, pInt: pTwoSided(intercept / seInt, df), slope, seSlope, slopeLo: slope - tc * seSlope, slopeHi: slope + tc * seSlope };
}

export function checkMeta(p) {
  const L = LIMITS, problems = [];
  if (!(p.d0 >= L.d0Min && p.d0 <= L.d0Max)) problems.push("True effect must be between -1 and 1.");
  if (!Number.isInteger(p.K) || p.K < L.metaKMin || p.K > L.metaKMax) problems.push(`Studies run: give a whole number from ${L.metaKMin} to ${L.metaKMax.toLocaleString("en-GB")}.`);
  const nOk = (v) => Number.isInteger(v) && v >= L.metaNMin && v <= L.metaNMax;
  if (!nOk(p.nMin)) problems.push(`Smallest group: give a whole number from ${L.metaNMin} to ${L.metaNMax.toLocaleString("en-GB")}.`);
  if (!nOk(p.nMax)) problems.push(`Largest group: give a whole number from ${L.metaNMin} to ${L.metaNMax.toLocaleString("en-GB")}.`);
  if (nOk(p.nMin) && nOk(p.nMax) && !(p.nMin < p.nMax)) problems.push("The largest group must be bigger than the smallest.");
  if (!ALPHAS.includes(p.alpha)) problems.push("Significance level must be 0.05, 0.01 or 0.005.");
  if (!RULES.some((r) => r.id === p.rule)) problems.push("Choose what journals publish.");
  if (!(p.q >= 0 && p.q <= 1)) problems.push("Share of other results published must be between 0% and 100%.");
  if (!Number.isInteger(p.seed) || p.seed < 0 || p.seed > 4294967295) problems.push("Random seed: give a whole number from 0 to 4,294,967,295.");
  return problems;
}
