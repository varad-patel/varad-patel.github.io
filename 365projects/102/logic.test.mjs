import test from "node:test";
import assert from "node:assert/strict";
import { rng, stats } from "../kit/kit.js";
import { VPARTY } from "./data.js";
import { SPEECH } from "./speech.js";
import { DIMENSIONS, measurable, dalton, measure, band, trend, tCrit, words, phrases, restrict, piPlugin, piLeaveOut, piShuffled, STOP } from "./logic.js";

// Party names are stored once per country; put them back into each election's rows.
for (const c of VPARTY.countries) for (const e of c.elections) for (const p of e.parties) if (typeof p[0] === "number") p[0] = c.names[p[0]];
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const P = (name, vote, x, seat = vote) => ({ name, vote, seat, x });
const partiesOf = (e) => e.parties.map((r) => Object.fromEntries(VPARTY.fields.map((k, i) => [k, r[i]])));
const country = (n) => VPARTY.countries.find((c) => c.name === n);
const yearOf = (e) => Number(e.date.slice(0, 4));

test("Dalton's index: hand-computed cases and its two bounds", () => {
  close(dalton([0, 10], [1, 1]), 10);          // weight split equally between the two ends
  close(dalton([4, 4, 4], [5, 3, 2]), 0);       // everyone at one point
  // Positions 2 and 8 with weights 0.6 and 0.4: mean 4.4, weighted variance 8.64, PI = 10 sqrt(8.64 / 25).
  close(dalton([2, 8], [60, 40]), 10 * Math.sqrt(8.64 / 25));
  close(dalton([2, 8], [60, 40]), 2 * Math.sqrt(8.64)); // twice the weighted standard deviation
  // Weights need not sum to one: only their proportions matter.
  close(dalton([1, 5, 9], [10, 20, 30]), dalton([1, 5, 9], [1, 2, 3]));
  assert.ok(Number.isNaN(dalton([], [])));
  assert.ok(Number.isNaN(dalton([1, 2], [0, 0])));
});

test("the five measures on a three-party example", () => {
  const ps = [P("A", 50, 2, 60), P("B", 30, 8, 40), P("C", 20, 5, 0)];
  close(measure("dalton", ps), dalton([2, 8, 5], [50, 30, 20]));
  close(measure("seats", ps), dalton([2, 8], [60, 40])); // C has no seats
  close(measure("equal", ps), dalton([2, 8, 5], [1, 1, 1]));
  close(measure("top2", ps), 6);
  close(measure("range", ps), 6);
  assert.ok(Number.isNaN(measure("dalton", [P("A", 50, 2)])));
  assert.ok(Number.isNaN(measure("seats", [P("A", 50, 2, 100), P("B", 50, 8, 0)])));
  assert.throws(() => measure("nope", ps));
});

test("positions are stretched to 0-10 and small parties can be dropped", () => {
  const raw = [{ name: "A", vote: 40, seat: 50, econ: 6, immig: 0 }, { name: "B", vote: 3, seat: 0, econ: 3, immig: 2 }, { name: "C", vote: 30, seat: 30, econ: null, immig: 4 }];
  const e = measurable(raw, "econ");
  assert.deepEqual(e.map((p) => [p.name, p.x]), [["A", 10], ["B", 5]]);
  assert.deepEqual(measurable(raw, "immig").map((p) => p.x), [0, 5, 10]);
  assert.deepEqual(measurable(raw, "econ", { minVote: 5 }).map((p) => p.name), ["A"]);
  assert.equal(DIMENSIONS.econ.max, 6);
});

test("measurement band: no uncertainty gives a point, uncertainty widens it, and it is seeded", () => {
  const sure = [{ name: "A", vote: 50, econ: 1, econSd: 0 }, { name: "B", vote: 50, econ: 5, econSd: 0 }].map((p) => ({ ...p, x: (p.econ * 10) / 6 }));
  const [a, b] = band("dalton", sure, "econ");
  close(a, measure("dalton", sure)); close(b, measure("dalton", sure));
  const unsure = sure.map((p) => ({ ...p, econSd: 0.5 }));
  const [c, d] = band("dalton", unsure, "econ");
  assert.ok(c < measure("dalton", unsure) && d > measure("dalton", unsure));
  assert.deepEqual(band("dalton", unsure, "econ"), [c, d]);
});

test("trend: hand-computed slope, the t table, and computed verdicts", () => {
  // y = 1 + 0.05 x exactly: 0.5 per decade with zero standard error.
  const t = trend([[2000, 101], [2004, 101.2], [2008, 101.4], [2012, 101.6]]);
  close(t.perDecade, 0.5, 1e-9); assert.equal(t.verdict, "rises");
  assert.equal(trend([[1, 3], [2, 1], [3, 3], [4, 1], [5, 3]]).verdict, "no clear trend");
  assert.equal(trend([[1, 1], [2, 2], [3, 3]]).verdict, "too few");
  assert.equal(trend([[1, 9], [2, 7.1], [3, 4.9], [4, 3.2], [5, 1]]).verdict, "falls");
  close(tCrit(10), 2.228); close(tCrit(1), 12.706); close(tCrit(30), 2.042); close(tCrit(200), 1.96);
});

test("text: words, two-word phrases and the stop list", () => {
  assert.deepEqual(words("The hon. Member's question [Interruption.] is about co-operation, isn't it?"), ["question", "cooperation"]);
  assert.deepEqual(phrases("National Health Service waiting lists", "bigram"), ["national health", "health service", "service waiting", "waiting lists"]);
  assert.deepEqual(phrases("the cost of living", "word"), ["cost", "living"]);
  assert.deepEqual(phrases("of the", "bigram"), []);
  assert.equal(STOP.size, 172 + 19); // Snowball's 174 words less two duplicates once apostrophes go ("its", "were"), plus 19 forms of address
});

test("hand-computed: plug-in 0.625 and leave-out 8/15 on two speakers per party", () => {
  const sp = [
    { party: "R", counts: new Map([["a", 2]]) }, { party: "R", counts: new Map([["a", 1], ["b", 1]]) },
    { party: "D", counts: new Map([["b", 2]]) }, { party: "D", counts: new Map([["a", 1], ["b", 1]]) },
  ];
  const s = restrict(sp);
  assert.deepEqual(s.map((x) => x.m), [2, 2, 2, 2]);
  close(piPlugin(s), 0.625);
  close(piLeaveOut(s), 8 / 15);
  // A phrase used by one speaker only is dropped first.
  const solo = restrict([...sp, { party: "R", counts: new Map([["c", 5]]) }]);
  assert.equal(solo.length, 4);
  assert.throws(() => piLeaveOut([...s, { party: "R", counts: new Map([["z", 1]]), m: 1 }]));
});

// Speakers drawn from known phrase probabilities: the target pi can be computed exactly from GST's equation (3).
function world(qR, qD, nPer, m, seed) {
  const r = rng(seed);
  const draw = (q) => { const c = new Map(); for (let t = 0; t < m; t++) { let u = r(), j = 0; while (u > q[j] && j < q.length - 1) { u -= q[j]; j++; } c.set(`p${j}`, (c.get(`p${j}`) || 0) + 1); } return c; };
  return [...Array.from({ length: nPer }, () => ({ party: "R", counts: draw(qR) })), ...Array.from({ length: nPer }, () => ({ party: "D", counts: draw(qD) }))];
}
const truePi = (qR, qD) => stats.sum(qR.map((a, j) => { const rho = a / (a + qD[j]); return 0.5 * a * rho + 0.5 * qD[j] * (1 - rho); }));

test("known truth: with identical parties the plug-in is biased upwards and the leave-out is not", () => {
  const J = 1500, q = Array.from({ length: J }, (_, j) => 1 / (j + 1));
  const Z = stats.sum(q), qn = q.map((v) => v / Z);
  close(truePi(qn, qn), 0.5, 1e-12);
  const lo = [], pl = [];
  for (let s = 1; s <= 8; s++) {
    const sp = restrict(world(qn, qn, 30, 100, s));
    lo.push(piLeaveOut(sp)); pl.push(piPlugin(sp));
  }
  assert.ok(stats.mean(pl) > 0.52, `plug-in ${stats.mean(pl)}`);
  close(stats.mean(lo), 0.5, 0.006);
});

test("known truth: with partisan phrases the leave-out estimate is close to the true value", () => {
  const J = 120;
  const qR = Array.from({ length: J }, (_, j) => (j < 20 ? 3 : 1)), qD = Array.from({ length: J }, (_, j) => (j >= 100 ? 3 : 1));
  const nR = stats.sum(qR), nD = stats.sum(qD);
  const a = qR.map((v) => v / nR), b = qD.map((v) => v / nD);
  const target = truePi(a, b);
  assert.ok(target > 0.55 && target < 0.6);
  const lo = [1, 2, 3, 4, 5].map((s) => piLeaveOut(restrict(world(a, b, 60, 400, 50 + s))));
  close(stats.mean(lo), target, 0.006);
  // Shuffling the labels removes the partisanship.
  const sp = restrict(world(a, b, 60, 400, 99));
  close(piShuffled(sp, { times: 6, seed: 4 }).mean, 0.5, 0.01);
});

test("data: V-Party anchors and coverage", () => {
  assert.equal(VPARTY.countries.length, 128);
  const uk = country("United Kingdom");
  const e17 = partiesOf(uk.elections.find((e) => e.date === "2017-06-08"));
  const con = e17.find((p) => p.name === "Conservatives"), lab = e17.find((p) => p.name === "Labour");
  assert.deepEqual([con.vote, con.seat, lab.vote], [42.5, 48.9, 40]);
  for (const c of VPARTY.countries) {
    assert.ok(c.elections.length >= 3, c.name);
    for (const e of c.elections) {
      const ps = partiesOf(e);
      assert.ok(ps.filter((p) => Number.isFinite(p.econ)).length >= 2, `${c.name} ${e.date}`);
      for (const p of ps) {
        if (Number.isFinite(p.econ)) assert.ok(p.econ >= 0 && p.econ <= 6);
        if (Number.isFinite(p.immig)) assert.ok(p.immig >= 0 && p.immig <= 4);
      }
    }
  }
});

test("the finding: the UK's economic polarisation fell to its low in 2001 and peaked in 2019, with no clear linear trend", () => {
  const uk = country("United Kingdom");
  const series = uk.elections.map((e) => [yearOf(e), measure("dalton", measurable(partiesOf(e), "econ"))]);
  const at = (y) => series.find((s) => s[0] === y)[1];
  assert.equal(at(1983).toFixed(2), "4.21");
  assert.equal(at(2001).toFixed(2), "1.63");
  assert.equal(at(2019).toFixed(2), "5.56");
  assert.equal(Math.min(...series.map((s) => s[1])), at(2001));
  assert.equal(Math.max(...series.map((s) => s[1])), at(2019));
  assert.equal(series.length, 13);
  const t = trend(series);
  assert.equal(t.verdict, "no clear trend");
  // On immigration the same elections show a rise.
  assert.equal(trend(uk.elections.map((e) => [yearOf(e), measure("dalton", measurable(partiesOf(e), "immig"))])).verdict, "rises");
});

test("data: the speech series", () => {
  assert.equal(SPEECH.first, 2005);
  assert.equal(SPEECH.years.length, 21);
  for (const y of SPEECH.years) for (const k of ["word", "bigram"]) {
    const r = y[k];
    assert.ok(r.plugin >= r.leaveOut, `${y.year} ${k}`);
    assert.ok(Math.abs(r.shuffled - 0.5) < 0.01, `${y.year} ${k}`);
    assert.ok(r.lab >= 50 && r.con >= 50);
  }
  // 12 calendar days a year; in 2006 and 2008 one of them (11 and 10 September) has no chamber debate, as the page says.
  assert.equal(SPEECH.daysPerYear, 12);
  assert.deepEqual(SPEECH.years.filter((y) => y.days !== 12).map((y) => [y.year, y.days]), [[2006, 11], [2008, 11]]);
  // Rebuilt for the review from fresh Hansard downloads with a separate Python tokeniser (2005, 2006, 2008, 2022 all agree).
  const at = (y) => SPEECH.years.find((r) => r.year === y).bigram;
  assert.deepEqual([at(2005).plugin, at(2005).leaveOut, at(2006).leaveOut, at(2008).leaveOut], [0.57239, 0.52566, 0.52082, 0.53465]);
});

test("the finding, speech: leave-out partisanship of two-word phrases 0.526 in 2005, 0.558 at its 2022 high, plug-in 0.04 to 0.06 above", () => {
  const ys = SPEECH.years, at = (y) => ys.find((r) => r.year === y).bigram;
  assert.equal(at(2005).leaveOut.toFixed(3), "0.526");
  assert.equal(at(2022).leaveOut.toFixed(3), "0.558");
  assert.equal(Math.max(...ys.map((r) => r.bigram.leaveOut)), at(2022).leaveOut);
  const t = trend(ys.map((r) => [r.year + 0.5, r.bigram.leaveOut]));
  assert.equal(t.verdict, "rises");
  assert.equal(t.lo.toFixed(3), "0.004");
  assert.equal(t.hi.toFixed(3), "0.015");
  const gaps = ys.map((r) => r.bigram.plugin - r.bigram.leaveOut);
  assert.equal(Math.min(...gaps).toFixed(2), "0.04");
  assert.equal(Math.max(...gaps).toFixed(2), "0.06");
});

test("agrees with an independent Python implementation run on the raw downloads (vparty.RData, Hansard cache)", () => {
  // Python (pandas, unrounded V-Party positions): Dalton's index 4.2088 (1983), 1.6305 (2001), 5.5633 (2019); trend
  // per decade 0.2162 with 95% interval -0.262 to 0.6945 (scipy linregress, t quantile 2.201 for 11 df).
  const uk = country("United Kingdom");
  const series = uk.elections.map((e) => [Number(e.date.slice(0, 4)) + (Number(e.date.slice(5, 7)) - 1) / 12, measure("dalton", measurable(partiesOf(e), "econ"))]);
  const at = (y) => series.find((s) => Math.floor(s[0]) === y)[1];
  close(at(1983), 4.2088, 0.002); close(at(2001), 1.6305, 0.002); close(at(2019), 5.5633, 0.002);
  const t = trend(series);
  close(t.perDecade, 0.2162, 0.002); close(t.lo, -0.262, 0.003); close(t.hi, 0.6945, 0.003);
  // The 2022 two-word-phrase estimates, rebuilt from the Hansard downloads with a separately written tokeniser.
  const y22 = SPEECH.years.find((r) => r.year === 2022).bigram;
  assert.deepEqual([y22.plugin, y22.leaveOut, y22.lab, y22.con], [0.60523, 0.55775, 166, 262]);
});
