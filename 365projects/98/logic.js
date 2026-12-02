// Day 98: Voting Power Calculator. The model, with no DOM code.
// Banzhaf and Shapley-Shubik power for weighted voting games, computed exactly. Two engines:
//  * generating functions (dynamic programming over total weight and coalition size) for whole-number weights, any
//    number of players up to 52 and a quota up to 20,000;
//  * a split-half enumeration (meet in the middle) for up to 30 players with weights of any size, which also handles
//    rules on the number of members, such as the EU Council's double majority.
// Every count is a whole number below 2^53, so it is held exactly in a JavaScript number.

import { csv } from "../kit/kit.js";

export const LIMITS = { players: 52, splitPlayers: 30, quotaDP: 20000, weight: 1e12, name: 60, text: 20000 };

/* ----------------------------------------------------------------- the game */

/**
 * A game: weights w (whole numbers), quota q (a coalition wins if its weight is at least q), and optionally
 * minMembers M (it must also have at least M members) and blocking B (a blocking minority needs at least B members:
 * a coalition whose complement has fewer than B members wins whenever it has M members). With M = B = 0 it is the
 * plain weighted voting game [q; w_1, ..., w_n].
 */
export function wins(game, members, weight) {
  const { n, q, minMembers = 0, blocking = 0 } = game;
  if (members < minMembers) return false;
  return weight >= q || (blocking > 0 && n - members < blocking);
}

/** The weight a coalition of s members needs in order to win: Infinity if no weight will do, 0 if any will. */
function threshold(game, s) {
  const { n, q, minMembers = 0, blocking = 0 } = game;
  if (s < minMembers) return Infinity;
  if (blocking > 0 && n - s < blocking) return 0;
  return q;
}

/** k!(n-k-1)!/n!, the probability that in a random order exactly the k players before i are a given set. */
export function ssWeights(n) {
  const out = new Array(n).fill(0);
  // 1 / (n · C(n-1, k)), built by a running product to avoid factorials.
  let c = 1;
  for (let k = 0; k < n; k++) {
    out[k] = 1 / (n * c);
    c = (c * (n - 1 - k)) / (k + 1);
  }
  return out;
}

/* -------------------------------------------------- engine 1: generating functions */

/**
 * For a plain weighted game with whole-number weights. F[k][w] counts the coalitions of k players with total weight
 * w < q. Player i's own table, the coalitions of the others, is F with i divided out: C[k][w] = F[k][w] - C[k-1][w-w_i].
 * i swings in a coalition S of the others when q - w_i <= w(S) < q. Returns per-player swing counts by coalition
 * size; the caller turns them into indices. `step` lets the caller run it in slices: call it until it returns true.
 */
export function createDP(game) {
  const { w, q, n } = game;
  const Q = q; // only weights below q matter
  const F = Array.from({ length: n + 1 }, () => new Float64Array(Q));
  F[0][0] = 1;
  let built = 0, done = 0;
  const swings = Array.from({ length: n }, () => new Float64Array(n));
  // Player i's table is built one size at a time from the previous size, so two rows are enough.
  let prev = new Float64Array(Q), cur = new Float64Array(Q);
  return {
    get progress() { return (built + done) / (2 * n); },
    step() {
      if (built < n) {
        const wj = w[built];
        for (let k = built; k >= 0; k--) {
          const from = F[k], to = F[k + 1];
          for (let x = Q - 1; x >= wj; x--) to[x] += from[x - wj];
        }
        built++;
        return false;
      }
      if (done < n) {
        const i = done, wi = w[i];
        prev.fill(0);
        for (let k = 0; k < n; k++) {
          const f = F[k];
          for (let x = 0; x < Q; x++) cur[x] = f[x] - (k && x >= wi ? prev[x - wi] : 0);
          let s = 0;
          for (let x = Math.max(0, Q - wi); x < Q; x++) s += cur[x];
          swings[i][k] = s;
          [prev, cur] = [cur, prev];
        }
        done++;
        return done === n;
      }
      return true;
    },
    result() {
      // Coalitions that lose are those with weight below q; every other coalition wins.
      let losing = 0;
      for (const row of F) for (let x = 0; x < Q; x++) losing += row[x];
      return { swingsBySize: swings, winning: 2 ** n - losing };
    },
  };
}

/* -------------------------------------------------- engine 2: split halves */

function lowerBound(arr, v) {
  let lo = 0, hi = arr.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid] < v) lo = mid + 1; else hi = mid; }
  return lo;
}

/** All subsets of `ids` grouped by size, each group's weights sorted. */
function subsetsBySize(w, ids) {
  const groups = Array.from({ length: ids.length + 1 }, () => []);
  const m = ids.length;
  const weight = new Float64Array(1 << m), size = new Uint8Array(1 << m);
  for (let mask = 1; mask < 1 << m; mask++) {
    const low = mask & -mask, bit = 31 - Math.clz32(low);
    weight[mask] = weight[mask ^ low] + w[ids[bit]];
    size[mask] = size[mask ^ low] + 1;
  }
  for (let mask = 0; mask < 1 << m; mask++) groups[size[mask]].push(weight[mask]);
  for (const g of groups) g.sort((a, b) => a - b);
  return groups;
}

/**
 * For any game above with up to 30 players. For player i, the other players are split into two halves A and B; every
 * subset of A is paired with every size of subset of B, and the subsets of B whose weight falls in the swing range are
 * counted by binary search. A coalition S of s others is a swing for i when it loses and S + i wins, which for weight x
 * means threshold(s + 1) - w_i <= x < threshold(s).
 */
export function createSplit(game) {
  const { w, n } = game;
  const swings = Array.from({ length: n }, () => new Float64Array(n));
  const CHUNK = 512; // subsets of the first half handled per step, so no step runs long
  let i = 0, job = null, winning = 0;
  // Prepare one job: player i (or, when i === n, the count of winning coalitions over everyone).
  const prepare = () => {
    const pool = [];
    for (let j = 0; j < n; j++) if (j !== i) pool.push(j);
    const half = pool.length >> 1;
    const A = subsetsBySize(w, pool.slice(0, half));
    const count = A.reduce((t, g) => t + g.length, 0);
    const sizes = new Uint8Array(count), weights = new Float64Array(count);
    let k = 0;
    A.forEach((g, a) => { for (const x of g) { sizes[k] = a; weights[k++] = x; } });
    return { sizes, weights, length: count, B: subsetsBySize(w, pool.slice(half)), at: 0 };
  };
  return {
    get progress() { return (i + (job ? job.at / job.length : 0)) / (n + 1); },
    step() {
      if (i > n) return true;
      if (!job) { job = prepare(); return false; }
      const { sizes, weights, B } = job;
      const end = Math.min(job.length, job.at + CHUNK);
      for (; job.at < end; job.at++) {
        const a = sizes[job.at], xa = weights[job.at];
        for (let b = 0; b < B.length; b++) {
          const g = B[b], s = a + b;
          if (i === n) {
            const t = threshold(game, s);
            if (t !== Infinity) winning += g.length - lowerBound(g, t - xa);
            continue;
          }
          const hi = threshold(game, s), lo = threshold(game, s + 1) - w[i];
          if (!(hi > lo)) continue;
          const from = lowerBound(g, lo - xa);
          const to = hi === Infinity ? g.length : lowerBound(g, hi - xa);
          if (to > from) swings[i][s] += to - from;
        }
      }
      if (job.at >= job.length) { job = null; i++; }
      return i > n;
    },
    result() { return { swingsBySize: swings, winning }; },
  };
}

/* ------------------------------------------------------------------ indices */

/** Turn swing counts by coalition size into the indices and the facts the page shows. */
export function indices(game, swingsBySize, winning = null) {
  const { n, w } = game;
  const ss = ssWeights(n);
  const swings = swingsBySize.map((row) => row.reduce((s, v) => s + v, 0));
  const total = swings.reduce((s, v) => s + v, 0);
  const shapley = swingsBySize.map((row) => row.reduce((s, v, k) => s + v * ss[k], 0));
  const W = w.reduce((s, v) => s + v, 0);
  return {
    swings,
    banzhaf: swings.map((s) => (total > 0 ? s / total : NaN)),
    absolute: swings.map((s) => s / 2 ** (n - 1)),
    shapley,
    share: w.map((v) => v / W),
    dummies: swings.map((s, i) => (s === 0 ? i : -1)).filter((i) => i >= 0),
    // A veto player is in every winning coalition: the coalition of everyone else loses.
    vetoes: w.map((_, i) => i).filter((i) => !wins(game, n - 1, W - w[i])),
    totalSwings: total,
    winning,
  };
}

/** Which engine can solve a game, or why none can. */
export function plan(game) {
  const plain = !game.minMembers && !game.blocking;
  if (plain && game.n <= LIMITS.players && game.q <= LIMITS.quotaDP) return { engine: "dp" };
  if (game.n <= LIMITS.splitPlayers) return { engine: "split" };
  return {
    error: plain
      ? `With more than ${LIMITS.splitPlayers} players the quota can be at most ${LIMITS.quotaDP.toLocaleString("en-GB")}. Scale the weights down (for example, use thousands) or use fewer players.`
      : `Rules on the number of members can be computed for up to ${LIMITS.splitPlayers} players.`,
  };
}

/** Solve a game in one go (tests and small games). */
export function solve(game) {
  const p = plan(game);
  if (p.error) return { error: p.error };
  const engine = p.engine === "dp" ? createDP(game) : createSplit(game);
  while (!engine.step());
  const r = engine.result();
  return { engine: p.engine, ...indices(game, r.swingsBySize, r.winning ?? winningCount(game)) };
}

/** Brute force over all 2^n coalitions, for tests only (n up to about 20). */
export function bruteForce(game) {
  const { n, w } = game;
  const swingsBySize = Array.from({ length: n }, () => new Float64Array(n));
  for (let mask = 0; mask < 1 << n; mask++) {
    let weight = 0, members = 0;
    for (let j = 0; j < n; j++) if (mask & (1 << j)) { weight += w[j]; members++; }
    if (wins(game, members, weight)) continue;
    for (let i = 0; i < n; i++) if (!(mask & (1 << i)) && wins(game, members + 1, weight + w[i])) swingsBySize[i][members] += 1;
  }
  let winning = 0;
  for (let mask = 0; mask < 1 << n; mask++) {
    let weight = 0, members = 0;
    for (let j = 0; j < n; j++) if (mask & (1 << j)) { weight += w[j]; members++; }
    if (wins(game, members, weight)) winning++;
  }
  return indices(game, swingsBySize, winning);
}

/** Count the winning coalitions (Coleman's power of the collectivity to act is this over 2^n). Up to 30 players. */
export function winningCount(game) {
  const { n, w } = game;
  const half = n >> 1;
  const ids = w.map((_, i) => i);
  const A = subsetsBySize(w, ids.slice(0, half)), B = subsetsBySize(w, ids.slice(half));
  let count = 0;
  for (let a = 0; a < A.length; a++) for (const xa of A[a]) for (let b = 0; b < B.length; b++) {
    const t = threshold(game, a + b);
    if (t === Infinity) continue;
    count += B[b].length - lowerBound(B[b], t - xa);
  }
  return count;
}

/* -------------------------------------------------------------------- input */

const CELL = (s) => String(s ?? "").trim();
const INT = (s) => { const t = CELL(s).replace(/[,_\s]/g, ""); return /^\d+$/.test(t) ? Number(t) : NaN; };

/** Read "name, weight" lines (a first line naming the columns is optional). */
export function parsePlayers(text) {
  if (String(text).length > LIMITS.text) return { errors: [`The list is ${String(text).length.toLocaleString("en-GB")} characters long; the limit is ${LIMITS.text.toLocaleString("en-GB")}.`] };
  const rows = csv.parse(String(text)).map((r) => r.map(CELL)).filter((r) => r.some((c) => c !== ""));
  if (!rows.length) return { errors: ["The list is empty. Enter one voter per line: a name, a comma and its weight."] };
  let body = rows;
  const head = rows[0].map((c) => c.toLowerCase());
  if (head[0] === "name" || head.includes("weight") || head.includes("seats") || head.includes("votes")) body = rows.slice(1);
  if (!body.length) return { errors: ["The list has a header line but no voters under it."] };
  if (body.length > LIMITS.players) return { errors: [`There are ${body.length} voters; the limit is ${LIMITS.players}.`] };
  const errors = [], players = [], seen = new Map();
  body.forEach((r, k) => {
    const line = k + 1 + (body === rows ? 0 : 1);
    const name = r[0] ?? "";
    const weight = INT(r[1]);
    if (!name) { errors.push(`Line ${line}: the name is empty.`); return; }
    if (name.length > LIMITS.name) { errors.push(`Line ${line}: the name is ${name.length} characters long; the limit is ${LIMITS.name}.`); return; }
    if (seen.has(name.toLowerCase())) { errors.push(`Line ${line}: "${name}" is listed twice (also on line ${seen.get(name.toLowerCase())}).`); return; }
    seen.set(name.toLowerCase(), line);
    if (!Number.isFinite(weight)) { errors.push(`Line ${line} (${name}): the weight must be a whole number of 0 or more${r[1] ? `; "${r[1].slice(0, 30)}" is not` : ""}. For shares such as 12.5, multiply every weight by 10.`); return; }
    if (weight > LIMITS.weight) { errors.push(`Line ${line} (${name}): the weight is above the limit of 1,000,000,000,000.`); return; }
    players.push({ name, weight });
  });
  if (errors.length) return { errors };
  if (players.length < 2) return { errors: ["At least two voters are needed."] };
  const W = players.reduce((s, p) => s + p.weight, 0);
  if (W === 0) return { errors: ["Every weight is 0, so no coalition has any weight. Give at least one voter a weight."] };
  if (W > Number.MAX_SAFE_INTEGER / 20) return { errors: ["The weights add up to more than the tool can handle exactly."] };
  return { players, errors: null, total: W };
}

/**
 * The quota from a number and its unit. "votes": the number itself, a whole number. "percent": the smallest whole
 * weight that is at least that percentage of the total, with the percentage read to two decimals and compared
 * exactly (w · 10000 >= pct·100 · W).
 */
export function quotaFrom(value, unit, W) {
  if (!Number.isFinite(value)) return { error: "Enter the quota as a number." };
  if (unit === "percent") {
    if (value <= 0 || value > 100) return { error: "Enter a percentage above 0 and at most 100." };
    const hundredths = Math.round(value * 100);
    if (Math.abs(hundredths - value * 100) > 1e-6) return { error: "Give the percentage to at most two decimal places." };
    const q = (BigInt(hundredths) * BigInt(W) + 9999n) / 10000n;
    return { q: Math.max(1, Number(q)) };
  }
  if (!Number.isInteger(value) || value < 1) return { error: "The quota must be a whole number of at least 1." };
  if (value > W) return { error: `The quota is more than all the weights together (${W.toLocaleString("en-GB")}), so nothing could pass. Lower the quota.` };
  return { q: value };
}
