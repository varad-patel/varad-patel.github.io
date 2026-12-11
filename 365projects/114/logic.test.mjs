import test from "node:test";
import assert from "node:assert/strict";
import { rng, stats } from "../kit/kit.js";
import {
  PAIRS, orderFrom, flipped, normalInv, bvn, sigmaOf, muFor, shares, flipRate, withinExpected, matchShares, tkPreset, simulate,
  twoProportion, mcnemar, sampleSize, majorityFlip,
} from "./logic.js";

const close = (a, b, tol = 1e-9, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} is not within ${tol} of ${b}`);
const run = (g) => { for (;;) { const s = g.next(); if (s.done) return s.value; } };

/* ---------- the pairs ---------- */

test("the documented wordings are quoted as the Electoral Commission printed them", () => {
  const eu = PAIRS.find((p) => p.id === "eu");
  assert.equal(eu.A.text, "Should the United Kingdom remain a member of the European Union?");
  assert.deepEqual(eu.A.options, ["Yes", "No"]);
  assert.equal(eu.B.text, "Should the United Kingdom remain a member of the European Union or leave the European Union?");
  assert.deepEqual(eu.B.options, ["Remain a member of the European Union", "Leave the European Union"]);
  const sc = PAIRS.find((p) => p.id === "scot");
  assert.equal(sc.A.text, "Do you agree that Scotland should be an independent country?");
  assert.equal(sc.B.text, "Should Scotland be an independent country?");
  // Tversky and Kahneman (1981), problems 1 and 2: 72% of N = 152 and 22% of N = 155 chose the certain programme.
  const tk = PAIRS.find((p) => p.id === "disease");
  assert.deepEqual(tk.published, { A: { share: 0.72, n: 152 }, B: { share: 0.22, n: 155 } });
});

test("a flip is judged by what the answers mean, not by their position", () => {
  const eu = PAIRS[0];
  assert.equal(flipped(eu, { A: 0, B: 0 }), false); // Yes, then Remain
  assert.equal(flipped(eu, { A: 1, B: 1 }), false); // No, then Leave
  assert.equal(flipped(eu, { A: 0, B: 1 }), true); // Yes, then Leave
  assert.equal(flipped(PAIRS[2], { A: 0, B: 1 }), true); // the certain programme with lives saved, the gamble with lives lost
  assert.throws(() => flipped(eu, { A: 0 }));
  assert.equal(orderFrom(0.2), "AB");
  assert.equal(orderFrom(0.7), "BA");
  for (const p of PAIRS) assert.equal(p.A.options.length, 2), assert.equal(p.B.options.length, 2);
});

/* ---------- the normal distribution ---------- */

test("the inverse normal and the bivariate normal against known values", () => {
  close(normalInv(0.975), 1.959963984540054, 1e-7);
  close(normalInv(0.5), 0, 1e-9);
  close(normalInv(0.01), -2.3263478740408408, 1e-7);
  close(normalInv(0.72), 0.5828415072712162, 1e-7);
  assert.equal(normalInv(0), -Infinity);
  assert.ok(Number.isNaN(normalInv(1.5)));
  // Orthant probabilities: P(X < 0, Y < 0) = 1/4 + asin(rho) / (2 pi).
  for (const rho of [-0.7, 0, 0.3, 0.8]) close(bvn(0, 0, rho), 0.25 + Math.asin(rho) / (2 * Math.PI), 2e-7, `rho ${rho}`);
  close(bvn(1, 0.5, 0), stats.normalCdf(1) * stats.normalCdf(0.5), 2e-7);
  close(bvn(0.4, 1.2, 1), stats.normalCdf(0.4), 1e-9);
  close(bvn(0.4, 1.2, -1), stats.normalCdf(0.4) + stats.normalCdf(1.2) - 1, 1e-9);
});

/* ---------- the electorate, worked by hand ---------- */

test("shares and the flip rate: hand-computed cases", () => {
  // No framing: both versions give the neutral share.
  const n = shares({ mu: muFor(0.6, 0.5), s: 0, tau: 0.5 });
  close(n.pA, 0.6, 1e-7); close(n.pB, 0.6, 1e-7);
  // mu = 0, s = 0.3, tau = 0.5: pA = Phi(0.15 / sqrt(1.25)), pB = 1 - pA.
  const d = shares({ mu: 0, s: 0.3, tau: 0.5 });
  close(d.pA, stats.normalCdf(0.15 / Math.sqrt(1.25)), 1e-12);
  close(d.pA + d.pB, 1, 1e-12);
  // No answer noise: a voter flips exactly when the attitude lies within s/2 of zero.
  close(flipRate({ mu: 0, s: 1, tau: 0 }), stats.normalCdf(0.5) - stats.normalCdf(-0.5), 1e-9);
  // No framing but noise: flips come from noise alone, 2 P(U > 0, V < 0) with corr 1/(1 + tau^2) = 0.5 at mu = 0, tau = 1:
  // 2 (1/4 - asin(0.5) / (2 pi)) = 1/3.
  close(flipRate({ mu: 0, s: 0, tau: 1 }), 1 / 3, 1e-6);
  close(sigmaOf(0.75), 1.25, 1e-12);
});

test("the simulated electorate agrees with the formulas, in both designs", () => {
  const p = { mu: muFor(0.5, 0.5), s: 0.6, tau: 0.5 };
  const ex = shares(p);
  const sp = run(simulate({ n: 200000, ...p, design: "split", seed: 4 }));
  close(sp.yesA / sp.nA, ex.pA, 0.006, "split A");
  close(sp.yesB / sp.nB, ex.pB, 0.006, "split B");
  close(sp.nA / sp.n, 0.5, 0.005);
  const w = run(simulate({ n: 200000, ...p, pull: 0.6, design: "within", seed: 5 }));
  const we = withinExpected(p, 0.6);
  close(w.yesA / w.n, we.pA, 0.006, "within A");
  close(w.yesB / w.n, we.pB, 0.006, "within B");
  close(w.flips / w.n, we.flip, 0.004, "within flips");
  close(we.gap, 0.4 * (ex.pA - ex.pB), 1e-12);
  const w0 = run(simulate({ n: 200000, ...p, pull: 0, design: "within", seed: 6 }));
  close(w0.flips / w0.n, flipRate(p), 0.004, "independent flips");
  assert.equal(w.both.yy + w.both.yn + w.both.ny + w.both.nn, w.n);
  assert.equal(w.both.yn + w.both.ny, w.flips);
});

test("matching published shares: Tversky and Kahneman's 72% and 22% need a shift of 1.355 noise-adjusted units", () => {
  const m = matchShares(0.72, 0.22, 0);
  close(m.s, normalInv(0.72) - normalInv(0.22), 1e-12);
  close(m.s, 1.355, 0.0005);
  const back = shares({ mu: m.mu, s: m.s, tau: 0 });
  close(back.pA, 0.72, 1e-7); close(back.pB, 0.22, 1e-7);
  const m2 = matchShares(0.72, 0.22, 0.5);
  close(m2.s, m.s * Math.sqrt(1.25), 1e-12);
  const b2 = shares({ mu: m2.mu, s: m2.s, tau: 0.5 });
  close(b2.pA, 0.72, 1e-7); close(b2.pB, 0.22, 1e-7);
});

/* ---------- the tests ---------- */

test("two-proportion test, McNemar and the sample size: hand-computed", () => {
  // 60 of 100 against 45 of 100: diff 0.15, pooled p 0.525, se0 = sqrt(0.525 * 0.475 * 0.02) = 0.07062..., z = 2.124.
  const t = twoProportion(60, 100, 45, 100);
  close(t.diff, 0.15);
  close(t.z, 0.15 / Math.sqrt(0.525 * 0.475 * 0.02), 1e-12);
  close(t.p, 2 * (1 - stats.normalCdf(t.z)), 1e-12);
  close(t.hi - t.lo, 2 * 1.959963984540054 * Math.sqrt(0.6 * 0.4 / 100 + 0.45 * 0.55 / 100), 1e-12);
  assert.equal(twoProportion(1, 0, 1, 2).error, "both versions need respondents");
  // McNemar: 30 discordant one way, 10 the other: z = 20 / sqrt(40).
  const m = mcnemar(30, 10, 200);
  close(m.z, 20 / Math.sqrt(40), 1e-12);
  close(m.diff, 0.1);
  assert.equal(mcnemar(0, 0, 50).p, 1);
  // Sample size for 0.55 against 0.45: (1.95996 sqrt(2 * 0.25) + 0.84162 sqrt(0.2475 + 0.2475))^2 / 0.01
  // = (1.38590 + 0.59214)^2 / 0.01 = 391.27 -> 392 per version.
  assert.equal(sampleSize(0.55, 0.45), 392);
  assert.equal(sampleSize(0.5, 0.5), Infinity);
  assert.equal(majorityFlip(0.55, 0.45), "differs");
  assert.equal(majorityFlip(0.6, 0.52), "same");
  assert.equal(majorityFlip(0.5, 0.45), "tie");
});

test("a random check of the split-ballot test: with no framing, about 5% of electorates show a difference at the 5% level", () => {
  const r = rng(9);
  let hits = 0;
  for (let k = 0; k < 400; k++) {
    const c = run(simulate({ n: 1000, mu: 0, s: 0, tau: 0.5, design: "split", seed: r.int(1, 1e9) }));
    if (twoProportion(c.yesA, c.nA, c.yesB, c.nB).p < 0.05) hits++;
  }
  assert.ok(hits / 400 > 0.02 && hits / 400 < 0.09, `${hits} of 400`);
});

/* ---------- the finding ---------- */

test("the finding: a shift of 0.3 decides a 50:50 electorate; Tversky and Kahneman's shift would flip half, and the pull to repeat hides most of it", () => {
  const p = { mu: muFor(0.5, 0.5), s: 0.3, tau: 0.5 };
  const sh = shares(p);
  close(sh.pA, 0.553, 0.0005);
  close(sh.pB, 0.447, 0.0005);
  assert.equal(majorityFlip(sh.pA, sh.pB), "differs");
  assert.equal(sampleSize(sh.pA, sh.pB), 344);
  // At the defaults (tau 0.5), matching 72% and 22% exactly:
  const m = matchShares(0.72, 0.22, 0.5);
  const tk = { mu: m.mu, s: m.s, tau: 0.5 };
  close(flipRate(tk), 0.503, 0.0005);
  close(withinExpected(tk, 0.6).flip, 0.201, 0.0005);
  close(withinExpected(tk, 0.6).gap, 0.4 * (0.72 - 0.22), 1e-6);
  // What "Match Tversky and Kahneman" sets on the sliders (rounded to their steps) and what the page then shows.
  const pr = tkPreset(0.5);
  assert.deepEqual([pr.p0, pr.s], [0.46, 1.5]);
  const tkr = { mu: muFor(pr.p0, 0.5), s: pr.s, tau: 0.5 };
  const shr = shares(tkr);
  // As printed to one decimal: 71.6%, 22.0%, 49.9% switching afresh, 19.9% with a 60% pull, a gap of 19.8 points.
  close(shr.pA, 0.716, 0.0005); close(shr.pB, 0.220, 0.0005);
  close(flipRate(tkr), 0.499, 0.0005);
  close(withinExpected(tkr, 0.6).flip, 0.199, 0.0005);
  close(withinExpected(tkr, 0.6).gap, 0.198, 0.0005);
  close(withinExpected(tkr, 0.6).pA, 0.567, 0.0005); close(withinExpected(tkr, 0.6).pB, 0.369, 0.0005);
  // Even at the most noise the slider allows, the match stays within the sensitivity slider's range.
  assert.ok(tkPreset(1.5).s <= 3);
  // The seeded default electorate (10,000 voters, split ballot, seed 114) shows it too.
  const c = run(simulate({ n: 10000, ...p, design: "split", seed: 114 }));
  const t = twoProportion(c.yesA, c.nA, c.yesB, c.nB);
  assert.ok(t.lo > 0, "the interval excludes zero");
  close(t.diff, sh.pA - sh.pB, 0.03);
});
