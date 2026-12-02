import test from "node:test";
import assert from "node:assert/strict";
import { SPEECHES } from "./data.js";
import { STOP, tokens, isContent, readQuery, logOdds, distinctive, rateInterval, unpackCounts, prepare, termRates, termZ, topicsOf, singleWords, suggest, MAX_QUERY } from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test("the tokeniser: lower case, accents and apostrophes, letters only", () => {
  assert.deepEqual(tokens("The Government’s two-child limit"), ["the", "government", "two", "child", "limit"]);
  assert.deepEqual(tokens("Don't stop COVID-19 cafés"), ["dont", "stop", "covid", "cafes"]);
  assert.deepEqual(tokens("   "), []);
  assert.deepEqual(tokens("2025 £5bn"), ["bn"]);
  assert.ok(STOP.has("the") && STOP.has("would") && !STOP.has("housing"));
  assert.ok(isContent("nhs") && !isContent("a") && !isContent("and"));
});

test("reading the search box, with a message for every refusal", () => {
  assert.deepEqual(readQuery("Cost of Living"), { term: "cost of living", error: null });
  assert.deepEqual(readQuery("  NHS  "), { term: "nhs", error: null });
  assert.match(readQuery("").error, /Type a word/);
  assert.match(readQuery("the").error, /common words/);
  assert.match(readQuery("the cost").error, /starts and ends with a content word/);
  assert.match(readQuery("one two three four").error, /up to 3 words/);
  assert.match(readQuery("2025").error, /needs letters/);
  assert.match(readQuery("x".repeat(MAX_QUERY + 1)).error, /60 characters/);
  // Markup is read as letters: "<b>housing</b>" is the phrase "b housing b", which starts with a one-letter word.
  assert.match(readQuery("<b>housing</b>").error, /starts and ends with a content word/);
});

test("log-odds with an informative Dirichlet prior, by hand", () => {
  // yA = 10 of 1000, yB = 5 of 2000, alpha = 1, alpha0 = 100:
  // delta = ln(11 / 1089) - ln(6 / 2094) = -4.595120 - (-5.855072) = 1.259952; var = 1/11 + 1/6 = 0.257576; z = 2.482570
  const r = logOdds(10, 1000, 5, 2000, 1, 100);
  close(r.delta, Math.log(11 / 1089) - Math.log(6 / 2094), 1e-12);
  close(r.delta, 1.259952, 1e-6);
  close(r.variance, 1 / 11 + 1 / 6, 1e-12);
  close(r.z, 2.48257, 1e-5);
  // Equal rates and equal counts give zero.
  close(logOdds(5, 1000, 5, 1000, 0.5, 50).z, 0, 1e-12);
  // Symmetry: swapping the groups changes the sign.
  close(logOdds(3, 500, 9, 800, 1, 100).z, -logOdds(9, 800, 3, 500, 1, 100).z, 1e-12);
});

test("distinctive words rank by z, and a word used only by one group comes first for it", () => {
  // Three words; group 0 uses word 2 a lot more.
  const counts = [[100, 100, 60], [100, 100, 5]];
  const totals = [1000, 1000];
  const d = distinctive(counts, totals, 0, { alpha0: 100, k: 3 });
  assert.equal(d.top[0].w, 2);
  assert.ok(d.top[0].z > 1.96);
  assert.equal(d.bottom.length, 3);
  assert.ok(d.bottom[0].z <= d.top[2].z);
});

test("the Poisson score interval solves (c - lambda)^2 = z^2 lambda", () => {
  const z = 1.959964;
  for (const c of [0, 1, 4, 30, 1000]) {
    const r = rateInterval(c, 10000, 10000);
    close(r.rate, c, 1e-12);
    for (const l of [r.lo, r.hi]) close((c - l) ** 2, z * z * l, 1e-8 * Math.max(1, c));
    assert.ok(r.lo <= c && c <= r.hi);
  }
  // c = 4: 1.5555 to 10.2859 (per the same number of words).
  const r4 = rateInterval(4, 10000, 10000);
  close(r4.lo, 1.555522, 1e-5); close(r4.hi, 10.285937, 1e-5);
  assert.ok(Number.isNaN(rateInterval(1, 0).rate));
});

test("counts unpack from base 36, empty for zero", () => {
  assert.deepEqual(unpackCounts("a,,z,10"), [10, 0, 35, 36]);
});

/* ---------- the real data ---------- */

const P = prepare(SPEECHES);
const words = P.totals.reduce((s, x) => s + x, 0);

test("the module is consistent: every count has its term, and the groups add up", () => {
  assert.equal(P.terms.length, SPEECHES.words + SPEECHES.phrases);
  assert.equal(new Set(P.terms).size, P.terms.length);
  assert.ok(P.groups.length >= 4);
  assert.equal(SPEECHES.groups.reduce((s, g) => s + g.speeches, 0), SPEECHES.counts.speeches);
  assert.equal(SPEECHES.days, 158);
  // Every term is something the search box can read back to itself.
  for (const t of P.terms.slice(0, 3000)) assert.equal(readQuery(t).term, t, t);
  // Terms are ordered from most used.
  const tot = (k) => P.counts.reduce((s, c) => s + c[k], 0);
  for (let k = 1; k < 500; k++) assert.ok(tot(k - 1) >= tot(k));
  for (const t of SPEECHES.examples) assert.ok(P.index.has(t), t);
});

test("rates, intervals and z-scores for a searched term", () => {
  const k = P.index.get("housing");
  const r = termRates(P, k);
  const total = r.reduce((s, x) => s + x.count, 0);
  for (const x of r) {
    close(x.rate, (x.count / x.words) * 10000, 1e-9);
    assert.ok(x.lo <= x.rate && x.rate <= x.hi);
    if (x.count) close(x.ratio, (x.count / x.words) / ((total - x.count) / (words - x.words)), 1e-9);
  }
  const z = termZ(P, k);
  assert.equal(z.length, P.groups.length);
  assert.ok(z.every(Number.isFinite));
  assert.deepEqual(suggest(P, "housin").slice(0, 1), ["housing"]);
  const sw = singleWords(P);
  assert.ok(sw.idx.every((i) => !P.terms[i].includes(" ")));
  assert.ok(topicsOf(P, P.index.get(SPEECHES.topics.words[0][0])).some((t) => t.topic === 0));
});

test("the finding: tax and child poverty by party, and the tax and budget topic", () => {
  const rate = (term, party) => termRates(P, P.index.get(term)).find((r) => r.name === party);
  const conTax = rate("tax", "Conservative"), labTax = rate("tax", "Labour");
  assert.equal(conTax.rate.toFixed(1), "11.8");
  assert.equal(labTax.rate.toFixed(1), "2.9");
  assert.equal(Math.round(conTax.rate / labTax.rate), 4);
  const g = P.groups.indexOf("Conservative");
  assert.equal(P.speakers.get(P.index.get("tax"))[g], 107);
  assert.equal(SPEECHES.groups[g].speakers, 118);
  const topic = SPEECHES.topics.words.findIndex((w) => w.slice(0, 2).join(" ") === "tax budget");
  assert.ok(topic >= 0);
  assert.equal((SPEECHES.topics.share[g][topic] * 100).toFixed(1), "16.5");
  assert.equal((SPEECHES.topics.share[P.groups.indexOf("Labour")][topic] * 100).toFixed(1), "7.5");
  const snp = rate("child poverty", "Scottish National Party"), lab = rate("child poverty", "Labour"), con = rate("child poverty", "Conservative");
  assert.equal(snp.rate.toFixed(1), "4.4");
  assert.equal(lab.rate.toFixed(1), "1.1");
  assert.equal(con.rate.toFixed(2), "0.15");
  assert.ok(snp.rate / lab.rate > 3.5 && snp.rate / lab.rate < 4);
  assert.equal(SPEECHES.topics.k, 10);
  assert.deepEqual(SPEECHES.topics.table.map((r) => r[0]), [10, 15, 20, 25, 30]);
  assert.equal(SPEECHES.examples[0], "tax");
  // Quoted in How it works and in the search box's hint.
  assert.deepEqual([SPEECHES.words, SPEECHES.phrases, SPEECHES.settings.MAX_PHRASES, STOP.size], [6969, 871, 1000, 151]);
});

test("the data agree with the source's own figures", () => {
  // Hansard API calendar: 158 Commons sitting days in 2025, from 6 January to 18 December.
  assert.equal(SPEECHES.days, 158);
  assert.deepEqual([SPEECHES.from, SPEECHES.to], ["2025-01-06", "2025-12-18"]);
  // Hansard, 17 November 2025, the Home Secretary (Shabana Mahmood): "on a path that runs through other safe countries.
  // Nearly 40% come on small boats and over perilous channel crossings, but a roughly equal proportion come legally"
  // (checked against the downloaded report). Excerpts are chosen at random with a fixed seed; this is the module's
  // "small boats" excerpt for Labour.
  const ex = P.excerpts.get(P.index.get("small boats")).find((e) => P.groups[e.g] === "Labour");
  assert.deepEqual([ex.before, ex.match, ex.after, ex.name, ex.date], ["safe countries. Nearly 40% come on", "small boats", "and over perilous channel crossings, but", "Shabana Mahmood", "2025-11-17"]);
  // Every excerpt, as printed, contains the term it is filed under (a dash can join it to the next word).
  for (const [k, list] of P.excerpts) for (const e of list) assert.ok(tokens(e.match).join(" ").includes(P.terms[k]), e.match);
  // Recounted from a separate download of the 2025 Commons Chamber reports and the Members API (review, 2 December 2026):
  // "tax" 2,519 times in 2,141,040 Conservative words and 1,781 in 6,200,175 Labour words; "child poverty" 66 times by
  // SNP MPs (149,879 words) and 699 by Labour MPs.
  const use = (term, party) => { const r = termRates(P, P.index.get(term)).find((x) => x.name === party); return [r.count, r.words]; };
  assert.deepEqual([use("tax", "Conservative"), use("tax", "Labour")], [[2519, 2141040], [1781, 6200175]]);
  assert.deepEqual([use("child poverty", "Scottish National Party"), use("child poverty", "Labour")], [[66, 149879], [699, 6200175]]);
  // The chair's words are left out: 5,424 contributions attributed to the Speaker, a Deputy Speaker or a chairman.
  assert.equal(SPEECHES.counts.chair, 5424);
  assert.equal(SPEECHES.counts.contributions, 72062);
});
