import test from "node:test";
import assert from "node:assert/strict";
import { DATA } from "./data.js";
import {
  INDICES, PARTS, leavesOf, electoralFormula, componentFormula, highLevel, formula, decodePair, unpack,
  rankRange, rangeGap, scaleYear, pairGaps, disagreement, valueAtPercentile, sideToExplain, explainGap,
} from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const world = unpack(DATA);
const Y = (year) => world.years.indexOf(year);
const country = (name) => world.countries.find((c) => c.name === name);
const ALL = INDICES.map((i) => i.key);

test("the data module decodes to the source's own figures (V-Dem v16, LIED, BMR, WGI 2026 update)", () => {
  const sg = country("Singapore"), dk = country("Denmark"), hu = country("Hungary"), ml = country("Mali"), ind = country("India");
  // V-Dem v16 country-year file, 2020.
  assert.equal(sg.v.pdi[Y(2020)], 0.107);
  assert.equal(sg.v.gdi[Y(2020)], 0.349);
  assert.equal(sg.v.locelec[Y(2020)], 0);
  assert.equal(sg.v.cspart[Y(2020)], 0.368);
  assert.equal(sg.v.edi[Y(2020)], 0.402);
  assert.equal(dk.v.edi[Y(2020)], 0.915);
  assert.equal(dk.v.ldi[Y(2020)], 0.882);
  // e_lexical_index and e_boix_regime as reproduced in V-Dem v16.
  assert.equal(ind.v.lied[Y(2020)], 6);
  assert.equal(ind.v.bmr[Y(2020)], 1);
  assert.equal(ml.v.lied[Y(2020)], 0);
  assert.equal(ml.v.bmr[Y(2020)], 0);
  // WGI Voice and Accountability estimates: 0.1658977 (Hungary 2020), 1.7000327 (Denmark 2020), -0.0857292 (Singapore 1996), kept to three decimals.
  assert.equal(hu.v.wgi[Y(2020)], 0.166);
  assert.equal(dk.v.wgi[Y(2020)], 1.7);
  assert.equal(sg.v.wgi[Y(1996)], -0.086);
  // WGI was published every other year before 2002, BMR ends in 2020 and LIED in 2024.
  assert.equal(dk.v.wgi[Y(1997)], null);
  assert.equal(dk.v.bmr[Y(2021)], null);
  assert.equal(dk.v.lied[Y(2024)], 6);
  assert.equal(dk.v.lied[Y(2025)], null);
});

test("every value in the module decodes inside its index's range", () => {
  const limits = { lied: [0, 6], bmr: [0, 1], wgi: [-3, 3] };
  for (const c of world.countries) for (const [key, vals] of Object.entries(c.v)) for (const v of vals) {
    if (v == null) continue;
    const [lo, hi] = limits[key] || [0, 1];
    assert.ok(v >= lo && v <= hi, `${c.name} ${key} ${v}`);
  }
  assert.equal(world.countries.length, DATA.countries.length);
  assert.ok(world.countries.length >= 175);
  assert.throws(() => decodePair("!#", 0, DATA.alphabet));
  assert.equal(decodePair("!!", 0, DATA.alphabet), null);
  assert.equal(decodePair("#$", 0, DATA.alphabet), 1);
  assert.equal(decodePair("$#", 0, DATA.alphabet), 91);
});

test("V-Dem's aggregation formulas, by hand", () => {
  const p = { elecoff: 1, frefair: 0.8, frassoc: 0.6, suffr: 1, freexp: 0.5 };
  // MPI = 1 * .8 * .6 * 1 * .5 = .24; API = 1/8 + .8/4 + .6/4 + 1/8 + .5/4 = .725; EDI = .5 (.24 + .725) = .4825
  close(electoralFormula(p), 0.4825);
  // .25 E^1.585 + .25 C + .5 E^1.585 C with E = .4825, C = .3
  const e = 0.4825 ** 1.585;
  close(highLevel(0.4825, 0.3), 0.25 * e + 0.075 + 0.15 * e);
  close(componentFormula("liberal", { rol: 0.9, jucon: 0.6, legcon: 0 }), 0.5);
  // The participatory component takes the larger of local and regional government.
  close(componentFormula("partip", { cspart: 0.3, dd: 0, locelec: 0.2, regelec: 0.9 }), 0.4);
  close(componentFormula("egal", { eqprotec: 0.3, eqaccess: 0.6, eqdr: 0.9 }), 0.6);
  close(formula("edi", { ...p, rol: 0, jucon: 0, legcon: 0 }), 0.4825);
  // A perfect score on every part gives 1 on every index, and zero suffrage still leaves the additive half.
  const one = Object.fromEntries(Object.keys(PARTS).map((k) => [k, 1]));
  for (const k of ["edi", "ldi", "pdi", "ddi", "gdi"]) close(formula(k, one), 1);
  close(electoralFormula({ ...one, suffr: 0 }), 0.5 * (7 / 8));
  assert.deepEqual(leavesOf("ldi"), ["elecoff", "frefair", "frassoc", "suffr", "freexp", "rol", "jucon", "legcon"]);
  assert.deepEqual(leavesOf("lied"), []);
});

test("the formulas reproduce V-Dem's published scores closely but not exactly (V-Dem computes them from posterior draws)", () => {
  let n = 0, sum = 0;
  for (const c of world.countries) for (let y = 0; y < world.years.length; y++) for (const k of ["edi", "ldi", "pdi", "ddi", "gdi"]) {
    const p = {};
    if (c.v[k][y] == null || leavesOf(k).some((l) => (p[l] = c.v[l][y]) == null)) continue;
    sum += Math.abs(formula(k, p) - c.v[k][y]);
    n++;
  }
  assert.ok(n > 30000, `${n}`);
  // The page quotes the mean absolute difference, 0.008.
  assert.equal((sum / n).toFixed(3), "0.008");
});

test("percentile ranks keep ties as a range", () => {
  const s = [0, 0, 1, 1, 1, 2];
  // Two countries below the value 1 and three on it: 1 spans 33.3 to 83.3, mid-rank 58.3.
  const mid = rankRange(s, 1);
  close(mid.lo, (100 * 2) / 6); close(mid.hi, (100 * 5) / 6); close(mid.mid, (100 * 3.5) / 6);
  const top = rankRange(s, 2);
  close(top.lo, (100 * 5) / 6); close(top.hi, 100);
  const bottom = rankRange(s, 0);
  close(bottom.lo, 0); close(bottom.hi, (100 * 2) / 6); close(bottom.mid, (100 * 1) / 6);
  // A single country is at 0 to 100.
  assert.deepEqual(rankRange([0.4], 0.4), { lo: 0, hi: 100, mid: 50 });
});

test("the gap between two rank ranges is zero when they overlap and signed otherwise", () => {
  assert.equal(rangeGap({ lo: 40, hi: 100 }, { lo: 99, hi: 99.5 }), 0);
  assert.equal(rangeGap({ lo: 60, hi: 61 }, { lo: 20, hi: 21 }), 39);
  assert.equal(rangeGap({ lo: 20, hi: 21 }, { lo: 60, hi: 61 }), -39);
  assert.equal(rangeGap({ lo: 10, hi: 20 }, { lo: 20, hi: 30 }), 0);
});

test("the value at a percentile inverts the mid-rank percentile", () => {
  const s = [0.1, 0.2, 0.3, 0.4];
  // Value i of 4 sits at 100 (i - 0.5) / 4: 12.5, 37.5, 62.5, 87.5.
  close(valueAtPercentile(s, 37.5), 0.2);
  close(valueAtPercentile(s, 50), 0.25);
  close(valueAtPercentile(s, 0), 0.1);
  close(valueAtPercentile(s, 100), 0.4);
  assert.equal(valueAtPercentile([], 50), null);
});

test("which index of a pair is opened up", () => {
  assert.equal(sideToExplain("lied", "edi"), "edi");
  assert.equal(sideToExplain("edi", "wgi"), "edi");
  assert.equal(sideToExplain("edi", "ldi"), "ldi");
  assert.equal(sideToExplain("ldi", "edi"), "ldi");
  assert.equal(sideToExplain("gdi", "pdi"), "pdi");
  assert.equal(sideToExplain("lied", "bmr"), null);
});

// A small made-up world in which one subcomponent causes the whole gap between two indices.
function toyWorld() {
  const countries = Array.from({ length: 21 }, (_, i) => {
    const q = i / 20;
    const v = {};
    for (const k of Object.keys(PARTS)) v[k] = [q];
    v.jucon = [i === 3 ? 1 : q]; // country 3 has unusually strong courts
    const p = Object.fromEntries(Object.keys(PARTS).map((k) => [k, v[k][0]]));
    for (const idx of ["edi", "ldi", "pdi", "ddi", "gdi"]) v[idx] = [formula(idx, p)];
    v.lied = [null]; v.bmr = [null]; v.wgi = [null];
    return { name: `C${i}`, id: `C${i}`, v };
  });
  return { years: [2000], countries };
}

test("Shapley shares add up to the gap closed, and the one unusual part gets it", () => {
  const w = toyWorld();
  const s = scaleYear(w, 0, ["edi", "ldi"]);
  const c = w.countries[3];
  const r = explainGap(s, c, "edi", "ldi");
  assert.equal(r.status, "ok");
  assert.ok(r.gap < 0, "the liberal index ranks country 3 above the electoral index");
  close(r.leaves.reduce((t, l) => t + l.share, 0), r.closedAll, 1e-9);
  const top = r.leaves[0];
  assert.equal(top.key, "jucon", "judicial constraints pull the liberal rank up, so moving them closes the gap");
  assert.ok(Math.abs(top.share) > 0.8 * Math.abs(r.closedAll));
  // Every leaf at its own rank already: no other part matters.
  for (const l of r.leaves.filter((x) => x.key !== "jucon")) assert.ok(Math.abs(l.share) < 1e-6, `${l.key} ${l.share}`);
});

test("agreement and missing parts are reported, not decomposed", () => {
  const w = toyWorld();
  const s = scaleYear(w, 0, ["edi", "ldi"]);
  assert.equal(explainGap(s, w.countries[10], "edi", "ldi").status, "agree");
  w.countries[3].v.legcon = [null];
  const s2 = scaleYear(w, 0, ["edi", "ldi"]);
  const r = explainGap(s2, w.countries[3], "edi", "ldi");
  assert.equal(r.status, "missing");
  assert.equal(r.missing, "legcon");
});

test("the common scale uses only countries rated by every chosen index that has data that year", () => {
  const s2020 = scaleYear(world, Y(2020), ALL);
  assert.equal(s2020.keys.length, 8);
  // 171: Taiwan is rated by all eight (the World Bank lists its WGI rows as "Taiwan, China" without a code).
  assert.equal(s2020.sample.length, 171);
  assert.ok(s2020.sample.some((c) => c.id === "TWN"));
  const s2025 = scaleYear(world, Y(2025), ALL);
  assert.deepEqual(s2025.missing, ["lied", "bmr"]);
  const s1997 = scaleYear(world, Y(1997), ["edi", "wgi"]);
  assert.deepEqual(s1997.keys, ["edi"]);
  // Ranks in a sample of n run from 0 to 100 and the mid-ranks average 50.
  const mids = s2020.sample.map((c) => s2020.rank(c, "edi").mid);
  close(mids.reduce((a, b) => a + b, 0) / mids.length, 50, 1e-9);
});

test("One finding: Singapore in 2020", () => {
  const s = scaleYear(world, Y(2020), ALL);
  const sg = country("Singapore");
  const { ranks, pairs } = pairGaps(s, sg);
  close(ranks.pdi.lo, 100 * 25 / 171); close(ranks.pdi.hi, 100 * 27 / 171);
  close(ranks.gdi.lo, 100 * 85 / 171); close(ranks.gdi.hi, 100 * 87 / 171);
  assert.equal(pairs[0].high, "gdi");
  assert.equal(pairs[0].low, "pdi");
  assert.equal(pairs[0].gap.toFixed(1), "33.9");
  const r = explainGap(s, sg, "gdi", sideToExplain("gdi", "pdi"));
  assert.equal(r.explain, "pdi");
  assert.equal(r.closedAll.toFixed(1), "33.9");
  assert.equal(r.remaining.toFixed(1), "0.0");
  assert.equal(r.leaves[0].key, "locelec");
  assert.equal(r.leaves[0].share.toFixed(1), "15.7");
  // The target is the bottom of the egalitarian range, percentile 49.7 ("about 50" on the page).
  assert.equal(r.target.toFixed(1), "49.7");
  assert.equal(r.leaves[0].actual, 0);
  // Every share, recomputed independently in Python from the V-Dem file with the same definition.
  const shares = Object.fromEntries(r.leaves.map((l) => [l.key, l.share.toFixed(2)]));
  assert.deepEqual(shares, { locelec: "15.67", freexp: "8.55", cspart: "6.56", frassoc: "3.53", regelec: "2.07", elecoff: "1.35", dd: "0.76", suffr: "0.00", frefair: "-4.57" });
  // "How it works": in 2020 the Lexical index's level 6 spans percentile 40 to 100 (39.8 to 100), so Denmark ties with 102 others.
  const dk = scaleYear(world, Y(2020), ALL).rank(country("Denmark"), "lied");
  close(dk.lo, 100 * 68 / 171); assert.equal(dk.hi, 100);
  assert.equal(Math.round(dk.lo), 40);
  assert.equal(s.sorted.lied.filter((v) => v === 6).length, 103);
  // The rest of the finding: across the 171 countries the median largest gap is 13.5 points and 31 exceed 20.
  const d = disagreement(s).map((x) => x.gap).sort((a, b) => a - b);
  assert.equal(d.length, 171);
  assert.equal(d[85].toFixed(1), "13.5");
  assert.equal(d.filter((g) => g > 20).length, 31);
});
