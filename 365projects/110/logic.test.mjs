import test from "node:test";
import assert from "node:assert/strict";
import { rng, stats } from "../kit/kit.js";
import { DATA } from "./data.js";
import {
  outcomes, FACTORS, DEFAULT_FACTORS, countsFor, worldSeries, issueMix, poissonTrend, factorValues, buildRows,
  fitPooled, fitWithin, rateRatios, fittedFor, reportingCheck, FIRST,
} from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const c = (iso) => DATA.countries.find((x) => x.iso === iso);
const idx = (y) => y - DATA.years[0];

test("a Poisson trend through exact exponential counts recovers the growth rate", () => {
  const years = [2000, 2001, 2002, 2003, 2004];
  const counts = years.map((t) => 10 * 1.1 ** (t - 2000));
  const tr = poissonTrend(years, counts);
  close(tr.perYear, 0.1, 1e-9);
  assert.equal(tr.phi, 1, "a perfect fit has no excess dispersion, and the floor is 1");
  // Constant counts: no trend; the Poisson variance of b is 1 / (mu * sum (t - centre)^2).
  const flat = poissonTrend(years, [5, 5, 5, 5, 5]);
  close(flat.perYear, 0, 1e-12);
  close(flat.se, Math.sqrt(1 / (5 * 10)), 1e-12);
  // Missing years are skipped, and degenerate input gets a message.
  close(poissonTrend([1, 2, 3, 4], [10, null, 10 * 1.2 ** 2, 10 * 1.2 ** 3]).perYear, 0.2, 1e-9);
  assert.match(poissonTrend([1, 2], [1, 2]).error, /three years/);
  assert.match(poissonTrend([1, 2, 3], [0, 0, 0]).error, /No events/);
  assert.match(poissonTrend([1, 2, 3, 4], [0, 0, 0, 9]).error, /sparse/);
});

test("overdispersion widens the trend's interval by the square root of the dispersion", () => {
  const years = [1, 2, 3, 4, 5, 6];
  const counts = [2, 30, 4, 25, 6, 40];
  const tr = poissonTrend(years, counts);
  assert.ok(tr.phi > 5);
  // Pearson dispersion by hand at the fitted means.
  const mu = years.map((t) => Math.exp(tr.a + tr.b * (t - tr.centre)));
  const pearson = counts.reduce((s, y, i) => s + (y - mu[i]) ** 2 / mu[i], 0);
  close(tr.phi, pearson / 4, 1e-9);
  // Poisson score equations hold at the fit: sum (y - mu) = 0 and sum (y - mu) t = 0.
  close(counts.reduce((s, y, i) => s + y - mu[i], 0), 0, 1e-8);
  close(counts.reduce((s, y, i) => s + (y - mu[i]) * (years[i] - tr.centre), 0), 0, 1e-8);
});

// A simulated panel with a known effect and country levels that differ a lot.
function simulated(seed = 3, beta = 0.4) {
  const r = rng(seed);
  const rows = [];
  for (let i = 0; i < 60; i++) {
    const level = r.normal(0, 1.2);
    for (let t = 0; t < 25; t++) {
      const x = r.normal() + 0.8 * level; // the factor is correlated with the country level
      const mu = Math.exp(0.5 + level + beta * x);
      // Poisson draw by inversion.
      let k = 0, p = Math.exp(-mu), s = p; const u = r();
      while (u > s && k < 500) { k++; p *= mu / k; s += p; }
      rows.push({ iso: `c${i}`, year: 2000 + t, y: k, x: [x] });
    }
  }
  return rows;
}

test("within each country the known effect is recovered, while the pooled fit is biased by country levels", () => {
  const rows = simulated();
  const w = fitWithin(rows);
  close(w.coef[0], 0.4, 0.04);
  const p = fitPooled(rows);
  assert.ok(p.coef[0] > 0.6, `pooled slope ${p.coef[0]} should absorb the country levels`);
  // The within fit equals a Poisson fit with one dummy per country: check by fitting the dummies directly on a small panel.
  const small = rows.filter((r) => Number(r.iso.slice(1)) < 6);
  const ws = fitWithin(small);
  const isos = [...new Set(small.map((r) => r.iso))];
  const dummies = small.map((r) => ({ ...r, x: [r.x[0], ...isos.slice(1).map((iso) => (r.iso === iso ? 1 : 0))] }));
  const pd = fitPooled(dummies);
  close(ws.coef[0], pd.coef[0], 1e-7);
  // Fitted counts in the within model add up to each country's total.
  const fitted = fittedFor(ws, { rows: small }, "c0");
  close([...fitted.values()].reduce((s, v) => s + v, 0), small.filter((r) => r.iso === "c0").reduce((s, r) => s + r.y, 0), 1e-8);
});

test("degenerate inputs get messages", () => {
  assert.match(fitPooled([]).error, /No country-years/);
  assert.match(fitPooled([{ iso: "a", y: 0, x: [1] }, { iso: "b", y: 0, x: [2] }]).error, /No events/);
  assert.match(fitWithin([{ iso: "a", y: 1, x: [] }]).error, /Tick at least one/);
  assert.match(fitWithin([{ iso: "a", y: 1, x: [1] }, { iso: "a", y: 2, x: [2] }]).error, /Fewer than two countries/);
  const dup = simulated().slice(0, 300).map((r) => ({ ...r, x: [r.x[0], 2 * r.x[0]] }));
  assert.ok(fitPooled(dup).error);
  assert.ok(fitWithin(dup).error);
});

test("counting: totals, issues, coverage and the source's own figures", () => {
  assert.equal(DATA.events, 15239, "rows with protest = 1 in the file");
  assert.equal(DATA.events2020, 96);
  const total = DATA.countries.reduce((s, x) => s + x.n.reduce((a, v) => a + (v || 0), 0), 0);
  assert.equal(total, 15143);
  // Counted from mmALL_073120_csv.tab: Canada 1990 has 6 events; France 2019 has 28, 9 naming prices and taxes and
  // 12 with protester violence.
  assert.equal(c("CAN").n[idx(1990)], 6);
  assert.equal(c("FRA").n[idx(2019)], 28);
  assert.equal(countsFor(c("FRA"), "i4")[idx(2019)], 9);
  assert.equal(countsFor(c("FRA"), "violent")[idx(2019)], 12);
  // Austria is in the file until 2015 only: later years are missing, not zero.
  assert.equal(c("AUT").n[idx(2016)], null);
  assert.equal(typeof c("AUT").n[idx(2015)], "number");
  assert.equal(c("USA"), undefined);
  // Issue counts add to more than the total, and every event names at least one issue but one.
  const mix = issueMix(DATA, "all");
  assert.equal(mix.n, 15143);
  assert.equal(mix.uncoded, 1);
  assert.ok(mix.issues.reduce((s, i) => s + i.events, 0) > mix.n);
  assert.deepEqual(mix.issues.map((i) => (i.share * 100).toFixed(1)), ["14.6", "3.8", "7.2", "70.5", "9.3", "12.3", "4.4"]);
  assert.equal(outcomes(DATA).length, 9);
  // World Bank: population of Kenya in 2004, 34,713,455; inflation 11.62%. V-Dem: Kenya's 2004 polyarchy 0.51, freedom of expression 0.852.
  assert.equal(c("KEN").pop[idx(2004)], 34713);
  assert.equal(c("KEN").infl[idx(2004)], 11.6);
  assert.equal(c("KEN").dem[idx(2004)], 510);
  assert.equal(c("KEN").fx[idx(2004)], 852);
  const fv = factorValues(c("KEN"), DATA, idx(2005));
  close(fv.pop, Math.log2(34713));
  close(fv.infl, 1.16);
  close(fv.dem, 0.51);
});

test("the world trend quoted on the page", () => {
  const w = worldSeries(DATA, "all");
  assert.equal(w.total[0], 572);
  assert.equal(w.total[29], 814);
  assert.equal(Math.max(...w.total), 857);
  assert.equal(w.total[idx(2015)], 857);
  assert.equal(w.countries[0], 146);
  assert.deepEqual([2011, 2012, 2013, 2014, 2015].map((y) => w.countries[idx(y)]), [160, 160, 160, 160, 160]);
  assert.equal(Math.max(...w.countries), 160);
  const tr = poissonTrend(DATA.years, w.total);
  assert.equal((tr.perYear * 100).toFixed(1), "2.4");
  assert.equal((tr.lo * 100).toFixed(1), "1.5");
  assert.equal((tr.hi * 100).toFixed(1), "3.2");
  assert.equal(Math.round(tr.phi), 19);
});

test("real data agrees with statsmodels (GLM Poisson, cluster-robust; dummy-variable Poisson for the within fit)", () => {
  const all = buildRows(DATA, { outcome: "all" });
  assert.equal(all.rows.length, 3888);
  assert.equal(Math.min(...all.rows.map((r) => r.year)), FIRST);
  const p = fitPooled(all.rows);
  [0.028889, -0.007288, 0.018502, 0.22028, 0.645458, 0.055706, 0.023181].forEach((b, j) => close(p.coef[j], b, 2e-6));
  [0.041698, 0.008136, 0.023774, 0.027889, 0.241744, 0.057768, 0.006154].forEach((s, j) => close(p.se[j], s, 2e-6));
  const w = fitWithin(all.rows);
  [-0.007164, -0.010182, 0.01273, 0.709135, -0.501426, 0.047327, 0.016544].forEach((b, j) => close(w.coef[j], b, 2e-6));
  // statsmodels keeps one country that has a single year (it adds nothing to b but counts in G/(G-1)); this page drops it.
  assert.equal(w.clusters, 150);
  [0.201246, 0.006477, 0.022675, 0.345894, 0.545861, 0.051993, 0.010894].forEach((s, j) => close(w.se[j], s, 2e-5));
  const pr = buildRows(DATA, { outcome: "i4" });
  const pw = fitWithin(pr.rows);
  [-0.041296, -0.027306, -0.010754, 0.550702, 0.278004, -0.463687, 0.010623].forEach((b, j) => close(pw.coef[j], b, 2e-6));
  [0.257171, 0.035391, 0.05948, 0.559307, 0.825168, 0.112456, 0.01953].forEach((s, j) => close(pw.se[j], s, 2e-6));
  assert.equal(pw.clusters, 121);
});

test("the finding: price and tax protests and election years, across and within countries", () => {
  const b = buildRows(DATA, { outcome: "i4" });
  const p = fitPooled(b.rows);
  assert.equal(p.clusters, 154);
  assert.equal(p.total, 1201);
  const e = rateRatios(p, b.keys).find((r) => r.key === "elec");
  assert.deepEqual([e.irr, e.lo, e.hi].map((v) => v.toFixed(2)), ["0.62", "0.51", "0.77"]);
  assert.equal(Math.round((1 - e.irr) * 100), 38);
  const w = fitWithin(b.rows);
  const ew = rateRatios(w, b.keys).find((r) => r.key === "elec");
  assert.deepEqual([ew.irr, ew.lo, ew.hi].map((v) => v.toFixed(2)), ["0.63", "0.50", "0.78"]);
  assert.equal(Math.round((1 - ew.irr) * 100), 37);
});

test("the democracy and freedom-of-expression figures quoted under How it works", () => {
  const b = buildRows(DATA, { outcome: "all" });
  const rr = rateRatios(fitPooled(b.rows), b.keys);
  const get = (list, k) => list.find((r) => r.key === k);
  const two = (r) => [r.irr, r.lo, r.hi].map((v) => v.toFixed(2));
  assert.deepEqual(two(get(rr, "pop")), ["1.25", "1.18", "1.32"]);
  assert.deepEqual(two(get(rr, "dem")), ["1.07", "1.02", "1.12"]);
  const bx = buildRows(DATA, { outcome: "all", factors: [...DEFAULT_FACTORS, "fx"] });
  const rx = rateRatios(fitPooled(bx.rows), bx.keys);
  assert.deepEqual(two(get(rx, "dem")), ["0.95", "0.85", "1.06"]);
  assert.deepEqual(two(get(rx, "fx")), ["1.12", "1.01", "1.24"]);
  const j = bx.keys.indexOf("dem"), k = bx.keys.indexOf("fx");
  assert.equal(stats.corr(bx.rows.map((r) => r.x[j]), bx.rows.map((r) => r.x[k])).toFixed(2), "0.90");
  assert.ok(FACTORS.find((f) => f.key === "fx").off);
});

test("the check against V-Dem's mobilisation score", () => {
  const rc = reportingCheck(DATA);
  assert.equal(rc.n, 4705);
  assert.equal(rc.across.toFixed(2), "0.36");
  assert.equal(rc.within.toFixed(2), "0.31");
  const o = DATA.outlets;
  assert.equal(o.nyt.events, 3654);
  assert.equal(Math.round((o.nyt.events / DATA.events) * 100), 24);
  assert.equal(Math.round((o.afp.events / DATA.events) * 100), 12);
  assert.equal(Math.round((o.wapo.events / DATA.events) * 100), 11);
  assert.equal(Math.round((o.ap.events / DATA.events) * 100), 9);
  // The Times of London, counted only where the citation names London (a review's own count of the original CSV: 1,740).
  assert.equal(o.times.events, 1740);
  assert.equal(Math.round((o.times.events / DATA.events) * 100), 11);
  const top = Object.values(o).sort((a, b) => b.events - a.events).slice(0, 5).map((x) => x.name);
  assert.deepEqual(top, ["New York Times", "Agence France-Presse", "The Times (London)", "Washington Post", "Associated Press"]);
});
