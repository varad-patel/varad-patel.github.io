import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import { ROLLCALLS } from "../data/rollcalls.js";
import {
  MIN_VOTES, decode, periods, selectPeriod, partySizes, voteMatrix, symEigen, svdSteps, finish, positions, orientation,
  scaleSteps, classify, svdClassify, observations, objective, irtSteps, starts, finishIrt, irtClassify, pearson, ranks,
  spearman, disagreements, dimensionVotes, partySummary, findMember, sameMaximum, standardise,
} from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const A = ROLLCALLS.alphabet;
// A packer written separately from the data script's, for hand-made chambers.
const pack = (trits) => { let s = ""; for (let i = 0; i < trits.length; i += 4) s += A[(trits[i] || 0) + 3 * (trits[i + 1] || 0) + 9 * (trits[i + 2] || 0) + 27 * (trits[i + 3] || 0)]; return s; };

/** A hand-made chamber: votes is a list of rows of 1 (yes), -1 (no), 0 (none) or null (not a member). */
function chamber(rows, parties, dates) {
  const m = rows[0].length;
  return {
    id: "test", parties: [...new Set(parties)], votes: (dates || Array.from({ length: m }, (_, j) => `2025-01-${String(1 + (j % 28)).padStart(2, "0")}`)).map((d) => [d, "t", 0, 0]),
    members: rows.map((r, i) => {
      const first = r.findIndex((v) => v !== null), last = r.length - 1 - [...r].reverse().findIndex((v) => v !== null);
      const t = r.slice(first, last + 1).map((v) => (v === 1 ? 1 : v === -1 ? 2 : 0));
      const ps = [...new Set(parties)];
      const firstCast = r.findIndex((v) => v === 1 || v === -1);
      return [`M${i}`, `Place ${i}`, first, last - first + 1, pack(t), [[firstCast, ps.indexOf(parties[i])]]];
    }),
  };
}

/* ---------- decoding ---------- */

test("decoding gives back every vote, the window of membership and the party", () => {
  const rows = [[1, -1, 0, 1, 1], [null, null, -1, -1, 1], [1, 1, 1, null, null]];
  const d = decode(chamber(rows, ["P", "Q", "P"]), A);
  assert.deepEqual([...d.members[0].votes], [1, -1, 0, 1, 1]);
  assert.deepEqual([...d.members[1].votes], [0, 0, -1, -1, 1]);
  assert.equal(d.members[1].first, 2);
  assert.equal(d.members[2].last, 2);
  assert.equal(d.members[1].partyAt(4), "Q");
  const bad = chamber(rows, ["P", "Q", "P"]);
  bad.members[0][4] = "\\" + bad.members[0][4].slice(1);
  assert.throws(() => decode(bad, A), /bad character/);
  bad.members[0][4] = "(";
  assert.throws(() => decode(bad, A), /bad window/);
});

test("a party change is kept from the vote at which it first appears", () => {
  const ch = chamber([[1, 1, -1, -1]], ["P"]);
  ch.parties = ["P", "Q"];
  ch.members[0][5] = [[0, 0], [2, 1]];
  const d = decode(ch, A);
  assert.equal(d.members[0].partyAt(1), "P");
  assert.equal(d.members[0].partyAt(2), "Q");
  const sel = selectPeriod(d, "0000", "9999", 1);
  assert.equal(sel.rows[0].party, "Q");
  assert.deepEqual(sel.rows[0].parties, ["P", "Q"]);
});

test("a period keeps its votes and the members with at least the minimum number of votes in it", () => {
  const dates = ["2024-12-30", "2024-12-31", "2025-01-02", "2025-01-03"];
  const d = decode(chamber([[1, 1, -1, -1], [1, 0, 0, 0], [0, 0, 1, -1]], ["P", "P", "Q"], dates), A);
  const sel = selectPeriod(d, "2025-01-01", "2025-12-31", 2);
  assert.deepEqual(sel.cols, [2, 3]);
  assert.deepEqual(sel.rows.map((r) => r.name), ["M0", "M2"]);
  assert.equal(sel.tooFew, 0);
  const sel2 = selectPeriod(d, "2024-01-01", "2024-12-31", 2);
  assert.deepEqual(sel2.rows.map((r) => r.name), ["M0"]);
  assert.equal(sel2.tooFew, 1);
  assert.equal(sel.rows[0].sat, 2);
  assert.equal(MIN_VOTES, 20);
});

/* ---------- linear algebra ---------- */

test("the small eigen-solver finds known eigenvalues and orthonormal vectors", () => {
  const e = symEigen([[2, 1], [1, 2]]);
  close(e.values[0], 3, 1e-12); close(e.values[1], 1, 1e-12);
  close(Math.abs(e.vectors[0][0]), Math.SQRT1_2, 1e-12);
  const f = symEigen([[4, 1, 0], [1, 3, 1], [0, 1, 2]]);
  close(f.values.reduce((s, x) => s + x, 0), 9, 1e-10);
  // det = 4(6 - 1) - 1(2 - 0) = 18
  close(f.values.reduce((s, x) => s * x, 1), 18, 1e-9);
});

/** C = U diag(s) V' with orthonormal U (n by 4) and V (m by 4), as a matrix object for svdSteps and positions. */
function lowRank(n, m, s, seed) {
  const r = rng(seed);
  const orth = (len) => { const Q = Array.from({ length: s.length }, () => Array.from({ length: len }, () => r.normal())); for (let a = 0; a < Q.length; a++) { for (let b = 0; b < a; b++) { const d = Q[a].reduce((t, x, k) => t + x * Q[b][k], 0); Q[a] = Q[a].map((x, k) => x - d * Q[b][k]); } const nn = Math.hypot(...Q[a]); Q[a] = Q[a].map((x) => x / nn); } return Q; };
  const U = orth(n), V = orth(m);
  const C = new Float64Array(n * m);
  for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) for (let d = 0; d < s.length; d++) C[i * m + k] += U[d][i] * s[d] * V[d][k];
  return { M: { n, m, C, obs: new Uint8Array(n * m).fill(1) }, U, V };
}

test("subspace iteration recovers the top singular values of a matrix with known ones", () => {
  const { M } = lowRank(40, 30, [9, 5, 2, 1], 3);
  const res = finish(svdSteps(M, { dims: 2 }));
  assert.ok(res.converged);
  close(Math.sqrt(res.values[0]), 9, 1e-7);
  close(Math.sqrt(res.values[1]), 5, 1e-7);
  close(res.total, 81 + 25 + 4 + 1, 1e-9);
});

test("with every vote cast, the positions are the rows of U S, and the scores match the double-centred agreement matrix", () => {
  // Votes that everyone cast: positions are exactly the left singular vectors times the singular values.
  const r = rng(11);
  const n = 25, m = 60;
  const truth = Array.from({ length: n }, () => r.normal());
  const rows = truth.map((x) => Array.from({ length: m }, (_, k) => (x + 0.6 * r.normal() > (k / m - 0.5) * 2 ? 1 : -1)));
  const d = decode(chamber(rows, rows.map((_, i) => (i < 12 ? "P" : "Q"))), A);
  const sel = selectPeriod(d, "0000", "9999", 1);
  const M = voteMatrix(sel);
  const svd = finish(svdSteps(M, { dims: 2 }));
  const z = positions(M, svd.V);
  // ||z_d||^2 = s_d^2 when every vote is cast.
  close(z.reduce((s, p) => s + p[0] * p[0], 0), svd.values[0], 1e-6 * svd.values[0]);
  close(z.reduce((s, p) => s + p[1] * p[1], 0), svd.values[1], 1e-6 * svd.values[1]);
  // Agreement share A_ik over all m votes; B = J A J; its top eigenvector is proportional to dimension 1.
  const Ag = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, k) => rows[i].filter((v, j) => v === rows[k][j]).length / m));
  const rowMean = Ag.map((row) => row.reduce((s, x) => s + x, 0) / n), grand = rowMean.reduce((s, x) => s + x, 0) / n;
  const B = Ag.map((row, i) => row.map((x, k) => x - rowMean[i] - rowMean[k] + grand));
  let v = Array.from({ length: n }, (_, i) => Math.sin(i + 1));
  for (let it = 0; it < 500; it++) { const w = B.map((row) => row.reduce((s, x, k) => s + x * v[k], 0)); const nn = Math.hypot(...w); v = w.map((x) => x / nn); }
  close(Math.abs(pearson(v, z.map((p) => p[0]))), 1, 1e-6);
  // And C C' = 2 m J A J exactly.
  const CCt00 = Array.from({ length: m }, (_, k) => M.C[k] * M.C[k]).reduce((s, x) => s + x, 0);
  close(CCt00, 2 * m * B[0][0], 1e-9);
});

test("members who missed votes are placed from the votes they cast, without being pulled to the centre", () => {
  const { M, U, V } = lowRank(30, 50, [6, 4], 5);
  const r = rng(9);
  M.obs = Uint8Array.from({ length: 30 * 50 }, () => (r() < 0.6 ? 1 : 0));
  for (let k = 0; k < M.C.length; k++) if (!M.obs[k]) M.C[k] = 0;
  const z = positions(M, V);
  z.forEach((p, i) => { close(p[0], U[0][i] * 6, 1e-9); close(p[1], U[1][i] * 4, 1e-9); });
  // The page places members a slice at a time: the slices join up to the same answer.
  assert.deepEqual([...positions(M, V, 0, 12), ...positions(M, V, 12, 30)], z);
});

test("the sign convention puts the largest party's median member on the positive side", () => {
  const rows = [{ party: "P" }, { party: "P" }, { party: "P" }, { party: "Q" }];
  assert.deepEqual(orientation(rows, [[-1, 2], [-2, 1], [-3, -1], [5, 0]]), [-1, 1]);
  assert.deepEqual(orientation(rows, [[1, -2], [2, -1], [3, 1], [-5, 0]]), [1, -1]);
  assert.equal(partySizes(rows)[0].party, "P");
});

/* ---------- classification ---------- */

test("correct classification and APRE by hand", () => {
  // Vote 0: yes, yes, yes, no (minority 1); vote 1: yes, no, no, and one missing (minority 1).
  // Rows are members: member i's votes are X[i*2], X[i*2+1]. Member 0 yes, yes; 1 yes, no; 2 yes, no; 3 no, missing.
  const M = { n: 4, m: 2, X: Float64Array.from([1, 1, 1, -1, 1, -1, -1, 0]), obs: Uint8Array.from([1, 1, 1, 1, 1, 1, 1, 0]) };
  const all = classify(M, (i, k) => M.X[i * 2 + k] > 0);
  assert.equal(all.correct, 1); assert.equal(all.apre, 1);
  // Always yes: vote 0 wrong once (member 3), vote 1 wrong twice. Minorities: vote 0, 1 (the no); vote 1, 1 (the yes).
  const yes = classify(M, () => true);
  close(yes.correct, 4 / 7); assert.equal(yes.errors, 3); assert.equal(yes.minority, 2);
  close(yes.apre, (2 - 3) / 2);
});

/* ---------- the probabilistic model ---------- */

function simulated(n = 60, m = 120, seed = 4) {
  const r = rng(seed);
  const x = Array.from({ length: n }, () => r.normal());
  const a = Array.from({ length: m }, () => r.normal(0, 1)), b = Array.from({ length: m }, () => r.normal(0, 2));
  const rows = x.map((xi) => a.map((ak, k) => { if (r() < 0.1) return 0; const p = 1 / (1 + Math.exp(-(ak + b[k] * xi))); return r() < p ? 1 : -1; }));
  const d = decode(chamber(rows, x.map((v, i) => (i % 3 ? "P" : "Q"))), A);
  return { x, sel: selectPeriod(d, "0000", "9999", 1) };
}

test("the probabilistic model recovers simulated positions, and more rounds never lower the objective", () => {
  const { x, sel } = simulated();
  const fit = finish(scaleSteps(sel));
  const O = observations(fit.M);
  const res = finish(irtSteps(O, starts(fit)[0].x));
  assert.ok(res.converged);
  assert.ok(Math.abs(pearson(res.x, x)) > 0.95, `r = ${pearson(res.x, x)}`);
  let last = -Infinity;
  for (const rounds of [1, 2, 3, 5, 8, 13]) {
    const f = finish(irtSteps(O, starts(fit)[0].x, { maxRounds: rounds })).f;
    assert.ok(f >= last - 1e-9, `${rounds} rounds: ${f} < ${last}`);
    last = f;
  }
  assert.ok(res.f >= last - 1e-9);
});

test("the fit is a maximum: the gradient of the log posterior is zero there, and three starts agree", () => {
  const { sel } = simulated(40, 80, 8);
  const fit = finish(scaleSteps(sel));
  const O = observations(fit.M);
  const runs = starts(fit, [1, 2]).map((s) => finish(irtSteps(O, s.x, { tol: 1e-8 })));
  assert.ok(sameMaximum(runs.map((r) => r.f)), runs.map((r) => r.f).join(", "));
  const best = runs[0];
  const h = 1e-6;
  for (const i of [0, 7, 19]) {
    const x1 = Float64Array.from(best.x); x1[i] += h;
    const x0 = Float64Array.from(best.x); x0[i] -= h;
    close((objective(O, x1, best.a, best.b) - objective(O, x0, best.a, best.b)) / (2 * h), 0, 1e-3);
  }
  for (const k of [0, 30, 79]) {
    const b1 = Float64Array.from(best.b); b1[k] += h;
    const b0 = Float64Array.from(best.b); b0[k] -= h;
    close((objective(O, best.x, best.a, b1) - objective(O, best.x, best.a, b0)) / (2 * h), 0, 1e-3);
  }
  // A start from the mirror image reaches the same maximum (the model cannot tell the two directions apart).
  const mirror = finish(irtSteps(O, starts(fit)[0].x.map((v) => -v), { tol: 1e-8 }));
  close(mirror.f, best.f, 0.01);
  const fin = finishIrt(O, sel.rows, best);
  assert.ok(fin.se.every((s) => s > 0 && s < 1));
  assert.ok(irtClassify(fit.M, fin).correct > 0.75);
});

/* ---------- comparing ---------- */

test("Pearson, ranks with ties, Spearman and the largest disagreements", () => {
  close(pearson([1, 2, 3], [2, 4, 6]), 1);
  close(pearson([1, 2, 3], [3, 2, 1]), -1);
  assert.deepEqual(ranks([10, 20, 20, 5]), [2, 3.5, 3.5, 1]);
  close(spearman([1, 2, 3, 4], [1, 4, 9, 16]), 1);
  const g = disagreements([{ name: "a" }, { name: "b" }, { name: "c" }], [1, 2, 3], [3, 2, 1], 2);
  assert.equal(g[0].gap, 2);
  assert.deepEqual(g.map((x) => x.name), ["a", "c"]);
  assert.deepEqual(standardise([1, 2, 3]).map((v) => Number(v.toFixed(6))), [-1.224745, 0, 1.224745]);
});

/* ---------- search ---------- */

test("finding a member by name or place, with messages for the rest", () => {
  const rows = [{ name: "Ann Smith", from: "Leeds North" }, { name: "Bob Smith", from: "Hull" }, { name: "Zoë Brown", from: "Leeds South" }];
  assert.deepEqual(findMember(rows, "ann smith").matches.map((r) => r.name), ["Ann Smith"]);
  assert.equal(findMember(rows, "smith").matches.length, 2);
  // A name match ranks above a place match.
  assert.deepEqual(findMember([{ name: "Andy Slaughter", from: "Hammersmith" }, ...rows], "smith").matches.map((r) => r.name), ["Ann Smith", "Bob Smith", "Andy Slaughter"]);
  assert.deepEqual(findMember(rows, "zoe").matches.map((r) => r.name), ["Zoë Brown"]);
  assert.equal(findMember(rows, "leeds").matches.length, 2);
  assert.match(findMember(rows, "").error, /Type part of a name/);
  assert.match(findMember(rows, "nobody").error, /Nobody of that name/);
  assert.match(findMember(rows, "x".repeat(81)).error, /80 characters/);
  assert.match(findMember(rows, "!!!").error, /Type part of a name/);
  assert.equal(findMember(rows, "<b>").matches.length, 2); // markup is read as the letter b
  // A district typed exactly is that district, not every district containing its digits (the hint's example, NY-3).
  const us = [{ name: "Adriano Espaillat", from: "NY-13" }, { name: "George Santos", from: "NY-3" }, { name: "Thomas R. Suozzi", from: "NY-3" }];
  assert.deepEqual(findMember(us, "NY-3").matches.map((r) => r.name), ["George Santos", "Thomas R. Suozzi"]);
  assert.deepEqual(findMember(us, "ny 13").matches.map((r) => r.name), ["Adriano Espaillat"]);
});

/* ---------- the real data ---------- */

const [UK, US] = ROLLCALLS.chambers;
const dUK = decode(UK, A), dUS = decode(US, A);
const count = (dec, ref) => {
  const v = dec.refs.indexOf(ref);
  let y = 0, n = 0;
  for (const m of dec.members) { if (m.votes[v] > 0) y++; if (m.votes[v] < 0) n++; }
  return { v, y, n };
};

test("the data agree with the sources' own figures", () => {
  // Commons Votes API, division 2462 (21 October 2026): AyeCount 57, NoCount 279, and the same number of names.
  let c = count(dUK, 2462);
  assert.deepEqual(UK.votes[c.v].slice(0, 4), ["2026-10-21", "Opposition day motion: Support for British farmers", 57, 279]);
  assert.deepEqual([c.y, c.n], [57, 279]);
  // Division 1841 (10 September 2024, Winter Fuel Payment): announced 214 to 335; the lists of names hold 213 and 336.
  c = count(dUK, 1841);
  assert.deepEqual(UK.votes[c.v].slice(2, 4), [214, 335]);
  assert.deepEqual([c.y, c.n], [213, 336]);
  // Clerk of the House, 2024 roll call 100 (H R 7023, motion to recommit): 205 yeas, 213 nays.
  c = count(dUS, 2024100);
  assert.deepEqual([c.y, c.n, US.votes[c.v][2], US.votes[c.v][3]], [205, 213, 205, 213]);
  // 2023 roll call 500 (H R 4665, on passage, 28 September 2023): 216 yeas, 212 nays.
  c = count(dUS, 2023500);
  assert.equal(US.votes[c.v][0], "2023-09-28");
  assert.deepEqual([c.y, c.n], [216, 212]);
  assert.deepEqual([UK.counts.all, UK.counts.kept, US.counts.all, US.counts.kept], [620, 606, 1241, 1100]);
  // Why the rest are left out (quoted under How it works): near-unanimous, or no yes or no at all (quorum calls, Speaker elections).
  assert.deepEqual([UK.counts.lopsided, UK.counts.other, US.counts.lopsided, US.counts.other], [14, 0, 116, 25]);
});

test("the periods offered are the whole term and each year", () => {
  assert.deepEqual(periods(dUK).map((p) => p.value), ["all", "2024", "2025", "2026"]);
  assert.deepEqual(periods(dUS).map((p) => p.value), ["all", "2023", "2024"]);
  assert.equal(periods(dUK)[0].detail, "22 July 2024 to 27 October 2026: 606 votes");
  assert.equal(periods(dUK)[1].detail, "22 July 2024 to 17 December 2024: 71 votes");
});

test("the finding: the Commons' first dimension is government against opposition, the US House's is party", () => {
  const p = periods(dUK)[0];
  const sel = selectPeriod(dUK, p.from, p.to);
  const fit = finish(scaleSteps(sel));
  assert.equal(sel.rows.length, 644);
  assert.equal(sel.cols.length, 606);
  assert.equal(fit.share[0].toFixed(2), "0.63");
  assert.equal(fit.share[1].toFixed(2), "0.11");
  const med = (d) => Object.fromEntries(partySummary(sel.rows, fit.coords, d).map((r) => [r.party, Number(r.median.toFixed(2))]));
  const m1 = med(0), m2 = med(1);
  assert.equal(m1.Labour, 0.46);
  assert.deepEqual([m1.Conservative, m1["Reform UK"], m1["Liberal Democrat"], m1["Scottish National Party"], m1["Green Party"]], [-0.96, -0.97, -0.66, -0.40, -0.12]);
  for (const [party, n] of partySizes(sel.rows).map((x) => [x.party, x.n])) if (party !== "Labour" && party !== "Independent" && n >= 4) assert.ok(m1[party] < 0, party);
  // Every other party's median member is below Labour's, but not every one is negative: the two smallest nearest Labour.
  for (const party of Object.keys(m1)) if (party !== "Labour") assert.ok(m1[party] < m1.Labour, party);
  assert.deepEqual([m1["Social Democratic & Labour Party"], m1["Your Party"]], [0.16, -0.08]);
  const near = Object.entries(m1).filter(([p]) => p !== "Labour" && p !== "Independent").sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p]) => p);
  assert.deepEqual(near, ["Social Democratic & Labour Party", "Your Party", "Green Party"]);
  assert.deepEqual([m2["Liberal Democrat"], m2["Scottish National Party"], m2["Green Party"], m2["Plaid Cymru"], m2.Conservative, m2["Reform UK"]], [-0.57, -0.47, -0.49, -0.52, 0.32, 0.21]);
  const q = periods(dUS)[0];
  const us = selectPeriod(dUS, q.from, q.to);
  const fus = finish(scaleSteps(us));
  assert.equal(fus.share[0].toFixed(2), "0.75");
  const d1 = us.rows.map((r, i) => [r.party, fus.coords[i][0]]);
  const maxD = Math.max(...d1.filter((r) => r[0] === "Democrat").map((r) => r[1])), minR = Math.min(...d1.filter((r) => r[0] === "Republican").map((r) => r[1]));
  assert.ok(maxD < 0 && minR > 0, `${maxD} ${minR}`);
  assert.equal(maxD.toFixed(2), "-0.43");
  assert.equal(minR.toFixed(2), "0.20");
});

test("on the real data the second model reaches the same maximum from two starts and orders members much as dimension 1 does", () => {
  for (const [dec, rho] of [[dUK, "0.96"], [dUS, "0.99"]]) {
    const p = periods(dec)[0];
    const sel = selectPeriod(dec, p.from, p.to);
    const fit = finish(scaleSteps(sel));
    const O = observations(fit.M);
    const runs = starts(fit, [7]).map((s) => finish(irtSteps(O, s.x)));
    assert.ok(runs.every((r) => r.converged));
    assert.ok(sameMaximum(runs.map((r) => r.f)), runs.map((r) => r.f).join(" "));
    const fin = finishIrt(O, sel.rows, runs[0]);
    assert.equal(spearman(fit.coords.map((q) => q[0]), fin.x).toFixed(2), rho);
    const c = irtClassify(fit.M, fin), s1 = svdClassify(fit, 1);
    assert.ok(c.correct > s1.correct, `${c.correct} ${s1.correct}`);
    const dv = dimensionVotes(sel, fit, 0, 5);
    assert.equal(dv.length, 5);
    assert.ok(Math.abs(dv[0].r) >= Math.abs(dv[4].r));
  }
});
