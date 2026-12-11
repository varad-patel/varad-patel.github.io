// Day 104: Turnout Predictor. The model, with no DOM code.
// Fractional logit (Papke and Wooldridge 1996): turnout share = logistic(x'b), fitted by quasi-maximum likelihood with
// iteratively reweighted least squares, robust (sandwich) standard errors, average marginal effects by the delta method,
// and held-out evaluation by cross-validation.

import { rng, stats, linalg } from "../kit/kit.js";

/** The characteristics, as stored in data.js (shares 0-1, density in people per km2). */
export const FEATURES = [
  { key: "age65", label: "Aged 65 and over", detail: "share of residents aged 20 and over", share: true },
  { key: "students", label: "Full-time students", detail: "share of residents aged 16 and over", share: true },
  { key: "degree", label: "Degree-level qualifications", detail: "level 4 or above, share of residents aged 16 and over", share: true },
  { key: "owners", label: "Homeowners", detail: "households owning outright or with a mortgage", share: true },
  { key: "badHealth", label: "Bad or very bad health", detail: "share of residents", share: true },
  { key: "bornAbroad", label: "Born outside the UK", detail: "share of residents", share: true },
  { key: "unemployed", label: "Unemployed", detail: "share of the economically active, students excluded", share: true },
  { key: "density", label: "Population density", detail: "residents per square kilometre (enters as log10)", share: false },
];

export const logistic = (z) => 1 / (1 + Math.exp(-z));

/** Rows of data.js as objects with turnout = valid votes / electorate. */
export function rowsOf(data) {
  const c = data.columns;
  return data.rows.map((r) => {
    const o = Object.fromEntries(c.map((k, i) => [k, r[i]]));
    o.turnout = o.valid / o.electorate;
    return o;
  });
}

/** The model's inputs for one row: the shares as they are and log10 of density. */
export const xOf = (row, keys) => keys.map((k) => (k === "density" ? Math.log10(Math.max(1e-6, row[k])) : row[k]));

/**
 * Fractional logit by IRLS. X: rows of predictors (no intercept column), y: shares in [0, 1].
 * Returns { beta (intercept first), p, iterations, converged }. Throws on a singular design.
 */
export function fitLogit(X, y, { maxIter = 100, tol = 1e-10 } = {}) {
  const n = y.length;
  if (!n || X.length !== n) throw new Error("X and y differ in length");
  if (y.some((v) => !(v >= 0 && v <= 1))) throw new Error("every outcome must be a share between 0 and 1");
  const k = (X[0]?.length ?? 0) + 1;
  if (n <= k) throw new Error(`need more than ${k} rows, got ${n}`);
  // Design matrix with an intercept column, stored flat for speed.
  const D = new Float64Array(n * k);
  for (let i = 0; i < n; i++) { D[i * k] = 1; for (let j = 1; j < k; j++) D[i * k + j] = X[i][j - 1]; }
  // Start from the logit of the mean outcome, all slopes zero.
  const ybar = Math.min(1 - 1e-6, Math.max(1e-6, stats.mean(y)));
  let beta = [Math.log(ybar / (1 - ybar)), ...new Array(k - 1).fill(0)];
  for (let it = 1; it <= maxIter; it++) {
    const A = Array.from({ length: k }, () => new Array(k).fill(0)), g = new Array(k).fill(0);
    for (let i = 0; i < n; i++) {
      const o = i * k;
      let eta = 0;
      for (let j = 0; j < k; j++) eta += D[o + j] * beta[j];
      const p = logistic(eta), w = p * (1 - p), e = y[i] - p;
      for (let a = 0; a < k; a++) {
        const da = D[o + a];
        g[a] += da * e;
        const row = A[a];
        for (let b2 = a; b2 < k; b2++) row[b2] += w * da * D[o + b2];
      }
    }
    for (let a = 0; a < k; a++) for (let b2 = 0; b2 < a; b2++) A[a][b2] = A[b2][a];
    const step = linalg.solve(A, g); // Newton step = Fisher scoring for the logit link
    beta = beta.map((v, j) => v + step[j]);
    if (Math.max(...step.map(Math.abs)) < tol) return { beta, iterations: it, converged: true, p: fitted(D, n, k, beta) };
  }
  return { beta, iterations: maxIter, converged: false, p: fitted(D, n, k, beta) };
}

function fitted(D, n, k, beta) {
  const p = new Array(n);
  for (let i = 0; i < n; i++) { let eta = 0; for (let j = 0; j < k; j++) eta += D[i * k + j] * beta[j]; p[i] = logistic(eta); }
  return p;
}

/**
 * Robust covariance of the coefficients, HC1: n/(n-k) * A^-1 B A^-1 with A = sum w_i x_i x_i', w = p(1-p), and
 * B = sum (y_i - p_i)^2 x_i x_i'. Valid for a fractional outcome, where the binomial variance need not hold.
 */
export function robustCov(X, y, beta) {
  const D = X.map((r) => [1, ...r]);
  const n = y.length, k = D[0].length;
  const A = Array.from({ length: k }, () => new Array(k).fill(0)), B = Array.from({ length: k }, () => new Array(k).fill(0));
  for (let i = 0; i < n; i++) {
    const p = logistic(D[i].reduce((s, v, j) => s + v * beta[j], 0)), w = p * (1 - p), e2 = (y[i] - p) ** 2;
    for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) { A[a][b] += w * D[i][a] * D[i][b]; B[a][b] += e2 * D[i][a] * D[i][b]; }
  }
  const Ai = linalg.inverse(A);
  const V = linalg.matmul(linalg.matmul(Ai, B), Ai);
  const c = n / (n - k);
  return V.map((row) => row.map((v) => v * c));
}

/**
 * Average marginal effects: AME_k = (1/n) sum_i b_k p_i (1 - p_i), the average change in turnout share per unit of x_k.
 * Delta-method standard errors with gradient d AME_k / d b_j = (1/n) sum_i [1{j=k} p_i(1-p_i) + b_k p_i(1-p_i)(1-2p_i) x_ij].
 */
export function ame(X, beta, V) {
  const D = X.map((r) => [1, ...r]);
  const n = D.length, k = D[0].length;
  const p = D.map((r) => logistic(r.reduce((s, v, j) => s + v * beta[j], 0)));
  const out = [];
  for (let m = 1; m < k; m++) {
    let effect = 0;
    const grad = new Array(k).fill(0);
    for (let i = 0; i < n; i++) {
      const w = p[i] * (1 - p[i]);
      effect += beta[m] * w;
      for (let j = 0; j < k; j++) grad[j] += (j === m ? w : 0) + beta[m] * w * (1 - 2 * p[i]) * D[i][j];
    }
    effect /= n;
    const g = grad.map((v) => v / n);
    const se = Math.sqrt(g.reduce((s, gi, a) => s + gi * g.reduce((t, gj, b) => t + V[a][b] * gj, 0), 0));
    out.push({ effect, se });
  }
  return out;
}

/** Prediction at x (no intercept), with a 95% interval for the expected share from the coefficients' covariance. */
export function predict(x, beta, V) {
  const d = [1, ...x];
  const eta = d.reduce((s, v, j) => s + v * beta[j], 0);
  const se = Math.sqrt(d.reduce((s, a, i) => s + a * d.reduce((t, b, j) => t + V[i][j] * b, 0), 0));
  return { p: logistic(eta), lo: logistic(eta - 1.96 * se), hi: logistic(eta + 1.96 * se), eta, se };
}

/** The whole fit on rows with the chosen feature keys. */
export function model(rows, keys) {
  if (!keys.length) return { error: "Choose at least one characteristic for the model." };
  const X = rows.map((r) => xOf(r, keys)), y = rows.map((r) => r.turnout);
  let fit;
  try { fit = fitLogit(X, y); } catch (e) { return { error: `The model cannot be fitted with these characteristics (${e.message}).` }; }
  if (!fit.converged) return { error: "The fit did not converge. Remove a characteristic." };
  const V = robustCov(X, y, fit.beta);
  const ames = ame(X, fit.beta, V);
  const means = keys.map((_, j) => stats.mean(X.map((r) => r[j])));
  const resid = y.map((v, i) => v - fit.p[i]);
  const tss = stats.sum(y.map((v) => (v - stats.mean(y)) ** 2));
  return { keys, X, y, beta: fit.beta, V, ames, means, p: fit.p, iterations: fit.iterations, r2: 1 - stats.sum(resid.map((e) => e * e)) / tss, n: y.length };
}

/** Fold labels: "random" gives k folds of a seeded shuffle; "region" uses each row's region. */
export function folds(rows, scheme = "random", k = 10, seed = 2024) {
  if (scheme === "region") return rows.map((r) => r.region);
  const r = rng(seed);
  const order = r.shuffle(rows.map((_, i) => i));
  const f = new Array(rows.length);
  order.forEach((i, pos) => { f[i] = pos % k; });
  return f;
}

/** One fold of cross-validation: fit on the other folds, predict this one (and the training mean, the trivial rule). */
export function foldStep(rows, keys, foldOf, f) {
  const train = rows.filter((_, i) => foldOf[i] !== f), testIdx = rows.map((_, i) => i).filter((i) => foldOf[i] === f);
  const fit = fitLogit(train.map((r) => xOf(r, keys)), train.map((r) => r.turnout));
  const mean = stats.mean(train.map((r) => r.turnout));
  return { fold: f, testIdx, mean, pred: testIdx.map((i) => logistic([1, ...xOf(rows[i], keys)].reduce((s, v, j) => s + v * fit.beta[j], 0))) };
}

/** Combine the folds: out-of-fold predictions, the model's RMSE and MAE (shares) and those of the trivial rule. */
export function summarise(rows, steps) {
  const pred = new Array(rows.length), base = new Array(rows.length);
  const byFold = steps.map((s) => {
    s.testIdx.forEach((i, j) => { pred[i] = s.pred[j]; base[i] = s.mean; });
    const err = s.testIdx.map((i, j) => rows[i].turnout - s.pred[j]);
    return { fold: s.fold, n: s.testIdx.length, rmse: Math.sqrt(stats.mean(err.map((e) => e * e))), bias: stats.mean(err) };
  });
  const e = rows.map((r, i) => r.turnout - pred[i]), b = rows.map((r, i) => r.turnout - base[i]);
  const rmse = (a) => Math.sqrt(stats.mean(a.map((v) => v * v)));
  const ym = stats.mean(rows.map((q) => q.turnout));
  return {
    pred, residuals: e, byFold,
    rmse: rmse(e), mae: stats.mean(e.map(Math.abs)),
    baseRmse: rmse(b), baseMae: stats.mean(b.map(Math.abs)),
    r2: 1 - stats.sum(e.map((v) => v * v)) / stats.sum(rows.map((r) => (r.turnout - ym) ** 2)),
    q05: stats.quantile(e, 0.05), q95: stats.quantile(e, 0.95),
  };
}

/**
 * Cross-validation: fit on every fold but one, predict the held-out fold, for every fold. The page runs the same
 * steps one fold per task (foldStep, then summarise) so the page never stalls.
 */
export const crossValidate = (rows, keys, foldOf) => summarise(rows, [...new Set(foldOf)].map((f) => foldStep(rows, keys, foldOf, f)));

/**
 * One characteristic at a time: the prediction with every input at the average constituency except feature j at the
 * district's value, minus the prediction at the average. Exact for each feature alone; they need not add up.
 */
export function oneAtATime(x, m) {
  const atMean = predict(m.means, m.beta, m.V).p;
  return m.keys.map((k, j) => {
    const z = [...m.means];
    z[j] = x[j];
    return { key: k, change: predict(z, m.beta, m.V).p - atMean };
  });
}
