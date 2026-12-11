// Day 114: Referendum Wording Lab. The model, with no DOM code.
// Documented pairs of wordings; a simulated electorate in which each voter's answer depends on a fixed attitude, a
// framing shift that differs between the wordings and some noise in answering; split-ballot and within-person
// designs; the tests that go with each (two-proportion z-test, McNemar) and the sample size a split ballot needs.

import { stats, rng } from "../kit/kit.js";

/* ------------------------------------------------------- the documented pairs */

/**
 * Each pair has two versions of one question. same[k] is the option in version B that means the same as option k in
 * version A, so a visitor who picks option k in A and same[k] in B has not changed their mind. Wordings of the two
 * referendum questions are quoted from the Electoral Commission's reports; the disease problem is paraphrased from
 * Tversky and Kahneman (1981), problems 1 and 2.
 */
export const PAIRS = [
  {
    id: "eu", title: "EU membership (2015-16)", about: "the EU referendum question",
    A: { label: "As in the Bill", text: "Should the United Kingdom remain a member of the European Union?", options: ["Yes", "No"] },
    B: { label: "As recommended and used", text: "Should the United Kingdom remain a member of the European Union or leave the European Union?", options: ["Remain a member of the European Union", "Leave the European Union"] },
    same: [0, 1],
    option1: "remain",
    record: "The European Union Referendum Bill (May 2015) asked the first version with Yes and No. The Electoral Commission's assessment (September 2015) heard concerns that it encouraged voters to consider remaining more favourably, and recommended the second, which was used on 23 June 2016. Its focus groups and interviews found no evidence that the wording changed participants' voting preferences; the concern was neutrality and trust in the result.",
  },
  {
    id: "scot", title: "Scottish independence (2013-14)", about: "the Scottish independence question",
    A: { label: "As proposed", text: "Do you agree that Scotland should be an independent country?", options: ["Yes", "No"] },
    B: { label: "As recommended", text: "Should Scotland be an independent country?", options: ["Yes", "No"] },
    same: [0, 1],
    option1: "independence",
    record: "The Scottish Government proposed the first version. The Electoral Commission (January 2013) found it plain and easy to understand but not neutral, because ‘Do you agree…?’ could lead people towards voting yes, and recommended the second.",
  },
  {
    id: "disease", title: "Disease problem (1981)", about: "Tversky and Kahneman's disease problem",
    intro: "A disease is expected to kill 600 people. Two programmes are proposed, and the estimates of what they would do are exact.",
    A: { label: "Lives saved", text: "Which programme do you favour?", options: ["Programme A: 200 people will be saved.", "Programme B: a one-in-three chance that all 600 are saved, and a two-in-three chance that nobody is saved."] },
    B: { label: "Lives lost", text: "Which programme do you favour?", options: ["Programme C: 400 people will die.", "Programme D: a one-in-three chance that nobody dies, and a two-in-three chance that all 600 die."] },
    same: [0, 1],
    option1: "the certain programme",
    published: { A: { share: 0.72, n: 152 }, B: { share: 0.22, n: 155 } },
    record: "In Tversky and Kahneman's experiment different groups saw the two versions. With lives saved, 72% of 152 respondents chose the certain programme; with lives lost, 22% of 155 did (78% chose the gamble). The outcomes are identical; only the description changed. The wording here is paraphrased.",
  },
];

/** Order of the two versions from a uniform random number: "AB" or "BA". */
export const orderFrom = (u) => (u < 0.5 ? "AB" : "BA");

/** Did the visitor change their mind? answers: { A: option index, B: option index }. */
export function flipped(pair, answers) {
  if (![0, 1].includes(answers.A) || ![0, 1].includes(answers.B)) throw new Error("both versions need an answer");
  return pair.same[answers.A] !== answers.B;
}

/* ------------------------------------------------------- normal distribution */

/** Inverse of the standard normal distribution function (Acklam's rational approximation, relative error below 1.2e-9). */
export function normalInv(p) {
  if (!(p > 0 && p < 1)) return p === 0 ? -Infinity : p === 1 ? Infinity : NaN;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  let x;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  else if (p <= 1 - lo) { const q = p - 0.5, r = q * q; x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
  else { const q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  return x;
}

const Phi = (x) => (x === Infinity ? 1 : x === -Infinity ? 0 : stats.normalCdf(x));

/**
 * P(X <= h, Y <= k) for standard normals with correlation rho, as the integral of phi(x) Phi((k - rho x) / sqrt(1 - rho^2))
 * from -infinity to h, by Simpson's rule on 2,000 intervals from -10 (the tail below -10 is under 1e-23).
 */
export function bvn(h, k, rho) {
  if (rho >= 1 - 1e-12) return Phi(Math.min(h, k));
  if (rho <= -1 + 1e-12) return Math.max(0, Phi(h) + Phi(k) - 1);
  const top = Math.min(h, 10);
  if (top <= -10) return 0;
  const m = 2000, a = -10, w = (top - a) / m, sq = Math.sqrt(1 - rho * rho);
  const f = (x) => stats.normalPdf(x) * Phi((k - rho * x) / sq);
  let s = f(a) + f(top);
  for (let i = 1; i < m; i++) s += (i % 2 ? 4 : 2) * f(a + i * w);
  return Math.min(1, Math.max(0, (s * w) / 3));
}

/* ------------------------------------------------------------ the electorate */

/**
 * The model. Voter i has attitude a_i ~ N(mu, 1). Asked version A they choose option 1 when a_i + s/2 + e > 0; asked
 * version B, when a_i - s/2 + e > 0, with a fresh answer noise e ~ N(0, tau^2) each time. s is the framing shift
 * between the versions, in units of the spread of attitudes.
 */
export const sigmaOf = (tau) => Math.sqrt(1 + tau * tau);

/** mu that gives a share p0 for option 1 under a neutral wording (s = 0). */
export const muFor = (p0, tau) => normalInv(p0) * sigmaOf(tau);

/** Expected shares choosing option 1 under each version. */
export function shares({ mu, s, tau }) {
  const sg = sigmaOf(tau);
  return { pA: Phi((mu + s / 2) / sg), pB: Phi((mu - s / 2) / sg) };
}

/**
 * Share of voters whose two answers differ when both versions are answered independently:
 * Phi(u) + Phi(v) - 2 Phi2(u, v; rho), u = (mu + s/2) / sigma, v = (mu - s/2) / sigma, rho = 1 / sigma^2
 * (the two answers share the attitude, not the noise).
 */
export function flipRate({ mu, s, tau }) {
  const sg = sigmaOf(tau), u = (mu + s / 2) / sg, v = (mu - s / 2) / sg;
  return Math.max(0, Phi(u) + Phi(v) - 2 * bvn(u, v, 1 / (sg * sg)));
}

/**
 * What a within-person design measures when a share `pull` of second answers simply repeat the first: the flip rate
 * falls to (1 - pull) times the independent rate, and each version's pooled share moves towards the other's by
 * pull x (pA - pB) / 2, so the measured gap is (1 - pull)(pA - pB).
 */
export function withinExpected(params, pull) {
  const { pA, pB } = shares(params);
  return { pA: pA - (pull * (pA - pB)) / 2, pB: pB + (pull * (pA - pB)) / 2, flip: (1 - pull) * flipRate(params), gap: (1 - pull) * (pA - pB) };
}

/** Framing shift and neutral share that reproduce two published shares (pA, pB) at a given answer noise. */
export function matchShares(pA, pB, tau) {
  const sg = sigmaOf(tau), u = normalInv(pA), v = normalInv(pB);
  return { s: (u - v) * sg, mu: ((u + v) / 2) * sg, p0: Phi((u + v) / 2) };
}

/**
 * The slider settings nearest to Tversky and Kahneman's 72% and 22% at a given answer noise: neutral support rounded
 * to whole per cent and framing sensitivity to the slider's step of 0.05. At the largest noise the slider allows (1.5)
 * the sensitivity needed is 1.355 x sqrt(3.25) = 2.44, inside the slider's range of 0 to 3.
 */
export function tkPreset(tau) {
  const m = matchShares(0.72, 0.22, tau);
  return { p0: Math.round(m.p0 * 100) / 100, s: Math.round(m.s * 20) / 20, exact: m };
}

/**
 * Simulate an electorate of n voters, as a generator that yields every 5,000 voters. design "split": each voter
 * answers one version, chosen by a fair coin. design "within": each voter answers both, in random order; the second
 * answer repeats the first with probability pull, otherwise it is given afresh. Returns the counts.
 */
export function* simulate({ n, mu, s, tau, pull = 0, design = "split", seed = 1 }) {
  const r = rng(seed);
  const c = { n, design, nA: 0, yesA: 0, nB: 0, yesB: 0, both: { yy: 0, yn: 0, ny: 0, nn: 0 }, flips: 0 };
  for (let i = 0; i < n; i++) {
    const a = r.normal(mu, 1);
    const answer = (shift) => (a + shift + (tau > 0 ? r.normal(0, tau) : 0) > 0 ? 1 : 0);
    if (design === "split") {
      if (r() < 0.5) { c.nA++; c.yesA += answer(s / 2); } else { c.nB++; c.yesB += answer(-s / 2); }
    } else {
      const aFirst = r() < 0.5;
      const first = answer(aFirst ? s / 2 : -s / 2);
      const second = r() < pull ? first : answer(aFirst ? -s / 2 : s / 2);
      const yA = aFirst ? first : second, yB = aFirst ? second : first;
      c.nA++; c.nB++; c.yesA += yA; c.yesB += yB;
      c.both[yA ? (yB ? "yy" : "yn") : (yB ? "ny" : "nn")]++;
      if (yA !== yB) c.flips++;
    }
    if (i % 5000 === 4999) yield i + 1;
  }
  return c;
}

/* ------------------------------------------------------------------ tests */

const Z = 1.959963984540054;
const twoSided = (z) => 2 * (1 - Phi(Math.abs(z)));

/** Two independent samples: difference in shares with a 95% interval, and the pooled z-test. */
export function twoProportion(xA, nA, xB, nB) {
  if (!(nA > 0 && nB > 0)) return { error: "both versions need respondents" };
  const pA = xA / nA, pB = xB / nB, d = pA - pB;
  const se = Math.sqrt((pA * (1 - pA)) / nA + (pB * (1 - pB)) / nB);
  const pp = (xA + xB) / (nA + nB);
  const se0 = Math.sqrt(pp * (1 - pp) * (1 / nA + 1 / nB));
  const z = se0 > 0 ? d / se0 : 0;
  return { pA, pB, diff: d, lo: d - Z * se, hi: d + Z * se, z, p: se0 > 0 ? twoSided(z) : 1 };
}

/** The same voters answering both: McNemar's test on the discordant pairs (b: option 1 only under A; c: only under B). */
export function mcnemar(b, c, n) {
  if (!(n > 0)) return { error: "no respondents" };
  const d = (b - c) / n;
  const se = Math.sqrt(Math.max(0, (b + c) / n - d * d) / n);
  const z = b + c > 0 ? (b - c) / Math.sqrt(b + c) : 0;
  return { diff: d, lo: d - Z * se, hi: d + Z * se, z, p: b + c > 0 ? twoSided(z) : 1 };
}

/**
 * Respondents needed for each version of a split ballot to detect pA versus pB with a two-sided test at level alpha
 * and the given power: (z_{a/2} sqrt(2 pbar (1 - pbar)) + z_b sqrt(pA(1 - pA) + pB(1 - pB)))^2 / (pA - pB)^2.
 */
export function sampleSize(pA, pB, { alpha = 0.05, power = 0.8 } = {}) {
  if (!(pA !== pB)) return Infinity;
  const za = normalInv(1 - alpha / 2), zb = normalInv(power), pbar = (pA + pB) / 2;
  const n = (za * Math.sqrt(2 * pbar * (1 - pbar)) + zb * Math.sqrt(pA * (1 - pA) + pB * (1 - pB))) ** 2 / (pA - pB) ** 2;
  return Math.ceil(n);
}

/** Which version's majority, if any, differs: "A" wins option 1 and B does not, or the reverse, or "same". */
export function majorityFlip(pA, pB) {
  const wa = pA > 0.5 ? 1 : pA < 0.5 ? 0 : 0.5, wb = pB > 0.5 ? 1 : pB < 0.5 ? 0 : 0.5;
  if (wa === wb) return "same";
  return wa === 0.5 || wb === 0.5 ? "tie" : "differs";
}
