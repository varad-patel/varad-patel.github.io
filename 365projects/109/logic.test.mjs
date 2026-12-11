import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import { DATA } from "./data.js";
import {
  EVENTS, DRIVERS, buildPanel, termsFor, fitLogit, fitSteps, predict, predictInterval, oddsRatio, averageEffect,
  democracyPeak, democracyCurve, contributions, outOfSample, auc, wilson, evaluate, byYear, mostEvents, changesOf, GROWTH_CAP,
} from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const logit = (p) => Math.log(p / (1 - p));

// One binary driver: the maximum-likelihood logit reproduces the log odds in each group exactly.
function twoGroups() {
  const rows = [];
  const add = (x, y, k, iso) => { for (let i = 0; i < k; i++) rows.push({ x: [x], y, iso: `${iso}${i}` }); };
  add(0, 1, 3, "a"); add(0, 0, 27, "b"); // group 0: 3 of 30
  add(1, 1, 8, "c"); add(1, 0, 12, "d"); // group 1: 8 of 20
  return rows;
}

test("one binary driver: coefficients are the group log odds and their difference", () => {
  const f = fitLogit(twoGroups());
  close(f.beta[0], logit(0.1), 1e-9);
  close(f.beta[1], logit(0.4) - logit(0.1), 1e-9);
  // Model-based variance of the difference: 1/(n0 p0 q0) + 1/(n1 p1 q1).
  close(f.cov[1][1], 1 / (30 * 0.1 * 0.9) + 1 / (20 * 0.4 * 0.6), 1e-9);
  assert.ok(f.converged);
  close(predict(f.beta, [1]), 0.4, 1e-12);
});

test("each row its own cluster: the robust variance is the sandwich with the small-sample factor", () => {
  const rows = twoGroups();
  const f = fitLogit(rows);
  // With a binary driver the sandwich meat in group g is sum (y - p)^2 = n p q, so the robust variance equals the
  // model-based one times n/(n-1) * (n-1)/(n-p) = n/(n-p).
  const n = rows.length, p = 2;
  close(f.robust[1][1], f.cov[1][1] * (n / (n - 1)) * ((n - 1) / (n - p)), 1e-9);
});

test("every start reaches the same maximum, and the generator gives the same fit", () => {
  const r = rng(7);
  const rows = Array.from({ length: 2000 }, (_, i) => {
    const a = r.normal(), b = r.normal();
    const p = 1 / (1 + Math.exp(-(-3 + 0.8 * a - 0.5 * b)));
    return { x: [a, b], y: r() < p ? 1 : 0, iso: `c${i % 40}` };
  });
  const ref = fitLogit(rows);
  for (const start of [[0, 0, 0], [5, -4, 4], [-10, 3, -3], [1, 1, 1]]) {
    const f = fitLogit(rows, { start });
    for (let j = 0; j < 3; j++) close(f.beta[j], ref.beta[j], 1e-8);
    close(f.ll, ref.ll, 1e-8);
  }
  const steps = fitSteps(rows);
  let s = steps.next(), n = 0;
  while (!s.done) { n++; s = steps.next(); }
  assert.ok(n >= 2);
  for (let j = 0; j < 3; j++) close(s.value.beta[j], ref.beta[j], 1e-12);
  // The truth is recovered within sampling error.
  close(ref.beta[1], 0.8, 0.25);
  close(ref.beta[2], -0.5, 0.25);
});

test("degenerate samples are refused with a message", () => {
  assert.match(fitLogit([]).error, /No country-years/);
  assert.match(fitLogit([{ x: [1], y: 0, iso: "a" }, { x: [2], y: 0, iso: "b" }]).error, /No events/);
  assert.match(fitLogit([{ x: [1], y: 1, iso: "a" }, { x: [2], y: 1, iso: "b" }]).error, /Every country-year/);
  // Perfect separation: the coefficient runs away.
  const sep = Array.from({ length: 40 }, (_, i) => ({ x: [i], y: i >= 20 ? 1 : 0, iso: `c${i}` }));
  assert.match(fitLogit(sep).error, /separates|too closely/);
  // Two identical drivers cannot be told apart.
  const dup = twoGroups().map((r) => ({ ...r, x: [r.x[0], r.x[0]] }));
  assert.ok(fitLogit(dup).error);
});

test("the interval for a risk is built on the log-odds scale", () => {
  const V = [[0.04, 0], [0, 0.01]];
  const pi = predictInterval([-2, 0.5], V, [2]);
  const eta = -1, se = Math.sqrt(0.04 + 4 * 0.01);
  close(pi.p, 1 / (1 + Math.exp(1)), 1e-12);
  close(pi.lo, 1 / (1 + Math.exp(-(eta - 1.96 * se))), 1e-12);
  close(pi.hi, 1 / (1 + Math.exp(-(eta + 1.96 * se))), 1e-12);
});

test("AUC, Wilson interval and scores against hand-computed values", () => {
  close(auc([{ p: 0.1, y: 0 }, { p: 0.4, y: 1 }, { p: 0.35, y: 0 }, { p: 0.8, y: 1 }]), 1);
  close(auc([{ p: 0.5, y: 1 }, { p: 0.5, y: 0 }]), 0.5);
  close(auc([{ p: 0.2, y: 1 }, { p: 0.3, y: 0 }, { p: 0.1, y: 0 }]), 0.5);
  assert.ok(Number.isNaN(auc([{ p: 0.2, y: 0 }])));
  close(wilson(0, 10).lo, 0);
  close(wilson(0, 10).hi, 1.96 ** 2 / (10 + 1.96 ** 2), 1e-12);
  const w = wilson(5, 10);
  close(w.lo + w.hi, 1, 1e-12);
  const preds = [
    { iso: "a", year: 1, p: 0.5, y: 1, base: 0.25 },
    { iso: "b", year: 1, p: 0.1, y: 0, base: 0.25 },
    { iso: "c", year: 2, p: 0.2, y: 0, base: 0.25 },
    { iso: "d", year: 2, p: 0.3, y: 1, base: 0.25 },
  ];
  const ev = evaluate(preds);
  close(ev.brier, (0.25 + 0.01 + 0.04 + 0.49) / 4, 1e-12);
  close(ev.brier0, (0.5625 + 0.0625 + 0.0625 + 0.5625) / 4, 1e-12);
  close(ev.skill, 1 - ev.brier / ev.brier0, 1e-12);
  close(ev.expected, 1.1, 1e-12);
  assert.equal(ev.top, 1);
  assert.equal(ev.topEvents, 1);
  assert.equal(ev.bins.reduce((s, b) => s + b.n, 0), 4);
  assert.deepEqual(byYear(preds).map((d) => [d.year, d.observed]), [[1, 1], [2, 1]]);
  close(byYear(preds)[0].expected, 0.6, 1e-12);
  assert.equal(evaluate([]), null);
});

// A small world in the shape of the bundled data.
function toyData() {
  const years = 2025 - 1950 + 1;
  const country = (iso, endCodes) => ({
    iso, name: iso, region: 0,
    end: Array.from({ length: 2025 - 1940 + 1 }, (_, i) => endCodes[1940 + i] ?? -1),
    dem: new Array(years).fill(400), age: new Array(years).fill(150), mob: new Array(years).fill(50),
    gdp: Array.from({ length: years }, (_, i) => (1950 + i >= 1960 ? 1000 * 1.02 ** (1950 + i - 1960) : null)),
  });
  return { endFrom: 1940, covFrom: 1950, to: 2025, countries: [country("AAA", { 1970: 0, 1975: 1, 1980: 13, 1990: 9 }), country("BBB", { 2000: 8 })] };
}

test("the panel codes events, leaves out unknown end types, and measures drivers the year before", () => {
  const d = toyData();
  const p = buildPanel(d, { event: "coup" });
  const a = p.rows.filter((r) => r.iso === "AAA");
  assert.equal(a.find((r) => r.year === 1970).y, 1);
  assert.equal(a.find((r) => r.year === 1975).y, 1);
  assert.equal(a.find((r) => r.year === 1990).y, 0, "liberalisation is not a coup");
  assert.equal(a.find((r) => r.year === 1980), undefined, "end type 13 is left out");
  assert.equal(p.unknown, 1);
  assert.equal(p.rows.find((r) => r.iso === "BBB" && r.year === 2000).y, 0, "an uprising is not a coup");
  assert.equal(buildPanel(d, { event: "forced" }).rows.find((r) => r.iso === "BBB" && r.year === 2000).y, 1);
  // GDP starts in 1960, growth needs two years: the first row with every driver is 1962.
  assert.equal(Math.min(...p.rows.map((r) => r.year)), 1962);
  assert.equal(Math.min(...buildPanel(d, { event: "coup", drivers: ["dem", "age"] }).rows.map((r) => r.year)), 1951);
  const t = termsFor(d.countries[0], d, 1976, new Set([0, 1]));
  assert.equal(t.past, 2);
  close(t.growth, 2, 1e-9);
  close(t.lgdp, Math.log2(1000 * 1.02 ** 15), 1e-9);
  close(t.dem, 0.4); close(t.dem2, 0.16); close(t.age, Math.log2(1 + 15)); close(t.mob, 0.5);
  // The ten-year window: the 1970 coup still counts in 1980, not in 1981.
  assert.equal(termsFor(d.countries[0], d, 1980, new Set([0])).past, 1);
  assert.equal(termsFor(d.countries[0], d, 1981, new Set([0])).past, 0);
  // Growth is capped.
  const boom = toyData();
  boom.countries[0].gdp[2000 - 1950] = 10 * boom.countries[0].gdp[1999 - 1950];
  assert.equal(termsFor(boom.countries[0], boom, 2001, new Set([0])).growth, GROWTH_CAP);
  // The extra year carries no outcome.
  const ext = buildPanel(d, { event: "coup", extra: true });
  assert.equal(ext.rows.filter((r) => r.year === 2026).length, 2);
  assert.ok(ext.rows.filter((r) => r.year === 2026).every((r) => r.y === null));
});

test("no look-ahead: changing every outcome from year T on, and every driver measured in T or later, leaves the predictions for T unchanged", () => {
  const panel = buildPanel(DATA, { event: "coup" });
  const T = 2000;
  const run = (p) => { for (const s of outOfSample(p, { start: T, end: T })) if (s.kind === "year") return s.preds; return []; };
  const a = run(panel);
  // Rows of year T keep their drivers (measured in T - 1); rows after T get drivers measured in T or later, scrambled.
  const flipped = { ...panel, rows: panel.rows.map((r) => (r.year > T ? { ...r, y: 1 - r.y, x: r.x.map((v) => v * 7 + 100) } : r.year === T ? { ...r, y: 1 - r.y } : r)) };
  const b = run(flipped);
  assert.equal(a.length, b.length);
  assert.ok(a.length > 100);
  a.forEach((d, i) => assert.equal(d.p, b[i].p));
});

test("the source's own figures survive into the bundled data", () => {
  const c = (iso) => DATA.countries.find((x) => x.iso === iso);
  // V-Dem v16: v2x_polyarchy for Bolivia in 2024 is 0.577; v2cagenmob for Norway in 2025 is -1.722.
  assert.equal(c("BOL").dem[2024 - DATA.covFrom], 577);
  assert.equal(c("NOR").mob[2025 - DATA.covFrom], -172);
  // World Bank NY.GDP.PCAP.KD: Bolivia 2023 3122.77, Norway 2024 83487.13.
  assert.equal(c("BOL").gdp[2023 - DATA.covFrom], 3123);
  assert.equal(c("NOR").gdp[2024 - DATA.covFrom], 83487);
  // Bolivia's regime that began on 9 November 2020 is 1,514 days old on 1 January 2025 (V-Dem's v2regdur for 2024
  // counts 1,148 days to 1 January 2024).
  assert.equal(c("BOL").age[2024 - DATA.covFrom], Math.round((1514 / 365.25) * 10));
  // V-Dem end types: Mali 2020 a military coup (0); Bolivia 2019 a coup by other groups (1); Niger 2023 coded
  // "still exists" (13) although the regime changed.
  assert.equal(c("MLI").end[2020 - DATA.endFrom], 0);
  assert.equal(c("BOL").end[2019 - DATA.endFrom], 1);
  assert.equal(c("NER").end[2023 - DATA.endFrom], 13);
  assert.equal(DATA.endTypes[8], "Popular uprising");
  assert.deepEqual(DATA.changes.filter((x) => x[2] === 13 && x[1] >= 1951).map((x) => `${x[0]} ${x[1]}`), ["ECU 2009", "NER 2023", "SRB 2009"]);
});

test("real data agrees with statsmodels (Logit, cluster-robust by country, run during the build)", () => {
  const panel = buildPanel(DATA, { event: "coup" });
  const f = fitLogit(panel.rows);
  assert.equal(f.n, 9409);
  assert.equal(f.events, 148);
  assert.equal(f.clusters, 173);
  const sm = [-2.560071, -0.1771, -0.017449, 7.875153, -11.929887, -0.173666, 0.512295, 0.208295];
  const se = [0.683473, 0.069312, 0.015154, 2.201129, 2.917147, 0.061658, 0.104051, 0.069585];
  sm.forEach((b, j) => close(f.beta[j], b, 2e-6));
  se.forEach((s, j) => close(f.se[j], s, 2e-6));
  close(f.ll, -667.6239392475306, 1e-6);
  close(averageEffect(f, panel, "gdp").ame, -0.007313447098526663, 1e-9);
});

test("the driver figures quoted under How it works", () => {
  const panel = buildPanel(DATA, { event: "coup" });
  const f = fitLogit(panel.rows);
  const or = (k) => oddsRatio(f, panel.terms, k);
  const two = (x) => x.toFixed(2);
  assert.deepEqual([or("gdp").or, or("gdp").lo, or("gdp").hi].map(two), ["0.84", "0.73", "0.96"]);
  assert.deepEqual([or("age").or, or("age").lo, or("age").hi].map(two), ["0.84", "0.74", "0.95"]);
  assert.deepEqual([or("past").or, or("past").lo, or("past").hi].map(two), ["1.67", "1.36", "2.05"]);
  assert.deepEqual([or("mob").or, or("mob").lo, or("mob").hi].map(two), ["1.23", "1.07", "1.41"]);
  assert.deepEqual([or("growth").lo, or("growth").hi].map(two), ["0.79", "1.06"]);
  assert.equal(oddsRatio(f, panel.terms, "dem"), null);
  const peak = democracyPeak(f, panel.terms);
  assert.deepEqual([peak.peak, peak.lo, peak.hi].map(two), ["0.33", "0.28", "0.38"]);
  const curve = democracyCurve(f, panel);
  const top = curve.reduce((a, b) => (b.p > a.p ? b : a));
  close(top.dem, 0.325, 0.03);
  // Growth capped in 78 of the 9,409 country-years.
  assert.equal(panel.rows.filter((r) => Math.abs(r.x[1]) >= GROWTH_CAP).length, 78);
  // Contributions add up to the country's log odds.
  const x = panel.rows[500].x;
  const c = contributions(f, panel, x);
  const eta = Math.log(c.average / (1 - c.average)) + c.parts.reduce((s, q) => s + q.c, 0);
  close(1 / (1 + Math.exp(-eta)), predict(f.beta, x), 1e-12);
});

test("the finding: 6,018 scores, 20 of 49 coups in the riskiest tenth, AUC 0.81, 111.4 expected, Brier no better", () => {
  const panel = buildPanel(DATA, { event: "coup" });
  const preds = [];
  for (const s of outOfSample(panel, { start: 1990 })) if (s.kind === "year") preds.push(...s.preds);
  const ev = evaluate(preds);
  assert.equal(ev.n, 6018);
  assert.equal(ev.events, 49);
  assert.equal(ev.top, 602);
  assert.equal(ev.topEvents, 20);
  assert.equal(ev.auc.toFixed(2), "0.81");
  assert.equal(ev.expected.toFixed(1), "111.4");
  assert.equal(ev.brier.toFixed(5), "0.00831");
  assert.equal(ev.brier0.toFixed(5), "0.00824");
  assert.ok(ev.skill < 0);
  // statsmodels refits of the same test (build-time check): Brier 0.008308830, base 0.008241881, AUC 0.810148.
  close(ev.brier, 0.008308830117434475, 1e-9);
  close(ev.brier0, 0.008241881472665209, 1e-12);
  close(ev.auc, 0.8101483515168507, 1e-9);
  // The reading quoted with the finding: risks too high in all seven bands; the base rate, learned from the same
  // years, expected 125.9 (a review's separate statsmodels run gave 125.916); the model beats it below 2% and loses
  // at 2% or more.
  assert.equal(ev.expected0.toFixed(1), "125.9");
  assert.equal(ev.bandsFilled, 7);
  assert.equal(ev.bandsOver, 7);
  assert.ok(ev.bins.every((b) => b.events < b.meanP * b.n));
  const sq = (lo, hi) => preds.filter((d) => d.p >= lo && d.p < hi).reduce((s, d) => [s[0] + (d.p - d.y) ** 2, s[1] + (d.base - d.y) ** 2], [0, 0]);
  const [mLow, bLow] = sq(0, 0.02), [mHigh, bHigh] = sq(0.02, 2);
  assert.ok(mLow < bLow && mHigh > bHigh);
  // Coups per country-year in the fitted panel, before and after 1990.
  const rate = (f) => { const r = panel.rows.filter(f); return r.reduce((s, x) => s + x.y, 0) / r.length; };
  assert.equal((rate((r) => r.year < 1990) * 100).toFixed(1), "2.9");
  assert.equal((rate((r) => r.year >= 1990) * 100).toFixed(1), "0.8");
  // The 20-year window quoted under How it works.
  const w = [];
  for (const s of outOfSample(panel, { start: 1990, window: 20 })) if (s.kind === "year") w.push(...s.preds);
  const ew = evaluate(w);
  assert.equal(ew.expected.toFixed(1), "70.1");
  assert.equal(ew.expected0.toFixed(1), "73.4");
  assert.equal(ew.brier.toFixed(5), "0.00809");
  assert.equal(ew.brier0.toFixed(5), "0.00810");
  assert.equal(ew.auc.toFixed(2), "0.79");
});

test("events, the default country and the regime list", () => {
  assert.deepEqual(EVENTS.coup.codes, [0, 1]);
  assert.deepEqual(EVENTS.irregular.codes, [0, 1, 2, 3, 5, 6, 7, 8]);
  assert.equal(DRIVERS.length, 6);
  const m = mostEvents(DATA, "coup");
  assert.equal(m.name, "Bolivia");
  assert.equal(m.k, 8);
  const ch = changesOf(DATA, "MLI", 2012);
  assert.ok(ch.some((x) => x.year === 2020 && x.code === 0));
  // Years too early for the World Bank series drop out unless income and growth are unticked.
  const all = buildPanel(DATA, { event: "coup", drivers: ["dem", "age", "past", "mob"] });
  assert.equal(Math.min(...all.rows.map((r) => r.year)), 1951);
  assert.ok(all.rows.length > 12000);
});
