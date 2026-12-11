import test from "node:test";
import assert from "node:assert/strict";
import { rng, stats } from "../kit/kit.js";
import { AFF } from "./data.js";
import {
  readInt, assetValue, decodeRaces, decode, rowsFor, electionRows, wilson, winRate, byDecile, byCharges,
  absorb, run, fitModel, design, direction, tCrit, OTHER, INDEPENDENT,
} from "./logic.js";

const close = (a, b, tol = 1e-9, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} is not within ${tol} of ${b}`);
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const pack = (v, chars) => Array.from({ length: chars }, (_, k) => B64[Math.floor(v / 64 ** (chars - 1 - k)) % 64]).join("");
const E = decode(AFF);

/* ---------- decoding, worked by hand ---------- */

test("base-64 integers and asset codes decode as the data script packs them", () => {
  assert.equal(readInt("AB", 0, 2), 1);
  assert.equal(readInt("BA", 0, 2), 64);
  assert.equal(readInt("//", 0, 2), 4095);
  assert.throws(() => readInt("A*", 0, 2));
  assert.equal(assetValue(0), 0);
  close(assetValue(1), 1000, 1e-9);
  close(assetValue(2047), 10 ** 10.5, 1e-3 * 10 ** 10.5);
  // Code for Rs 19,25,000 (the median record): 1 + round((log10(1925000) - 3) / 7.5 * 2046) = 897.
  const code = 1 + Math.round(((Math.log10(1925000) - 3) / 7.5) * 2046);
  assert.equal(code, 897);
  assert.ok(Math.abs(assetValue(code) / 1925000 - 1) < 0.0043);
});

test("a hand-packed race decodes to the same fields", () => {
  // SC seat, 7 candidates, effective number 2.35 (47 / 20), previous winner party 3, two records follow.
  const header = (1 << 22) | (7 << 15) | (47 << 7) | 3;
  const c1 = (897 << 13) | (2 << 8) | (3 << 2) | 0; // won, two pending charges, party 3
  const c2 = (0 << 13) | (31 << 8) | (INDEPENDENT << 2) | 3; // under Rs 1,000, 31 or more charges, independent, fourth or lower
  const s = pack(header, 4) + pack(2, 2) + pack(c1, 4) + pack(c2, 4);
  const [race] = decodeRaces(s);
  assert.deepEqual([race.type, race.nCand, race.enop, race.prevParty], [1, 7, 2.35, 3]);
  assert.deepEqual(race.cands.map((c) => [c.code, c.crim, c.party, c.group]), [[897, 2, 3, 0], [0, 31, INDEPENDENT, 3]]);
  // "No previous result" is 127.
  assert.equal(decodeRaces(pack((0 << 22) | (2 << 15) | (40 << 7) | 127, 4) + pack(0, 2))[0].prevParty, null);
  assert.throws(() => decodeRaces(s.slice(0, -1)));
});

/* ---------- weights, ranks and rates on a tiny election ---------- */

function tiny() {
  // Two races. Results list 2 winners, 2 seconds, 1 third, 3 fourth-or-lower; the records hold 2, 1, 1, 2.
  const race = (cands, prev = null) => ({ type: 0, nCand: 4, enop: 2, prevParty: prev, cands });
  const c = (assets, crim, party, group) => ({ code: assets, assets: assetValue(assets), crim, party, group });
  return {
    idx: 0, prevSame: true, groupsAll: [2, 2, 1, 3], groupsRec: [2, 1, 1, 2],
    races: [race([c(1500, 0, 0, 0), c(900, 1, 1, 1), c(10, 0, OTHER, 3)], 0), race([c(1500, 3, 1, 0), c(900, 0, 0, 2), c(10, 0, INDEPENDENT, 3)], 0)],
  };
}

test("weights are the official count per record in each finishing group, and mid-ranks share ties", () => {
  const rows = electionRows(tiny());
  assert.deepEqual(rows.map((r) => r.w), [1, 2, 1.5, 1, 1, 1.5]);
  // Sorted by assets: the two code-10 records (weight 1.5 each, 3 of the total 8) take 0 to 3 -> mid 1.5 / 8 = 18.75;
  // the code-900 records (2 + 1) take 3 to 6 -> 4.5 / 8 = 56.25; the code-1500 records (1 + 1) take 6 to 8 -> 87.5.
  assert.deepEqual(rows.map((r) => r.pct), [87.5, 56.25, 18.75, 87.5, 56.25, 18.75]);
  assert.deepEqual(rows.map((r) => r.decile), [9, 6, 2, 9, 6, 2]);
  // Sitting party: the race's previous winner was party 0.
  assert.deepEqual(rows.map((r) => r.sitting), [1, 0, 0, 0, 1, 0]);
  // Unweighted: every weight 1.
  assert.deepEqual(electionRows(tiny(), { weighted: false }).map((r) => r.w), [1, 1, 1, 1, 1, 1]);
  // Weighted win rate: winners weigh 2 of the total 8.
  close(winRate(rows).rate, 2 / 8);
});

test("Wilson intervals match the textbook values and handle the edges", () => {
  const [lo, hi] = wilson(0.5, 100);
  close(lo, 0.4038, 5e-5); close(hi, 0.5962, 5e-5);
  const [l0, h0] = wilson(0, 10);
  assert.equal(l0, 0); close(h0, 0.2775, 5e-5);
  assert.ok(wilson(0.3, 0).every(Number.isNaN));
  // Kish effective size with equal weights is n.
  const r = winRate([{ w: 2, win: 1 }, { w: 2, win: 0 }, { w: 2, win: 0 }, { w: 2, win: 0 }]);
  close(r.neff, 4); close(r.rate, 0.25);
  assert.ok(Number.isNaN(winRate([]).rate));
});

/* ---------- the regression against independent code ---------- */

function synthetic(seed, { direct = 0, nElections = 1, races = 120, nStates = 1 } = {}) {
  // Wealth makes a big-party nomination likelier; big-party candidates win more; wealth itself adds `direct`.
  const r = rng(seed), rows = [];
  for (let e = 0; e < nElections; e++) for (let k = 0; k < races; k++) {
    const n = r.int(3, 7);
    const cands = Array.from({ length: n }, () => {
      const pct = r.uniform(0, 100);
      const big = r.bool(0.1 + 0.6 * (pct / 100)) ? 1 : 0;
      return { pct, big, crim: r.bool(0.2) ? 1 : 0, score: 2.5 * big + direct * (pct / 10) + r.normal(0, 1) };
    });
    const best = cands.reduce((a, b) => (b.score > a.score ? b : a));
    for (const c of cands) rows.push({ e, state: `S${e % nStates}`, race: e * 1000 + k, win: c === best ? 1 : 0, w: 1, pct: c.pct, crim: c.crim, party: c.big ? 0 : 1, type: k % 3, nCand: n, enop: 2 + (k % 4) / 2, sitting: 0, prevKnown: 1 });
  }
  return rows;
}

test("with no controls and one election the model is ordinary least squares, coefficient for coefficient", () => {
  const rows = synthetic(3);
  const m = run(fitModel(rows, []));
  const ref = stats.ols(rows.map((r) => [r.pct / 10, r.crim]), rows.map((r) => r.win));
  close(m.wealth.b, ref.beta[1], 1e-10);
  close(m.charge.b, ref.beta[2], 1e-10);
});

test("party fixed effects equal explicit party dummies, and seat type and competitiveness enter as columns", () => {
  const rows = synthetic(5, { nElections: 2 });
  const m = run(fitModel(rows, ["party", "seat", "compet"]));
  // Explicit design: election 1 dummy, party x election dummies (one left out), seat dummies, log n, enop.
  const groups = [...new Set(rows.map((r) => r.e * 64 + r.party))].slice(1);
  const X = rows.map((r) => [r.pct / 10, r.crim, ...groups.map((g) => (r.e * 64 + r.party === g ? 1 : 0)), r.type === 1 ? 1 : 0, r.type === 2 ? 1 : 0, Math.log(r.nCand), r.enop]);
  const ref = stats.ols(X, rows.map((r) => r.win));
  close(m.wealth.b, ref.beta[1], 1e-9);
  close(m.charge.b, ref.beta[2], 1e-9);
});

test("race fixed effects with party fixed effects (two-way, by alternating projections) match explicit dummies", () => {
  const rows = synthetic(8, { races: 40 });
  const m = run(fitModel(rows, ["party", "race"]));
  const raceIds = [...new Set(rows.map((r) => r.race))].slice(1);
  const X = rows.map((r) => [r.pct / 10, r.crim, r.party, ...raceIds.map((id) => (r.race === id ? 1 : 0))]);
  const ref = stats.ols(X, rows.map((r) => r.win));
  close(m.wealth.b, ref.beta[1], 1e-7);
  close(m.charge.b, ref.beta[2], 1e-7);
  assert.ok(m.sweeps > 1);
});

test("cluster-robust standard errors match a direct sandwich computation", () => {
  const rows = synthetic(11, { races: 60 });
  const m = run(fitModel(rows, []));
  // Direct: X = [1, wealth, charge], V = (X'X)^-1 (sum_g X_g' e_g e_g' X_g) (X'X)^-1 * G / (G - 1).
  const X = rows.map((r) => [1, r.pct / 10, r.crim]);
  const y = rows.map((r) => r.win);
  const ref = stats.ols(X.map((x) => x.slice(1)), y);
  const XtX = [0, 1, 2].map((a) => [0, 1, 2].map((b) => X.reduce((s, x) => s + x[a] * x[b], 0)));
  const inv = (M) => { // 3x3 inverse by cofactors, independent of the kit
    const [a, b, c] = M[0], [d, e, f] = M[1], [g, h, i] = M[2];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
    return [[A, -(b * i - c * h), b * f - c * e], [B, a * i - c * g, -(a * f - c * d)], [C, -(a * h - b * g), a * e - b * d]].map((r) => r.map((v) => v / det));
  };
  const Ai = inv(XtX);
  const S = new Map();
  rows.forEach((r, k) => { const s = S.get(r.race) || [0, 0, 0]; for (let j = 0; j < 3; j++) s[j] += X[k][j] * ref.residuals[k]; S.set(r.race, s); });
  const Bm = [0, 1, 2].map((a) => [0, 1, 2].map((b) => [...S.values()].reduce((t, s) => t + s[a] * s[b], 0)));
  const mm = (P, Q) => P.map((row) => Q[0].map((_, j) => row.reduce((t, v, k) => t + v * Q[k][j], 0)));
  const V = mm(mm(Ai, Bm), Ai);
  const G = S.size;
  close(m.wealth.se, Math.sqrt((V[1][1] * G) / (G - 1)), 1e-10);
  close(m.charge.se, Math.sqrt((V[2][2] * G) / (G - 1)), 1e-10);
  assert.equal(m.cluster, "race");
  close(m.wealth.hi - m.wealth.b, tCrit(G - 1) * m.wealth.se, 1e-12);
});

test("clustering by state: a direct sandwich over states, t on G - 1 degrees of freedom, and too few states refused", () => {
  const rows = synthetic(12, { nElections: 24, races: 15, nStates: 12 });
  const m = run(fitModel(rows, [], { cluster: "state" }));
  // Direct: one dummy per election (the baselines), wealth and charge; residuals from that regression.
  const elections = [...new Set(rows.map((r) => r.e))];
  const X = rows.map((r) => [r.pct / 10, r.crim, ...elections.slice(1).map((e) => (r.e === e ? 1 : 0))]);
  const ref = stats.ols(X, rows.map((r) => r.win));
  close(m.wealth.b, ref.beta[1], 1e-10);
  // Frisch-Waugh: the wealth and charge columns with each election's mean removed carry the sandwich.
  const demean = (f) => { const s = new Map(), c = new Map(); rows.forEach((r) => { s.set(r.e, (s.get(r.e) || 0) + f(r)); c.set(r.e, (c.get(r.e) || 0) + 1); }); return rows.map((r) => f(r) - s.get(r.e) / c.get(r.e)); };
  const xw = demean((r) => r.pct / 10), xc = demean((r) => r.crim);
  const A = [[0, 0], [0, 0]];
  rows.forEach((_, k) => { A[0][0] += xw[k] * xw[k]; A[0][1] += xw[k] * xc[k]; A[1][1] += xc[k] * xc[k]; });
  A[1][0] = A[0][1];
  const det = A[0][0] * A[1][1] - A[0][1] ** 2;
  const Ai = [[A[1][1] / det, -A[0][1] / det], [-A[0][1] / det, A[0][0] / det]];
  const S = new Map();
  rows.forEach((r, k) => { const s = S.get(r.state) || [0, 0]; s[0] += xw[k] * ref.residuals[k]; s[1] += xc[k] * ref.residuals[k]; S.set(r.state, s); });
  const Bm = [0, 1].map((a) => [0, 1].map((b) => [...S.values()].reduce((t, s) => t + s[a] * s[b], 0)));
  const mm = (P, Q) => P.map((row) => Q[0].map((_, j) => row.reduce((t, v, k) => t + v * Q[k][j], 0)));
  const V = mm(mm(Ai, Bm), Ai);
  const G = S.size;
  assert.equal(G, 12);
  assert.equal(m.clusters, 12);
  close(m.wealth.se, Math.sqrt((V[0][0] * G) / (G - 1)), 1e-10);
  close(m.charge.se, Math.sqrt((V[1][1] * G) / (G - 1)), 1e-10);
  close(m.charge.hi - m.charge.b, tCrit(11) * m.charge.se, 1e-12);
  assert.match(run(fitModel(synthetic(12, { nElections: 9, races: 15, nStates: 9 }), [], { cluster: "state" })).error, /Only 9 states/);
});

test("Student's t critical values match the tables", () => {
  // 97.5% points: df 9 2.262157, df 11 2.200985, df 30 2.042272, df 120 1.979930 (standard tables, to 6 places).
  close(tCrit(9), 2.262157, 2e-5);
  close(tCrit(11), 2.200985, 1e-5);
  close(tCrit(30), 2.042272, 1e-6);
  close(tCrit(120), 1.979930, 1e-6);
  close(tCrit(1e9), 1.959964, 1e-6);
  assert.ok(Number.isNaN(tCrit(0)));
});

test("when party settles every result the model says so instead of printing an interval of 0 to 0", () => {
  // Every race has exactly one big-party candidate, and that candidate always wins.
  const r = rng(31), rows = [];
  for (let k = 0; k < 40; k++) for (let j = 0; j < 4; j++) rows.push({ e: 0, state: "S", race: k, win: j === 0 ? 1 : 0, w: 1, pct: r.uniform(0, 100), crim: r.bool(0.3) ? 1 : 0, party: j === 0 ? 0 : 1, type: 0, nCand: 4, enop: 2, sitting: 0, prevKnown: 1 });
  assert.match(run(fitModel(rows, ["party"])).error, /already settled/);
  assert.ok(!run(fitModel(rows, [])).error);
  // The real case: Sikkim 2009, where the Sikkim Democratic Front won all 32 seats.
  const sk = E.find((e) => e.label === "Sikkim 2009");
  assert.deepEqual([sk.seats, sk.parties.find((p) => p[0] === "SDF")?.[1]], [32, 32]);
  assert.match(run(fitModel(electionRows(sk), ["party", "sitting", "seat", "compet"])).error, /already settled/);
  assert.match(run(fitModel(electionRows(sk), ["party", "sitting", "race"])).error, /already settled/);
  assert.ok(!run(fitModel(electionRows(sk), [])).error);
});

test("the decomposition is exact: the contributions add up to the change from the baseline", () => {
  for (const ctl of [["party"], ["party", "seat", "compet"], ["party", "race"]]) {
    const m = run(fitModel(synthetic(13, { nElections: 2, races: 50 }), ctl));
    const sumW = m.decomposition.reduce((s, d) => s + d.wealth, 0);
    const sumC = m.decomposition.reduce((s, d) => s + d.charge, 0);
    close(m.base.wealth - m.wealth.b, sumW, 1e-9, ctl.join("+"));
    close(m.base.charge - m.charge.b, sumC, 1e-9, ctl.join("+"));
  }
});

test("known truth: wealth that works only through party nomination shows a raw link that party controls remove", () => {
  const rows = synthetic(21, { races: 1500 });
  const raw = run(fitModel(rows, []));
  const ctl = run(fitModel(rows, ["party"]));
  assert.equal(direction(raw.wealth), "positive");
  assert.ok(Math.abs(ctl.wealth.b) < 0.003, `controlled ${ctl.wealth.b}`);
  assert.equal(direction(ctl.wealth), "unclear");
  // The party component carries the whole difference.
  const party = ctl.decomposition.find((d) => d.part === "party");
  close(party.wealth, raw.wealth.b - ctl.wealth.b, 1e-9);
  // And with a real direct effect the controlled estimate stays positive.
  const real = run(fitModel(synthetic(22, { races: 1500, direct: 0.25 }), ["party"]));
  assert.equal(direction(real.wealth), "positive");
});

test("fixed-effect absorption: one factor in one sweep, two factors to convergence, and edges", () => {
  const w = [1, 1, 2, 2];
  const r1 = run(absorb([[1, 3, 5, 9]], w, [[0, 0, 1, 1]]));
  assert.deepEqual([...r1.cols[0]], [-1, 1, -2, 2]);
  assert.equal(r1.sweeps, 1);
  assert.equal(run(absorb([[1, 2]], [1, 1], [])).sweeps, 0);
  assert.match(run(fitModel(synthetic(1).slice(0, 20), [])).error, /at least 30/);
  const same = synthetic(2).map((r) => ({ ...r, win: 0 }));
  assert.match(run(fitModel(same, [])).error, /same result/);
  const noCharge = synthetic(2).map((r) => ({ ...r, crim: 0 }));
  assert.match(run(fitModel(noCharge, [])).error, /pending charge/);
  // Seat type and competitiveness are dropped from the design when races are compared only within themselves.
  assert.deepEqual(design(synthetic(2), ["seat", "compet", "race"]).names, ["wealth", "charge"]);
  assert.equal(direction({ lo: NaN, hi: 1 }), "unknown");
});

/* ---------- the bundled data, against the source ---------- */

test("the bundle has 55 elections and 61,282 records, and the official seat counts the data script checked", () => {
  assert.equal(E.length, 55);
  assert.equal(E.reduce((s, e) => s + e.races.reduce((t, r) => t + r.cands.length, 0), 0), 61282);
  const seats = (label, party) => { const e = E.find((x) => x.label === label); return [e.seats, e.parties.find((p) => p[0] === party)?.[1]]; };
  // Election Commission of India results, through the Trivedi Centre's data.
  assert.deepEqual(seats("Uttar Pradesh 2012", "SP"), [403, 224]);
  assert.deepEqual(seats("Delhi 2015", "AAAP"), [70, 67]);
  assert.deepEqual(["RJD", "JD(U)", "BJP"].map((p) => seats("Bihar 2015", p)[1]), [80, 71, 53]);
  for (const e of E) {
    // One winner per contested race in the official count; records never exceed the official count.
    assert.equal(e.groupsAll[0], e.seats - e.unopposed, e.label);
    assert.equal(e.races.length, e.seats - e.unopposed, e.label);
    e.groupsRec.forEach((n, g) => assert.ok(n <= e.groupsAll[g], `${e.label} group ${g}`));
    assert.ok(e.races.every((r) => r.cands.filter((c) => c.group === 0).length <= 1), e.label);
    assert.ok(sumRec(e) >= 0.5 * e.groupsAll.reduce((a, b) => a + b, 0), `${e.label} coverage`);
  }
  assert.equal(AFF.excluded.length, 7);
});
const sumRec = (e) => e.groupsRec.reduce((a, b) => a + b, 0);

/* ---------- the finding ---------- */

test("the finding: across all 55 elections, the richest tenth wins 31.7% and the poorest 0.5%; party absorbs most of the link", () => {
  const rows = rowsFor(E);
  const d = byDecile(rows);
  close(d[9].rate, 0.317, 0.0005);
  close(d[0].rate, 0.005, 0.0005);
  close(winRate(rows).rate, 0.0915, 0.0005);
  const c = byCharges(rows);
  close(c[0].rate, 0.075, 0.0005);
  close(c[3].rate, 0.297, 0.0005);
  const raw = run(fitModel(rows, []));
  const all = run(fitModel(rows, ["party", "sitting", "seat", "compet"]));
  close(raw.wealth.b * 100, 3.00, 0.005);
  close(all.wealth.b * 100, 0.52, 0.005);
  close(raw.charge.b * 100, 5.81, 0.005);
  close(all.charge.b * 100, 2.27, 0.005);
  const party = all.decomposition.find((x) => x.part === "party");
  close(party.wealth * 100, 2.28, 0.005);
  close((all.base.wealth - all.wealth.b) * 100, 2.48, 0.005); // "2.28 of the 2.48-point drop" (2.475)
  assert.equal(direction(all.wealth), "positive");
  assert.equal(direction(all.charge), "positive");
  // As the page computes them with every election: errors clustered by the 31 states, and still above zero.
  const st = run(fitModel(rows, ["party", "sitting", "seat", "compet"], { cluster: "state" }));
  assert.equal(st.clusters, 31);
  close(st.wealth.b, all.wealth.b, 1e-12);
  close(st.wealth.lo * 100, 0.37, 0.005);
  close(st.wealth.hi * 100, 0.68, 0.005);
  close(st.charge.lo * 100, 1.15, 0.005);
  close(st.charge.hi * 100, 3.39, 0.005);
  assert.equal(direction(st.wealth), "positive");
  assert.equal(direction(st.charge), "positive");
  const stRaw = run(fitModel(rows, [], { cluster: "state" }));
  close(stRaw.wealth.lo * 100, 2.68, 0.005);
  close(stRaw.charge.lo * 100, 4.39, 0.005);
});
