// Day 111: Candidate Wealth and Winning. The model, with no DOM code.
// Win rates by declared wealth and by declared pending criminal charges, weighted back to the official counts, and a
// linear probability model with party, sitting-party, seat-type and competitiveness controls, absorbed as fixed
// effects where needed, with cluster-robust standard errors and an exact decomposition of the confounding.

import { linalg } from "../kit/kit.js";

/* ---------------------------------------------------------------- decoding */

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const VAL = new Map([...B64].map((c, i) => [c, i]));
export const TYPES = ["General", "SC", "ST", "BL"];
export const GROUPS = ["Won", "Second", "Third", "Fourth or lower"];
export const OTHER = 62, INDEPENDENT = 63, NO_PARTY = 127;

/** Read `chars` base-64 characters of s from position i as one integer. */
export function readInt(s, i, chars) {
  let v = 0;
  for (let k = 0; k < chars; k++) {
    const d = VAL.get(s[i + k]);
    if (d === undefined) throw new Error(`bad character at ${i + k}`);
    v = v * 64 + d;
  }
  return v;
}

/** Declared assets in rupees from the 11-bit code (0 means below Rs 1,000). */
export const assetValue = (code) => (code === 0 ? 0 : 10 ** (3 + ((code - 1) * 7.5) / 2046));

export function decodeRaces(s) {
  const races = [];
  let i = 0;
  while (i < s.length) {
    const h = readInt(s, i, 4), n = readInt(s, i + 4, 2);
    i += 6;
    const race = { type: h >> 22, nCand: (h >> 15) & 127, enop: ((h >> 7) & 255) / 20, prevParty: h & 127, cands: [] };
    if (race.prevParty === NO_PARTY) race.prevParty = null;
    for (let k = 0; k < n; k++, i += 4) {
      const v = readInt(s, i, 4);
      const code = v >> 13;
      race.cands.push({ code, assets: assetValue(code), crim: (v >> 8) & 31, party: (v >> 2) & 63, group: v & 3 });
    }
    races.push(race);
  }
  if (i !== s.length) throw new Error("packed string ends inside a record");
  return races;
}

/** Decode every election of the bundled module. */
export function decode(data) {
  return data.elections.map((e, idx) => {
    let races = null;
    const partyName = (p) => (p === INDEPENDENT ? "Independent" : p === OTHER ? "Other parties" : e.parties[p][0]);
    const { races: packed, ...rest } = e;
    // The races are unpacked the first time they are needed, so loading the page does not unpack all 55 elections.
    return { ...rest, idx, label: `${e.state} ${e.year}`, partyName, get races() { return (races ??= decodeRaces(packed)); } };
  });
}

/* ------------------------------------------------------------ the rows */

/**
 * One row per candidate record. weight: the number of candidates in the official results per record, in the
 * candidate's election and finishing group (1 when weighting is off). pct: the candidate's weighted mid-rank of
 * declared assets within the election, from 0 to 100; candidates with equal assets share a mid-rank.
 */
export function rowsFor(elections, { weighted = true } = {}) {
  const rows = [];
  for (const e of elections) rows.push(...electionRows(e, { weighted }));
  return rows;
}

/** The rows of one election (see rowsFor). race is a number unique across elections: election * 1000 + race; state is the state's name. */
export function electionRows(e, { weighted = true } = {}) {
  const rows = [];
  {
    const w = e.groupsAll.map((all, g) => (e.groupsRec[g] ? all / e.groupsRec[g] : 0));
    e.races.forEach((race, r) => {
      for (const c of race.cands) {
        rows.push({
          e: e.idx, state: e.state, race: e.idx * 1000 + r, win: c.group === 0 ? 1 : 0, group: c.group, w: weighted ? w[c.group] : 1,
          code: c.code, assets: c.assets, crim: c.crim, party: c.party, type: race.type, nCand: race.nCand, enop: race.enop,
          sitting: e.prevSame && race.prevParty != null && c.party < OTHER && c.party === race.prevParty ? 1 : 0,
          prevKnown: e.prevSame ? 1 : 0, pct: 0, decile: 0,
        });
      }
    });
    const mine = rows.slice().sort((a, b) => a.code - b.code);
    const total = mine.reduce((s, x) => s + x.w, 0);
    let before = 0;
    for (let i = 0; i < mine.length;) {
      let j = i, tw = 0;
      while (j < mine.length && mine[j].code === mine[i].code) tw += mine[j++].w;
      const mid = total > 0 ? (before + tw / 2) / total : 0.5;
      for (let k = i; k < j; k++) { mine[k].pct = 100 * mid; mine[k].decile = Math.min(10, Math.floor(10 * mid) + 1); }
      before += tw;
      i = j;
    }
  }
  return rows;
}

/** Wilson score interval for a proportion p from an (effective) sample of n. */
export function wilson(p, n, z = 1.959963984540054) {
  if (!(n > 0)) return [NaN, NaN];
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

/** Weighted win rate of a set of rows with a Wilson interval on the Kish effective sample size. */
export function winRate(rows) {
  let sw = 0, sww = 0, swy = 0;
  for (const r of rows) { sw += r.w; sww += r.w * r.w; swy += r.w * r.win; }
  if (!(sw > 0)) return { n: rows.length, rate: NaN, lo: NaN, hi: NaN, neff: 0 };
  const rate = swy / sw, neff = (sw * sw) / sww;
  const [lo, hi] = wilson(rate, neff);
  return { n: rows.length, rate, lo, hi, neff, weight: sw };
}

export const CHARGE_BINS = [
  { key: "0", label: "None declared", test: (c) => c === 0 },
  { key: "1", label: "1 pending charge", test: (c) => c === 1 },
  { key: "2-4", label: "2 to 4 pending", test: (c) => c >= 2 && c <= 4 },
  { key: "5+", label: "5 or more pending", test: (c) => c >= 5 },
];

/** Weighted win rate in each of k bins, in one pass. bin(row) gives 0..k-1. */
function binned(rows, k, bin) {
  const acc = Array.from({ length: k }, () => ({ n: 0, sw: 0, sww: 0, swy: 0, lo: Infinity, hi: -Infinity }));
  for (const r of rows) {
    const a = acc[bin(r)];
    a.n++; a.sw += r.w; a.sww += r.w * r.w; a.swy += r.w * r.win;
    if (r.code < a.lo) a.lo = r.code;
    if (r.code > a.hi) a.hi = r.code;
  }
  return acc.map((a) => {
    if (!(a.sw > 0)) return { n: a.n, rate: NaN, lo: NaN, hi: NaN, neff: 0, minCode: NaN, maxCode: NaN };
    const rate = a.swy / a.sw, neff = (a.sw * a.sw) / a.sww;
    const [lo, hi] = wilson(rate, neff);
    return { n: a.n, rate, lo, hi, neff, weight: a.sw, minCode: a.lo, maxCode: a.hi };
  });
}

export function byDecile(rows) {
  return binned(rows, 10, (r) => r.decile - 1).map((b, d) => ({ decile: d + 1, ...b, minAssets: b.n ? assetValue(b.minCode) : NaN, maxAssets: b.n ? assetValue(b.maxCode) : NaN }));
}

const chargeBin = (c) => (c === 0 ? 0 : c === 1 ? 1 : c <= 4 ? 2 : 3);
export function byCharges(rows) {
  const b = binned(rows, 4, (r) => chargeBin(r.crim));
  return CHARGE_BINS.map((x, i) => ({ ...x, ...b[i] }));
}

/* ------------------------------------------------------------ the regression */

/**
 * Weighted alternating projections: remove from every column its weighted group means for each factor in turn, until
 * a full sweep moves nothing by more than tol. A generator, so a caller can spread long runs over several frames;
 * run() drives it to the end. With one factor the first sweep is exact.
 */
export function* absorb(cols, w, factors, { tol = 1e-10, maxSweeps = 5000 } = {}) {
  const n = w.length;
  const out = cols.map((c) => Float64Array.from(c));
  if (!factors.length) return { cols: out, sweeps: 0, converged: true };
  const idx = factors.map((f) => (f.g ? f : indexFactor(f, w)));
  for (let sweep = 1; sweep <= maxSweeps; sweep++) {
    let moved = 0;
    for (const { g, wsum, size } of idx) {
      const s = new Float64Array(size);
      for (const c of out) {
        moved = Math.max(moved, demean(c, g, w, wsum, s, size));
        if (n > 5000) yield sweep; // let a caller spread a large job over several frames
      }
    }
    if (idx.length === 1 || moved < tol) return { cols: out, sweeps: sweep, converged: true };
    yield sweep;
  }
  return { cols: out, sweeps: maxSweeps, converged: false };
}

/** Dense group numbers for a factor (any values), with each group's total weight. */
export function indexFactor(values, w) {
  const n = values.length, map = new Map(), g = new Int32Array(n);
  for (let i = 0; i < n; i++) { let k = map.get(values[i]); if (k === undefined) { k = map.size; map.set(values[i], k); } g[i] = k; }
  const wsum = new Float64Array(map.size);
  for (let i = 0; i < n; i++) wsum[g[i]] += w[i];
  return { g, wsum, size: map.size };
}

/** Drive a generator to its end and return its value. */
export function run(gen) {
  for (;;) { const s = gen.next(); if (s.done) return s.value; }
}

function wls(X, y, w) {
  const p = X.length, n = y.length;
  const A = Array.from({ length: p }, () => new Array(p).fill(0));
  const b = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < p; a++) {
      const wa = w[i] * X[a][i];
      b[a] += wa * y[i];
      for (let c = a; c < p; c++) A[a][c] += wa * X[c][i];
    }
  }
  for (let a = 0; a < p; a++) for (let c = 0; c < a; c++) A[a][c] = A[c][a];
  const inv = linalg.inverse(A);
  return { beta: inv.map((r) => r.reduce((s, v, j) => s + v * b[j], 0)), inv, A };
}

export const CONTROLS = [
  { key: "party", label: "Party", detail: "a separate baseline for every party in each election" },
  { key: "sitting", label: "Sitting party", detail: "the candidate stands for the party that won this seat last time (only where the last election used the same boundaries)" },
  { key: "seat", label: "Seat type", detail: "seats reserved for Scheduled Castes, Scheduled Tribes or (in Sikkim) Bhutia-Lepcha" },
  { key: "compet", label: "Competitiveness", detail: "the number of candidates (log) and the effective number of candidates" },
  { key: "race", label: "Same race only", detail: "compare candidates only with their rivals in the same constituency" },
];

/**
 * Build the design for a set of rows and a set of controls. Always: wealth (deciles: pct / 10) and any declared
 * pending charge, and a baseline per election (an intercept when there is one election).
 */
export function design(rows, controls, w = rows.map((r) => r.w)) {
  return run(designSteps(rows, controls, w));
}

/** design() as a generator that yields after each column, so a large design can be built over several frames. */
export function* designSteps(rows, controls, w) {
  const on = new Set(controls);
  const n = rows.length;
  const cols = [], names = [], parts = [];
  const add = (name, part, f) => { const c = new Float64Array(n); for (let i = 0; i < n; i++) c[i] = f(rows[i]); cols.push(c); names.push(name); parts.push(part); };
  add("wealth", "base", (r) => r.pct / 10);
  add("charge", "base", (r) => (r.crim > 0 ? 1 : 0));
  yield "columns";
  // Whether the previous result is known is a fact about the election, so the per-election baseline absorbs it.
  if (on.has("sitting")) add("sitting", "sitting", (r) => r.sitting);
  if (on.has("seat") && !on.has("race")) for (const t of [1, 2, 3]) if (rows.some((r) => r.type === t)) add(`seat ${TYPES[t]}`, "seat", (r) => (r.type === t ? 1 : 0));
  if (on.has("compet") && !on.has("race")) { add("log candidates", "compet", (r) => Math.log(r.nCand)); add("effective candidates", "compet", (r) => r.enop); }
  yield "controls";
  const factors = [{ part: "base", f: indexFactor(rows.map((r) => r.e), w) }];
  yield "base";
  if (on.has("party")) { factors.push({ part: "party", f: indexFactor(rows.map((r) => r.e * 64 + r.party), w) }); yield "party"; }
  if (on.has("race")) { factors.push({ part: "race", f: indexFactor(rows.map((r) => r.race), w) }); yield "race"; }
  return { cols, names, parts, factors };
}

/**
 * The 97.5% point of Student's t with df degrees of freedom, by the Cornish-Fisher expansion about the normal
 * (Abramowitz and Stegun 26.7.5). Within 0.0003 of the exact value for 5 or more degrees of freedom; the model below
 * always has at least 9 (10 clusters).
 */
export function tCrit(df, z = 1.959963984540054) {
  if (!(df > 0)) return NaN;
  if (df > 1e7) return z;
  const z2 = z * z;
  const g1 = ((z2 + 1) * z) / 4;
  const g2 = (((5 * z2 + 16) * z2 + 3) * z) / 96;
  const g3 = ((((3 * z2 + 19) * z2 + 17) * z2 - 15) * z) / 384;
  const g4 = (((((79 * z2 + 776) * z2 + 1482) * z2 - 1920) * z2 - 945) * z) / 92160;
  return z + g1 / df + g2 / df ** 2 + g3 / df ** 3 + g4 / df ** 4;
}

/**
 * The linear probability model, as a generator (yields while absorbing fixed effects). Returns the coefficients on
 * wealth (per decile of declared assets) and on declaring any pending charge, cluster-robust standard errors, and the
 * Gelbach (2016) decomposition of how far each group of controls moves them from the baseline model.
 * cluster: "race" (candidates in one race are related) or "state" (every race in a state shares statewide swings and
 * party fortunes; use it when the rows span many states). Intervals use t with (clusters - 1) degrees of freedom.
 */
export function* fitModel(rows, controls = [], { tol = 1e-10, cluster = "race" } = {}) {
  if (cluster !== "race" && cluster !== "state") throw new Error(`unknown cluster "${cluster}"`);
  const n = rows.length;
  const byState = cluster === "state";
  const { races, clusters, mixed } = scanRows(rows, byState);
  if (n < 30 || races.size < 10) return { error: `Only ${n} candidate records in ${races.size} races; at least 30 records in 10 races are needed.` };
  if (!mixed) return { error: "Every candidate here has the same result, so there is nothing to explain." };
  if (clusters.size < 10) return { error: `Only ${clusters.size} ${byState ? "states" : "races"} to cluster on; at least 10 are needed for the intervals.` };
  yield "checked";
  const w = new Float64Array(n), y = new Float64Array(n);
  fillWeightsAndWins(rows, w, y);
  yield "weights";
  const D = yield* designSteps(rows, controls, w);
  const fullF = D.factors.map((x) => x.f);

  // Full model: absorb all factors, then weighted least squares on what is left.
  const absorbed = yield* absorb([y, ...D.cols], w, fullF, { tol });
  if (!absorbed.converged) return { error: "The fixed effects did not converge; choose fewer controls." };
  const [yt, ...Xt] = absorbed.cols;
  yield "absorbed";
  // If the fixed effects settle every result (for example one party won every seat it contested and the others won
  // none), no variation in winning is left, and a slope of 0 with an interval of 0 to 0 would be a false precision.
  {
    const ssRaw = wssAbout(y, wmean(y, w), w), ssLeft = wssAbout(yt, 0, w);
    if (!(ssLeft > 1e-9 * ssRaw)) return { error: "Once these controls are held fixed, every result is already settled: in each group they compare, every candidate won or every candidate lost (each party here won either every seat it contested or none). Nothing is left for wealth or charges to explain; turn off the party control to see the link without it." };
  }
  // Leave out columns that the fixed effects explain completely (for example seat type within a race).
  const keep = [], dropped = [];
  for (let j = 0; j < D.cols.length; j++) {
    const c = D.cols[j];
    const ss = wssAbout(Xt[j], 0, w), ssRaw = wssAbout(c, wmean(c, w), w);
    if (ss > 1e-9 * Math.max(ssRaw, 1e-12) && ss > 1e-12) keep.push(j); else dropped.push(D.names[j]);
    if (n > 5000) yield "kept a column";
  }
  if (!keep.includes(0) || !keep.includes(1)) {
    return { error: !keep.includes(0) ? "Declared wealth does not vary once these controls are held fixed." : "No candidate here declares a pending charge, or every candidate does, once these controls are held fixed, so its link with winning cannot be estimated." };
  }
  yield "kept";
  let fit;
  try { fit = wls(keep.map((j) => Xt[j]), yt, w); } catch { return { error: "These controls are too closely related to separate here. Remove one." }; }
  yield "fitted";
  const beta = new Array(D.cols.length).fill(0);
  keep.forEach((j, k) => { beta[j] = fit.beta[k]; });
  const e = Float64Array.from(yt);
  keep.forEach((j, k) => subtractScaled(e, Xt[j], fit.beta[k]));
  yield "residuals";

  // Cluster-robust covariance (by race or by state), with the small-sample factor G / (G - 1).
  const p = keep.length;
  const cl = indexFactor(byState ? rows.map((r) => r.state) : rows.map((r) => r.race), w);
  const G = cl.size;
  const sums = keep.map((j) => groupSums(cl.g, G, Xt[j], e, w));
  yield "cluster sums";
  const B = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let a = 0; a < p; a++) for (let b = a; b < p; b++) { let t = 0; for (let q = 0; q < G; q++) t += sums[a][q] * sums[b][q]; B[a][b] = B[b][a] = t; }
  const V = linalg.matmul(linalg.matmul(fit.inv, B), fit.inv).map((r) => r.map((v) => (v * G) / (G - 1)));
  const se = new Array(D.cols.length).fill(NaN);
  keep.forEach((j, k) => { se[j] = Math.sqrt(V[k][k]); });

  yield "covariance";
  // Baseline model: wealth and charge with the per-election baseline only.
  const baseAbs = yield* absorb([y, D.cols[0], D.cols[1]], w, [D.factors[0].f], { tol });
  const [yb, wb, cb] = baseAbs.cols;
  const bfit = wls([wb, cb], yb, w);

  // Components of the full model beyond the baseline: each explicit control times its coefficient, and each block of
  // fixed effects (found by projecting y - X beta onto the fixed effects, factor by factor).
  const comps = new Map();
  D.parts.forEach((part, j) => {
    if (part === "base") return;
    const c = comps.get(part) || new Float64Array(n);
    subtractScaled(c, D.cols[j], -beta[j]);
    comps.set(part, c);
  });
  if (D.factors.length > 1) {
    const r = Float64Array.from(y);
    D.cols.forEach((c, j) => { if (beta[j]) subtractScaled(r, c, beta[j]); });
    yield "remainder";
    const fe = yield* splitFixedEffects(r, w, D.factors, tol);
    for (const [part, c] of fe) if (part !== "base") comps.set(part, c);
  }
  const decomposition = [];
  for (const [part, c] of comps) {
    const ct = (yield* absorb([c], w, [D.factors[0].f], { tol })).cols[0];
    const wcol = bfit.inv.map((row) => row[0] * dotw(wb, ct, w) + row[1] * dotw(cb, ct, w));
    decomposition.push({ part, wealth: wcol[0], charge: wcol[1] });
    yield part;
  }
  const crit = tCrit(G - 1);
  const coef = (j) => ({ b: beta[j], se: se[j], lo: beta[j] - crit * se[j], hi: beta[j] + crit * se[j] });
  return {
    n, races: races.size, cluster, clusters: G, crit, controls: [...controls], names: D.names, dropped,
    wealth: coef(0), charge: coef(1), beta, se,
    base: { wealth: bfit.beta[0], charge: bfit.beta[1] },
    decomposition, sweeps: absorbed.sweeps,
  };
}

function dotw(a, b, w) { let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * a[i] * b[i]; return s; }

// Small loops kept out of the generators above, so the engine can compile them fully: a loop inside a generator can
// run several times slower and stretch one slice of work past 50 ms.
function scanRows(rows, byState) {
  const races = new Set(), clusters = new Set(), first = rows[0]?.win;
  let mixed = false;
  for (const r of rows) { races.add(r.race); clusters.add(byState ? r.state : r.race); if (r.win !== first) mixed = true; }
  return { races, clusters, mixed };
}
/** Remove from c its weighted mean in each group of g (adding the means removed to into, if given); returns the largest mean removed. */
function demean(c, g, w, wsum, s, size, into = null) {
  s.fill(0);
  for (let i = 0; i < c.length; i++) s[g[i]] += w[i] * c[i];
  for (let k = 0; k < size; k++) s[k] = wsum[k] > 0 ? s[k] / wsum[k] : 0;
  let moved = 0;
  for (let i = 0; i < c.length; i++) { const m = s[g[i]]; c[i] -= m; if (into) into[i] += m; if (m > moved) moved = m; else if (-m > moved) moved = -m; }
  return moved;
}
function fillWeightsAndWins(rows, w, y) { for (let i = 0; i < rows.length; i++) { w[i] = rows[i].w; y[i] = rows[i].win; } }
function wmean(c, w) { let s = 0, sw = 0; for (let i = 0; i < w.length; i++) { s += w[i] * c[i]; sw += w[i]; } return s / sw; }
function wssAbout(c, m, w) { let s = 0; for (let i = 0; i < w.length; i++) { const d = c[i] - m; s += w[i] * d * d; } return s; }
function subtractScaled(out, x, b) { for (let i = 0; i < out.length; i++) out[i] -= b * x[i]; }
function groupSums(g, size, x, e, w) { const s = new Float64Array(size); for (let i = 0; i < g.length; i++) s[g[i]] += w[i] * x[i] * e[i]; return s; }

/**
 * Split the projection of r onto the fixed effects into one component per factor, by alternating projections that
 * keep the group means removed at each step. The split is unique up to constants shared between factors, which do
 * not affect any slope.
 */
function* splitFixedEffects(r, w, factors, tol) {
  const n = r.length;
  const res = Float64Array.from(r);
  const comp = factors.map(() => new Float64Array(n));
  const idx = factors.map(({ f }) => f);
  for (let sweep = 1; sweep <= 5000; sweep++) {
    let moved = 0;
    idx.forEach(({ g, wsum, size }, k) => { moved = Math.max(moved, demean(res, g, w, wsum, new Float64Array(size), size, comp[k])); });
    if (moved < tol) break;
    yield sweep;
  }
  return new Map(factors.map((f, k) => [f.part, comp[k]]));
}

/** Plain-language verdict on a coefficient's interval: computed, never assumed. */
export function direction(c) {
  if (!Number.isFinite(c.lo) || !Number.isFinite(c.hi)) return "unknown";
  if (c.lo > 0) return "positive";
  if (c.hi < 0) return "negative";
  return "unclear";
}
