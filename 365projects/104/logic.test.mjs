import test from "node:test";
import assert from "node:assert/strict";
import { rng, stats } from "../kit/kit.js";
import { TURNOUT } from "./data.js";
import { FEATURES, logistic, rowsOf, xOf, fitLogit, robustCov, ame, predict, model, folds, crossValidate, oneAtATime } from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const KEYS = FEATURES.map((f) => f.key);
const rows = rowsOf(TURNOUT);

// A world where the truth is known: share = logistic(0.3 + 1.5 x1 - 2 x2), observed as a binomial proportion of 2,000.
function synthetic(n = 600, seed = 3) {
  const r = rng(seed);
  const X = [], y = [];
  for (let i = 0; i < n; i++) {
    const x1 = r.uniform(0, 1), x2 = r.uniform(0, 0.5);
    const p = logistic(0.3 + 1.5 * x1 - 2 * x2);
    let k = 0;
    for (let t = 0; t < 2000; t++) if (r() < p) k++;
    X.push([x1, x2]); y.push(k / 2000);
  }
  return { X, y };
}

test("hand-computed: with one binary predictor the fit reproduces the two group means exactly", () => {
  // Group A (x = 0) has mean 0.6, group B (x = 1) mean 0.75: b0 = logit(0.6), b1 = logit(0.75) - logit(0.6).
  const X = [[0], [0], [0], [1], [1]], y = [0.5, 0.6, 0.7, 0.7, 0.8];
  const f = fitLogit(X, y);
  assert.ok(f.converged);
  close(f.beta[0], Math.log(0.6 / 0.4), 1e-9);
  close(f.beta[1], Math.log(0.75 / 0.25) - Math.log(0.6 / 0.4), 1e-9);
  // AME of x for a binary x under logit, evaluated as a derivative: b1 * mean of p(1-p).
  const V = robustCov(X, y, f.beta);
  const a = ame(X, f.beta, V)[0];
  close(a.effect, f.beta[1] * (3 * 0.6 * 0.4 + 2 * 0.75 * 0.25) / 5, 1e-9);
});

test("hand-computed: the robust covariance for an intercept-only model is the variance of the mean on the logit scale", () => {
  const y = [0.2, 0.4, 0.6, 0.3, 0.5];
  const f = fitLogit(y.map(() => []), y);
  const p = stats.mean(y);
  close(logistic(f.beta[0]), p, 1e-12);
  const V = robustCov(y.map(() => []), y, f.beta);
  // A = n p(1-p), B = sum (y - p)^2, HC1 factor n/(n-1).
  const n = y.length, A = n * p * (1 - p), B = stats.sum(y.map((v) => (v - p) ** 2));
  close(V[0][0], (B / (A * A)) * (n / (n - 1)), 1e-12);
});

test("known truth: IRLS recovers the coefficients of a simulated fractional outcome", () => {
  const { X, y } = synthetic();
  const f = fitLogit(X, y);
  assert.ok(f.converged && f.iterations < 15);
  close(f.beta[0], 0.3, 0.02); close(f.beta[1], 1.5, 0.03); close(f.beta[2], -2, 0.05);
  // The score is zero at the optimum.
  const score = [0, 1, 2].map((j) => stats.sum(X.map((r, i) => [1, ...r][j] * (y[i] - f.p[i]))));
  for (const s of score) close(s, 0, 1e-8);
});

test("average marginal effects equal the numerical derivative of the mean prediction", () => {
  const { X, y } = synthetic(300, 9);
  const f = fitLogit(X, y);
  const V = robustCov(X, y, f.beta);
  const a = ame(X, f.beta, V);
  const meanP = (shift, j) => stats.mean(X.map((r) => logistic([1, ...r.map((v, t) => (t === j ? v + shift : v))].reduce((s, v, t) => s + v * f.beta[t], 0))));
  for (const j of [0, 1]) {
    const h = 1e-5;
    close(a[j].effect, (meanP(h, j) - meanP(-h, j)) / (2 * h), 1e-7);
    assert.ok(a[j].se > 0 && a[j].se < Math.abs(a[j].effect));
  }
  // The delta-method gradient checked numerically: perturb b and recompute the AME.
  const ameAt = (b, j) => stats.mean(X.map((r) => { const p = logistic([1, ...r].reduce((s, v, t) => s + v * b[t], 0)); return b[j + 1] * p * (1 - p); }));
  const g = [0, 1, 2].map((t) => { const h = 1e-6, up = [...f.beta], dn = [...f.beta]; up[t] += h; dn[t] -= h; return (ameAt(up, 0) - ameAt(dn, 0)) / (2 * h); });
  const se = Math.sqrt(g.reduce((s, gi, p) => s + gi * g.reduce((t, gj, q) => t + V[p][q] * gj, 0), 0));
  close(a[0].se, se, 1e-7);
});

test("robust standard errors match the spread of estimates across simulated samples", () => {
  const ests = [], ses = [];
  for (let s = 1; s <= 60; s++) {
    const { X, y } = synthetic(250, 100 + s);
    const f = fitLogit(X, y);
    ests.push(f.beta[1]);
    ses.push(Math.sqrt(robustCov(X, y, f.beta)[1][1]));
  }
  const ratio = stats.mean(ses) / stats.sd(ests);
  assert.ok(ratio > 0.75 && ratio < 1.3, `ratio ${ratio}`);
});

test("edges: a constant outcome gives zero slopes; bad input is refused", () => {
  const f = fitLogit([[0.1], [0.5], [0.9], [0.3]], [0.6, 0.6, 0.6, 0.6]);
  close(f.beta[1], 0, 1e-10); close(logistic(f.beta[0]), 0.6, 1e-12);
  assert.throws(() => fitLogit([[1], [2]], [0.5, 1.2]), /between 0 and 1/);
  assert.throws(() => fitLogit([[1, 2]], [0.5]), /need more than/);
  assert.throws(() => fitLogit([[1, 2], [2, 4], [3, 6], [4, 8]], [0.4, 0.5, 0.6, 0.7]), /singular/);
  assert.match(model(rows, []).error, /at least one/);
  // Outcomes of exactly 0 and 1 are allowed in a fractional logit.
  assert.ok(fitLogit([[0], [1], [0], [1]], [0, 1, 0.2, 0.9]).converged);
});

test("prediction: interval contains the estimate and the average district gets the average-ish turnout", () => {
  const m = model(rows, KEYS);
  const p = predict(m.means, m.beta, m.V);
  assert.ok(p.lo < p.p && p.p < p.hi && p.hi - p.lo < 0.01);
  close(p.p, stats.mean(m.p), 0.01);
  const one = oneAtATime(m.means, m);
  for (const o of one) close(o.change, 0, 1e-12);
});

test("data: 575 constituencies of England and Wales, shares in range, anchors from the sources", () => {
  assert.equal(rows.length, 575);
  assert.equal(new Set(rows.map((r) => r.code)).size, 575);
  assert.ok(rows.every((r) => /^(E14|W07)/.test(r.code)));
  for (const k of KEYS.filter((k) => k !== "density")) assert.ok(rows.every((r) => r[k] >= 0 && r[k] <= 1), k);
  assert.ok(rows.every((r) => r.turnout > 0.3 && r.turnout < 0.9));
  const regions = new Set(rows.map((r) => r.region));
  assert.equal(regions.size, 10); // nine English regions and Wales
  assert.ok(regions.has("Wales"));
});

test("cross-validation: folds are balanced and seeded, and the model beats the mean on held-out constituencies", () => {
  const f = folds(rows, "random", 10, 2024);
  const sizes = stats.histogram(f, { bins: 10, min: 0, max: 10 }).map((b) => b.count);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
  assert.deepEqual(folds(rows, "random", 10, 2024), f);
  const cv = crossValidate(rows, KEYS, f);
  assert.ok(cv.rmse < cv.baseRmse * 0.6, `${cv.rmse} vs ${cv.baseRmse}`);
  assert.ok(cv.pred.every((p) => p > 0 && p < 1));
  const reg = crossValidate(rows, KEYS, folds(rows, "region"));
  assert.equal(reg.byFold.length, 10);
  assert.ok(reg.rmse >= cv.rmse * 0.9);
});

test("agrees with an independent fit (statsmodels GLM, binomial family, logit link) on the real data", () => {
  // statsmodels 0.15 on the same 575 rows: coefficients, and sandwich standard errors without the n/(n-k) factor
  // (its "HC1" for a GLM reported these); this page applies the factor, so they are scaled by sqrt(575/566).
  const m = model(rows, KEYS);
  const beta = [-0.190202, 2.014078, -0.312453, 1.457063, 0.278178, -8.293618, -0.245957, -2.443979, 0.019537];
  const se = [0.111481, 0.183174, 0.185933, 0.104085, 0.110963, 0.773726, 0.149073, 0.822775, 0.013914];
  beta.forEach((b, j) => close(m.beta[j], b, 2e-6));
  se.forEach((s, j) => close(Math.sqrt(m.V[j][j]), s * Math.sqrt(575 / 566), 2e-6));
  // Average marginal effects (statsmodels fit, delta method by numerical differentiation): 0.475549 for age65,
  // 0.344031 for degree, -1.958228 for bad health.
  close(m.ames[0].effect, 0.475549, 2e-6); close(m.ames[2].effect, 0.344031, 2e-6); close(m.ames[4].effect, -1.958228, 2e-6);
  close(m.ames[0].se, 0.043226 * Math.sqrt(575 / 566), 2e-6);
});

test("the finding: held-out error 2.8 points against 7.0 for the average; the student effect shrinks once others are held fixed", () => {
  const cv = crossValidate(rows, KEYS, folds(rows, "random"));
  assert.equal((cv.rmse * 100).toFixed(1), "2.8");
  assert.equal((cv.baseRmse * 100).toFixed(1), "7.0");
  const m = model(rows, KEYS);
  const perSd = (mm, j) => mm.ames[j].effect * stats.sd(mm.X.map((r) => r[j])) * 100;
  const sePerSd = (mm, j) => mm.ames[j].se * stats.sd(mm.X.map((r) => r[j])) * 100;
  assert.equal(perSd(m, 0).toFixed(1), "3.1");   // aged 65 and over
  assert.equal(perSd(m, 2).toFixed(1), "3.1");   // degrees
  assert.equal(perSd(m, 4).toFixed(1), "-2.7");  // bad health
  assert.equal(perSd(m, 1).toFixed(1), "-0.4");  // students, all characteristics in
  assert.ok(Math.abs(perSd(m, 1)) < 1.96 * sePerSd(m, 1)); // interval includes zero
  const alone = model(rows, ["students"]);
  assert.equal(perSd(alone, 0).toFixed(1), "-2.1");
  assert.ok(Math.abs(perSd(alone, 0)) > 1.96 * sePerSd(alone, 0));
  // Extremes of turnout.
  const sorted = [...rows].sort((a, b) => a.turnout - b.turnout);
  assert.deepEqual([sorted[0].name, (sorted[0].turnout * 100).toFixed(1)], ["Manchester Rusholme", "40.0"]);
  assert.deepEqual([sorted.at(-1).name, (sorted.at(-1).turnout * 100).toFixed(1)], ["Harpenden and Berkhamsted", "75.2"]);
});
