import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import { SPID } from "./data.js";
import {
  decode, eligible, yearsByState, cumulative, span, logisticShape, normalShape, profile, nelderMead, fitCurve, fitPolicy,
  neighbourGap, neighbourTest, riskSet, logit, logitYearEffects, eventHistory, LN81,
} from "./logic.js";

const close = (a, b, tol = 1e-9, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} is not within ${tol} of ${b}`);
const D = decode(SPID);
const P = (id) => D.policies.find((p) => p.id === id);
const S = (code) => D.states.find((s) => s.code === code).i;

/* ---------- the bundled data, against the source ---------- */

test("SPID v1.2 as bundled: 724 policies, 17,823 adoptions, and the source's own figures", () => {
  assert.equal(D.policies.length, 724);
  assert.equal(D.policies.reduce((s, p) => s + p.adoptions.length, 0), 17823);
  assert.equal(D.states.length, 50);
  const lot = P("gambling_lottery_adoptio");
  assert.equal(lot.adoptions.length, 44);
  assert.equal(lot.source.name, "Caughey-Warshaw");
  const ys = yearsByState(lot, 50);
  assert.equal(ys[S("NH")], 1964);
  assert.equal(ys[S("NY")], 1967);
  assert.equal(ys[S("WY")], 2013);
  assert.equal(ys[S("AL")], null);
  const ab = yearsByState(P("aboldeapen"), 50);
  assert.equal(ab[S("AK")], 1957);
  assert.equal(ab[S("ME")], 1887);
  // Walker's policies leave out Alaska and Hawaii (SPID documentation), so they are not in the denominator.
  const oaa = P("oldagea");
  assert.equal(oaa.source.noAKHI, true);
  assert.equal(eligible(oaa, D.states).length, 48);
  assert.equal(eligible(lot, D.states).length, 50);
  assert.equal(oaa.adoptions.filter((a) => a.year === 1936).length, 40);
});

test("neighbours from the Census county adjacency file: the expected counts and no Four Corners contacts", () => {
  const nb = (c) => D.states[S(c)].neighbours.map((i) => D.states[i].code);
  assert.equal(nb("MO").length, 8);
  assert.equal(nb("TN").length, 8);
  assert.deepEqual(nb("ME"), ["NH"]);
  assert.deepEqual(nb("AK"), []);
  assert.deepEqual(nb("HI"), []);
  assert.ok(!nb("AZ").includes("CO") && !nb("NM").includes("UT"));
  assert.ok(nb("MI").includes("IL"), "Michigan and Illinois share a boundary in Lake Michigan");
  assert.equal(D.states.reduce((s, x) => s + x.neighbours.length, 0) / 2, 108);
});

/* ---------- curves, worked by hand ---------- */

test("cumulative counts and the closed-form ceiling", () => {
  const p = { adoptions: [{ state: 0, year: 2000 }, { state: 1, year: 2000 }, { state: 2, year: 2003 }] };
  assert.deepEqual(cumulative(p, 1999, 2003).map((c) => [c.year, c.count, c.fresh]), [[1999, 0, 0], [2000, 2, 2], [2001, 2, 0], [2002, 2, 0], [2003, 3, 1]]);
  assert.deepEqual(span(p), { first: 2000, last: 2003 });
  // With shape g = 1/2 everywhere and y = 1, 2, 3, the best K is sum(y g) / sum(g^2) = 3 / 0.75 = 4, error 2.
  const pts = [{ t: 0, y: 1 }, { t: 1, y: 2 }, { t: 2, y: 3 }];
  const r = profile(pts, () => 0.5, 0, 0, 0, 100);
  close(r.K, 4); close(r.sse, 2);
  // Clipped to [5, 100]: K = 5, error (1-2.5)^2 + (2-2.5)^2 + (3-2.5)^2 = 2.75.
  const c = profile(pts, () => 0.5, 0, 0, 5, 100);
  close(c.K, 5); close(c.sse, 2.75);
  close(logisticShape(1980, 0.3, 1980), 0.5);
  close(normalShape(1980, 1980, 4), 0.5, 1e-7);
  close(LN81, 4.394449154672439);
});

test("Nelder-Mead finds the minimum of a curved valley", () => {
  const f = ([x, y]) => (1 - x) ** 2 + 100 * (y - x * x) ** 2;
  const r = nelderMead(f, [-1.2, 1], [0.1, 0.1], { iters: 4000, tol: 1e-14 });
  close(r.x[0], 1, 1e-4); close(r.x[1], 1, 1e-4);
});

function exactLogistic(K, r, t0, from, to) {
  return Array.from({ length: to - from + 1 }, (_, i) => ({ t: from + i, y: K / (1 + Math.exp(-r * (from + i - t0))) }));
}

test("the logistic fit recovers exact parameters from every one of its starting points", () => {
  for (const [K, r, t0] of [[40, 0.3, 1980], [25, 0.08, 1950], [48, 1.5, 1993]]) {
    const pts = exactLogistic(K, r, t0, t0 - 25, t0 + 25);
    const f = fitCurve(pts, "logistic", { kMin: 0, kMax: 50 });
    close(f.K, K, 1e-3, "K"); close(f.r, r, 1e-4, "r"); close(f.t0, t0, 1e-3, "t0");
    assert.ok(f.sse < 1e-6);
    assert.equal(f.agree, f.starts, "every start reaches the best fit");
    close(f.width, LN81 / r, 1e-3);
  }
});

test("on noisy data the fit matches an independent dense grid search", () => {
  const g = rng(7);
  const pts = exactLogistic(35, 0.2, 1975, 1950, 2000).map((p) => ({ t: p.t, y: Math.round(p.y + g.normal(0, 1)) }));
  const f = fitCurve(pts, "logistic", { kMin: Math.max(...pts.map((p) => p.y)), kMax: 50 });
  // Independent: a dense grid over r and t0 with K by least squares, clipped, written separately here.
  let best = Infinity;
  for (let r = 0.1; r <= 0.4; r += 0.0005) for (let t0 = 1965; t0 <= 1985; t0 += 0.02) {
    let a = 0, b = 0;
    for (const p of pts) { const s = 1 / (1 + Math.exp(-r * (p.t - t0))); a += s * p.y; b += s * s; }
    const K = Math.min(50, Math.max(Math.max(...pts.map((p) => p.y)), a / b));
    let e = 0; for (const p of pts) e += (p.y - K / (1 + Math.exp(-r * (p.t - t0)))) ** 2;
    if (e < best) best = e;
  }
  assert.ok(f.sse <= best + 1e-9, `fit ${f.sse} vs grid ${best}`);
  assert.ok(f.sse > best - 0.05, "the grid gets close to the same minimum");
});

test("the cumulative normal fit recovers its parameters too", () => {
  const pts = Array.from({ length: 41 }, (_, i) => ({ t: 1960 + i, y: 30 * normalShape(1960 + i, 1978, 5) }));
  const f = fitCurve(pts, "normal", { kMin: 0, kMax: 50 });
  close(f.K, 30, 1e-3); close(f.mu, 1978, 1e-3); close(f.sigma, 5, 1e-3);
});

test("fitPolicy refuses too few adopters and a policy that arrived at once", () => {
  assert.match(fitPolicy({ source: { noAKHI: false }, adoptions: [{ state: 0, year: 1990 }, { state: 1, year: 1991 }, { state: 2, year: 1995 }] }, D.states).error, /at least 4/);
  assert.match(fitPolicy({ source: { noAKHI: false }, adoptions: [0, 1, 2, 3, 4].map((s) => ({ state: s, year: 1990 + (s % 2) })) }, D.states).error, /two years/);
});

/* ---------- neighbours ---------- */

test("the neighbour gap on a line of four states, by hand", () => {
  // States 0-1-2-3 in a line. 0 adopts 2000, 1 adopts 2001, 3 adopts 2003, 2 never.
  const nb = [[1], [0, 2], [1, 3], [2]];
  const years = [2000, 2001, null, 2003];
  // 2000: at risk 0,1,2,3, all shares 0 -> adopter 0 has 0, mean 0.
  // 2001: at risk 1,2,3: shares 1/2, 0, 0 -> adopter 1 has 0.5, mean 1/6.
  // 2003: at risk 2,3: state 2 has 1/2 (state 1 adopted), state 3 has 0 -> adopter 3 has 0, mean 1/4.
  const g = neighbourGap(years, [0, 1, 2, 3], nb);
  assert.equal(g.events, 3);
  close(g.adopters, (0 + 0.5 + 0) / 3);
  close(g.atRisk, (0 + 1 / 6 + 1 / 4) / 3);
  close(g.gap, (0.5 - 1 / 6 - 1 / 4) / 3);
});

test("the permutation test: clustered adoption gives a small p, a shuffle of the same years does not on average", () => {
  const lot = P("gambling_lottery_adoptio");
  const t = neighbourTest(lot, D.states, { perms: 499, seed: 1 });
  assert.ok(t.p < 0.01);
  assert.ok(t.p >= 1 / 500);
  // Random geography: give the same adoption years to random states; across 20 such policies the p-values average about a half.
  const r = rng(5);
  let sum = 0;
  for (let k = 0; k < 20; k++) {
    const states = r.shuffle(D.states.map((s) => s.i));
    const fake = { source: { noAKHI: false }, adoptions: lot.adoptions.map((a, i) => ({ state: states[i], year: a.year })) };
    sum += neighbourTest(fake, D.states, { perms: 199, seed: k }).p;
  }
  assert.ok(sum / 20 > 0.3 && sum / 20 < 0.7, `mean p ${sum / 20}`);
  assert.match(neighbourTest({ source: { noAKHI: false }, adoptions: [{ state: S("AK"), year: 1990 }, { state: S("HI"), year: 1991 }] }, D.states).error, /Fewer than three/);
});

/* ---------- event history ---------- */

test("logit with one binary covariate reproduces the log odds ratio of the 2x2 table and its standard error", () => {
  // x = 0: 30 events of 100; x = 1: 45 of 60. beta = ln((45/15) / (30/70)), se = sqrt(1/30 + 1/70 + 1/45 + 1/15).
  const X = [], y = [];
  for (let i = 0; i < 100; i++) { X.push([1, 0]); y.push(i < 30 ? 1 : 0); }
  for (let i = 0; i < 60; i++) { X.push([1, 1]); y.push(i < 45 ? 1 : 0); }
  const f = logit(X, y);
  close(f.beta[0], Math.log(30 / 70), 1e-8);
  close(f.beta[1], Math.log((45 / 15) / (30 / 70)), 1e-8);
  close(f.se[1], Math.sqrt(1 / 30 + 1 / 70 + 1 / 45 + 1 / 15), 1e-8);
});

test("year effects by the Schur step equal a logit with explicit year dummies", () => {
  const g = rng(3), rows = [];
  for (let t = 0; t < 8; t++) for (let i = 0; i < 40; i++) {
    const x = g.uniform(0, 1);
    rows.push({ year: t, x, y: g.bool(1 / (1 + Math.exp(-(-2 + 0.3 * t + 1.2 * x)))) ? 1 : 0 });
  }
  const a = logitYearEffects(rows);
  const years = [...new Set(rows.map((r) => r.year))].sort((p, q) => p - q);
  const b = logit(rows.map((r) => [...years.map((t) => (r.year === t ? 1 : 0)), r.x]), rows.map((r) => r.y));
  close(a.beta, b.beta.at(-1), 1e-7);
  close(a.se, b.se.at(-1), 1e-7);
  // A year with no adoption carries no information and is dropped.
  const extra = [...rows, ...Array.from({ length: 30 }, () => ({ year: 99, x: g.uniform(0, 1), y: 0 }))];
  close(logitYearEffects(extra).beta, a.beta, 1e-9);
  assert.equal(logitYearEffects(extra).years, 8);
});

test("the risk set: each state until it adopts, with its neighbours' prior adoptions", () => {
  const lot = P("gambling_lottery_adoptio");
  const { rows, first, last } = riskSet(lot, D.states);
  assert.deepEqual([first, last], [1964, 2013]);
  // New Hampshire is at risk only in 1964, adopting with no neighbour before it.
  const nh = rows.filter((r) => r.state === S("NH"));
  assert.deepEqual(nh.map((r) => [r.year, r.y, r.x]), [[1964, 1, 0]]);
  // Vermont adopts in 1978; in 1978 its neighbours NH (1964), NY (1967) and MA (1972) had all adopted.
  const vt = rows.filter((r) => r.state === S("VT"));
  assert.equal(vt.at(-1).year, 1978); assert.equal(vt.at(-1).y, 1); close(vt.at(-1).x, 1);
  // Alabama never adopts: at risk every year from 1964 to 2013.
  assert.equal(rows.filter((r) => r.state === S("AL")).length, 50);
  assert.ok(!rows.some((r) => r.state === S("AK") || r.state === S("HI")));
  assert.match(eventHistory({ source: { noAKHI: false }, adoptions: [1, 2, 3].map((k) => ({ state: S(["NY", "PA", "OH"][k - 1]), year: 1990 + k })) }, D.states).error, /at least 5/);
});

/* ---------- the finding ---------- */

test("the finding: state lotteries fit an S-curve and a no-diffusion curve equally well; the neighbour tests point to diffusion", () => {
  const lot = P("gambling_lottery_adoptio");
  const f = fitPolicy(lot, D.states);
  close(f.logistic.t0, 1984.35, 0.005);
  close(f.logistic.width, 29.1, 0.05);
  close(f.logistic.K, 44, 1e-6);
  close(f.logistic.r2, 0.985, 0.0005);
  close(f.normal.r2, 0.983, 0.0005);
  const nt = neighbourTest(lot, D.states);
  close(nt.adopters, 0.457, 0.0005);
  close(nt.atRisk, 0.313, 0.0005);
  close(nt.p, 1 / 2000, 1e-12);
  const eh = eventHistory(lot, D.states, { time: "year" });
  close(eh.or, 10.2, 0.05);
  assert.ok(eh.p < 0.001);
  // The contrast: old-age assistance, 40 of 48 states in 1936, the year after the federal Social Security Act.
  const oaa = neighbourTest(P("oldagea"), D.states);
  close(oaa.gap, -0.002, 0.0005);
  assert.ok(oaa.p > 0.5);
});
