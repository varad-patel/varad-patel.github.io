// Day 107: Democracy and Development. The model, with no DOM code.
// A country-year panel of a V-Dem democracy index and a World Bank development measure, one lagged on the other,
// fitted by least squares with optional year effects, country fixed effects and a lagged outcome, and with
// standard errors clustered by country.

import { linalg } from "../kit/kit.js";

export const DEMOCRACY = {
  edi: { label: "Electoral democracy index", short: "electoral democracy", tag: "v2x_polyarchy", unit: "0 to 1" },
  ldi: { label: "Liberal democracy index", short: "liberal democracy", tag: "v2x_libdem", unit: "0 to 1" },
};
export const DEVELOPMENT = {
  gdp: { label: "GDP per person", short: "GDP per person", unit: "constant 2015 US$", log: true, tag: "NY.GDP.PCAP.KD", note: "World Bank national accounts" },
  life: { label: "Life expectancy at birth", short: "life expectancy", unit: "years", log: false, tag: "SP.DYN.LE00.IN", note: "UN World Population Prospects estimates, via the World Bank" },
  urban: { label: "Urban population", short: "urban share", unit: "% of population", log: false, tag: "SP.URB.TOTL.IN.ZS", note: "UN World Urbanization Prospects estimates, via the World Bank" },
  imr: { label: "Infant mortality", short: "infant mortality", unit: "deaths per 1,000 live births", log: true, tag: "SP.DYN.IMRT.IN", note: "UN Inter-agency Group for Child Mortality Estimation, via the World Bank" },
};

/** The value of a [first year, values] series in a year, or null. */
export function at(series, year) {
  if (!series) return null;
  const v = series[1][year - series[0]];
  return v == null ? null : v;
}

/** A variable as it enters the model: democracy in index points (0 to 1), development as published or as a natural log. */
export function valueOf(country, key, year) {
  if (DEMOCRACY[key]) { const v = at(country[key], year); return v == null ? null : v / 1000; }
  const v = at(country[key], year);
  if (v == null) return null;
  if (DEVELOPMENT[key].log) return v > 0 ? Math.log(v) : null;
  return v;
}

/**
 * Rows of the panel. direction "up": democracy in year t explained by development in t - lag (modernisation);
 * "down": development in t explained by democracy in t - lag (the reverse question). Observation years run from
 * `from` to `to` every `step` years, on multiples of the step. With laggedY, the outcome in t - lag is added.
 */
export function buildPanel(data, { demo = "edi", dev = "gdp", direction = "up", lag = 5, step = 5, from = 1960, to = 2025, laggedY = false }) {
  const yKey = direction === "up" ? demo : dev, xKey = direction === "up" ? dev : demo;
  const rows = [];
  const first = Math.ceil(Math.max(from, data.years[0] + lag) / step) * step;
  for (const c of data.countries) {
    for (let t = first; t <= Math.min(to, data.years[1]); t += step) {
      const y = valueOf(c, yKey, t), x = valueOf(c, xKey, t - lag);
      if (y == null || x == null) continue;
      const row = { country: c.name, id: c.id, year: t, y, x };
      if (laggedY) {
        const yl = valueOf(c, yKey, t - lag);
        if (yl == null) continue;
        row.ylag = yl;
      }
      rows.push(row);
    }
  }
  return { rows, yKey, xKey };
}

/** Drop countries seen only once when country effects are on: they carry no within-country information. */
function usable(rows, countryFE) {
  if (!countryFE) return rows;
  const count = new Map();
  for (const r of rows) count.set(r.id, (count.get(r.id) || 0) + 1);
  return rows.filter((r) => count.get(r.id) > 1);
}

/**
 * Take the nuisance terms out of each column (Frisch-Waugh-Lovell): the intercept or the country effects, and the
 * year effects. With both, each column is first demeaned within its country and then the demeaned year dummies are
 * projected out exactly: with D the year dummies (first year dropped) and D~ their within-country demeaned version,
 * D~'D~ = diag(counts) - sum over countries of c_g c_g' / n_g, and D~'v = D'v for a demeaned v. Returns the
 * cleaned columns and the number of nuisance coefficients used.
 */
function residualize(data, columns, { yearFE, countryFE }) {
  const N = data.length;
  // Integer codes for countries and years, so the loops below touch only typed arrays.
  const gIndex = new Map(), tIndex = new Map();
  const g = new Int32Array(N), t = new Int32Array(N);
  const years = [...new Set(data.map((r) => r.year))].sort((a, b) => a - b);
  years.forEach((yr, j) => tIndex.set(yr, j));
  for (let i = 0; i < N; i++) {
    if (!gIndex.has(data[i].id)) gIndex.set(data[i].id, gIndex.size);
    g[i] = gIndex.get(data[i].id); t[i] = tIndex.get(data[i].year);
  }
  const G = gIndex.size, Y = years.length;
  const demean = (v, code, n) => {
    const sum = new Float64Array(n), cnt = new Float64Array(n);
    for (let i = 0; i < N; i++) { sum[code[i]] += v[i]; cnt[code[i]]++; }
    const out = new Float64Array(N);
    for (let i = 0; i < N; i++) out[i] = v[i] - sum[code[i]] / cnt[code[i]];
    return out;
  };
  if (!countryFE) {
    if (!yearFE) return { cols: columns.map((v) => demean(v, new Int32Array(N), 1)), kNuisance: 1 };
    return { cols: columns.map((v) => demean(v, t, Y)), kNuisance: Y };
  }
  const within = columns.map((v) => demean(v, g, G));
  if (!yearFE || Y < 2) return { cols: within, kNuisance: 0 };
  // Year dummies for every year but the first (position t - 1), demeaned within country.
  const T = Y - 1;
  const n = new Float64Array(G);
  for (let i = 0; i < N; i++) n[g[i]]++;
  const byGroup = Array.from({ length: G }, () => []);
  for (let i = 0; i < N; i++) if (t[i] > 0) byGroup[g[i]].push(t[i] - 1);
  const M = Array.from({ length: T }, () => new Array(T).fill(0));
  for (let i = 0; i < N; i++) if (t[i] > 0) M[t[i] - 1][t[i] - 1] += 1;
  for (let k = 0; k < G; k++) {
    const js = byGroup[k], w = 1 / n[k];
    for (const a of js) { const row = M[a]; for (const b of js) row[b] -= w; }
  }
  const inv = linalg.inverse(M);
  const cols = within.map((v) => {
    const rhs = new Float64Array(T);
    for (let i = 0; i < N; i++) if (t[i] > 0) rhs[t[i] - 1] += v[i];
    const gamma = new Float64Array(T);
    for (let a = 0; a < T; a++) { let s = 0; const row = inv[a]; for (let b = 0; b < T; b++) s += row[b] * rhs[b]; gamma[a] = s; }
    const gm = new Float64Array(G);
    for (let k = 0; k < G; k++) { let s = 0; for (const a of byGroup[k]) s += gamma[a]; gm[k] = s / n[k]; }
    const out = new Float64Array(N);
    for (let i = 0; i < N; i++) out[i] = v[i] - ((t[i] > 0 ? gamma[t[i] - 1] : 0) - gm[g[i]]);
    return out;
  });
  return { cols, kNuisance: T };
}

/**
 * Least squares with standard errors clustered by country.
 *   y_it = b x_i,t-L [+ r y_i,t-L] [+ year effect_t] [+ country effect_i] + e_it
 * The intercept, country effects and year effects are taken out of y, x and the lagged outcome first (see
 * residualize), which gives exactly the same b, r and residuals as the full regression, also on an unbalanced
 * panel. The variance of (b, r) is the clustered sandwich on the cleaned columns X~:
 *   V = c (X~'X~)^-1 [ sum over countries g of X~_g' e_g e_g' X~_g ] (X~'X~)^-1,   c = G/(G-1) (N-1)/(N-K),
 * with K the number of coefficients estimated, not counting country effects. Intervals use the normal
 * approximation, b +- 1.96 se; the tool refuses fewer than 30 countries.
 */
export function fit(rows, { yearFE = false, countryFE = false, laggedY = false } = {}) {
  const data = usable(rows, countryFE);
  const ids = new Set(data.map((r) => r.id));
  const G = ids.size, N = data.length;
  if (G < 30) return { error: `${G === 0 ? "No country has" : `Only ${G} ${G === 1 ? "country has" : "countries have"}`} enough data for this choice; at least 30 are needed for clustered standard errors. Choose a shorter lag, every year, a longer period or another measure.`, N, G };
  let res;
  const columns = [data.map((r) => r.y), data.map((r) => r.x), ...(laggedY ? [data.map((r) => r.ylag)] : [])];
  try { res = residualize(data, columns, { yearFE, countryFE }); } catch { return { error: "The year effects cannot be separated from the country effects with this sample.", N, G }; }
  const [y, ...X] = res.cols;
  const k = X.length, K = k + res.kNuisance;
  if (N <= K + 1) return { error: "Too few observations for this many coefficients.", N, G };
  const dot = (u, w) => { let s = 0; for (let i = 0; i < N; i++) s += u[i] * w[i]; return s; };
  const A = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => dot(X[a], X[b])));
  let inv;
  try { inv = linalg.inverse(A); } catch { return { error: "Nothing is left of the explanatory variable once the chosen effects are taken out.", N, G }; }
  const rhs = X.map((col) => dot(col, y));
  const beta = inv.map((row) => row.reduce((s, v, j) => s + v * rhs[j], 0));
  const e = new Float64Array(N);
  for (let i = 0; i < N; i++) { let f = 0; for (let j = 0; j < k; j++) f += X[j][i] * beta[j]; e[i] = y[i] - f; }
  const sums = new Map();
  data.forEach((r, i) => { let s = sums.get(r.id); if (!s) { s = new Array(k).fill(0); sums.set(r.id, s); } for (let j = 0; j < k; j++) s[j] += X[j][i] * e[i]; });
  const meat = Array.from({ length: k }, () => new Array(k).fill(0));
  for (const s of sums.values()) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) meat[a][b] += s[a] * s[b];
  const c = (G / (G - 1)) * ((N - 1) / (N - K));
  const V = linalg.matmul(linalg.matmul(inv, meat), inv).map((row) => row.map((v) => v * c));
  const rss = dot(e, e), tss = dot(y, y);
  const b = beta[0], se = Math.sqrt(V[0][0]);
  const out = {
    N, G, K, b, se, lo: b - 1.96 * se, hi: b + 1.96 * se, z: b / se,
    r2: tss > 0 ? 1 - rss / tss : NaN, r2Kind: countryFE ? "within" : yearFE ? "within years" : "overall",
    years: [...new Set(data.map((r) => r.year))].sort((p, q) => p - q), data, cleaned: { y, X }, residuals: e,
  };
  if (laggedY) {
    const r = beta[1], ser = Math.sqrt(V[1][1]);
    out.rho = r; out.seRho = ser;
    if (r < 1) {
      const g0 = 1 / (1 - r), g1 = b / (1 - r) ** 2;
      out.longRun = b * g0;
      out.seLongRun = Math.sqrt(g0 * g0 * V[0][0] + 2 * g0 * g1 * V[0][1] + g1 * g1 * V[1][1]);
    }
  }
  return out;
}

/** In words, what the interval says about the sign of the coefficient. */
export function verdict(f) {
  if (f.error) return "none";
  if (f.lo > 0) return "positive";
  if (f.hi < 0) return "negative";
  return "unclear";
}

/** The specifications compared side by side. */
export const SPECS = [
  { key: "pooled", label: "Pooled, no controls", yearFE: false, countryFE: false, laggedY: false },
  { key: "year", label: "Year effects", yearFE: true, countryFE: false, laggedY: false },
  { key: "yearLag", label: "Year effects and lagged outcome", yearFE: true, countryFE: false, laggedY: true },
  { key: "country", label: "Country effects", yearFE: false, countryFE: true, laggedY: false },
  { key: "both", label: "Country and year effects", yearFE: true, countryFE: true, laggedY: false },
  { key: "bothLag", label: "Country and year effects, lagged outcome", yearFE: true, countryFE: true, laggedY: true },
];

/** Every specification on the same choice of variables. A lagged outcome changes the sample, so each row reports its own N. */
export function specTable(data, choice) {
  return SPECS.map((s) => {
    if (s.laggedY && choice.lag < 1) return { ...s, fit: { error: "A lagged outcome needs a lag of at least one year." } };
    const { rows } = buildPanel(data, { ...choice, laggedY: s.laggedY });
    return { ...s, fit: fit(rows, s) };
  });
}

/**
 * Added-variable points (Frisch-Waugh-Lovell): x and y with everything else in the model (the intercept or country
 * means, year effects, the lagged outcome) taken out. The least-squares slope through the points is exactly b.
 */
export function partialPoints(rows, opts) {
  const f = fit(rows, opts);
  if (f.error) return { error: f.error, fit: f };
  let { y } = f.cleaned;
  let [x, yl] = f.cleaned.X;
  if (yl) {
    const ss = yl.reduce((s, v) => s + v * v, 0);
    const px = x.reduce((s, v, i) => s + v * yl[i], 0) / ss, py = y.reduce((s, v, i) => s + v * yl[i], 0) / ss;
    x = x.map((v, i) => v - px * yl[i]);
    y = y.map((v, i) => v - py * yl[i]);
  }
  return { fit: f, points: f.data.map((r, i) => ({ x: x[i], y: y[i], label: `${r.country} ${r.year}` })) };
}
