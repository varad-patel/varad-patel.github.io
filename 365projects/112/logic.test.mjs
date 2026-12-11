import test from "node:test";
import assert from "node:assert/strict";
import { rng, stats } from "../kit/kit.js";
import { DATA } from "./data.js";
import {
  MEASURES, crossSection, usableYears, olsRobust, crossRegression, percentPerStep, withinRegression, seriesOf,
  simulateSample, estimate, theory, simulateMany, runAll, MIN_COUNTRIES,
} from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const c = (iso) => DATA.countries.find((x) => x.iso === iso);
const yi = (y) => DATA.years.indexOf(y);

test("OLS with HC1 errors against a hand computation", () => {
  const x = [1, 2, 3, 4, 5], y = [2, 4, 5, 4, 5];
  const f = olsRobust(x.map((v) => [v]), y);
  close(f.beta[1], 0.6, 1e-12);
  close(f.beta[0], 2.2, 1e-12);
  // Residuals 0.2, 1.6, 2.0, 0.4, 0.8 minus the fit: e = y - 2.2 - 0.6x = [-0.8, 0.6, 1.0, -0.6, -0.2].
  const e = [-0.8, 0.6, 1.0, -0.6, -0.2];
  const sxx = 10;
  const hc0 = x.reduce((s, v, i) => s + (v - 3) ** 2 * e[i] ** 2, 0) / sxx ** 2;
  close(f.seRobust[1], Math.sqrt(hc0 * (5 / 3)), 1e-12);
  close(percentPerStep(Math.log(2), 1), 100, 1e-12);
  close(percentPerStep(-1, 0.1), 100 * (Math.exp(-0.1) - 1), 1e-12);
});

test("the two regression lines multiply to R squared, so they differ unless the fit is perfect", () => {
  const rows = crossSection(DATA, "vdem", 2025);
  const r = crossRegression(rows);
  close(r.simple.slope * r.reverse.slope, r.r2, 1e-12);
  close(r.corr ** 2, r.r2, 1e-12);
  assert.ok(Math.abs(1 / r.reverse.slope) > Math.abs(r.simple.slope));
  assert.match(crossRegression(rows.slice(0, 20)).error, /Only 20 countries/);
});

test("the within estimator recovers a known effect and equals a regression with every dummy", () => {
  const r = rng(11);
  const data = { years: [2000, 2001, 2002, 2003, 2004, 2005], countries: [] };
  const yearEffect = data.years.map(() => r.normal(0, 0.3));
  for (let k = 0; k < 12; k++) {
    const level = r.normal(9, 1);
    const vc = [], gdp = [];
    data.years.forEach((_, i) => {
      const x = Math.min(0.99, Math.max(0.01, 0.5 + 0.2 * r.normal()));
      const missing = k % 4 === 0 && i === 2; // an unbalanced panel
      vc.push(missing ? null : Math.round(x * 1000));
      gdp.push(missing ? null : Math.exp(level + yearEffect[i] - 0.8 * (Math.round(x * 1000) / 1000) + r.normal(0, 0.05)));
    });
    data.countries.push({ iso: `C${k}`, vc, wgi: vc.map(() => null), gdp });
  }
  const w = withinRegression(data, "vdem", { from: 2000, to: 2005 });
  close(w.slope, -0.8, 0.1);
  // Brute force: log GDP on x, country dummies and year dummies.
  const obs = [];
  data.countries.forEach((co, k) => data.years.forEach((y, i) => { if (co.vc[i] != null) obs.push({ k, i, x: co.vc[i] / 1000, y: Math.log(co.gdp[i]) }); }));
  const X = obs.map((o) => [o.x, ...Array.from({ length: 11 }, (_, j) => (o.k === j + 1 ? 1 : 0)), ...Array.from({ length: 5 }, (_, j) => (o.i === j + 1 ? 1 : 0))]);
  const f = stats.ols(X, obs.map((o) => o.y));
  close(w.slope, f.beta[1], 1e-9);
  assert.equal(w.n, 69);
  assert.equal(w.countries, 12);
});

test("IV and first-stage F against hand formulas", () => {
  const z = Float64Array.from([1, 2, 3, 4]), cc = Float64Array.from([2, 3, 5, 6]), y = Float64Array.from([1, 1, 2, 2]);
  const e = estimate({ z, c: cc, y });
  // Cov(z, y) / Cov(z, c) with means 2.5, 4, 1.5: sums 2 / 7.
  close(e.iv, 2 / 7, 1e-12);
  // OLS of y on c: Sxy / Sxx = 3 / 10.
  close(e.ols, 3 / 10, 1e-12);
  const lr = stats.linreg(Array.from(z), Array.from(cc));
  close(e.f, (lr.slope / lr.seSlope) ** 2, 1e-9);
});

test("simulated estimates centre on their theoretical limits", () => {
  const big = { n: 20000, beta: -0.5, kappa: 1, pi: 0.6, delta: 0 };
  const e = estimate(simulateSample(rng(5), big));
  const t = theory(big);
  close(t.ols, -0.5 - 1 / 2.36, 1e-12);
  close(e.ols, t.ols, 0.03);
  close(e.iv, -0.5, 0.06);
  const broken = { ...big, delta: 0.3 };
  const tb = theory(broken);
  close(tb.iv, 0, 1e-12);
  close(tb.ols, -0.5 + (0.18 - 1) / 2.36, 1e-12);
  const eb = estimate(simulateSample(rng(6), broken));
  close(eb.iv, 0, 0.06);
  close(eb.ols, tb.ols, 0.03);
  assert.ok(Number.isNaN(theory({ ...big, pi: 0 }).iv));
});

test("the simulation presets quoted on the page", () => {
  const res = runAll(simulateMany({ n: 100, beta: -0.5, kappa: 1, pi: 0.6, delta: 0 }, { reps: 1000, seed: 112 }));
  assert.equal(res.ols.length, 1000);
  assert.equal(res.summary.ols.median.toFixed(2), "-0.92");
  assert.equal(res.summary.iv.median.toFixed(2), "-0.49");
  assert.equal(res.summary.fMedian.toFixed(1), "17.7");
  assert.equal(Math.round(res.summary.weakShare * 100), 17);
  const weak = runAll(simulateMany({ n: 100, beta: -0.5, kappa: 1, pi: 0.1, delta: 0 }, { reps: 1000, seed: 112 }));
  assert.ok(weak.summary.weakShare > 0.95);
  assert.ok(weak.summary.iv.hi - weak.summary.iv.lo > 5);
  const gen = simulateMany({ n: 100, beta: 0, kappa: 0, pi: 1, delta: 0 }, { reps: 200, batch: 50 });
  let yields = 0, s = gen.next();
  while (!s.done) { yields++; s = gen.next(); }
  assert.equal(yields, 3);
});

test("the source's own figures survive into the bundled data", () => {
  // V-Dem v16: Denmark 2025 v2x_corr 0.004, codelow 0.001, codehigh 0.005.
  assert.equal(c("DNK").vc[yi(2025)], 4);
  assert.equal(c("DNK").vlo[yi(2025)], 1);
  assert.equal(c("DNK").vhi[yi(2025)], 5);
  // WGI 2026 update: Denmark 2025 control of corruption 2.2593721, standard error 0.1602714; India 2010 -0.3618983.
  assert.equal(c("DNK").wgi[yi(2025)], 2259);
  assert.equal(c("DNK").wse[yi(2025)], 160);
  assert.equal(c("IND").wgi[yi(2010)], -362);
  // WDI: GDP per capita PPP, India 2024 9416.05, Brazil 2000 14005.35; life expectancy Japan 2023 84.04.
  assert.equal(c("IND").gdp[yi(2024)], 9416);
  assert.equal(c("BRA").gdp[yi(2000)], 14005);
  assert.equal(c("JPN").life[yi(2023)], 84.0);
  // WGI was published every two years before 2002.
  assert.equal(c("DNK").wgi[yi(1997)], null);
  const s = seriesOf(DATA, "DNK", "wgi")[yi(2025)];
  close(s.lo, 2.099, 1e-12);
  close(s.hi, 2.419, 1e-12);
  assert.ok(MEASURES.vdem.higherIsWorse && !MEASURES.wgi.higherIsWorse);
});

test("usable years and the default year", () => {
  const ys = usableYears(DATA, "vdem");
  assert.equal(ys[0], 1996);
  assert.equal(ys.at(-1), 2025);
  assert.ok(usableYears(DATA, "wgi").every((y) => y !== 1997 && y !== 1999 && y !== 2001));
  assert.equal(crossSection(DATA, "vdem", 2025).length, 164);
  assert.ok(crossSection(DATA, "vdem", 2025).length >= MIN_COUNTRIES);
  assert.deepEqual(crossSection(DATA, "vdem", 1980), []);
});

test("real data agrees with statsmodels (OLS with HC1; dummy-variable OLS clustered by country)", () => {
  const rows = crossSection(DATA, "vdem", 2025);
  const r = crossRegression(rows);
  close(r.slope, -2.5536107424531247, 1e-9);
  close(r.se, 0.20306375208319818, 1e-9);
  close(r.r2, 0.4243134429038993, 1e-9);
  const rr = crossRegression(rows, { region: true });
  close(rr.slope, -1.6250731671218974, 1e-9);
  close(rr.se, 0.20998103437139934, 1e-9);
  close(rr.r2, 0.7223037496105575, 1e-9);
  const w = withinRegression(DATA, "vdem");
  assert.equal(w.n, 4985);
  assert.equal(w.countries, 168);
  close(w.slope, -0.2901523797436323, 1e-9);
  close(w.se, 0.13864666199676898, 1e-9);
});

test("the finding: 22.5% across 164 countries in 2025 against 2.9% within countries", () => {
  const r = crossRegression(crossSection(DATA, "vdem", 2025));
  assert.equal(r.n, 164);
  assert.equal(percentPerStep(r.slope, 0.1).toFixed(1), "-22.5");
  assert.equal(percentPerStep(r.slope - 1.96 * r.se, 0.1).toFixed(1), "-25.6");
  assert.equal(percentPerStep(r.slope + 1.96 * r.se, 0.1).toFixed(1), "-19.4");
  assert.equal((r.r2 * 100).toFixed(0), "42");
  const w = withinRegression(DATA, "vdem");
  assert.equal(percentPerStep(w.slope, 0.1).toFixed(1), "-2.9");
  assert.equal(percentPerStep(w.slope - 1.96 * w.se, 0.1).toFixed(1), "-5.5");
  assert.equal(percentPerStep(w.slope + 1.96 * w.se, 0.1).toFixed(1), "-0.2");
  // Figures quoted under How it works.
  const rr = crossRegression(crossSection(DATA, "vdem", 2025), { region: true });
  assert.equal(percentPerStep(rr.slope, 0.1).toFixed(1), "-15.0");
  assert.equal((rr.r2 * 100).toFixed(0), "72");
  assert.equal((1 / r.reverse.slope).toFixed(1), "-6.0");
  const g = crossRegression(crossSection(DATA, "wgi", 2025));
  assert.equal(g.n, 164);
  assert.equal(percentPerStep(g.slope, 1).toFixed(0), "135");
  assert.equal((g.r2 * 100).toFixed(0), "53");
  const gw = withinRegression(DATA, "wgi");
  assert.equal(percentPerStep(gw.slope, 1).toFixed(1), "27.6");
  assert.equal(percentPerStep(gw.slope - 1.96 * gw.se, 1).toFixed(1), "18.5");
  assert.equal(percentPerStep(gw.slope + 1.96 * gw.se, 1).toFixed(1), "37.3");
});
