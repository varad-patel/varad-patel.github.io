// Day 97: Redistricting Ensemble. The model, with no DOM code.
// A 6 x 6 grid of equal-population cells is split into 6 districts of exactly 6 cells, each connected through
// shared edges. Party A's vote in each cell is a whole-number percentage. Maps are compared with an ensemble drawn
// by a Markov chain, and with the exact distribution over every valid map.

import { rng } from "../kit/kit.js";

export const N = 6;            // grid side
export const CELLS = N * N;    // 36 cells
export const K = 6;            // districts
export const SIZE = CELLS / K; // 6 cells per district
export const NB = Array.from({ length: CELLS }, (_, i) => {
  const r = Math.floor(i / N), c = i % N, a = [];
  if (r) a.push(i - N);
  if (c) a.push(i - 1);
  if (c < N - 1) a.push(i + 1);
  if (r < N - 1) a.push(i + N);
  return a;
});
export const EDGES = [];
for (let i = 0; i < CELLS; i++) for (const j of NB[i]) if (j > i) EDGES.push([i, j]);
const P2 = Array.from({ length: CELLS }, (_, i) => 2 ** i);

/* ------------------------------------------------------------------ presets */

const clampPct = (v) => Math.min(95, Math.max(5, Math.round(v)));
/** Party A's percentage in each cell, row by row. */
export const VOTE_PRESETS = [
  { id: "city", label: "A city in one corner", make: (seed) => { const r = rng(seed); return Array.from({ length: CELLS }, (_, i) => { const d = Math.hypot(Math.floor(i / N), i % N); return clampPct((d < 2.3 ? 76 : d < 3.7 ? 50 : 36) + r.normal(0, 4)); }); } },
  { id: "even", label: "Evenly mixed", make: (seed) => { const r = rng(seed); return Array.from({ length: CELLS }, () => clampPct(r.normal(50, 7))); } },
  { id: "stripes", label: "Alternating columns", make: (seed) => { const r = rng(seed); return Array.from({ length: CELLS }, (_, i) => clampPct(((i % N) % 2 ? 38 : 62) + r.normal(0, 3))); } },
  { id: "patches", label: "Random patches", make: (seed) => {
    const r = rng(seed);
    const bumps = Array.from({ length: 4 }, () => ({ x: r.uniform(0, N - 1), y: r.uniform(0, N - 1), h: r.uniform(-22, 22) }));
    return Array.from({ length: CELLS }, (_, i) => clampPct(48 + bumps.reduce((s, b) => s + b.h * Math.exp(-((Math.floor(i / N) - b.y) ** 2 + ((i % N) - b.x) ** 2) / 3), 0) + r.normal(0, 3)));
  } },
];

/** Maps to start from, as the district (0 to 5) of each cell. */
const fromRule = (f) => Int8Array.from({ length: CELLS }, (_, i) => f(Math.floor(i / N), i % N));
export const PLAN_PRESETS = [
  { id: "blocks23", label: "Blocks, 2 rows by 3 columns", plan: fromRule((r, c) => Math.floor(r / 2) * 2 + Math.floor(c / 3)) },
  { id: "blocks32", label: "Blocks, 3 rows by 2 columns", plan: fromRule((r, c) => Math.floor(r / 3) * 3 + Math.floor(c / 2)) },
  { id: "columns", label: "Six columns", plan: fromRule((r, c) => c) },
  { id: "rows", label: "Six rows", plan: fromRule((r) => r) },
];

/* ------------------------------------------------------------------ checks */

/**
 * Is the map valid? Every cell needs a district from 0 to 5, every district exactly 6 cells, each in one piece.
 * Returns the sizes, the number of pieces of each district and a list of problems in words.
 */
export function check(plan) {
  const sizes = new Array(K).fill(0), pieces = new Array(K).fill(0), problems = [];
  if (!plan || plan.length !== CELLS) return { ok: false, sizes, pieces, problems: ["The map must have 36 cells."] };
  for (let i = 0; i < CELLS; i++) {
    const d = plan[i];
    if (!Number.isInteger(d) || d < 0 || d >= K) return { ok: false, sizes, pieces, problems: [`Cell ${i + 1} has no district.`] };
    sizes[d]++;
  }
  const seen = new Uint8Array(CELLS), stack = [];
  for (let s = 0; s < CELLS; s++) {
    if (seen[s]) continue;
    pieces[plan[s]]++;
    seen[s] = 1; stack.push(s);
    while (stack.length) { const x = stack.pop(); for (const m of NB[x]) if (!seen[m] && plan[m] === plan[s]) { seen[m] = 1; stack.push(m); } }
  }
  for (let d = 0; d < K; d++) {
    if (sizes[d] !== SIZE) problems.push(`District ${d + 1} has ${sizes[d]} ${sizes[d] === 1 ? "cell" : "cells"}; it needs ${SIZE}.`);
    if (pieces[d] > 1) problems.push(`District ${d + 1} is in ${pieces[d]} pieces; its cells must touch along an edge.`);
  }
  return { ok: problems.length === 0, sizes, pieces, problems };
}

/** Number of grid edges whose two cells are in different districts (fewer means more compact). */
export function cutEdges(plan) {
  let c = 0;
  for (const [a, b] of EDGES) if (plan[a] !== plan[b]) c++;
  return c;
}

/**
 * Seats for party A, counted in halves (a district at exactly 50% counts half), and each district's share for A
 * (the mean of its cells' percentages, the cells having equal populations), sorted from lowest to highest.
 */
export function seats(plan, votes) {
  const sum = new Array(K).fill(0);
  for (let i = 0; i < CELLS; i++) sum[plan[i]] += votes[i];
  let half = 0;
  for (const s of sum) half += s > 50 * SIZE ? 2 : s === 50 * SIZE ? 1 : 0;
  return { seats2: half, seats: half / 2, shares: sum.map((s) => s / SIZE).sort((a, b) => a - b) };
}

/** The same map with districts renumbered in order of their first cell: maps that differ only in labels match. */
export function canonical(plan) {
  const map = new Int8Array(K).fill(-1);
  let next = 0, key = "";
  for (let i = 0; i < CELLS; i++) { const d = plan[i]; if (map[d] < 0) map[d] = next++; key += map[d]; }
  return key;
}

/** Number of spanning trees of the cells in a set (Kirchhoff's matrix-tree theorem, exact integer determinant). */
export function spanningTrees(cells) {
  const idx = new Map(cells.map((c, i) => [c, i]));
  const m = cells.length - 1;
  if (m <= 0) return 1;
  const L = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let i = 0; i < m; i++) for (const nbr of NB[cells[i]]) {
    const j = idx.get(nbr);
    if (j === undefined) continue;
    L[i][i]++;
    if (j < m) L[i][j]--;
  }
  // Bareiss fraction-free elimination: exact for integer matrices.
  let prev = 1, sign = 1;
  for (let k = 0; k < m - 1; k++) {
    if (L[k][k] === 0) {
      let p = k + 1; while (p < m && L[p][k] === 0) p++;
      if (p === m) return 0;
      [L[k], L[p]] = [L[p], L[k]]; sign = -sign;
    }
    for (let i = k + 1; i < m; i++) for (let j = k + 1; j < m; j++) L[i][j] = (L[i][j] * L[k][k] - L[i][k] * L[k][j]) / prev;
    prev = L[k][k];
  }
  return sign * L[m - 1][m - 1];
}

/* ------------------------------------------------------------- every map */

/**
 * Every valid map, counted exactly. Each map is built district by district, the next district always being one
 * that contains the lowest-numbered cell not yet used, so each map is met once; a partial map is abandoned as soon
 * as some unused region cannot be cut into whole districts. Partial maps with the same used cells share their
 * completions, so those are remembered. Returns, by A's seats (in halves) and by cut edges, the number of maps
 * (the uniform distribution) and the sum of spanning-tree weights (the spanning tree distribution).
 * A generator: it yields its progress so the page can spread the work over frames.
 */
export function* exact(votes) {
  const assigned = new Uint8Array(CELLS);
  const memo = new Map();
  const treeOf = new Map();
  const stack = new Int32Array(CELLS), mark = new Uint8Array(CELLS);
  const S = 2 * K + 1;
  let work = 0;
  const remainderOk = () => {
    mark.fill(0);
    for (let s = 0; s < CELLS; s++) {
      if (assigned[s] || mark[s]) continue;
      let top = 0, size = 0; stack[top++] = s; mark[s] = 1;
      while (top) { const x = stack[--top]; size++; for (const m of NB[x]) if (!assigned[m] && !mark[m]) { mark[m] = 1; stack[top++] = m; } }
      if (size % SIZE) return false;
    }
    return true;
  };
  const polys = (root) => {
    const out = [], seen = new Uint8Array(CELLS), set = [];
    seen[root] = 1;
    const rec = (untried) => {
      const u = untried.slice();
      while (u.length) {
        const cell = u.pop();
        set.push(cell);
        if (set.length === SIZE) out.push(set.slice());
        else {
          const added = [];
          for (const m of NB[cell]) if (!seen[m] && !assigned[m]) { seen[m] = 1; added.push(m); }
          rec(u.concat(added));
          for (const m of added) seen[m] = 0;
        }
        set.pop();
      }
    };
    rec([root]);
    return out;
  };
  const res = yield* solveAll();
  return res;

  function* solveAll() {
    // Arrays by A's seats in halves (0 to 12) and by edges inside districts (0 to 42).
    const E = 43;
    function* go(key, left) {
      if (left === 0) { const z = [new Float64Array(S), new Float64Array(S), new Float64Array(E), new Float64Array(E)]; z[0][0] = 1; z[1][0] = 1; z[2][0] = 1; z[3][0] = 1; return z; }
      if (memo.has(key)) return memo.get(key);
      let f = 0; while (assigned[f]) f++;
      const acc = [new Float64Array(S), new Float64Array(S), new Float64Array(E), new Float64Array(E)];
      for (const set of polys(f)) {
        let k2 = key, vote = 0, inside = 0;
        for (const x of set) { assigned[x] = 1; k2 += P2[x]; vote += votes[x]; }
        for (const x of set) for (const m of NB[x]) if (m > x && set.includes(m)) inside++;
        if (left === 1 || remainderOk()) {
          const dk = [...set].sort((a, b) => a - b).join(",");
          let t = treeOf.get(dk);
          if (t === undefined) { t = spanningTrees(set); treeOf.set(dk, t); }
          const won = vote > 50 * SIZE ? 2 : vote === 50 * SIZE ? 1 : 0;
          const sub = yield* go(k2, left - 1);
          for (let s = 0; s + won < S; s++) { acc[0][s + won] += sub[0][s]; acc[1][s + won] += t * sub[1][s]; }
          for (let e = 0; e + inside < E; e++) { acc[2][e + inside] += sub[2][e]; acc[3][e + inside] += t * sub[3][e]; }
        }
        for (const x of set) assigned[x] = 0;
        if (++work % 2000 === 0) yield work; // about 25 ms of work between yields
      }
      memo.set(key, acc);
      return acc;
    }
    const [u, t, ue, te] = yield* go(0, K);
    const total = u.reduce((a, b) => a + b, 0), treeTotal = t.reduce((a, b) => a + b, 0);
    // Cut edges = all 60 grid edges minus the edges inside districts.
    const cutU = new Float64Array(61), cutT = new Float64Array(61);
    for (let e = 0; e < E; e++) { cutU[EDGES.length - e] += ue[e]; cutT[EDGES.length - e] += te[e]; }
    return { plans: total, treeTotal, seatsUniform: [...u], seatsTree: [...t], cutUniform: [...cutU], cutTree: [...cutT] };
  }
}
export const runAll = (gen) => { let r; do r = gen.next(); while (!r.done); return r.value; };

/* ------------------------------------------------------------- the chains */

/** Cells of each district. */
const members = (plan) => { const m = Array.from({ length: K }, () => []); for (let i = 0; i < CELLS; i++) m[plan[i]].push(i); return m; };

/**
 * One ReCom step (DeFord, Duchin and Solomon 2021): pick a cut edge uniformly at random, so a pair of adjacent
 * districts is chosen in proportion to the length of their shared boundary; merge the two; draw a uniformly random
 * spanning tree of the merged 12 cells with Wilson's algorithm; list the tree edges whose removal leaves two pieces of
 * 6 cells; if there are none draw another tree (up to 100 times); cut one of them chosen uniformly. Mutates plan.
 */
export function recomStep(plan, r) {
  const cut = [];
  for (const e of EDGES) if (plan[e[0]] !== plan[e[1]]) cut.push(e);
  const [a, b] = cut[Math.floor(r() * cut.length)];
  const da = plan[a], db = plan[b];
  const region = [];
  for (let i = 0; i < CELLS; i++) if (plan[i] === da || plan[i] === db) region.push(i);
  const inRegion = new Uint8Array(CELLS);
  for (const c of region) inRegion[c] = 1;
  for (let tries = 1; tries <= 100; tries++) {
    // Wilson's algorithm: loop-erased random walks into the growing tree.
    const parent = new Int16Array(CELLS).fill(-1), inTree = new Uint8Array(CELLS), next = new Int16Array(CELLS);
    const root = region[Math.floor(r() * region.length)];
    inTree[root] = 1;
    for (const start of region) {
      let u = start;
      while (!inTree[u]) {
        const opts = NB[u].filter((m) => inRegion[m]);
        next[u] = opts[Math.floor(r() * opts.length)];
        u = next[u];
      }
      u = start;
      while (!inTree[u]) { parent[u] = next[u]; inTree[u] = 1; u = next[u]; }
    }
    // Subtree sizes: a tree edge (child, parent) splits off the child's subtree.
    const order = [], kids = Array.from({ length: CELLS }, () => []);
    for (const c of region) if (c !== root) kids[parent[c]].push(c);
    const st = [root];
    while (st.length) { const x = st.pop(); order.push(x); for (const k of kids[x]) st.push(k); }
    const size = new Int16Array(CELLS);
    for (let i = order.length - 1; i >= 0; i--) { const x = order[i]; size[x] += 1; if (x !== root) size[parent[x]] += size[x]; }
    const balanced = region.filter((c) => c !== root && size[c] === SIZE);
    if (!balanced.length) continue;
    const cutAt = balanced[Math.floor(r() * balanced.length)];
    // Cells under cutAt go to district da, the rest to db.
    const sub = new Uint8Array(CELLS);
    const s2 = [cutAt];
    while (s2.length) { const x = s2.pop(); sub[x] = 1; for (const k of kids[x]) s2.push(k); }
    for (const c of region) plan[c] = sub[c] ? da : db;
    return { tries };
  }
  return { tries: 100, failed: true };
}

/**
 * One step of the swap chain: pick a cell u uniformly, then a cell w uniformly among the 30 cells outside u's district,
 * and propose exchanging their districts. Sizes cannot change, and the chance of proposing a swap is the same from
 * either side, so accepting exactly when both districts stay connected leaves the uniform distribution over valid
 * maps unchanged (a Metropolis chain with a symmetric proposal). Mutates plan; returns whether the swap was made.
 */
export function swapStep(plan, r) {
  const u = Math.floor(r() * CELLS);
  let k = Math.floor(r() * (CELLS - SIZE));
  let w = -1;
  for (let i = 0; i < CELLS; i++) if (plan[i] !== plan[u] && k-- === 0) { w = i; break; }
  const du = plan[u], dw = plan[w];
  plan[u] = dw; plan[w] = du;
  if (connected(plan, du) && connected(plan, dw)) return true;
  plan[u] = du; plan[w] = dw;
  return false;
}
function connected(plan, d) {
  let start = -1, count = 0;
  for (let i = 0; i < CELLS; i++) if (plan[i] === d) { count++; if (start < 0) start = i; }
  const seen = new Uint8Array(CELLS), st = [start];
  seen[start] = 1;
  let reached = 0;
  while (st.length) { const x = st.pop(); reached++; for (const m of NB[x]) if (!seen[m] && plan[m] === d) { seen[m] = 1; st.push(m); } }
  return reached === count;
}

export const CHAINS = {
  recom: { label: "ReCom", step: recomStep, thin: 1 },
  swap: { label: "Swap (uniform target)", step: swapStep, thin: 50 },
};
export const STARTS = ["blocks23", "blocks32", "columns", "rows"];

/**
 * Run 4 chains from the 4 starting maps, recording one map every `thin` steps after a burn-in of `burn` recorded
 * maps. Every recorded map is checked for balance and contiguity. Chain j uses rng(seed + j).
 * A generator yielding progress (0 to 1); returns the recorded maps (36 cells each, chain after chain), each chain's
 * cut-edge trace and the bookkeeping. Votes do not enter: seats are counted afterwards by rescore().
 */
export function* ensemble({ chain = "recom", seed = 1, perChain = 1000, burn = 100 }) {
  const def = CHAINS[chain];
  const m = STARTS.length;
  const total = m * (burn + perChain) * def.thin;
  let done = 0;
  const cutTrace = [], checks = { maps: 0, valid: 0 };
  const plans = new Int8Array(m * perChain * CELLS);
  const every = chain === "recom" ? 200 : 5000;
  let accepted = 0, steps = 0, treeTries = 0, failed = 0;
  const distinct = new Set();
  for (let j = 0; j < m; j++) {
    const r = rng(seed + j);
    const plan = Int8Array.from(PLAN_PRESETS.find((p) => p.id === STARTS[j]).plan);
    const cTrace = [];
    for (let k = 0; k < burn + perChain; k++) {
      for (let t = 0; t < def.thin; t++) {
        const res = def.step(plan, r);
        steps++;
        if (chain === "recom") { treeTries += res.tries; if (res.failed) failed++; else accepted++; } else if (res) accepted++;
        if (++done % every === 0) yield done / total;
      }
      if (k < burn) continue;
      const c = check(plan);
      checks.maps++;
      if (c.ok) checks.valid++;
      plans.set(plan, (j * perChain + k - burn) * CELLS);
      cTrace.push(cutEdges(plan));
      distinct.add(canonical(plan));
    }
    cutTrace.push(cTrace);
  }
  return { chain, seed, chains: m, perChain, burn, thin: def.thin, plans, cutTrace, checks, steps, accepted, treeTries, failed, distinct: distinct.size };
}

/* ------------------------------------------------------------- diagnostics */

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const variance = (a) => { const mu = mean(a); return a.reduce((s, x) => s + (x - mu) ** 2, 0) / (a.length - 1); };

/**
 * Split R-hat (Gelman and Rubin 1992, with the split chains of Vehtari et al. 2021): each chain is cut in half and
 * R = sqrt(((n - 1)/n W + B/n) / W), W the mean within-half variance, B/n the variance of the half means.
 * Returns NaN when the statistic never varies within any half.
 */
export function splitRhat(chains) {
  const halves = [];
  for (const c of chains) { const h = Math.floor(c.length / 2); halves.push(c.slice(0, h), c.slice(c.length - h)); }
  const n = halves[0].length;
  if (n < 2) return NaN;
  const W = mean(halves.map(variance));
  const B = n * variance(halves.map(mean));
  if (!(W > 0)) return NaN;
  return Math.sqrt((((n - 1) / n) * W + B / n) / W);
}

/**
 * Effective sample size across chains, as in Vehtari et al. (2021), equations 10 to 13, applied to the raw statistic
 * (not rank-normalised): rho_t = 1 - (W - mean over chains of s2_m rho_t,m) / var+, with rho_t,m from the
 * autocovariance with divisor n; pairs P_t' = rho_2t' + rho_2t'+1 are summed while positive and kept monotone
 * (Geyer's initial positive and monotone sequences); tau = -1 + 2 sum P_t', ESS = m n / tau, at most m n log10(m n).
 * Lags stop at maxLag; if the pairs are still positive there, the result is marked capped (an overestimate).
 */
export function ess(chains, maxLag = 500) {
  const m = chains.length, n = Math.min(...chains.map((c) => c.length));
  const cs = chains.map((c) => c.slice(0, n));
  const means = cs.map(mean);
  const s2 = cs.map(variance);
  const W = mean(s2);
  const B = n * variance(means);
  const varPlus = ((n - 1) / n) * W + B / n;
  if (!(varPlus > 0) || n < 4) return { value: NaN, capped: false, lag: 0 };
  const acov = (c, mu, t) => { let s = 0; for (let i = 0; i + t < n; i++) s += (c[i] - mu) * (c[i + t] - mu); return s / n; };
  const acov0 = cs.map((c, j) => acov(c, means[j], 0));
  const rho = (t) => 1 - (W - mean(cs.map((c, j) => (acov0[j] > 0 ? (s2[j] * acov(c, means[j], t)) / acov0[j] : 0)))) / varPlus;
  let sum = 0, prev = Infinity, capped = true, lag = 0;
  const last = Math.min(n - 2, maxLag);
  for (let t = 0; t <= last; t += 2) {
    let pair = (t === 0 ? 1 : rho(t)) + rho(t + 1);
    lag = t + 1;
    if (t > 0 && pair <= 0) { capped = false; break; }
    if (pair > prev) pair = prev;
    prev = pair;
    sum += pair;
  }
  const tau = -1 + 2 * sum;
  const N = m * n;
  return { value: Math.min(N / tau, N * Math.log10(N)), capped, lag };
}

/** Seats and sorted district shares of every sampled map for these votes; seats also split by chain. */
export function rescore(sample, votes) {
  const count = sample.plans.length / CELLS;
  const seatsList = new Float64Array(count), shares = Array.from({ length: K }, () => new Float64Array(count));
  const plan = new Int8Array(CELLS);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < CELLS; c++) plan[c] = sample.plans[i * CELLS + c];
    const s = seats(plan, votes);
    seatsList[i] = s.seats;
    for (let d = 0; d < K; d++) shares[d][i] = s.shares[d];
  }
  const byChain = Array.from({ length: sample.chains }, (_, j) => Array.from(seatsList.subarray(j * sample.perChain, (j + 1) * sample.perChain)));
  return { seats: seatsList, shares, byChain };
}

/** Histogram of a list of values over the given support. */
export function histogramOf(values, support) {
  const h = new Array(support.length).fill(0);
  for (const v of values) { const i = support.indexOf(v); if (i >= 0) h[i]++; }
  return h;
}
/** Total variation distance between two distributions given as weights on the same support. */
export function tv(p, q) {
  const sp = p.reduce((a, b) => a + b, 0), sq = q.reduce((a, b) => a + b, 0);
  let d = 0;
  for (let i = 0; i < p.length; i++) d += Math.abs(p[i] / sp - q[i] / sq);
  return d / 2;
}

/** Where a map's seat count falls in an ensemble: shares below, equal and above. */
export function rank(value, sample) {
  let lo = 0, eq = 0;
  for (const v of sample) { if (v < value) lo++; else if (v === value) eq++; }
  return { below: lo / sample.length, same: eq / sample.length, above: (sample.length - lo - eq) / sample.length };
}
