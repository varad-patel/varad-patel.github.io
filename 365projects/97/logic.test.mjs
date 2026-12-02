import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import {
  N, CELLS, K, SIZE, NB, EDGES, VOTE_PRESETS, PLAN_PRESETS, check, cutEdges, seats, canonical, spanningTrees, exact, runAll,
  recomStep, swapStep, ensemble, rescore, splitRhat, ess, histogramOf, tv, rank,
} from "./logic.js";

const plan = (id) => Int8Array.from(PLAN_PRESETS.find((p) => p.id === id).plan);
const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const SEATS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6];

/* ---------- checks and counts by hand ---------- */

test("the grid: 36 cells, 60 edges, corner cells have two neighbours", () => {
  assert.equal(CELLS, 36);
  assert.equal(EDGES.length, 60);
  assert.equal(NB[0].length, 2);
  assert.equal(NB[7].length, 4);
});

test("checking a map: sizes, pieces and bad input", () => {
  for (const p of PLAN_PRESETS) assert.equal(check(p.plan).ok, true, p.id);
  const bad = plan("columns");
  bad[0] = 1; // column 1 loses a cell, column 2 gains one
  const r = check(bad);
  assert.equal(r.ok, false);
  assert.deepEqual(r.sizes, [5, 7, 6, 6, 6, 6]);
  assert.match(r.problems.join(" "), /District 1 has 5 cells/);
  // Swap two cells between the far columns: sizes stay at 6 but both columns break in two.
  const split = plan("columns");
  split[0] = 5; split[5] = 0;
  const s = check(split);
  assert.equal(s.ok, false);
  assert.deepEqual(s.pieces, [2, 1, 1, 1, 1, 2]);
  assert.equal(check(new Int8Array(35)).ok, false);
  const nolabel = plan("rows"); nolabel[3] = 9;
  assert.match(check(nolabel).problems[0], /no district/);
});

test("cut edges by hand: six columns cut 30 edges, 2 x 3 blocks cut 18", () => {
  assert.equal(cutEdges(plan("columns")), 30);
  assert.equal(cutEdges(plan("rows")), 30);
  assert.equal(cutEdges(plan("blocks23")), 18);
  assert.equal(cutEdges(plan("blocks32")), 18);
});

test("seats by hand, with a district at exactly 50% counted as half a seat", () => {
  assert.deepEqual(seats(plan("columns"), new Array(36).fill(60)).seats, 6);
  assert.deepEqual(seats(plan("columns"), new Array(36).fill(40)).seats, 0);
  // Column 1 at 50% exactly (three cells of 40, three of 60), the others at 70 or 30.
  const v = Array.from({ length: 36 }, (_, i) => { const r = Math.floor(i / N), c = i % N; return c === 0 ? (r < 3 ? 40 : 60) : c < 3 ? 70 : 30; });
  const s = seats(plan("columns"), v);
  assert.equal(s.seats, 2.5);
  assert.deepEqual(s.shares, [30, 30, 30, 50, 70, 70]);
});

test("relabelling the districts does not change a map", () => {
  const a = plan("blocks23");
  const b = Int8Array.from(a, (d) => (d + 3) % K);
  assert.equal(canonical(a), canonical(b));
  assert.notEqual(canonical(a), canonical(plan("blocks32")));
});

test("spanning trees by hand: a path has 1, a 2 x 2 square 4, a 2 x 3 block 15", () => {
  assert.equal(spanningTrees([0, 1, 2, 3, 4, 5]), 1);
  assert.equal(spanningTrees([0, 1, 6, 7]), 4);
  assert.equal(spanningTrees([0, 1, 2, 6, 7, 8]), 15);
  assert.equal(spanningTrees([0]), 1);
  // An L of four cells is a path: one tree.
  assert.equal(spanningTrees([0, 6, 12, 13]), 1);
  // Two cells that do not touch have no spanning tree.
  assert.equal(spanningTrees([0, 2]), 0);
});

/* ---------- every map ---------- */

// An independent enumeration for any n x n grid: plain recursion with no memory of partial maps, listing every map.
// Districts are grown from the lowest unused cell with Redelmeier's method, so each map is met once.
function allPlans(n) {
  const C = n * n, nb = Array.from({ length: C }, (_, i) => { const r = Math.floor(i / n), c = i % n, a = []; if (r) a.push(i - n); if (c) a.push(i - 1); if (c < n - 1) a.push(i + 1); if (r < n - 1) a.push(i + n); return a; });
  const lab = new Int8Array(C).fill(-1), out = [];
  const regionsOk = () => {
    const seen = new Uint8Array(C);
    for (let s = 0; s < C; s++) {
      if (lab[s] >= 0 || seen[s]) continue;
      let size = 0; const st = [s]; seen[s] = 1;
      while (st.length) { const x = st.pop(); size++; for (const m of nb[x]) if (lab[m] < 0 && !seen[m]) { seen[m] = 1; st.push(m); } }
      if (size % n) return false;
    }
    return true;
  };
  const place = (d) => {
    if (d === n) { out.push(Int8Array.from(lab)); return; }
    let f = 0; while (lab[f] >= 0) f++;
    const reached = new Uint8Array(C), set = [];
    reached[f] = 1;
    const grow = (untried) => {
      const u = untried.slice();
      while (u.length) {
        const cell = u.pop();
        set.push(cell); lab[cell] = d;
        if (set.length === n) { if (d === n - 1 || regionsOk()) place(d + 1); }
        else {
          const added = [];
          for (const m of nb[cell]) if (!reached[m] && lab[m] < 0) { reached[m] = 1; added.push(m); }
          grow(u.concat(added));
          for (const m of added) reached[m] = 0;
        }
        set.pop(); lab[cell] = -1;
      }
    };
    grow([f]);
  };
  place(0);
  return out;
}

test("the independent enumeration finds 117 maps of a 4 x 4 grid and 4,006 of a 5 x 5 (OEIS A172477)", () => {
  assert.equal(allPlans(4).length, 117);
  assert.equal(allPlans(5).length, 4006);
});

test("exact: 451,206 maps of the 6 x 6 grid (OEIS A172477), and the same seat and tree-weight distributions as plain enumeration", () => {
  const votes = VOTE_PRESETS.find((p) => p.id === "city").make(1);
  const ex = runAll(exact(votes));
  assert.equal(ex.plans, 451206);
  const all = allPlans(6);
  assert.equal(all.length, 451206);
  const u = new Array(13).fill(0), t = new Array(13).fill(0), cu = new Array(61).fill(0), ct = new Array(61).fill(0);
  let treeTotal = 0;
  const trees = new Map();
  let bad = 0;
  for (const p of all) {
    if (!check(p).ok) bad++;
    const s = seats(p, votes).seats2;
    let w = 1;
    for (let d = 0; d < K; d++) {
      const cells = [];
      for (let i = 0; i < CELLS; i++) if (p[i] === d) cells.push(i);
      const key = cells.join(",");
      if (!trees.has(key)) trees.set(key, spanningTrees(cells));
      w *= trees.get(key);
    }
    u[s]++; t[s] += w; treeTotal += w;
    const c = cutEdges(p); cu[c]++; ct[c] += w;
  }
  assert.equal(bad, 0);
  assert.equal(new Set(all.map(canonical)).size, 451206);
  assert.deepEqual(ex.seatsUniform, u);
  assert.deepEqual(ex.seatsTree, t);
  assert.equal(ex.treeTotal, treeTotal);
  assert.deepEqual(ex.cutUniform, cu);
  assert.deepEqual(ex.cutTree, ct);
});

/* ---------- the chains ---------- */

test("both chains keep every map valid, step after step", () => {
  for (const [step, n] of [[recomStep, 3000], [swapStep, 30000]]) {
    const p = plan("columns"), r = rng(9);
    for (let i = 0; i < n; i++) { step(p, r); if (i % 7 === 0) assert.equal(check(p).ok, true); }
    assert.equal(check(p).ok, true);
  }
});

test("a ReCom step can only change the two districts it merged", () => {
  const p = plan("blocks23"), r = rng(4);
  for (let i = 0; i < 200; i++) {
    const before = Int8Array.from(p);
    const res = recomStep(p, r);
    assert.ok(!res.failed);
    const changed = new Set();
    for (let c = 0; c < CELLS; c++) if (before[c] !== p[c]) { changed.add(before[c]); changed.add(p[c]); }
    assert.ok(changed.size <= 2);
  }
});

// Swap moves of the test's own enumeration: is every map reachable from every other?
function swapClasses(n) {
  const plans = allPlans(n), C = n * n;
  const nb = Array.from({ length: C }, (_, i) => { const r = Math.floor(i / n), c = i % n, a = []; if (r) a.push(i - n); if (c) a.push(i - 1); if (c < n - 1) a.push(i + 1); if (r < n - 1) a.push(i + n); return a; });
  const key = (p) => { const map = new Int8Array(n).fill(-1); let nx = 0, k = ""; for (const d of p) { if (map[d] < 0) map[d] = nx++; k += map[d]; } return k; };
  const id = new Map(plans.map((p, i) => [key(p), i]));
  const parent = plans.map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const conn = (p, d) => { let s = -1, c = 0; for (let i = 0; i < C; i++) if (p[i] === d) { c++; if (s < 0) s = i; } const seen = new Uint8Array(C), st = [s]; seen[s] = 1; let r = 0; while (st.length) { const x = st.pop(); r++; for (const m of nb[x]) if (!seen[m] && p[m] === d) { seen[m] = 1; st.push(m); } } return r === c; };
  plans.forEach((p, i) => {
    const q = Int8Array.from(p);
    for (let u = 0; u < C; u++) for (let w = u + 1; w < C; w++) {
      if (p[u] === p[w]) continue;
      // Necessary for both districts to stay connected: u touches w's district elsewhere, and w touches u's.
      if (!nb[u].some((m) => m !== w && p[m] === p[w]) || !nb[w].some((m) => m !== u && p[m] === p[u])) continue;
      q[u] = p[w]; q[w] = p[u];
      if (conn(q, p[u]) && conn(q, p[w])) { const a = find(i), b = find(id.get(key(q))); if (a !== b) parent[a] = b; }
      q[u] = p[u]; q[w] = p[w];
    }
  });
  return new Set(plans.map((_, i) => find(i))).size;
}

test("swaps connect every map of a 4 x 4 and of a 5 x 5 grid (so the swap chain has one stationary distribution there)", () => {
  assert.equal(swapClasses(4), 1);
  assert.equal(swapClasses(5), 1);
});

test("swaps connect all 451,206 maps of the 6 x 6 grid (slow, about a minute: set D97_FULL=1)", { skip: !process.env.D97_FULL }, () => {
  assert.equal(swapClasses(6), 1);
});

test("ensembles: seeded, every recorded map valid, and the right number of maps", () => {
  const a = runAll(ensemble({ chain: "recom", seed: 3, perChain: 200, burn: 20 }));
  const b = runAll(ensemble({ chain: "recom", seed: 3, perChain: 200, burn: 20 }));
  assert.deepEqual(a.plans, b.plans);
  assert.equal(a.checks.maps, 800);
  assert.equal(a.checks.valid, 800);
  assert.equal(a.plans.length, 800 * CELLS);
  const s = runAll(ensemble({ chain: "swap", seed: 3, perChain: 200, burn: 20 }));
  assert.equal(s.checks.valid, s.checks.maps);
  assert.equal(s.steps, 4 * 220 * 50);
});

test("the swap chain matches the exact uniform distribution, ReCom the spanning tree distribution (TV distances)", () => {
  const votes = VOTE_PRESETS.find((p) => p.id === "city").make(1);
  const ex = runAll(exact(votes));
  const swap = runAll(ensemble({ chain: "swap", seed: 1, perChain: 2500, burn: 100 }));
  const recom = runAll(ensemble({ chain: "recom", seed: 1, perChain: 2500, burn: 100 }));
  const hs = histogramOf([...rescore(swap, votes).seats], SEATS), hr = histogramOf([...rescore(recom, votes).seats], SEATS);
  assert.ok(tv(hs, ex.seatsUniform) < 0.03, `swap vs uniform ${tv(hs, ex.seatsUniform)}`);
  assert.ok(tv(hr, ex.seatsTree) < 0.03, `recom vs tree ${tv(hr, ex.seatsTree)}`);
  assert.ok(tv(hr, ex.seatsUniform) > 0.1);
  const cut = (e) => histogramOf(e.cutTrace.flat(), [...Array(61).keys()]);
  assert.ok(tv(cut(swap), ex.cutUniform) < 0.05);
  assert.ok(tv(cut(recom), ex.cutTree) < 0.12);
  assert.ok(tv(cut(recom), ex.cutUniform) > 0.6);
  // ReCom never had to give up on a step; about 2% of swaps are accepted.
  assert.equal(recom.failed, 0);
  assert.ok(swap.accepted / swap.steps > 0.015 && swap.accepted / swap.steps < 0.025, String(swap.accepted / swap.steps));
});

/* ---------- diagnostics ---------- */

test("split R-hat: near 1 for well-mixed chains, above 1.1 for chains stuck apart, undefined for a constant", () => {
  const r = rng(2);
  const iid = Array.from({ length: 4 }, () => Array.from({ length: 2000 }, () => r.normal()));
  close(splitRhat(iid), 1, 0.01);
  const apart = Array.from({ length: 4 }, (_, j) => Array.from({ length: 2000 }, () => r.normal(j, 1)));
  assert.ok(splitRhat(apart) > 1.1);
  assert.ok(Number.isNaN(splitRhat([[1, 1, 1, 1], [1, 1, 1, 1]])));
  // A hand case: halves [0, 2] and [4, 6]: W = 2, B/n = var(1, 5) = 8, var+ = 1/2 * 2 + 8 = 9, R = sqrt(9 / 2).
  close(splitRhat([[0, 2, 4, 6]]), Math.sqrt(4.5), 1e-12);
});

test("effective sample size: about N for independent draws, about N (1 - phi)/(1 + phi) for an AR(1) chain", () => {
  const r = rng(6);
  const iid = Array.from({ length: 4 }, () => Array.from({ length: 4000 }, () => r.normal()));
  close(ess(iid).value / 16000, 1, 0.1);
  const phi = 0.9;
  const ar = Array.from({ length: 4 }, () => { let x = 0; return Array.from({ length: 4000 }, () => (x = phi * x + r.normal())); });
  const want = (16000 * (1 - phi)) / (1 + phi);
  close(ess(ar).value / want, 1, 0.25);
  assert.equal(ess(ar).capped, false);
  assert.ok(Number.isNaN(ess([[2, 2, 2, 2, 2], [2, 2, 2, 2, 2]]).value));
});

test("total variation and rank by hand", () => {
  assert.equal(tv([1, 0], [0, 1]), 1);
  assert.equal(tv([1, 1], [2, 2]), 0);
  close(tv([3, 1], [1, 1]), 0.25, 1e-12);
  assert.deepEqual(rank(2, [1, 2, 2, 3]), { below: 0.25, same: 0.5, above: 0.25 });
});

/* ---------- the finding ---------- */

test("finding: with the city votes (seed 1), six columns give A 3 seats; a quarter of all maps do as well, 6.6% under the spanning tree distribution", () => {
  const votes = VOTE_PRESETS.find((p) => p.id === "city").make(1);
  close(votes.reduce((a, b) => a + b) / 36, 48.14, 0.005);
  assert.equal(seats(plan("columns"), votes).seats, 3);
  const ex = runAll(exact(votes));
  const atLeast3 = (h) => h.slice(6).reduce((a, b) => a + b, 0);
  assert.equal(atLeast3(ex.seatsUniform), 112443);
  close(atLeast3(ex.seatsUniform) / ex.plans, 0.2492, 0.00005);
  close(atLeast3(ex.seatsTree) / ex.treeTotal, 0.0657, 0.00005);
  // The most common outcome either way is 2 seats.
  assert.equal(ex.seatsUniform.indexOf(Math.max(...ex.seatsUniform)), 4);
  assert.equal(ex.seatsTree.indexOf(Math.max(...ex.seatsTree)), 4);
});

test("presets: whole-number percentages from 5 to 95, repeatable from a seed", () => {
  for (const p of VOTE_PRESETS) {
    const v = p.make(7);
    assert.equal(v.length, 36);
    for (const x of v) assert.ok(Number.isInteger(x) && x >= 5 && x <= 95, p.id);
    assert.deepEqual(p.make(7), v);
  }
  assert.equal(SIZE * K, CELLS);
});
