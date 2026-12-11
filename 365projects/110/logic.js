// Day 110: Protest Trends and Predictors. The model, with no DOM code.
// Counts of Mass Mobilization protest events by country, year and issue; a Poisson trend; and Poisson regressions of
// country-year counts on economic and political factors, across countries or within each country.

import { stats, linalg } from "../kit/kit.js";

/** What can be counted: every event, events naming one issue, or events in which protesters used violence. */
export function outcomes(data) {
  return [
    { key: "all", label: "All protest events" },
    ...data.issues.map((label, i) => ({ key: `i${i}`, label, issue: i })),
    { key: "violent", label: "Events in which protesters used violence" },
  ];
}

/** Factors. Measured in the year before the count, except the election indicator (same year) and the year itself. */
export const FACTORS = [
  { key: "gdp", label: "Income", unit: 1, unitText: "per doubling of GDP per person", detail: "GDP per person, constant 2015 US$ (World Bank), log2, year before" },
  { key: "growth", label: "Economic growth", unit: 5, unitText: "per 5 points of growth", detail: "Change in GDP per person over the year before, %, capped at ±25" },
  { key: "infl", label: "Inflation", unit: 1, unitText: "per 10 points of inflation", detail: "Consumer price inflation (World Bank), %, capped at 100, in tens, year before" },
  { key: "pop", label: "Population", unit: 1, unitText: "per doubling of population", detail: "Population (World Bank), log2, year before" },
  { key: "dem", label: "Electoral democracy", unit: 0.1, unitText: "per 0.1 on V-Dem's 0 to 1 index", detail: "V-Dem electoral democracy index, year before" },
  { key: "fx", label: "Freedom of expression", unit: 0.1, unitText: "per 0.1 on V-Dem's 0 to 1 index", detail: "V-Dem freedom of expression and alternative sources of information index, year before. It is part of the democracy index (correlation 0.90)", off: true },
  { key: "elec", label: "Election year", unit: 1, unitText: "an election year against other years", detail: "V-Dem records a legislative or presidential election in the same year" },
  { key: "trend", label: "Calendar year", unit: 1, unitText: "per year", detail: "Year minus 2005" },
];
export const DEFAULT_FACTORS = FACTORS.filter((f) => !f.off).map((f) => f.key);
export const GROWTH_CAP = 25;
export const INFLATION_CAP = 100;
export const FIRST = 1992; // growth in the year before needs GDP two years back; the file starts in 1990

/** Yearly counts for one country (null where the country-year is not in the file). */
export function countsFor(c, key) {
  if (key === "all") return c.n;
  if (key === "violent") return c.v;
  return c.k[Number(key.slice(1))];
}

/** Yearly totals over every country in the file, and how many countries were covered each year. */
export function worldSeries(data, key) {
  const n = data.years.length;
  const total = new Array(n).fill(0), countries = new Array(n).fill(0);
  for (const c of data.countries) {
    const s = countsFor(c, key);
    for (let i = 0; i < n; i++) if (s[i] != null) { total[i] += s[i]; countries[i]++; }
  }
  return { total, countries };
}

/** Events naming each issue for a country (or all countries), 1990 to 2019, and the share of events naming it. */
export function issueMix(data, iso) {
  const list = iso === "all" ? data.countries : data.countries.filter((c) => c.iso === iso);
  const k = data.issues.map(() => 0);
  let n = 0, uncoded = 0;
  for (const c of list) {
    c.n.forEach((v) => { n += v || 0; });
    c.u.forEach((v) => { uncoded += v || 0; });
    c.k.forEach((arr, i) => arr.forEach((v) => { k[i] += v || 0; }));
  }
  return { n, uncoded, issues: data.issues.map((label, i) => ({ label, events: k[i], share: n ? k[i] / n : NaN })) };
}

/**
 * Poisson trend: log E[count] = a + b (year - centre), by iteratively reweighted least squares. The interval for b
 * uses the quasi-Poisson dispersion (Pearson chi-square over n - 2), which allows counts to vary more than a Poisson
 * would; it still treats years as independent. Returns the change per year, exp(b) - 1, with its 95% interval.
 */
export function poissonTrend(years, counts) {
  const pts = years.map((t, i) => [t, counts[i]]).filter(([, y]) => y != null);
  const n = pts.length;
  if (n < 3) return { error: "Fewer than three years to fit a trend." };
  const total = pts.reduce((s, [, y]) => s + y, 0);
  if (total === 0) return { error: "No events in these years, so there is no trend to fit." };
  const centre = stats.mean(pts.map(([t]) => t));
  let a = Math.log(total / n), b = 0;
  for (let it = 0; it < 100; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    for (const [t, y] of pts) {
      const x = t - centre, mu = Math.exp(a + b * x);
      g0 += y - mu; g1 += (y - mu) * x;
      h00 += mu; h01 += mu * x; h11 += mu * x * x;
    }
    const det = h00 * h11 - h01 * h01;
    if (!(det > 0)) return { error: "The counts are too sparse to fit a trend." };
    const da = (h11 * g0 - h01 * g1) / det, db = (h00 * g1 - h01 * g0) / det;
    a += da; b += db;
    if (Math.abs(da) < 1e-12 && Math.abs(db) < 1e-12) break;
  }
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(b) > 5) return { error: "The counts are too sparse to fit a trend." };
  let h00 = 0, h01 = 0, h11 = 0, pearson = 0;
  for (const [t, y] of pts) {
    const x = t - centre, mu = Math.exp(a + b * x);
    h00 += mu; h01 += mu * x; h11 += mu * x * x;
    pearson += (y - mu) ** 2 / mu;
  }
  const phi = Math.max(1, pearson / (n - 2));
  const se = Math.sqrt((phi * h00) / (h00 * h11 - h01 * h01));
  return {
    a, b, centre, se, phi, n, total,
    perYear: Math.exp(b) - 1, lo: Math.exp(b - 1.96 * se) - 1, hi: Math.exp(b + 1.96 * se) - 1,
    fitted: years.map((t) => [t, Math.exp(a + b * (t - centre))]),
  };
}

const val = (arr, i) => (i >= 0 && i < arr.length ? arr[i] : null);

/** The value of each factor for country c in year index i (into data.years). */
export function factorValues(c, data, i) {
  const g1 = val(c.gdp, i - 1), g2 = val(c.gdp, i - 2);
  const f = val(c.infl, i - 1), p = val(c.pop, i - 1), d = val(c.dem, i - 1), x = val(c.fx, i - 1), e = val(c.elec, i);
  return {
    gdp: g1 != null && g1 > 0 ? Math.log2(g1) : null,
    growth: g1 != null && g2 != null && g2 > 0 ? Math.max(-GROWTH_CAP, Math.min(GROWTH_CAP, 100 * (g1 / g2 - 1))) : null,
    infl: f == null ? null : Math.min(f, INFLATION_CAP) / 10,
    pop: p != null && p > 0 ? Math.log2(p) : null,
    dem: d == null ? null : d / 1000,
    fx: x == null ? null : x / 1000,
    elec: e == null ? null : e,
    trend: data.years[i] - 2005,
  };
}

/** Country-years from FIRST to 2019 with a count and every chosen factor. */
export function buildRows(data, { outcome = "all", factors = DEFAULT_FACTORS } = {}) {
  const keys = FACTORS.filter((f) => factors.includes(f.key)).map((f) => f.key);
  const rows = [];
  let dropped = 0;
  for (const c of data.countries) {
    const s = countsFor(c, outcome);
    for (let i = FIRST - data.years[0]; i < data.years.length; i++) {
      if (s[i] == null) continue;
      const fv = factorValues(c, data, i);
      const x = keys.map((k) => fv[k]);
      if (x.some((v) => v == null)) { dropped++; continue; }
      rows.push({ iso: c.iso, name: c.name, year: data.years[i], y: s[i], x });
    }
  }
  return { rows, keys, dropped };
}

function scaling(rows, k) {
  const mean = [], sd = [];
  for (let j = 0; j < k; j++) {
    const col = rows.map((r) => r.x[j]);
    mean.push(stats.mean(col));
    const s = stats.sd(col);
    sd.push(s > 1e-12 ? s : 1);
  }
  return { mean, sd };
}

const TOO_CLOSE = "The chosen factors are too closely related to separate. Untick one of them.";

/**
 * Poisson regression across countries: log E[y] = b0 + x'b, by Newton-Raphson on standardised factors (the
 * log-likelihood is concave). Intervals: cluster-robust by country, with the factor G/(G-1) (n-1)/(n-p).
 */
export function fitPooled(rows) {
  const n = rows.length;
  if (n === 0) return { error: "No country-years have every chosen factor." };
  const k = rows[0].x.length, p = k + 1;
  let total = 0;
  for (const r of rows) total += r.y;
  if (total === 0) return { error: "No events of this kind in these country-years." };
  const sc = scaling(rows, k);
  const Z = new Float64Array(n * p), y = new Float64Array(n);
  for (let i = 0, o = 0; i < n; i++, o += p) {
    Z[o] = 1;
    for (let j = 0; j < k; j++) Z[o + 1 + j] = (rows[i].x[j] - sc.mean[j]) / sc.sd[j];
    y[i] = rows[i].y;
  }
  const eta = (b, o) => { let e = 0; for (let a = 0; a < p; a++) e += Z[o + a] * b[a]; return e; };
  const ll = (b) => { let s = 0; for (let i = 0, o = 0; i < n; i++, o += p) { const e = eta(b, o); s += y[i] * e - Math.exp(e); } return s; };
  let b = new Float64Array(p);
  b[0] = Math.log(total / n);
  let cur = ll(b), iter = 0;
  const g = new Float64Array(p);
  const H = Array.from({ length: p }, () => new Float64Array(p));
  const accumulate = () => {
    g.fill(0);
    for (const row of H) row.fill(0);
    for (let i = 0, o = 0; i < n; i++, o += p) {
      const mu = Math.exp(eta(b, o)), r = y[i] - mu;
      for (let a = 0; a < p; a++) {
        const za = Z[o + a];
        g[a] += za * r;
        const Ha = H[a], m = mu * za;
        for (let c = a; c < p; c++) Ha[c] += m * Z[o + c];
      }
    }
    for (let a = 0; a < p; a++) for (let c = 0; c < a; c++) H[a][c] = H[c][a];
  };
  for (; iter < 100; iter++) {
    accumulate();
    let step;
    try { step = linalg.solve(H.map((r) => Array.from(r)), Array.from(g)); } catch { return { error: TOO_CLOSE }; }
    let t = 1, nb = b, nll = cur;
    for (let h = 0; h < 50; h++) { nb = b.map((v, j) => v + t * step[j]); nll = ll(nb); if (nll >= cur - 1e-12) break; t /= 2; }
    let change = 0;
    for (let j = 0; j < p; j++) change = Math.max(change, Math.abs(step[j] * t));
    b = nb; cur = nll;
    if (change < 1e-11) { iter++; break; }
  }
  if (b.some((v) => !Number.isFinite(v))) return { error: TOO_CLOSE };
  accumulate();
  let Hinv;
  try { Hinv = linalg.inverse(H.map((r) => Array.from(r))); } catch { return { error: TOO_CLOSE }; }
  const scores = new Map();
  const mu = new Array(n);
  for (let i = 0, o = 0; i < n; i++, o += p) {
    mu[i] = Math.exp(eta(b, o));
    const r = y[i] - mu[i];
    let s = scores.get(rows[i].iso);
    if (!s) { s = new Float64Array(p); scores.set(rows[i].iso, s); }
    for (let a = 0; a < p; a++) s[a] += Z[o + a] * r;
  }
  const G = scores.size;
  const corr = G > 1 ? (G / (G - 1)) * ((n - 1) / (n - p)) : 1;
  const V = sandwich(Hinv, [...scores.values()], corr);
  const A = Array.from({ length: p }, (_, r) => Array.from({ length: p }, (_, c) => (r === 0 ? (c === 0 ? 1 : -sc.mean[c - 1] / sc.sd[c - 1]) : r === c ? 1 / sc.sd[r - 1] : 0)));
  const bArr = Array.from(b);
  const beta = A.map((row) => row.reduce((s, v, j) => s + v * bArr[j], 0));
  const robust = linalg.matmul(linalg.matmul(A, V), linalg.transpose(A));
  return { kind: "pooled", beta, coef: beta.slice(1), se: robust.map((r, j) => Math.sqrt(r[j])).slice(1), robust, fitted: mu, n, total, clusters: G, iter, ll: cur };
}

function sandwich(Hinv, scoreList, corr) {
  const p = Hinv.length;
  const meat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const s of scoreList) for (let a = 0; a < p; a++) for (let c = 0; c < p; c++) meat[a][c] += s[a] * s[c];
  return linalg.matmul(linalg.matmul(Hinv, meat), Hinv).map((row) => row.map((v) => v * corr));
}

/**
 * Poisson regression within each country (country fixed effects). Each country's own level is concentrated out:
 * with n_i the country's total, the log-likelihood is sum_i sum_t y_it log p_it with p_it = exp(x_it'b) / sum_s
 * exp(x_is'b), which gives the same b as a Poisson model with one dummy per country. Countries with no events add
 * nothing and are dropped. Intervals: cluster-robust by country with the factor G/(G-1).
 */
export function fitWithin(rows) {
  if (!rows.length) return { error: "No country-years have every chosen factor." };
  const k = rows[0].x.length;
  if (k === 0) return { error: "Tick at least one factor: within each country there is nothing else to estimate." };
  const groups = new Map();
  for (const r of rows) { if (!groups.has(r.iso)) groups.set(r.iso, []); groups.get(r.iso).push(r); }
  const used = [...groups.values()].filter((g) => g.reduce((s, r) => s + r.y, 0) > 0 && g.length > 1);
  if (used.length < 2) return { error: "Fewer than two countries have any events of this kind, so nothing can be compared within countries." };
  // Factors are centred within each country and scaled: that changes nothing in b and keeps the exponentials tame.
  const m = used.reduce((s, g) => s + g.length, 0);
  const X = new Float64Array(m * k), Y = new Float64Array(m), start = [], tot = [];
  let o = 0;
  for (const g of used) {
    start.push(o);
    let n = 0;
    const mean = new Array(k).fill(0);
    for (const r of g) for (let j = 0; j < k; j++) mean[j] += r.x[j] / g.length;
    for (const r of g) { for (let j = 0; j < k; j++) X[o * k + j] = r.x[j] - mean[j]; Y[o] = r.y; n += r.y; o++; }
    tot.push(n);
  }
  start.push(m);
  const sd = new Array(k).fill(0);
  for (let j = 0; j < k; j++) {
    let s = 0;
    for (let i = 0; i < m; i++) s += X[i * k + j] ** 2;
    sd[j] = Math.sqrt(s / Math.max(1, m - 1)) || 1;
    for (let i = 0; i < m; i++) X[i * k + j] /= sd[j];
  }
  const nG = used.length;
  const P = new Float64Array(m);
  const xbar = new Float64Array(k);
  const evalAt = (b, scoresOut) => {
    let ll = 0;
    const grad = new Float64Array(k);
    const H = Array.from({ length: k }, () => new Float64Array(k));
    for (let gi = 0; gi < nG; gi++) {
      const a0 = start[gi], a1 = start[gi + 1], n = tot[gi];
      let mx = -Infinity;
      for (let i = a0; i < a1; i++) { let e = 0; for (let j = 0; j < k; j++) e += X[i * k + j] * b[j]; P[i] = e; if (e > mx) mx = e; }
      let W = 0;
      for (let i = a0; i < a1; i++) { P[i] = Math.exp(P[i] - mx); W += P[i]; }
      xbar.fill(0);
      for (let i = a0; i < a1; i++) { P[i] /= W; for (let j = 0; j < k; j++) xbar[j] += P[i] * X[i * k + j]; }
      const s = scoresOut ? new Float64Array(k) : null;
      for (let i = a0; i < a1; i++) {
        if (Y[i] > 0) ll += Y[i] * Math.log(P[i]);
        const r = Y[i] - n * P[i];
        for (let j = 0; j < k; j++) { const v = r * X[i * k + j]; grad[j] += v; if (s) s[j] += v; }
        const w = n * P[i];
        for (let a = 0; a < k; a++) { const da = w * (X[i * k + a] - xbar[a]); const Ha = H[a]; for (let c = a; c < k; c++) Ha[c] += da * (X[i * k + c] - xbar[c]); }
      }
      if (s) scoresOut.push(s);
    }
    for (let a = 0; a < k; a++) for (let c = 0; c < a; c++) H[a][c] = H[c][a];
    return { ll, grad, H };
  };
  let b = new Float64Array(k);
  let cur = evalAt(b), iter = 0;
  for (; iter < 100; iter++) {
    let step;
    try { step = linalg.solve(cur.H.map((r) => Array.from(r)), Array.from(cur.grad)); } catch { return { error: TOO_CLOSE }; }
    let t = 1, nb = b, next = cur;
    for (let h = 0; h < 50; h++) { nb = b.map((v, j) => v + t * step[j]); next = evalAt(nb); if (next.ll >= cur.ll - 1e-12) break; t /= 2; }
    let change = 0;
    for (let j = 0; j < k; j++) change = Math.max(change, Math.abs(step[j] * t));
    b = nb; cur = next;
    if (change < 1e-11) { iter++; break; }
  }
  if (b.some((v) => !Number.isFinite(v) || Math.abs(v) > 50)) return { error: TOO_CLOSE };
  const scores = [];
  cur = evalAt(b, scores);
  let Hinv;
  try { Hinv = linalg.inverse(cur.H.map((r) => Array.from(r))); } catch { return { error: TOO_CLOSE }; }
  const V = sandwich(Hinv, scores, nG > 1 ? nG / (nG - 1) : 1);
  const coef = Array.from(b, (v, j) => v / sd[j]);
  const robust = V.map((row, a) => row.map((v, c) => v / (sd[a] * sd[c])));
  // Fitted counts: each country's total shared out by p_it (P holds p_it after the last evaluation).
  const fittedMap = new Map();
  used.forEach((g, gi) => g.forEach((r, t) => fittedMap.set(`${r.iso} ${r.year}`, tot[gi] * P[start[gi] + t])));
  const total = tot.reduce((s, v) => s + v, 0);
  return { kind: "within", coef, se: robust.map((r, j) => Math.sqrt(r[j])), robust, fittedMap, n: m, total, clusters: nG, droppedCountries: groups.size - nG, iter, ll: cur.ll };
}

/** Incidence-rate ratio per stated unit for each factor, with its 95% interval. */
export function rateRatios(fit, keys) {
  return keys.map((key, j) => {
    const f = FACTORS.find((x) => x.key === key);
    const b = fit.coef[j], se = fit.se[j];
    return { key, label: f.label, unitText: f.unitText, irr: Math.exp(b * f.unit), lo: Math.exp((b - 1.96 * se) * f.unit), hi: Math.exp((b + 1.96 * se) * f.unit), z: b / se };
  });
}

/** Fitted counts for one country from either model, by year (null where the country-year is not in the fit). */
export function fittedFor(fit, built, iso) {
  const out = new Map();
  if (fit.kind === "pooled") built.rows.forEach((r, i) => { if (r.iso === iso) out.set(r.year, fit.fitted[i]); });
  else for (const r of built.rows) if (r.iso === iso && fit.fittedMap.has(`${r.iso} ${r.year}`)) out.set(r.year, fit.fittedMap.get(`${r.iso} ${r.year}`));
  return out;
}

/**
 * How the event counts line up with V-Dem's expert estimate of mass mobilisation in the same year: the correlation
 * of log(1 + events) with v2cagenmob across all country-years, and within countries (each country's own means
 * removed).
 */
export function reportingCheck(data) {
  const xs = [], ys = [], wx = [], wy = [];
  for (const c of data.countries) {
    const px = [], py = [];
    c.n.forEach((v, i) => { if (v != null && c.mob[i] != null) { px.push(c.mob[i] / 100); py.push(Math.log1p(v)); } });
    xs.push(...px); ys.push(...py);
    if (px.length > 2) {
      const mx = stats.mean(px), my = stats.mean(py);
      px.forEach((v, i) => { wx.push(v - mx); wy.push(py[i] - my); });
    }
  }
  return { n: xs.length, across: stats.corr(xs, ys), within: stats.corr(wx, wy) };
}
