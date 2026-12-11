import test from "node:test";
import assert from "node:assert/strict";
import * as M from "./logic.js";

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b} (tolerance ${tol})`);
const BASE = { pi: 0.1, d: 0.4, n: 20, alpha: 0.05, u: 0.1, q: 0, rep: 2.5 };

/* ---------- distributions, against SciPy 1.17 ---------- */

test("t distribution and noncentral power match SciPy", () => {
  close(M.pTwoSided(2, 10), 0.07338803477074039, 1e-12);
  close(M.tCritical(0.05, 38), 2.02439416391197, 1e-9);
  close(M.tCritical(0.0025, 38), 3.2380048625346274, 1e-9);
  // scipy.stats.nct, two-sided power of the two-sample t-test.
  close(M.power(0.5, 20, 0.05), 0.3379390289250411, 1e-7);
  close(M.power(0.5, 64, 0.05), 0.8014595579222544, 1e-7);
  close(M.power(0.2, 20, 0.05), 0.09456732761730259, 1e-7);
  close(M.power(1, 3, 0.05), 0.15879087000520098, 1e-7);
  close(M.power(0.3, 500, 0.01), 0.984601905892526, 1e-7);
});

test("tail pieces add up and the partial means match direct integration", () => {
  for (const [d, n, a] of [[0.4, 20, 0.05], [0, 10, 0.01], [1.2, 5, 0.005], [0.2, 300, 0.05]]) {
    const t = M.tails(d, n, a);
    close(t.up + t.down + t.inUp + t.inDown, 1, 1e-6, "probabilities");
    if (d === 0) { close(t.up, a / 2, 1e-7, "upper tail of a null"); close(t.mUp, -t.mDown, 1e-7, "symmetric partial means"); }
    // E[T; T > c] by brute force over a grid of T's density is replaced by a Monte Carlo check below.
  }
  // Monte Carlo check of E[T; T > c] and E[T; T < -c] for d = 0.4, n = 20.
  const t = M.tails(0.4, 20, 0.05);
  let up = 0, down = 0; const N = 400000;
  let seed = 12345; const u = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) + 0.5) / 2147483648;
  const normal = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
  for (let i = 0; i < N; i++) {
    let v = 0; for (let j = 0; j < 38; j++) { const z = normal(); v += z * z; }
    const T = (normal() + t.delta) / Math.sqrt(v / 38);
    if (T > t.c) up += T; else if (T < -t.c) down += T;
  }
  close(up / N, t.mUp, 0.01, "E[T; T > c]"); close(down / N, t.mDown, 0.003, "E[T; T < -c]");
});

/* ---------- Ioannidis (2005) ---------- */

test("the PPV formula reproduces every row of Ioannidis's Table 4 (alpha = 0.05)", () => {
  const rows = [
    [0.8, 1, 0.1, 0.85], [0.95, 2, 0.3, 0.85], [0.8, 1 / 3, 0.4, 0.41], [0.2, 1 / 5, 0.2, 0.23], [0.2, 1 / 5, 0.8, 0.17],
    [0.8, 1 / 10, 0.3, 0.2], [0.2, 1 / 10, 0.3, 0.12], [0.2, 1 / 1000, 0.8, 0.001], [0.2, 1 / 1000, 0.2, 0.0015],
  ];
  for (const [pw, R, u, published] of rows) {
    const ppv = M.ioannidisPPV(R, pw, u, 0.05);
    const digits = published < 0.01 ? 4 : 2;
    assert.equal(Number(ppv.toFixed(digits)), published, `power ${pw}, R ${R}, u ${u}: ${ppv}`);
  }
  // Without bias: (1 - beta) R / (R - beta R + alpha), and more likely true than false exactly when (1 - beta) R > alpha.
  close(M.ioannidisPPV(0.25, 0.8, 0, 0.05), (0.8 * 0.25) / (0.25 - 0.2 * 0.25 + 0.05), 1e-15);
  close(M.ioannidisPPV(0.05 / 0.8, 0.8, 0, 0.05), 0.5, 1e-15);
});

test("the field's PPV equals Ioannidis's formula with R = pi / (1 - pi)", () => {
  for (const p of [BASE, { ...BASE, pi: 0.5, u: 0 }, { ...BASE, pi: 0.9, u: 0.8, alpha: 0.005, n: 7 }]) {
    const T = M.fieldTheory(p);
    close(T.ppv, T.ppvIoannidis, 1e-12);
    close(T.falseShare, 1 - T.ppv, 1e-15);
  }
});

test("hand-computed field values", () => {
  // No bias, everything replicated at the same size: replication of a real finding is power-like.
  const T = M.fieldTheory({ pi: 0.5, d: 0.5, n: 64, alpha: 0.05, u: 0, q: 0.3, rep: 1 });
  const pw = M.power(0.5, 64, 0.05);
  close(T.power, pw, 1e-12);
  close(T.ppv, (0.5 * pw) / (0.5 * pw + 0.5 * 0.05), 1e-12);
  close(T.pubSig, T.findingRate / (T.findingRate + 0.3 * (1 - T.findingRate)), 1e-15);
  assert.equal(T.nRep, 64);
  // q = 1 publishes everything, so the published share of findings is the finding rate.
  const all = M.fieldTheory({ ...BASE, q: 1 });
  close(all.pubSig, all.findingRate, 1e-15);
  // With huge studies and no bias there is no exaggeration and no wrong signs.
  const big = M.fieldTheory({ pi: 0.5, d: 0.8, n: 1000, alpha: 0.05, u: 0, q: 0, rep: 1 });
  // Only the small upward bias of Cohen's d itself remains: E[1/S] = 1.00038 with 1,998 degrees of freedom.
  close(big.exaggeration, M.overS(1998, (s) => 1 / s), 1e-6); close(big.typeS, 0, 1e-12); close(big.power, 1, 1e-9);
  // With no real effect in the field the replication rate of findings is alpha / 2.
  const tiny = M.fieldTheory({ pi: 1e-9, d: 0.4, n: 20, alpha: 0.05, u: 0.3, q: 0, rep: 3 });
  close(tiny.repRate, 0.025, 1e-6);
});

/* ---------- simulation against theory ---------- */

const settings = [
  BASE,
  { pi: 0.5, d: 0.5, n: 64, alpha: 0.05, u: 0, q: 0.3, rep: 1 },
  { pi: 0.2, d: 0.2, n: 10, alpha: 0.005, u: 0.4, q: 1, rep: 5 },
  { pi: 0.9, d: 1.2, n: 5, alpha: 0.01, u: 0.8, q: 0.5, rep: 10 },
];

test("the simulated field agrees with the exact values", () => {
  for (const p of settings) {
    const T = M.fieldTheory(p);
    const S = M.finish(M.simulateField({ ...p, studies: 100000, seed: 21 }));
    const k = S.counts;
    const within = (sim, th, n, what) => close(sim, th, 4 * Math.sqrt((th * (1 - th)) / n) + 1e-9, `${what} ${JSON.stringify(p)}`);
    within(S.power, T.power, k.real, "power");
    within(S.falseShare, T.falseShare, k.findings, "false share");
    within(S.repRate, T.repRate, k.reps, "replication");
    within(S.repTrue, T.repTrue, k.repsTrue, "replication of real findings");
    within(S.typeS, T.typeS, k.findingsTrue, "type S");
    within(S.pubSig, T.pubSig, k.published, "published share of findings");
    close(S.exaggeration, T.exaggeration, 0.06 * T.exaggeration, `exaggeration ${JSON.stringify(p)}`);
    assert.equal(S.histAll.reduce((a, b) => a + b, 0), 100000);
    assert.equal(S.histPub.reduce((a, b) => a + b, 0), k.published);
  }
});

test("bias produces just-significant reports", () => {
  const tab = M.biasTable(0.05, 38);
  close(tab.t[0], M.tCritical(0.025, 38), 1e-9);
  close(tab.t[tab.t.length - 1], M.tCritical(0.05, 38), 1e-9);
  assert.ok(tab.mean > tab.t[64] && tab.mean < tab.t[0]);
  for (const u of [0, 0.3, 0.999]) { const t = tab.at(u); const pv = M.pTwoSided(t, 38); assert.ok(pv >= 0.025 - 1e-6 && pv <= 0.05 + 1e-6, `${u}: p ${pv}`); }
});

/* ---------- the finding on the page ---------- */

test("One finding, part 1", () => {
  const T = M.fieldTheory(BASE);
  const S = M.finish(M.simulateField({ ...BASE, studies: 20000, seed: 117 }));
  assert.equal(S.counts.findings, 3293);
  assert.equal(S.counts.findingsTrue, 660); // 80.0% false
  assert.equal(S.falseShare.toFixed(3), "0.800");
  assert.equal(T.falseShare.toFixed(3), "0.808");
  // The exaggeration ratio averages the size of the estimate, ignoring its sign (Gelman and Carlin, 2014).
  assert.equal(S.exaggeration.toFixed(2), "2.03");
  assert.equal(T.exaggeration.toFixed(2), "2.01");
  assert.equal(S.repRate.toFixed(3), "0.125");
  assert.equal(T.repRate.toFixed(3), "0.115");
  assert.equal(T.power.toFixed(2), "0.23");
  const p2 = { ...BASE, n: 200 };
  const T2 = M.fieldTheory(p2), S2 = M.finish(M.simulateField({ ...p2, studies: 20000, seed: 117 }));
  assert.equal(T2.power.toFixed(2), "0.98");
  assert.equal(S2.exaggeration.toFixed(2), "1.01");
  assert.equal(S2.falseShare.toFixed(3), "0.573");
  assert.equal(T2.falseShare.toFixed(3), "0.571");
  // Without bias the same large studies would leave far fewer false findings.
  assert.ok(M.fieldTheory({ ...p2, u: 0 }).falseShare < 0.35);
});

test("One finding, part 2: a meta-analysis of no effect", () => {
  const m = M.simulateMeta({ d0: 0, K: 300, nMin: 10, nMax: 300, alpha: 0.05, rule: "pos", q: 0.1, seed: 117 });
  assert.equal(m.published, 33);
  assert.equal(m.pub.est.toFixed(2), "0.06");
  assert.equal(m.pub.lo.toFixed(2), "0.02");
  assert.equal(m.pub.hi.toFixed(2), "0.10");
  assert.equal(m.pub.p.toFixed(3), "0.007");
  assert.equal(m.egger.pInt.toFixed(3), "0.485");
  assert.ok(m.all.lo < 0 && m.all.hi > 0, "all 300 studies together contain the truth");
});

/* ---------- meta-analysis arithmetic ---------- */

test("fixed-effect pooling and Egger's regression by hand", () => {
  const studies = [{ est: 0.5, se: 0.5 }, { est: 0.2, se: 0.25 }, { est: 0.1, se: 0.1 }, { est: 0.3, se: 0.2 }];
  const w = studies.map((s) => 1 / s.se ** 2); // 4, 16, 100, 25
  const est = studies.reduce((a, s, i) => a + w[i] * s.est, 0) / 145;
  const fe = M.fixedEffect(studies);
  close(fe.est, est, 1e-15); close(fe.se, 1 / Math.sqrt(145), 1e-15); close(fe.lo, est - 1.959963984540054 / Math.sqrt(145), 1e-12);
  // Egger: z = est / se on precision. Points (2, 1), (4, 0.8), (10, 1), (5, 1.5).
  const xs = [2, 4, 10, 5], ys = [1, 0.8, 1, 1.5];
  const mx = 21 / 4, my = 4.3 / 4;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0), sxy = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
  const b = sxy / sxx, a = my - b * mx;
  const rss = xs.reduce((acc, x, i) => acc + (ys[i] - a - b * x) ** 2, 0);
  const seA = Math.sqrt((rss / 2) * (1 / 4 + mx * mx / sxx));
  const e = M.egger(studies);
  close(e.slope, b, 1e-12); close(e.intercept, a, 1e-12); close(e.seInt, seA, 1e-12); assert.equal(e.df, 2);
  close(e.pInt, M.pTwoSided(a / seA, 2), 1e-12);
  assert.ok(M.egger(studies.slice(0, 2)).error);
  assert.ok(M.egger([{ est: 0.1, se: 0.2 }, { est: 0.3, se: 0.2 }, { est: 0.2, se: 0.2 }]).error, "equal sizes");
  assert.equal(M.fixedEffect([]), null);
});

test("the meta-analysis behaves at its edges", () => {
  // Publishing everything: the published pool is the full pool.
  const all = M.simulateMeta({ d0: 0.3, K: 200, nMin: 20, nMax: 200, alpha: 0.05, rule: "all", q: 0, seed: 4 });
  assert.equal(all.published, 200); close(all.pub.est, all.all.est, 1e-15);
  // Significant-and-positive with q = 0: every published study is significant and positive.
  const pos = M.simulateMeta({ d0: 0, K: 500, nMin: 10, nMax: 100, alpha: 0.05, rule: "pos", q: 0, seed: 5 });
  assert.ok(pos.studies.filter((s) => s.published).every((s) => s.sig && s.t > 0));
  assert.ok(pos.egger.pInt < 0.001, "with only significant positive studies the funnel is plainly lopsided");
  // Group sizes stay in range.
  assert.ok(pos.studies.every((s) => s.n >= 10 && s.n <= 100));
  // Across many replications with everything published, the pooled interval covers the truth about 95% of the time.
  let cover = 0;
  for (let s = 0; s < 400; s++) { const m = M.simulateMeta({ d0: 0.2, K: 20, nMin: 10, nMax: 100, alpha: 0.05, rule: "all", q: 0, seed: 1000 + s }); if (m.pub.lo <= 0.2 && 0.2 <= m.pub.hi) cover++; }
  close(cover / 400, 0.95, 0.04, "coverage");
});

/* ---------- inputs and slicing ---------- */

test("inputs are checked", () => {
  assert.deepEqual(M.checkField({ ...BASE, studies: 20000, seed: 117 }), []);
  for (const bad of [{ pi: 0 }, { pi: 0.95 }, { d: 0 }, { n: 4 }, { n: 20.5 }, { n: 1001 }, { alpha: 0.1 }, { u: 0.9 }, { q: 1.1 }, { rep: 0.5 }, { studies: 999 }, { studies: 200001 }, { seed: -1 }])
    assert.equal(M.checkField({ ...BASE, studies: 20000, seed: 117, ...bad }).length, 1, JSON.stringify(bad));
  const meta = { d0: 0, K: 300, nMin: 10, nMax: 300, alpha: 0.05, rule: "pos", q: 0.1, seed: 117 };
  assert.deepEqual(M.checkMeta(meta), []);
  for (const bad of [{ K: 9 }, { K: 601 }, { nMin: 4 }, { nMax: 2001 }, { nMin: 300, nMax: 300 }, { rule: "x" }, { q: -0.1 }, { d0: 2 }, { seed: 1.5 }])
    assert.equal(M.checkMeta({ ...meta, ...bad }).length, 1, JSON.stringify(bad));
});

test("the simulation yields in small steps", () => {
  let yields = 0; const g = M.simulateField({ ...BASE, studies: 10000, seed: 1 });
  for (let s = g.next(); !s.done; s = g.next()) yields++;
  assert.equal(yields, 4, "every 2,000 studies");
  // The slowest step, including the bias table, stays well under the 50 ms budget.
  // One pause by the garbage collector or another program can make any single step slow, so the run is repeated and
  // the smallest of the three slowest steps is what must stay under budget.
  const worsts = [];
  for (let r = 0; r < 3; r++) {
    const h = M.simulateField({ ...BASE, n: 7 + r, studies: 20000, seed: 2 }); let worst = 0;
    for (;;) { const t0 = performance.now(); const s = h.next(); worst = Math.max(worst, performance.now() - t0); if (s.done) break; }
    worsts.push(worst);
  }
  assert.ok(Math.min(...worsts) < 40, `slowest step ${worsts.map((t) => t.toFixed(1)).join(", ")} ms`);
  const sizes = M.sweepSizes();
  assert.equal(sizes[0], 5); assert.equal(sizes[sizes.length - 1], 1000);
  const rows = M.finish(M.sweepTheory(BASE));
  assert.equal(rows.length, sizes.length);
  const at20 = rows.find((r) => r.n === 20) ?? rows.reduce((a, b) => (Math.abs(b.n - 20) < Math.abs(a.n - 20) ? b : a));
  close(at20.ppv, M.fieldTheory({ ...BASE, n: at20.n }).ppv, 1e-8, "600-point integrals agree with 2,000-point ones");
});
