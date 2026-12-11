// Day 109: Regime Instability Model. The model, with no DOM code.
// A discrete-time logit hazard of a regime ending in a given way, fitted to V-Dem regime histories, with an
// out-of-sample test that refits each year on earlier years only.

import { stats, linalg } from "../kit/kit.js";

/** Event definitions: which of V-Dem's regime end types (v2regendtype, codebook 3.5.1.2) count. */
export const EVENTS = {
  coup: { label: "Coup d'état", short: "coup", plural: "coups", codes: [0, 1] },
  forced: { label: "Coup or popular uprising", short: "coup or uprising", plural: "coups and uprisings", codes: [0, 1, 8] },
  irregular: { label: "Any irregular end", short: "irregular end", plural: "irregular ends", codes: [0, 1, 2, 3, 5, 6, 7, 8] },
};

/** Drivers. Each is measured in the year before the year at risk. terms are the columns it adds to the model. */
export const DRIVERS = [
  { key: "gdp", label: "Income", terms: ["lgdp"], unit: 1, unitText: "per doubling of GDP per person", detail: "GDP per person, constant 2015 US$ (World Bank), on a log2 scale" },
  { key: "growth", label: "Economic growth", terms: ["growth"], unit: 5, unitText: "per 5 points of growth", detail: "Change in GDP per person over the previous year, %, capped at ±25" },
  { key: "dem", label: "Electoral democracy", terms: ["dem", "dem2"], unit: null, unitText: "a curve: see the chart", detail: "V-Dem electoral democracy index (0 to 1) and its square, so risk can peak in the middle" },
  { key: "age", label: "Regime age", terms: ["age"], unit: 1, unitText: "per doubling of (1 + age in years)", detail: "Years since the regime began, on a log2 scale" },
  { key: "past", label: "Recent events", terms: ["past"], unit: 1, unitText: "per event in the last ten years", detail: "Events of the chosen kind in the same country in the ten previous years", contrast: [0, 1] },
  { key: "mob", label: "Mass mobilisation", terms: ["mob"], unit: 1, unitText: "per point on V-Dem's scale", detail: "V-Dem expert estimate of how frequent and large mass events were (about -3.6 to 4.1)" },
];

export const GROWTH_CAP = 25;
export const PANEL_FROM = 1951;
export const MIN_EVENTS = 20;

const val = (arr, i) => (i >= 0 && i < arr.length ? arr[i] : null);

/** The value of every term for one country in year t (all measured in t - 1). Missing values are null. */
export function termsFor(c, data, t, codes) {
  const i = t - 1 - data.covFrom;
  const g1 = val(c.gdp, i), g2 = val(c.gdp, i - 1);
  const d = val(c.dem, i), a = val(c.age, i), m = val(c.mob, i);
  let growth = null;
  if (g1 != null && g2 != null && g2 > 0) growth = Math.max(-GROWTH_CAP, Math.min(GROWTH_CAP, 100 * (g1 / g2 - 1)));
  let past = 0;
  for (let s = t - 10; s <= t - 1; s++) {
    const e = val(c.end, s - data.endFrom);
    if (e != null && codes.has(e)) past++;
  }
  return {
    lgdp: g1 != null && g1 > 0 ? Math.log2(g1) : null,
    growth,
    dem: d == null ? null : d / 1000,
    dem2: d == null ? null : (d / 1000) ** 2,
    age: a == null ? null : Math.log2(1 + a / 10),
    past,
    mob: m == null ? null : m / 100,
  };
}

/**
 * Country-years at risk. y is 1 if the regime in place on 31 December of t - 1 ended during t in one of the chosen
 * ways, 0 if it did not end or ended another way. Years whose change V-Dem leaves without an end type (code 13) are
 * left out, because their outcome is unknown. With extra = true, one more year after the data's last year is added
 * with y = null, for showing what the formula gives (never for fitting or scoring).
 */
export function buildPanel(data, { event = "coup", drivers = DRIVERS.map((d) => d.key), from = PANEL_FROM, to = data.to, extra = false, only = null } = {}) {
  const codes = new Set(EVENTS[event].codes);
  const terms = DRIVERS.filter((d) => drivers.includes(d.key)).flatMap((d) => d.terms);
  const rows = [];
  let unknown = 0, missing = 0;
  for (const c of data.countries) {
    if (only && c.iso !== only) continue;
    for (let t = from; t <= to + (extra ? 1 : 0); t++) {
      const future = t > to;
      const code = future ? null : val(c.end, t - data.endFrom);
      if (!future && code == null) continue;
      if (code === 13) { unknown++; continue; }
      if (future && val(c.dem, t - 1 - data.covFrom) == null) continue;
      const all = termsFor(c, data, t, codes);
      const x = terms.map((k) => all[k]);
      if (x.some((v) => v == null)) { if (!future) missing++; continue; }
      rows.push({ iso: c.iso, name: c.name, year: t, y: future ? null : codes.has(code) ? 1 : 0, code, x });
    }
  }
  return { rows, terms, drivers: DRIVERS.filter((d) => drivers.includes(d.key)).map((d) => d.key), event, unknown, missing };
}

const sigmoid = (z) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** Means and standard deviations of the term columns, for a numerically comfortable fit. */
export function scaling(rows, k) {
  const mean = new Array(k).fill(0), sd = new Array(k).fill(1);
  for (let j = 0; j < k; j++) {
    const col = rows.map((r) => r.x[j]);
    mean[j] = stats.mean(col);
    const s = stats.sd(col);
    sd[j] = s > 1e-12 ? s : 1;
  }
  return { mean, sd };
}

// log(1 + e^eta) without overflow.
const log1pExp = (eta) => (eta > 0 ? eta + Math.log1p(Math.exp(-eta)) : Math.log1p(Math.exp(eta)));

function logLik(Z, y, n, p, b) {
  let ll = 0;
  for (let i = 0, o = 0; i < n; i++, o += p) {
    let eta = 0;
    for (let a = 0; a < p; a++) eta += Z[o + a] * b[a];
    ll += y[i] * eta - log1pExp(eta);
  }
  return ll;
}

const TOO_CLOSE = "The chosen measures are too closely related to separate. Remove one of them.";

/**
 * Maximum-likelihood logit by Newton-Raphson with step halving. rows: [{ x, y, iso }]. Returns coefficients on the
 * original scale (intercept first), the inverse information (model-based covariance), the country-clustered robust
 * covariance (unless robust is false), the log-likelihood and the number of iterations. start: optional coefficients
 * on the original scale. The log-likelihood is concave, so any start reaches the same maximum.
 */
export function fitLogit(rows, options = {}) {
  const steps = fitSteps(rows, options);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** The same fit as a generator that pauses after every Newton step, so a page can spread it over several tasks. */
export function* fitSteps(rows, { scale, start, maxIter = 60, tol = 1e-10, robust = true } = {}) {
  const n = rows.length;
  const k = n ? rows[0].x.length : 0;
  let events = 0;
  for (const r of rows) events += r.y;
  if (n === 0) return { error: "No country-years have every chosen measure." };
  if (events === 0 || events === n) return { error: events === 0 ? "No events of this kind in these country-years, so no risk can be estimated." : "Every country-year has an event, so no risk can be estimated." };
  const sc = scale || scaling(rows, k);
  const p = k + 1;
  const Z = new Float64Array(n * p);
  const y = new Float64Array(n);
  for (let i = 0, o = 0; i < n; i++, o += p) {
    const x = rows[i].x;
    Z[o] = 1;
    for (let j = 0; j < k; j++) Z[o + 1 + j] = (x[j] - sc.mean[j]) / sc.sd[j];
    y[i] = rows[i].y;
  }
  const rate = events / n;
  let b = new Float64Array(p);
  b[0] = Math.log(rate / (1 - rate));
  if (start) {
    const s = toScaled(start, sc);
    if (s.length === p && s.every(Number.isFinite)) b = Float64Array.from(s);
  }
  let ll = logLik(Z, y, n, p, b);
  const g = new Float64Array(p);
  const H = Array.from({ length: p }, () => new Float64Array(p));
  let iter = 0, converged = false;
  const accumulate = () => {
    g.fill(0);
    for (const row of H) row.fill(0);
    for (let i = 0, o = 0; i < n; i++, o += p) {
      let eta = 0;
      for (let a = 0; a < p; a++) eta += Z[o + a] * b[a];
      const mu = eta >= 0 ? 1 / (1 + Math.exp(-eta)) : Math.exp(eta) / (1 + Math.exp(eta));
      const w = mu * (1 - mu), r = y[i] - mu;
      for (let a = 0; a < p; a++) {
        const za = Z[o + a];
        g[a] += za * r;
        const wa = w * za;
        const Ha = H[a];
        for (let c = a; c < p; c++) Ha[c] += wa * Z[o + c];
      }
    }
    for (let a = 0; a < p; a++) for (let c = 0; c < a; c++) H[a][c] = H[c][a];
  };
  for (; iter < maxIter; iter++) {
    accumulate();
    let step;
    try { step = linalg.solve(H.map((row) => Array.from(row)), Array.from(g)); } catch { return { error: TOO_CLOSE }; }
    let t = 1, nb = null, nll = -Infinity;
    for (let half = 0; half < 40; half++) {
      nb = b.map((v, j) => v + t * step[j]);
      nll = logLik(Z, y, n, p, nb);
      if (nll >= ll - 1e-12) break;
      t /= 2;
    }
    let change = 0;
    for (let j = 0; j < p; j++) change = Math.max(change, Math.abs(step[j] * t));
    const gain = nll - ll;
    b = nb;
    ll = nll;
    if (change < tol || Math.abs(gain) < 1e-13 * Math.max(1, Math.abs(ll))) { converged = true; iter++; break; }
    yield { kind: "iter", iter };
  }
  if (b.some((v) => !Number.isFinite(v) || Math.abs(v) > 50)) return { error: "The fit does not settle: some measure separates events from non-events perfectly. Remove it or choose a broader event." };
  accumulate();
  let Hinv;
  try { Hinv = linalg.inverse(H.map((row) => Array.from(row))); } catch { return { error: TOO_CLOSE }; }
  // Back to the original scale: beta = A b, covariances A V A'.
  const A = Array.from({ length: p }, (_, r) => Array.from({ length: p }, (_, c) => {
    if (r === 0) return c === 0 ? 1 : -sc.mean[c - 1] / sc.sd[c - 1];
    return r === c ? 1 / sc.sd[r - 1] : 0;
  }));
  const At = linalg.transpose(A);
  const bArr = Array.from(b);
  const beta = A.map((row) => dot(row, bArr));
  const cov = linalg.matmul(linalg.matmul(A, Hinv), At);
  const ll0 = events * Math.log(rate) + (n - events) * Math.log(1 - rate);
  const out = { beta, cov, ll, ll0, n, events, iter, converged, scale: sc, gradient: Math.max(...Array.from(g, Math.abs)) };
  if (!robust) return out;
  // Cluster-robust (sandwich) covariance by country, with the usual small-sample factor G/(G-1) (n-1)/(n-p).
  const scores = new Map();
  for (let i = 0, o = 0; i < n; i++, o += p) {
    let eta = 0;
    for (let a = 0; a < p; a++) eta += Z[o + a] * b[a];
    const r = y[i] - (eta >= 0 ? 1 / (1 + Math.exp(-eta)) : Math.exp(eta) / (1 + Math.exp(eta)));
    const key = rows[i].iso;
    let s = scores.get(key);
    if (!s) { s = new Float64Array(p); scores.set(key, s); }
    for (let a = 0; a < p; a++) s[a] += Z[o + a] * r;
  }
  const G = scores.size;
  const meat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const s of scores.values()) for (let a = 0; a < p; a++) for (let c = 0; c < p; c++) meat[a][c] += s[a] * s[c];
  const corr = G > 1 ? (G / (G - 1)) * ((n - 1) / (n - p)) : 1;
  const robustS = linalg.matmul(linalg.matmul(Hinv, meat), Hinv).map((row) => row.map((v) => v * corr));
  out.robust = linalg.matmul(linalg.matmul(A, robustS), At);
  out.se = out.robust.map((r, j) => Math.sqrt(r[j]));
  out.clusters = G;
  return out;
}

function toScaled(beta, sc) {
  const b = [beta[0] + beta.slice(1).reduce((s, v, j) => s + v * sc.mean[j], 0), ...beta.slice(1).map((v, j) => v * sc.sd[j])];
  return b;
}

export const predict = (beta, x) => sigmoid(beta[0] + dot(beta.slice(1), x));

/** Risk with a 95% interval, built on the log-odds scale from the covariance V. */
export function predictInterval(beta, V, x) {
  const z = [1, ...x];
  const eta = dot(z, beta);
  let v = 0;
  for (let a = 0; a < z.length; a++) for (let c = 0; c < z.length; c++) v += z[a] * V[a][c] * z[c];
  const se = Math.sqrt(Math.max(0, v));
  return { p: sigmoid(eta), lo: sigmoid(eta - 1.96 * se), hi: sigmoid(eta + 1.96 * se), eta, se };
}

/** Odds ratio per stated unit of a single-term driver, with its 95% interval. */
export function oddsRatio(fit, terms, driver) {
  const d = DRIVERS.find((x) => x.key === driver);
  if (!d || d.terms.length !== 1) return null;
  const j = terms.indexOf(d.terms[0]) + 1;
  const b = fit.beta[j], se = fit.se[j];
  return { or: Math.exp(b * d.unit), lo: Math.exp((b - 1.96 * se) * d.unit), hi: Math.exp((b + 1.96 * se) * d.unit), z: b / se };
}

/**
 * Average change in yearly risk when a driver moves from its 25th to its 75th percentile in the sample, everything
 * else as observed, with a 95% delta-method interval from the robust covariance.
 */
export function averageEffect(fit, panel, driver) {
  const d = DRIVERS.find((x) => x.key === driver);
  const idx = d.terms.map((t) => panel.terms.indexOf(t));
  if (idx.some((i) => i < 0)) return null;
  const rows = panel.rows;
  const n = rows.length, p = fit.beta.length, k = p - 1;
  const [lo, hi] = d.contrast || [stats.quantile(rows.map((r) => r.x[idx[0]]), 0.25), stats.quantile(rows.map((r) => r.x[idx[0]]), 0.75)];
  // The driver's terms at the low and high values (the square too, for democracy).
  const vLo = idx.map((_, a) => (a === 0 ? lo : lo * lo)), vHi = idx.map((_, a) => (a === 0 ? hi : hi * hi));
  const b = fit.beta;
  let shiftLo = 0, shiftHi = 0;
  idx.forEach((j, a) => { shiftLo += b[j + 1] * vLo[a]; shiftHi += b[j + 1] * vHi[a]; });
  const inT = new Array(k).fill(-1);
  idx.forEach((j, a) => { inT[j] = a; });
  const grad = new Float64Array(p);
  let ame = 0;
  for (let i = 0; i < n; i++) {
    const x = rows[i].x;
    let rest = b[0];
    for (let j = 0; j < k; j++) if (inT[j] < 0) rest += b[j + 1] * x[j];
    const pl = sigmoid(rest + shiftLo), ph = sigmoid(rest + shiftHi);
    ame += ph - pl;
    const wl = pl * (1 - pl), wh = ph * (1 - ph);
    grad[0] += wh - wl;
    for (let j = 0; j < k; j++) grad[j + 1] += inT[j] < 0 ? (wh - wl) * x[j] : wh * vHi[inT[j]] - wl * vLo[inT[j]];
  }
  ame /= n;
  for (let a = 0; a < p; a++) grad[a] /= n;
  let v = 0;
  for (let a = 0; a < p; a++) for (let c = 0; c < p; c++) v += grad[a] * fit.robust[a][c] * grad[c];
  const se = Math.sqrt(Math.max(0, v));
  return { lo, hi, ame, se, ciLo: ame - 1.96 * se, ciHi: ame + 1.96 * se };
}

/** Sample means of the term columns, computed once per panel. */
export function termMeans(panel) {
  if (!panel.means) panel.means = panel.terms.map((_, c) => stats.mean(panel.rows.map((r) => r.x[c])));
  return panel.means;
}

/** Where the democracy curve peaks (-b1 / 2 b2) with a delta-method interval, or null if it opens upwards. */
export function democracyPeak(fit, terms) {
  const i = terms.indexOf("dem") + 1, j = terms.indexOf("dem2") + 1;
  if (i < 1 || j < 1) return null;
  const b1 = fit.beta[i], b2 = fit.beta[j];
  if (!(b2 < 0)) return null;
  const peak = -b1 / (2 * b2);
  const g1 = -1 / (2 * b2), g2 = b1 / (2 * b2 * b2);
  const V = fit.robust;
  const v = g1 * g1 * V[i][i] + 2 * g1 * g2 * V[i][j] + g2 * g2 * V[j][j];
  const se = Math.sqrt(Math.max(0, v));
  return { peak, lo: peak - 1.96 * se, hi: peak + 1.96 * se };
}

/** Risk along the democracy index with the other terms at their sample means, with a 95% band. */
export function democracyCurve(fit, panel, steps = 41) {
  const i = panel.terms.indexOf("dem"), j = panel.terms.indexOf("dem2");
  if (i < 0) return null;
  const means = termMeans(panel);
  return Array.from({ length: steps }, (_, s) => {
    const d = s / (steps - 1);
    const x = [...means];
    x[i] = d;
    if (j >= 0) x[j] = d * d;
    return { dem: d, ...predictInterval(fit.beta, fit.robust, x) };
  });
}

/**
 * How each driver moves one country-year's log-odds away from the average country-year in the sample:
 * c = sum over the driver's terms of beta_j (x_j - mean_j), with a 95% interval. exp(c) multiplies the odds.
 */
export function contributions(fit, panel, x) {
  const means = termMeans(panel);
  const out = panel.drivers.map((key) => {
    const d = DRIVERS.find((q) => q.key === key);
    const idx = d.terms.map((t) => panel.terms.indexOf(t));
    const delta = idx.map((j) => x[j] - means[j]);
    const c = idx.reduce((s, j, a) => s + fit.beta[j + 1] * delta[a], 0);
    let v = 0;
    idx.forEach((ja, a) => idx.forEach((jb, b) => { v += delta[a] * fit.robust[ja + 1][jb + 1] * delta[b]; }));
    const se = Math.sqrt(Math.max(0, v));
    return { key, label: d.label, c, lo: c - 1.96 * se, hi: c + 1.96 * se };
  });
  const etaMean = fit.beta[0] + dot(fit.beta.slice(1), means);
  return { parts: out, average: sigmoid(etaMean), means };
}

/**
 * Out-of-sample test with no look-ahead. For each year T from start to end, the model is fitted on country-years
 * before T and predicts the country-years of T; the comparison forecast is the share of earlier country-years with
 * an event (over the same training years). The standardisation used inside each fit is computed from that fit's
 * training rows only, so nothing from T or later enters it (the maximum-likelihood fit does not depend on it, but
 * nothing later should touch the refit at all). This is a generator: it yields { kind: "iter" } after each Newton
 * step and { kind: "year", year, preds } after each year, so the page can run it in short slices.
 */
export function* outOfSample(panel, { start = 1990, end, window = null, minEvents = MIN_EVENTS } = {}) {
  const rows = panel.rows.filter((r) => r.y != null);
  const last = end ?? Math.max(...rows.map((r) => r.year));
  let prev = null;
  for (let T = start; T <= last; T++) {
    const train = rows.filter((r) => r.year < T && (window == null || r.year >= T - window));
    const test = rows.filter((r) => r.year === T);
    const events = train.reduce((s, r) => s + r.y, 0);
    if (!test.length) { yield { kind: "year", year: T, preds: [], skipped: "no country-years" }; continue; }
    if (events < minEvents) { yield { kind: "year", year: T, preds: [], skipped: `only ${events} earlier events` }; continue; }
    const fit = yield* fitSteps(train, { scale: scaling(train, panel.terms.length), start: prev, robust: false });
    if (fit.error) { yield { kind: "year", year: T, preds: [], skipped: fit.error }; continue; }
    prev = fit.beta;
    const base = events / train.length;
    yield { kind: "year", year: T, preds: test.map((r) => ({ iso: r.iso, year: T, y: r.y, p: predict(fit.beta, r.x), base })), trainN: train.length, trainEvents: events };
  }
}

/** Area under the ROC curve by ranks (ties share their average rank). */
export function auc(preds) {
  const pos = preds.filter((d) => d.y === 1).length, neg = preds.length - pos;
  if (!pos || !neg) return NaN;
  const sorted = [...preds].sort((a, b) => a.p - b.p);
  let rankSum = 0;
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].p === sorted[i].p) j++;
    const avg = (i + j + 2) / 2;
    for (let q = i; q <= j; q++) if (sorted[q].y === 1) rankSum += avg;
    i = j + 1;
  }
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

/** Wilson score interval for k successes in n trials. */
export function wilson(k, n, z = 1.96) {
  if (n === 0) return { lo: NaN, hi: NaN };
  const ph = k / n, z2 = z * z;
  const centre = (ph + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z / (1 + z2 / n)) * Math.sqrt((ph * (1 - ph)) / n + z2 / (4 * n * n));
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

export const BIN_EDGES = [0, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 1];

/** Scores of out-of-sample predictions against the base-rate forecast, and a calibration table. */
export function evaluate(preds) {
  const n = preds.length;
  if (!n) return null;
  const eps = 1e-12;
  let brier = 0, brier0 = 0, ll = 0, ll0 = 0, events = 0, expected = 0, expected0 = 0;
  for (const d of preds) {
    brier += (d.p - d.y) ** 2;
    brier0 += (d.base - d.y) ** 2;
    const p = Math.min(1 - eps, Math.max(eps, d.p)), b = Math.min(1 - eps, Math.max(eps, d.base));
    ll -= d.y * Math.log(p) + (1 - d.y) * Math.log(1 - p);
    ll0 -= d.y * Math.log(b) + (1 - d.y) * Math.log(1 - b);
    events += d.y;
    expected += d.p;
    expected0 += d.base;
  }
  // The riskiest tenth: sort by risk, ties in a fixed order, and take the first ceil(n / 10).
  const ranked = [...preds].sort((a, b) => b.p - a.p || (a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : a.year - b.year));
  const top = Math.ceil(n / 10);
  const topEvents = ranked.slice(0, top).reduce((s, d) => s + d.y, 0);
  const bins = BIN_EDGES.slice(0, -1).map((lo, i) => {
    const hi = BIN_EDGES[i + 1];
    const inBin = preds.filter((d) => d.p >= lo && (i === BIN_EDGES.length - 2 ? d.p <= hi : d.p < hi));
    const k = inBin.reduce((s, d) => s + d.y, 0);
    return { lo, hi, n: inBin.length, events: k, meanP: inBin.length ? stats.mean(inBin.map((d) => d.p)) : NaN, rate: inBin.length ? k / inBin.length : NaN, ci: wilson(k, inBin.length) };
  });
  // Bands (with at least one country-year) whose observed share is below, or above, the average predicted risk.
  const filled = bins.filter((b) => b.n > 0);
  return {
    n, events, expected, expected0, brier: brier / n, brier0: brier0 / n, skill: 1 - brier / brier0,
    logLoss: ll / n, logLoss0: ll0 / n, auc: auc(preds), top, topEvents, topShare: events ? topEvents / events : NaN, bins,
    bandsFilled: filled.length, bandsOver: filled.filter((b) => b.rate < b.meanP).length, bandsUnder: filled.filter((b) => b.rate > b.meanP).length,
  };
}

/** Expected (sum of risks) and observed events in each year. */
export function byYear(preds) {
  const m = new Map();
  for (const d of preds) {
    if (!m.has(d.year)) m.set(d.year, { year: d.year, expected: 0, observed: 0, n: 0 });
    const o = m.get(d.year);
    o.expected += d.p; o.observed += d.y; o.n++;
  }
  return [...m.values()].sort((a, b) => a.year - b.year);
}

/** The country with the most events of a kind from `from` to the data's last year (ties: alphabetical). */
export function mostEvents(data, event, from = 1962) {
  const codes = new Set(EVENTS[event].codes);
  let best = null;
  for (const c of data.countries) {
    let k = 0;
    for (let t = from; t <= data.to; t++) { const e = val(c.end, t - data.endFrom); if (e != null && codes.has(e)) k++; }
    if (!best || k > best.k || (k === best.k && c.name < best.name)) best = { iso: c.iso, name: c.name, k };
  }
  return best;
}

/** One country's regime changes from `from` on, with V-Dem's name for the regime that ended. */
export function changesOf(data, iso, from = PANEL_FROM) {
  return data.changes.filter((c) => c[0] === iso && c[1] >= from).map(([, year, code, regime]) => ({ year, code, regime }));
}
