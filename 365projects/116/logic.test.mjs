import test from "node:test";
import assert from "node:assert/strict";
import * as M from "./logic.js";
import { rng } from "../kit/kit.js";

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b} (tolerance ${tol})`);

/* ---------- distributions, against SciPy 1.17 (stats.t, stats.nct) ---------- */

test("two-sided t p-values match SciPy", () => {
  close(M.pTwoSided(2, 10), 0.07338803477074039, 1e-12, "t = 2, df = 10");
  close(M.pTwoSided(10, 3), 0.0021283990584141494, 1e-12, "t = 10, df = 3");
  close(M.pTwoSided(0.5, 100), 0.6181735658308866, 1e-12, "t = 0.5, df = 100");
  close(M.pTwoSided(-2, 10), M.pTwoSided(2, 10), 1e-15, "symmetric");
  assert.equal(M.pTwoSided(0, 7), 1);
});

test("critical values match SciPy", () => {
  close(M.tCritical(0.05, 38), 2.02439416391197, 1e-9);
  close(M.tCritical(0.05, 10), 2.2281388519862753, 1e-9);
  close(M.tCritical(0.05, 1), 12.706204736174705, 1e-8);
  close(M.tCritical(0.0025, 38), 3.2380048625346274, 1e-9);
  close(M.tCritical(0.005, 200), 2.838513688262466, 1e-9);
});

test("power from the noncentral t matches SciPy to 1e-7", () => {
  const cases = [
    [0.5, 20, 0.05, 0.3379390289250411], [0.5, 64, 0.05, 0.8014595579222544], [0.2, 20, 0.05, 0.09456732761730259],
    [0.8, 26, 0.05, 0.8074866151465276], [0.5, 20, 0.0025, 0.062393624880716814], [1, 3, 0.05, 0.15879087000520098],
    [0.3, 500, 0.01, 0.984601905892526],
  ];
  for (const [d, n, a, want] of cases) close(M.power(d, n, a), want, 1e-7, `d ${d}, n ${n}, alpha ${a}`);
});

test("normal CDF and Wilson interval", () => {
  close(M.normalCdf(1.959963984540054), 0.975, 1e-7);
  close(M.normalCdf(0), 0.5, 1.2e-7);
  const w0 = M.wilson(0, 10);
  close(w0[0], 0, 1e-12); close(w0[1], 0.27753279986288926, 1e-12);
  const w = M.wilson(101, 2000); // statsmodels proportion_confint(method="wilson")
  close(w[0], 0.04173547326167801, 1e-12); close(w[1], 0.06098795224416838, 1e-12);
});

test("gamma draws have the right mean and variance", () => {
  const r = rng(5);
  for (const shape of [1, 4, 19]) {
    let s = 0, s2 = 0; const N = 40000;
    for (let i = 0; i < N; i++) { const g = M.gammaDraw(r, shape); s += g; s2 += g * g; }
    const m = s / N, v = s2 / N - m * m;
    close(m, shape, 4 * Math.sqrt(shape / N), `mean, shape ${shape}`);
    close(v, shape, 0.05 * shape, `variance, shape ${shape}`);
  }
});

/* ---------- corrections ---------- */

test("Bonferroni, Holm and Benjamini-Hochberg by hand", () => {
  const ps = [0.01, 0.04, 0.03, 0.005];
  assert.deepEqual(M.adjust(ps, "none"), ps);
  M.adjust(ps, "bonferroni").forEach((v, i) => close(v, [0.04, 0.16, 0.12, 0.02][i], 1e-12, "Bonferroni"));
  // Holm: sorted 0.005, 0.01, 0.03, 0.04 times 4, 3, 2, 1 = 0.02, 0.03, 0.06, 0.04, then running maximum.
  M.adjust(ps, "holm").forEach((v, i) => close(v, [0.03, 0.06, 0.06, 0.02][i], 1e-12, "Holm"));
  // BH: 4p/rank = 0.02, 0.02, 0.04, 0.04, then running minimum from the top.
  M.adjust(ps, "bh").forEach((v, i) => close(v, [0.02, 0.04, 0.04, 0.02][i], 1e-12, "BH"));
  assert.deepEqual(M.adjust([0.9, 0.8], "bonferroni"), [1, 1], "capped at 1");
  assert.deepEqual(M.adjust([], "holm"), []);
  // Holm rejects everything Bonferroni rejects; BH everything Holm rejects.
  const r = rng(3);
  for (let rep = 0; rep < 200; rep++) {
    const p = Array.from({ length: 1 + r.int(0, 30) }, () => r() ** 3);
    const b = M.adjust(p, "bonferroni"), h = M.adjust(p, "holm"), q = M.adjust(p, "bh");
    p.forEach((_, i) => { assert.ok(h[i] <= b[i] + 1e-15); assert.ok(q[i] <= h[i] + 1e-15); });
  }
});

/* ---------- the study and its analyses ---------- */

test("the design gives 240 distinct analyses with the preregistered one first", () => {
  const specs = M.allSpecs();
  assert.equal(specs.length, 240);
  assert.ok(M.sameSpec(specs[0], M.PREREGISTERED));
  assert.equal(new Set(specs.map(M.specKey)).size, 240);
  assert.ok(specs.every(M.validSpec));
  const k = (on) => M.strategyIndex(specs, on).length;
  assert.equal(k([]), 1);
  assert.deepEqual(M.FORKS.map((f) => k([f.id])), [3, 2, 3, 4, 2, 3]);
  assert.equal(k(M.FORKS.map((f) => f.id)), 240);
  assert.equal(k(["who", "covariate"]), 5, "adjustment needs both genders");
});

test("a study is reproducible and has the stated structure", () => {
  const a = M.makeStudy(116), b = M.makeStudy(116);
  assert.deepEqual([...a.y1], [...b.y1]);
  assert.equal(a.y1.length, 90);
  // Over many students the scores have mean 50, SD 10 and correlation 0.5.
  const r = rng(1); let s1 = 0, s2 = 0, s11 = 0, s22 = 0, s12 = 0, n = 0;
  for (let i = 0; i < 300; i++) {
    const st = M.makeStudy(Math.floor(r() * 2 ** 32));
    for (let k = 0; k < 90; k++) { const x = st.y1[k], y = st.y2[k]; s1 += x; s2 += y; s11 += x * x; s22 += y * y; s12 += x * y; n++; }
  }
  const m1 = s1 / n, m2 = s2 / n, v1 = s11 / n - m1 ** 2, v2 = s22 / n - m2 ** 2;
  close(m1, 50, 0.2); close(Math.sqrt(v1), 10, 0.15); close((s12 / n - m1 * m2) / Math.sqrt(v1 * v2), 0.5, 0.02);
});

// Independent arithmetic for the checks below.
const meanOf = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const ssOf = (a) => { const m = meanOf(a); return a.reduce((s, v) => s + (v - m) ** 2, 0); };

test("with no adjustment the analysis is Student's pooled two-sample t-test", () => {
  const st = M.makeStudy(42);
  for (const [compare, g0, g1] of [["2v0", 0, 2], ["1v0", 0, 1], ["2v1", 1, 2]]) for (const n of [20, 30]) for (const outcome of [0, 1, 2]) {
    const res = M.analyse(st, { ...M.PREREGISTERED, compare, n, outcome });
    const grp = (g) => Array.from({ length: n }, (_, i) => M.outcomeOf(st, g * 30 + i, outcome));
    const a = grp(g0), b = grp(g1);
    const sp2 = (ssOf(a) + ssOf(b)) / (2 * n - 2);
    const t = (meanOf(b) - meanOf(a)) / Math.sqrt(sp2 * (2 / n));
    close(res.estimate, meanOf(b) - meanOf(a), 1e-10); close(res.t, t, 1e-9); assert.equal(res.df, 2 * n - 2);
    close(res.p, M.pTwoSided(t, 2 * n - 2), 1e-12);
  }
});

test("the trend is the least-squares slope per step", () => {
  const st = M.makeStudy(7);
  const res = M.analyse(st, { ...M.PREREGISTERED, compare: "trend" });
  const xs = [], ys = [];
  for (let g = 0; g < 3; g++) for (let i = 0; i < 20; i++) { xs.push(g - 1); ys.push(st.y1[g * 30 + i]); }
  const mx = meanOf(xs), my = meanOf(ys);
  const b = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / ssOf(xs);
  const resid = ys.map((y, i) => y - my - b * (xs[i] - mx));
  const se = Math.sqrt(resid.reduce((s, e) => s + e * e, 0) / (60 - 2) / ssOf(xs));
  close(res.estimate, b, 1e-10); close(res.se, se, 1e-10); assert.equal(res.df, 58);
});

test("with the interaction the walk effect is the average of the effects in women and men", () => {
  const st = M.makeStudy(9);
  const res = M.analyse(st, { ...M.PREREGISTERED, covariate: "interaction", n: 30 });
  const cell = (g, man) => meanOf(Array.from({ length: 30 }, (_, i) => g * 30 + i).filter((k) => st.man[k] === man).map((k) => st.y1[k]));
  close(res.estimate, ((cell(2, 1) - cell(0, 1)) + (cell(2, 0) - cell(0, 0))) / 2, 1e-9);
  assert.equal(res.df, 60 - 4);
  const women = M.analyse(st, { ...M.PREREGISTERED, who: "women", n: 30 });
  close(women.estimate, cell(2, 0) - cell(0, 0), 1e-9);
});

test("the outlier rule drops exactly the scores more than 2 SD from their group mean", () => {
  const st = M.makeStudy(116);
  for (let seed = 1; seed <= 30; seed++) {
    const s = M.makeStudy(seed);
    const res = M.analyse(s, { ...M.PREREGISTERED, outliers: true, n: 30 });
    const want = [];
    for (const g of [0, 2]) {
      const ks = Array.from({ length: 30 }, (_, i) => g * 30 + i), v = ks.map((k) => s.y1[k]);
      const m = meanOf(v), sd = Math.sqrt(ssOf(v) / 29);
      ks.forEach((k, i) => { if (Math.abs(v[i] - m) > 2 * sd) want.push(k); });
    }
    assert.deepEqual(res.dropped, want, `seed ${seed}`);
    assert.equal(res.rows.length + res.dropped.length, 60);
  }
  assert.ok(st);
});

test("an analysis that cannot be fitted says so", () => {
  // A study where group 0 has no men among its first 20.
  const st = M.makeStudy(1);
  for (let i = 0; i < 30; i++) st.man[i] = 0;
  const res = M.analyse(st, { ...M.PREREGISTERED, who: "men" });
  assert.ok(res.error);
  // With one group all women, three kinds of student cannot fit four coefficients.
  const inter = M.analyse(st, { ...M.PREREGISTERED, covariate: "interaction" });
  assert.ok(inter.error, "the interaction cannot be estimated when one group has only women");
  assert.ok(!M.analyse(st, { ...M.PREREGISTERED, covariate: "gender" }).error, "gender alone still can");
});

/* ---------- the finding on the page ---------- */

test("One finding, part 1: study 116 analysed 240 ways", () => {
  const st = M.makeStudy(116);
  const all = M.allSpecs().map((s) => M.analyse(st, s));
  const ok = all.filter((r) => !r.error);
  assert.equal(ok.length, 240);
  close(all[0].p, 0.12627525241162285, 1e-12, "preregistered p, shown as 0.126");
  assert.equal(ok.filter((r) => r.p < 0.05).length, 23);
  close(Math.min(...ok.map((r) => r.p)), 0.0036334557373970417, 1e-12, "smallest p, shown as 0.0036");
  for (const m of ["bonferroni", "holm", "bh"]) assert.equal(M.adjust(ok.map((r) => r.p), m).filter((p) => p < 0.05).length, 0, m);
});

test("One finding, part 2: 2,000 studies with seed 116", () => {
  const specs = M.allSpecs();
  const sim = M.finish(M.simulateStudies({ studies: 2000, seed: 116 }));
  const pre = M.strategyRate(sim, [0], 0.05);
  assert.equal(pre.hits, 101); // 5.1%
  const all = M.strategyRate(sim, M.strategyIndex(specs, M.FORKS.map((f) => f.id)), 0.05);
  assert.equal(all.k, 240);
  assert.equal(all.hits, 1745); // 87.3%
  assert.equal(all.hitsBonf, 131); // 6.6%
  assert.ok(all.ciBonf[0] > 0.05, "Bonferroni stays above alpha by more than simulation error");
  const out = M.strategyRate(sim, [specs.findIndex((s) => M.sameSpec(s, { ...M.PREREGISTERED, outliers: true }))], 0.05);
  assert.equal(out.hits, 190); // 9.5%
  assert.ok(out.ci[0] > 0.05);
  // Without the outlier fork, Bonferroni does hold.
  const five = M.strategyRate(sim, M.strategyIndex(specs, M.FORKS.map((f) => f.id).filter((f) => f !== "outliers")), 0.05);
  assert.ok(five.ciBonf[1] < 0.05);
});

/* ---------- many independent hypotheses ---------- */

test("theory for independent tests", () => {
  close(M.anyFalse(20, 0.05), 1 - 0.95 ** 20, 1e-15);
  close(M.anyFalse(20, 0.05), 0.6415140775914581, 1e-12);
  const T = M.testsTheory({ k: 20, real: 5, d: 0.5, n: 30, alpha: 0.05 });
  close(T.none.fwer, M.anyFalse(15, 0.05), 1e-15);
  close(T.bonferroni.fwer, M.anyFalse(15, 0.0025), 1e-15);
  close(T.none.falsePerRound, 0.75, 1e-12);
  close(T.bh.fdrAtMost, 0.0375, 1e-15);
  close(T.bonferroni.power, M.power(0.5, 30, 0.0025), 1e-15);
  const T0 = M.testsTheory({ k: 10, real: 0, d: 0.5, n: 20, alpha: 0.01 });
  assert.equal(T0.bh.fwer, 0.01); assert.equal(T0.holm.fwer, T0.bonferroni.fwer);
});

const within = (sim, theory, n, msg) => close(sim, theory, 4 * Math.sqrt((theory * (1 - theory)) / n) + 1e-9, msg);

test("the simulation of independent tests agrees with theory", () => {
  const rounds = 4000;
  const a = M.finish(M.simulateTests({ k: 20, real: 0, d: 0.5, n: 20, alpha: 0.05, rounds, seed: 11 }));
  const T = M.testsTheory({ k: 20, real: 0, d: 0.5, n: 20, alpha: 0.05 });
  within(a.results.none.fwer, T.none.fwer, rounds, "no correction");
  within(a.results.bonferroni.fwer, T.bonferroni.fwer, rounds, "Bonferroni");
  within(a.results.holm.fwer, T.holm.fwer, rounds, "Holm");
  within(a.results.bh.fwer, 0.05, rounds, "BH (Simes)");
  close(a.results.none.falsePerRound, 1, 4 * Math.sqrt(0.95 / rounds), "expected false positives");
  // The p-values of true nulls are uniform: chi-squared over 20 bins, 19 df, 99.9th percentile 43.82.
  const e = a.nullCount / 20;
  const chi = a.nullHist.reduce((s, c) => s + (c - e) ** 2 / e, 0);
  assert.equal(a.nullCount, 20 * rounds);
  assert.ok(chi < 43.82, `chi-squared ${chi}`);

  const b = M.finish(M.simulateTests({ k: 20, real: 5, d: 0.5, n: 30, alpha: 0.05, rounds, seed: 12 }));
  const Tb = M.testsTheory({ k: 20, real: 5, d: 0.5, n: 30, alpha: 0.05 });
  within(b.results.none.power, Tb.none.power, rounds * 5 / 4, "power");
  within(b.results.bonferroni.power, Tb.bonferroni.power, rounds * 5 / 4, "Bonferroni power");
  within(b.results.none.fwer, Tb.none.fwer, rounds, "familywise error with real effects");
  assert.ok(b.results.holm.fwer <= 0.05 + 4 * Math.sqrt(0.05 * 0.95 / rounds));
  assert.ok(b.results.bh.fdr <= Tb.bh.fdrAtMost + 3 * b.results.bh.fdrSe, `FDR ${b.results.bh.fdr}`);
  assert.ok(b.results.bh.power >= b.results.holm.power && b.results.holm.power >= b.results.bonferroni.power);
});

test("all hypotheses real, and a single hypothesis", () => {
  const a = M.finish(M.simulateTests({ k: 5, real: 5, d: 1, n: 20, alpha: 0.05, rounds: 200, seed: 1 }));
  assert.equal(a.results.none.fwer, 0); assert.equal(a.nullCount, 0); assert.equal(a.results.bh.fdr, 0);
  const b = M.finish(M.simulateTests({ k: 1, real: 0, d: 0.5, n: 5, alpha: 0.05, rounds: 4000, seed: 2 }));
  for (const m of ["none", "bonferroni", "holm", "bh"]) within(b.results[m].fwer, 0.05, 4000, m);
});

/* ---------- slicing and inputs ---------- */

test("long simulations yield often", () => {
  let yields = 0; const g = M.simulateStudies({ studies: 5, seed: 1 });
  for (let s = g.next(); !s.done; s = g.next()) yields++;
  assert.equal(yields, 4, "once after every study but the last");
  let y2 = 0; const h = M.simulateTests({ k: 100, real: 0, d: 0.5, n: 20, alpha: 0.05, rounds: 500, seed: 1 });
  for (let s = h.next(); !s.done; s = h.next()) y2++;
  assert.equal(y2, 9, "every 50 rounds");
  // One study (240 analyses) is the unit of work between yields; keep it well under the 50 ms budget.
  const st = M.makeStudy(3), specs = M.allSpecs(); const t0 = performance.now();
  for (let rep = 0; rep < 20; rep++) for (const s of specs) M.analyse(st, s, false);
  assert.ok((performance.now() - t0) / 20 < 25, "one study's analyses take under 25 ms");
});

test("inputs are checked", () => {
  const ok = { k: 20, share: 0, d: 0.5, n: 20, rounds: 2000, alpha: 0.05 };
  assert.deepEqual(M.checkTests(ok), []);
  assert.equal(M.checkTests({ ...ok, k: 0 }).length, 1);
  assert.equal(M.checkTests({ ...ok, k: 101 }).length, 1);
  assert.equal(M.checkTests({ ...ok, n: 4 }).length, 1);
  assert.equal(M.checkTests({ ...ok, n: 20.5 }).length, 1);
  assert.equal(M.checkTests({ ...ok, n: NaN }).length, 1);
  assert.equal(M.checkTests({ ...ok, rounds: 99 }).length, 1);
  assert.equal(M.checkTests({ ...ok, rounds: 20001 }).length, 1);
  assert.equal(M.checkTests({ ...ok, alpha: 0.02 }).length, 1);
  assert.equal(M.checkTests({ ...ok, share: 1.2 }).length, 1);
});

test("the fast p-value used by the simulation equals the full analysis", () => {
  const specs = M.allSpecs();
  for (const seed of [1, 2, 116, 999]) {
    const st = M.makeStudy(seed);
    for (const s of specs) {
      const a = M.analyse(st, s), p = M.pValue(st, s);
      if (a.error) assert.ok(Number.isNaN(p)); else assert.equal(p, a.p);
    }
  }
});
