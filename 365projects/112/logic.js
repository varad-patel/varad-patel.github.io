// Day 112: Corruption and Development. The model, with no DOM code.
// Cross-country and within-country regressions of income on two corruption measures, and a simulation that shows
// what an instrumental variable does and needs.

import { stats, linalg, rng } from "../kit/kit.js";

export const MEASURES = {
  vdem: { label: "V-Dem political corruption index", short: "V-Dem corruption", field: "vc", scale: 1000, step: 0.1, stepText: "0.1 more on the index (more corrupt)", axis: "V-Dem political corruption index", direction: "Higher on V-Dem's index (0 to 1) is more corrupt", higherIsWorse: true },
  wgi: { label: "World Bank control of corruption", short: "WGI control of corruption", field: "wgi", scale: 1000, step: 1, stepText: "1 point more (less corrupt)", axis: "World Bank control of corruption", direction: "Higher on the World Bank's estimate (about -2.5 to 2.5) is less corrupt", higherIsWorse: false },
};
export const MIN_COUNTRIES = 30;

const at = (c, field, i) => (c[field][i] == null ? null : c[field][i]);

/** One row per country with the measure and GDP per person for year y. */
export function crossSection(data, measure, year) {
  const m = MEASURES[measure];
  const i = data.years.indexOf(year);
  if (i < 0) return [];
  const rows = [];
  for (const c of data.countries) {
    const v = at(c, m.field, i), g = at(c, "gdp", i);
    if (v == null || g == null || g <= 0) continue;
    rows.push({
      iso: c.iso, name: c.name, region: c.region, x: v / m.scale, gdp: g, lgdp: Math.log(g),
      dem: c.dem[i] == null ? null : c.dem[i] / 1000, life: c.life[i],
      lo: measure === "vdem" && c.vlo[i] != null ? c.vlo[i] / 1000 : measure === "wgi" && c.wse[i] != null ? (c.wgi[i] - c.wse[i]) / 1000 : null,
      hi: measure === "vdem" && c.vhi[i] != null ? c.vhi[i] / 1000 : measure === "wgi" && c.wse[i] != null ? (c.wgi[i] + c.wse[i]) / 1000 : null,
    });
  }
  return rows;
}

/** Years in which at least MIN_COUNTRIES countries have the measure and GDP. */
export function usableYears(data, measure) {
  return data.years.filter((y) => crossSection(data, measure, y).length >= MIN_COUNTRIES);
}

/** OLS with heteroskedasticity-robust (HC1) standard errors. X rows without the intercept. */
export function olsRobust(X, y) {
  const n = y.length;
  const fit = stats.ols(X, y);
  const p = fit.p;
  const D = X.map((r) => [1, ...r]);
  const XtX = linalg.matmul(linalg.transpose(D), D);
  const inv = linalg.inverse(XtX);
  const meat = Array.from({ length: p }, () => new Array(p).fill(0));
  D.forEach((r, i) => { const e2 = fit.residuals[i] ** 2; for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) meat[a][b] += e2 * r[a] * r[b]; });
  const V = linalg.matmul(linalg.matmul(inv, meat), inv).map((row) => row.map((v) => (v * n) / (n - p)));
  return { ...fit, robust: V, seRobust: V.map((r, j) => Math.sqrt(r[j])) };
}

/**
 * Cross-country regression of log GDP per person on the corruption measure, optionally with the democracy index and
 * region indicators. Returns the slope, its robust interval, R squared, and the reverse regression of the measure on
 * log GDP (to show that the fitted line depends on which variable is put on the left).
 */
export function crossRegression(rows, { democracy = false, region = false } = {}) {
  let use = rows.filter((r) => !democracy || r.dem != null);
  const regions = region ? [...new Set(use.map((r) => r.region).filter((g) => g != null))].sort((a, b) => a - b) : [];
  if (region) use = use.filter((r) => r.region != null);
  const k = 1 + (democracy ? 1 : 0) + Math.max(0, regions.length - 1);
  if (use.length < Math.max(MIN_COUNTRIES, k + 10)) return { error: `Only ${use.length} countries have every measure here; at least ${Math.max(MIN_COUNTRIES, k + 10)} are needed.`, n: use.length };
  const X = use.map((r) => [r.x, ...(democracy ? [r.dem] : []), ...regions.slice(1).map((g) => (r.region === g ? 1 : 0))]);
  let fit;
  try { fit = olsRobust(X, use.map((r) => r.lgdp)); } catch { return { error: "These controls are too closely related in this sample to separate.", n: use.length }; }
  const simple = stats.linreg(use.map((r) => r.x), use.map((r) => r.lgdp));
  const reverse = stats.linreg(use.map((r) => r.lgdp), use.map((r) => r.x));
  return {
    n: use.length, rows: use, slope: fit.beta[1], se: fit.seRobust[1], r2: fit.r2, beta: fit.beta, fitted: fit.fitted,
    simple, reverse, regions: regions.length, corr: stats.corr(use.map((r) => r.x), use.map((r) => r.lgdp)),
  };
}

/** Per cent change in GDP per person for a step in the measure, from a slope in log points: 100 (e^{b step} - 1). */
export const percentPerStep = (b, step) => 100 * (Math.exp(b * step) - 1);

/**
 * Within-country regression over the years given: log GDP per person on the measure with country and year fixed
 * effects (two-way). By Frisch-Waugh-Lovell the country effects are removed by demeaning within each country, and
 * the year effects enter as demeaned year indicators; the slope is the measure's coefficient. Standard errors are
 * clustered by country.
 */
export function withinRegression(data, measure, { from = 1996, to = 2025 } = {}) {
  const m = MEASURES[measure];
  const countries = [];
  for (const c of data.countries) {
    const own = [];
    data.years.forEach((y, i) => {
      if (y < from || y > to) return;
      const v = at(c, m.field, i), g = at(c, "gdp", i);
      if (v != null && g != null && g > 0) own.push({ year: y, x: v / m.scale, y: Math.log(g) });
    });
    if (own.length >= 2) countries.push({ iso: c.iso, obs: own });
  }
  const years = [...new Set(countries.flatMap((c) => c.obs.map((o) => o.year)))].sort((a, b) => a - b);
  const T = years.length, G = countries.length, p = T; // the slope and T - 1 year indicators (the first year left out)
  const col = new Map(years.map((y, i) => [y, i])); // year t's indicator is column col(t) (0 means none)
  // Demeaning within country: x~ = x - mean, and the year-t indicator becomes [t = year] - [t in country] / n_c.
  // Its cross-products have closed forms, so X'X and X'y are built country by country without the n x T matrix.
  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);
  let n = 0;
  for (const c of countries) {
    const nc = c.obs.length;
    const mx = c.obs.reduce((s, o) => s + o.x, 0) / nc, my = c.obs.reduce((s, o) => s + o.y, 0) / nc;
    c.xt = c.obs.map((o) => o.x - mx);
    c.yt = c.obs.map((o) => o.y - my);
    c.cols = c.obs.map((o) => col.get(o.year));
    n += nc;
    for (let i = 0; i < nc; i++) {
      XtX[0][0] += c.xt[i] * c.xt[i];
      Xty[0] += c.xt[i] * c.yt[i];
      const a = c.cols[i];
      if (a > 0) { XtX[0][a] += c.xt[i]; XtX[a][0] += c.xt[i]; Xty[a] += c.yt[i]; }
    }
    for (let i = 0; i < nc; i++) {
      const a = c.cols[i];
      if (a === 0) continue;
      XtX[a][a] += 1;
      for (let j = 0; j < nc; j++) { const b = c.cols[j]; if (b > 0) XtX[a][b] -= 1 / nc; }
    }
  }
  const inv = linalg.inverse(XtX);
  const beta = inv.map((row) => row.reduce((s, v, j) => s + v * Xty[j], 0));
  // Residuals and cluster scores. Within a country the residuals sum to zero, so the score for year t is e at t.
  const meat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const c of countries) {
    const nc = c.obs.length;
    const gmean = c.cols.reduce((s, a) => s + (a > 0 ? beta[a] : 0), 0) / nc;
    const sc = new Array(p).fill(0);
    for (let i = 0; i < nc; i++) {
      const a = c.cols[i];
      const e = c.yt[i] - beta[0] * c.xt[i] - ((a > 0 ? beta[a] : 0) - gmean);
      sc[0] += c.xt[i] * e;
      if (a > 0) sc[a] += e;
    }
    for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) meat[a][b] += sc[a] * sc[b];
  }
  // Small-sample factor G/(G-1) (n-1)/(n-K), with K = 1 slope + G country effects + (T-1) year effects.
  const K = 1 + G + (T - 1);
  const corr = (G / (G - 1)) * ((n - 1) / (n - K));
  const V = linalg.matmul(linalg.matmul(inv, meat), inv);
  return { slope: beta[0], se: Math.sqrt(V[0][0] * corr), n, countries: G, years: [years[0], years[T - 1]] };
}

/** The selected countries' series of a measure (with its interval) and of GDP per person. */
export function seriesOf(data, iso, measure) {
  const c = data.countries.find((x) => x.iso === iso);
  const m = MEASURES[measure];
  if (!c) return null;
  return data.years.map((y, i) => {
    const v = c[m.field][i];
    let lo = null, hi = null;
    if (v != null) {
      if (measure === "vdem" && c.vlo[i] != null) { lo = c.vlo[i] / 1000; hi = c.vhi[i] / 1000; }
      if (measure === "wgi" && c.wse[i] != null) { lo = (v - c.wse[i]) / 1000; hi = (v + c.wse[i]) / 1000; }
    }
    return { year: y, v: v == null ? null : v / m.scale, lo, hi, gdp: c.gdp[i], life: c.life[i], dem: c.dem[i] == null ? null : c.dem[i] / 1000 };
  });
}

/* ------------------------------------------------------------------ instrumental variables, simulated */

/**
 * One simulated sample of n countries, all variables standardised by construction:
 *   u ~ N(0,1) an unobserved trait, z ~ N(0,1) the instrument,
 *   corruption c = pi z + kappa u + e1, income y = beta c - kappa u + delta z + e2, with e1, e2 ~ N(0,1).
 * kappa is the confounding (u raises corruption and lowers income), pi the instrument's strength, delta a direct
 * effect of the instrument on income (a broken exclusion restriction).
 */
export function simulateSample(r, { n, beta, kappa, pi, delta }) {
  const z = new Float64Array(n), c = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const u = r.normal(), zi = r.normal();
    z[i] = zi;
    c[i] = pi * zi + kappa * u + r.normal();
    y[i] = beta * c[i] - kappa * u + delta * zi + r.normal();
  }
  return { z, c, y };
}

function moments(a, b) {
  const n = a.length;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (n - 1);
}

/**
 * OLS of y on c, the instrumental-variable (two-stage least squares) estimate with one instrument,
 * Cov(z, y) / Cov(z, c), and the first-stage F statistic (the squared t of z in the regression of c on z).
 */
export function estimate({ z, c, y }) {
  const n = z.length;
  const vzz = moments(z, z), vcc = moments(c, c), vzc = moments(z, c), vzy = moments(z, y), vcy = moments(c, y);
  const ols = vcy / vcc;
  const iv = vzy / vzc;
  const pihat = vzc / vzz;
  const resVar = ((n - 1) * (vcc - pihat * vzc)) / (n - 2);
  const seP = Math.sqrt(resVar / ((n - 1) * vzz));
  return { ols, iv, f: (pihat / seP) ** 2 };
}

/**
 * What each estimator converges to as n grows. Var(c) = pi^2 + kappa^2 + 1 and Cov(c, y) = beta Var(c) - kappa^2 +
 * delta pi, so OLS tends to beta + (delta pi - kappa^2) / (pi^2 + kappa^2 + 1); Cov(z, y) / Cov(z, c) = (beta pi +
 * delta) / pi, so IV tends to beta + delta / pi (and has no limit when pi = 0).
 */
export function theory({ beta, kappa, pi, delta }) {
  return { ols: beta + (delta * pi - kappa * kappa) / (pi * pi + kappa * kappa + 1), iv: pi === 0 ? NaN : beta + delta / pi };
}

/**
 * Many simulated samples, as a generator that yields after each batch so a page can draw progress.
 * Returns the estimates and summaries: median and the 5th and 95th percentiles of each, the share of samples with a
 * first-stage F below 10, and the theoretical limits.
 */
export function* simulateMany(settings, { reps = 1000, seed = 112, batch = 50 } = {}) {
  const r = rng(seed);
  const ols = [], iv = [], f = [];
  for (let k = 0; k < reps; k++) {
    const e = estimate(simulateSample(r, settings));
    ols.push(e.ols); iv.push(e.iv); f.push(e.f);
    if ((k + 1) % batch === 0 && k + 1 < reps) yield { done: k + 1, reps };
  }
  const q = (a, p) => stats.quantile(a.filter(Number.isFinite), p);
  return {
    ols, iv, f, reps,
    summary: {
      ols: { median: q(ols, 0.5), lo: q(ols, 0.05), hi: q(ols, 0.95) },
      iv: { median: q(iv, 0.5), lo: q(iv, 0.05), hi: q(iv, 0.95) },
      fMedian: q(f, 0.5), weakShare: f.filter((v) => v < 10).length / reps,
    },
    theory: theory(settings),
  };
}

export function runAll(gen) {
  let s = gen.next();
  while (!s.done) s = gen.next();
  return s.value;
}
