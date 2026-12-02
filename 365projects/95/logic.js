// Day 95: Median Voter Model. The model, with no DOM code.
// Voters have ideal points; parties take positions; each voter votes for the nearest party (or abstains).
// On a line positions are the whole numbers 0 to 100; in the plane, points with coordinates 0 to 100.

import { rng } from "../kit/kit.js";

export const LINE = { min: 0, max: 100, maxVoters: 201 };
export const PLANE = { min: 0, max: 100, maxVoters: 15 };
const N = LINE.max - LINE.min + 1; // 101 positions on the line
const EPS = 1e-9;

/* ------------------------------------------------------------------ presets */

const clampInt = (v, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, Math.round(v)));

/** Electorates on the line. Random ones take a seed so the same seed gives the same voters. */
export const LINE_PRESETS = [
  { id: "centre", label: "Centre-heavy (31 voters)", make: (seed) => { const r = rng(seed); return Array.from({ length: 31 }, () => clampInt(r.normal(50, 15))); } },
  { id: "even", label: "Even spread (101 voters, one at each point)", make: () => Array.from({ length: N }, (_, i) => i) },
  { id: "camps", label: "Two camps and one swing voter (41 voters)", make: (seed) => { const r = rng(seed); return Array.from({ length: 41 }, (_, i) => (i === 40 ? 50 : clampInt(r.normal(i < 20 ? 22 : 78, 6)))); } },
  { id: "skew", label: "Lopsided (31 voters)", make: (seed) => { const r = rng(seed); return Array.from({ length: 31 }, (_, i) => clampInt(i < 21 ? r.normal(30, 8) : r.uniform(50, 96))); } },
  { id: "five", label: "Five voters", make: () => [10, 30, 45, 70, 90] },
];

/** Electorates in the plane (whole-number coordinates). */
export const PLANE_PRESETS = [
  { id: "pentagon", label: "Five voters, no core", voters: [[20, 25], [78, 18], [85, 70], [40, 88], [12, 60]] },
  { id: "plott", label: "Five voters in Plott's symmetry", voters: [[50, 50], [20, 30], [80, 70], [30, 80], [70, 20]] },
  { id: "four", label: "Four voters, core where the diagonals cross", voters: [[20, 20], [80, 30], [70, 80], [15, 70]] },
  { id: "line", label: "Three voters almost in a line", voters: [[15, 48], [50, 52], [85, 48]] },
  { id: "seven", label: "Seven voters at random", voters: null },
];
export function planePreset(id, seed = 1) {
  const p = PLANE_PRESETS.find((q) => q.id === id) || PLANE_PRESETS[0];
  if (p.voters) return p.voters.map(([x, y]) => ({ x, y }));
  const r = rng(seed);
  return Array.from({ length: 7 }, () => ({ x: r.int(8, 92), y: r.int(8, 92) }));
}

/* ------------------------------------------------------------- the line */

/** Median interval of the ideal points: [lo, hi] (lo === hi when the number of voters is odd). */
export function median(voters) {
  if (!voters.length) return null;
  const s = [...voters].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? { lo: s[(n - 1) / 2], hi: s[(n - 1) / 2] } : { lo: s[n / 2 - 1], hi: s[n / 2] };
}

export const histogram = (voters) => {
  const h = new Int32Array(N);
  for (const v of voters) h[v - LINE.min]++;
  return h;
};

/**
 * Votes for parties at the given positions. turnout: { mode: "all" | "alienation" | "indifference", d }.
 * Everyone votes for the nearest party; parties tied for nearest share the voter equally.
 * Alienation: a voter whose nearest party is more than d away stays at home.
 * Indifference: a voter whose two nearest parties are less than d apart in distance stays at home
 * (with d = 0 nobody does). Returns votes multiplied by 6, as integers, so that shares split two or three ways stay exact.
 */
export function votes6(hist, parties, turnout = { mode: "all" }, out = new Int32Array(parties.length)) {
  out.fill(0);
  const k = parties.length;
  const mode = turnout.mode, d = turnout.d ?? 0;
  let away = 0;
  for (let v = 0; v < N; v++) {
    const h = hist[v];
    if (!h) continue;
    let best = Infinity, second = Infinity, ties = 0;
    for (let j = 0; j < k; j++) {
      const dist = Math.abs(parties[j] - v);
      if (dist < best) { second = best; best = dist; ties = 1; } else if (dist === best) { second = best; ties++; } else if (dist < second) second = dist;
    }
    if ((mode === "alienation" && best > d) || (mode === "indifference" && second - best < d)) { away += 6 * h; continue; }
    const share = (6 / ties) * h;
    for (let j = 0; j < k; j++) if (Math.abs(parties[j] - v) === best) out[j] += share;
  }
  out.away = away;
  return out;
}

/** What a party wants: its own votes, or its lead over the strongest rival. */
export function payoff(v, i, objective = "votes") {
  if (objective === "votes") return v[i];
  let rival = -Infinity;
  for (let j = 0; j < v.length; j++) if (j !== i && v[j] > rival) rival = v[j];
  return v[i] - rival;
}

/** Plain-number results for display: votes, abstentions, shares of all voters. */
export function tally(voters, parties, turnout) {
  const v = votes6(histogram(voters), parties, turnout);
  const n = voters.length;
  return { votes: [...v].map((x) => x / 6), away: v.away / 6, n, shares: [...v].map((x) => x / 6 / n) };
}

/**
 * Party i's best responses on the grid with the others fixed: every best position, the one it would pick
 * (the nearest to where it stands, the lower of two equally near) and its payoff there, in votes.
 */
export function bestResponse(voters, parties, i, { turnout, objective = "votes" } = {}) {
  const hist = histogram(voters);
  const pos = [...parties];
  const v = new Int32Array(parties.length);
  let best = -Infinity, all = [];
  for (let x = LINE.min; x <= LINE.max; x++) {
    pos[i] = x;
    const p = payoff(votes6(hist, pos, turnout, v), i, objective);
    if (p > best) { best = p; all = [x]; } else if (p === best) all.push(x);
  }
  pos[i] = parties[i];
  const now = payoff(votes6(hist, pos, turnout, v), i, objective);
  const here = parties[i];
  const pick = all.includes(here) ? here : all.reduce((a, b) => (Math.abs(b - here) < Math.abs(a - here) ? b : a));
  return { all, pick, value: best / 6, now: now / 6, gain: (best - now) / 6 };
}

/** Is this a Nash equilibrium? Lists every party that can do strictly better by moving. */
export function checkEquilibrium(voters, parties, opts = {}) {
  const deviations = [];
  parties.forEach((_, i) => {
    const br = bestResponse(voters, parties, i, opts);
    if (br.gain > EPS) deviations.push({ i, from: parties[i], to: br.pick, gain: br.gain });
  });
  return { ok: deviations.length === 0, deviations };
}

/**
 * Best-response dynamics: the parties take turns (A, B, then C), each moving to its best response when that
 * strictly improves its payoff. Stops at an equilibrium (a full round with no move), at a repeated state
 * (a cycle) or after maxMoves moves.
 */
export function compete(voters, start, opts = {}, maxMoves = 300) {
  return takeTurns(start, (pos, i) => bestResponse(voters, pos, i, opts), maxMoves);
}

/** The same turns in the entry game: A and B each move to the best position given B (or A) and C's reply. */
export function competeEntry(T, start, objective = "votes", maxMoves = 300) {
  return takeTurns(start, (pos, i) => entryBestResponse(T, pos, i, objective), maxMoves);
}

function takeTurns(start, respond, maxMoves) {
  const k = start.length;
  let pos = [...start];
  const history = [{ mover: null, positions: [...pos] }];
  const seen = new Map([[`${pos.join(",")}|0`, 0]]);
  let idle = 0, turn = 0, moves = 0;
  while (moves < maxMoves) {
    const i = turn % k;
    const br = respond(pos, i);
    if (br.gain > EPS) {
      pos = [...pos];
      pos[i] = br.pick;
      idle = 0;
      moves++;
      history.push({ mover: i, positions: [...pos] });
    } else idle++;
    turn++;
    if (idle >= k) return { history, outcome: "equilibrium", moves };
    const key = `${pos.join(",")}|${turn % k}`;
    if (seen.has(key)) {
      const first = seen.get(key);
      return { history, outcome: "cycle", moves, cycleFrom: first, cycleLength: moves - first };
    }
    seen.set(key, moves);
  }
  return { history, outcome: "limit", moves };
}

/** Every pure-strategy equilibrium with two parties on the grid, as [a, b] with a <= b. */
export function equilibriaTwo(voters, opts = {}) {
  const hist = histogram(voters);
  const { turnout, objective = "votes" } = opts;
  // P[x][y]: payoff (x6) of a party at x against a party at y.
  const P = Array.from({ length: N }, () => new Float64Array(N));
  const v = new Int32Array(2);
  for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) P[x][y] = payoff(votes6(hist, [x, y], turnout, v), 0, objective);
  const bestAgainst = new Float64Array(N);
  for (let y = 0; y < N; y++) { let m = -Infinity; for (let x = 0; x < N; x++) m = Math.max(m, P[x][y]); bestAgainst[y] = m; }
  const out = [];
  for (let a = 0; a < N; a++) for (let b = a; b < N; b++) if (P[a][b] === bestAgainst[b] && P[b][a] === bestAgainst[a]) out.push([a, b]);
  return out;
}

/* Three parties: votes for a party at x against an unordered pair of others (y <= z), for every x and pair.
   Built a slice at a time by a generator, so the page can spread the work over several frames. */
const pairIndex = (y, z) => (y <= z ? y * N - (y * (y - 1)) / 2 + (z - y) : pairIndex(z, y));
export const PAIRS = (N * (N + 1)) / 2;

export function* threeTable(voters, opts = {}) {
  const hist = histogram(voters);
  // T[(pair * N + x) * 3 + j]: votes (x6) of [the party at x, the party at y, the party at z].
  const T = new Int16Array(PAIRS * N * 3);
  const v = new Int32Array(3), pos = [0, 0, 0];
  for (let y = 0; y < N; y++) {
    for (let z = y; z < N; z++) {
      const base = pairIndex(y, z) * N;
      pos[1] = y; pos[2] = z;
      for (let x = 0; x < N; x++) {
        pos[0] = x;
        votes6(hist, pos, opts.turnout, v);
        const o = (base + x) * 3;
        T[o] = v[0]; T[o + 1] = v[1]; T[o + 2] = v[2];
      }
      if (z % 8 === 7) yield (y + (z - y) / (N - y)) / N;
    }
    yield (y + 1) / N;
  }
  return T;
}
export const runAll = (gen) => { let r; do r = gen.next(); while (!r.done); return r.value; };

/** Pure equilibria with three parties, from the table: sorted triples [x <= y <= z]. Also yields progress. */
export function* equilibriaThree(T, objective = "votes") {
  const pay = (x, y, z) => { const o = (pairIndex(y, z) * N + x) * 3; return objective === "votes" ? T[o] : T[o] - Math.max(T[o + 1], T[o + 2]); };
  const best = new Float64Array(PAIRS);
  for (let y = 0; y < N; y++) for (let z = y; z < N; z++) {
    let m = -Infinity;
    for (let x = 0; x < N; x++) m = Math.max(m, pay(x, y, z));
    best[pairIndex(y, z)] = m;
  }
  const out = [];
  for (let x = 0; x < N; x++) {
    for (let y = x; y < N; y++) for (let z = y; z < N; z++) {
      if (pay(x, y, z) === best[pairIndex(y, z)] && pay(y, x, z) === best[pairIndex(x, z)] && pay(z, x, y) === best[pairIndex(x, y)]) out.push([x, y, z]);
    }
    if (x % 10 === 9) yield (x + 1) / N;
  }
  return out;
}

/**
 * Entry (after Palfrey 1984): parties A and B choose positions, then an entrant C picks the position that is best
 * for it given theirs, among the positions A and B do not hold. When several positions are equally good for C it picks
 * one of them at random, so A's and B's payoffs are averages over C's best positions.
 * Returns C's best positions and the expected votes of A, B and C.
 */
export function entrantReply(T, a, b, objective = "votes") {
  const base = pairIndex(a, b) * N;
  let best = -Infinity, list = [];
  for (let c = 0; c < N; c++) {
    if (c === a || c === b) continue;
    const o = (base + c) * 3;
    const p = objective === "votes" ? T[o] : T[o] - Math.max(T[o + 1], T[o + 2]);
    if (p > best) { best = p; list = [c]; } else if (p === best) list.push(c);
  }
  // T stores the pair in sorted order: index 1 is the lower of a and b.
  let ea = 0, eb = 0, ec = 0, ra = 0, rb = 0;
  const lowIsA = a <= b;
  for (const c of list) {
    const o = (base + c) * 3;
    const va = lowIsA ? T[o + 1] : T[o + 2], vb = lowIsA ? T[o + 2] : T[o + 1], vc = T[o];
    ea += va; eb += vb; ec += vc;
    ra += objective === "votes" ? va : va - Math.max(vb, vc);
    rb += objective === "votes" ? vb : vb - Math.max(va, vc);
  }
  const m = list.length * 6;
  return { positions: list, votes: [ea / m, eb / m, ec / m], payoff: [ra / m, rb / m] };
}

/**
 * Best responses of A (i = 0) or B (i = 1) in the entry game, the other held still: the positions with the highest
 * expected payoff once C replies as in entrantReply, the one it would pick (nearest to where it stands, the lower of
 * two equally near) and the payoffs in votes, as bestResponse returns them.
 */
export function entryBestResponse(T, parties, i, objective = "votes") {
  const other = parties[1 - i];
  const pay = (x) => (i === 0 ? entrantReply(T, x, other, objective) : entrantReply(T, other, x, objective)).payoff[i];
  let best = -Infinity, all = [];
  for (let x = LINE.min; x <= LINE.max; x++) {
    const p = pay(x);
    if (p > best + EPS) { best = p; all = [x]; } else if (Math.abs(p - best) <= EPS) all.push(x);
  }
  const here = parties[i], now = pay(here);
  const pick = all.includes(here) ? here : all.reduce((a, b) => (Math.abs(b - here) < Math.abs(a - here) ? b : a));
  return { all, pick, value: best, now, gain: best - now > EPS ? best - now : 0 };
}

/** Subgame-perfect equilibria of the entry game: pairs [a <= b] where neither A nor B gains by moving, C replying as above. */
export function* entryEquilibria(T, objective = "votes") {
  const E = Array.from({ length: N }, () => new Float64Array(N)); // E[x][y]: expected payoff of the party at x, rival at y
  for (let x = 0; x < N; x++) {
    for (let y = x; y < N; y++) { const r = entrantReply(T, x, y, objective); E[x][y] = r.payoff[0]; E[y][x] = r.payoff[1]; }
    if (x % 10 === 9) yield (x + 1) / (2 * N);
  }
  const bestAgainst = new Float64Array(N);
  for (let y = 0; y < N; y++) { let m = -Infinity; for (let x = 0; x < N; x++) m = Math.max(m, E[x][y]); bestAgainst[y] = m; }
  const out = [];
  for (let a = 0; a < N; a++) for (let b = a; b < N; b++) if (E[a][b] >= bestAgainst[b] - EPS && E[b][a] >= bestAgainst[a] - EPS) out.push([a, b]);
  return out;
}

/* ------------------------------------------------------------- the plane */

const d2 = (p, q) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2;

/** Votes for parties in the plane: nearest party, ties shared. */
export function planeVotes(voters, parties) {
  const v = parties.map(() => 0);
  for (const voter of voters) {
    const ds = parties.map((p) => d2(voter, p));
    const m = Math.min(...ds);
    const tied = ds.filter((d) => d === m).length;
    ds.forEach((d, j) => { if (d === m) v[j] += 1 / tied; });
  }
  return v;
}

/**
 * How many voters strictly prefer p to q and q to p; p beats q when more prefer p (Osborne 2025, Definition 1.14).
 * Exact when every coordinate is a whole number, which is how the agenda below works (in hundredths).
 */
export function compare(voters, p, q) {
  let forP = 0, forQ = 0;
  for (const v of voters) {
    const dp = d2(v, p), dq = d2(v, q);
    if (dp < dq) forP++; else if (dq < dp) forQ++;
  }
  return { forP, forQ, beats: forP > forQ };
}

const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };

/**
 * Is the point (X/D, Y/D) a median in every direction? True when every open half-plane bounded by a line through it
 * holds at most half of the ideal points (Osborne 2025, Proposition 1.8). Exact for whole-number ideal points.
 */
export function isTotalMedian(voters, X, Y, D = 1) {
  const vs = [];
  for (const v of voters) { const a = D * v.x - X, b = D * v.y - Y; if (a || b) vs.push([a, b]); }
  const n = voters.length;
  let worst = 0;
  for (const [ax, ay] of vs) {
    let L = 0, R = 0, same = 0, opp = 0;
    for (const [bx, by] of vs) {
      const cr = ax * by - ay * bx;
      if (cr > 0) L++; else if (cr < 0) R++; else if (ax * bx + ay * by > 0) same++; else opp++;
    }
    worst = Math.max(worst, L + opp, R + same, L + same, R + opp);
  }
  return 2 * worst <= n;
}

/**
 * The majority core (the set of Condorcet winners) for Euclidean preferences with whole-number ideal points.
 * It is a convex set whose corners are ideal points or crossings of lines through two ideal points, so those
 * candidates are tested exactly; with an odd number of voters only the ideal points can qualify.
 */
export function planeCore(voters) {
  const n = voters.length;
  if (!n) return { kind: "empty", points: [] };
  const cands = new Map();
  const add = (X, Y, D) => { if (D < 0) { X = -X; Y = -Y; D = -D; } const g = gcd(gcd(X, Y), D) || 1; const key = `${X / g},${Y / g},${D / g}`; if (!cands.has(key)) cands.set(key, [X / g, Y / g, D / g]); };
  for (const v of voters) add(v.x, v.y, 1);
  if (n % 2 === 0) {
    const lines = [];
    const seen = new Set();
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const p = voters[i], q = voters[j];
      if (p.x === q.x && p.y === q.y) continue;
      let a = q.y - p.y, b = p.x - q.x;
      const g = gcd(a, b); a /= g; b /= g;
      if (a < 0 || (a === 0 && b < 0)) { a = -a; b = -b; }
      const c = a * p.x + b * p.y, key = `${a},${b},${c}`;
      if (!seen.has(key)) { seen.add(key); lines.push([a, b, c]); }
    }
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const [a1, b1, c1] = lines[i], [a2, b2, c2] = lines[j];
      const det = a1 * b2 - a2 * b1;
      if (det) add(c1 * b2 - c2 * b1, a1 * c2 - a2 * c1, det);
    }
  }
  const points = [];
  for (const [X, Y, D] of cands.values()) if (isTotalMedian(voters, X, Y, D)) points.push({ x: X / D, y: Y / D });
  if (!points.length) return { kind: "empty", points };
  if (points.length === 1) return { kind: "point", points };
  // Several qualifying corners: the core is the segment between the two furthest apart.
  let best = [points[0], points[1]], far = -1;
  for (const p of points) for (const q of points) { const dd = d2(p, q); if (dd > far) { far = dd; best = [p, q]; } }
  return { kind: "segment", points: best.sort((p, q) => p.x - q.x || p.y - q.y) };
}

/** For each cell centre of a res x res grid over the view, 1 when that point beats q. */
export function winSet(voters, q, view, res = 80) {
  const out = new Uint8Array(res * res);
  const w = (view.x1 - view.x0) / res, h = (view.y1 - view.y0) / res;
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const p = { x: view.x0 + (i + 0.5) * w, y: view.y0 + (j + 0.5) * h };
    out[j * res + i] = compare(voters, p, q).beats ? 1 : 0;
  }
  return out;
}

/** Party i's best responses in the plane on the whole-number grid: the position winning it most votes, nearest first. */
export function planeBestResponse(voters, parties, i) {
  // The other parties stay put, so each voter's nearest other party (and how many tie for it) is worked out once.
  const near = voters.map((v) => {
    let m = Infinity, ties = 0;
    parties.forEach((p, j) => { if (j === i) return; const d = d2(v, p); if (d < m) { m = d; ties = 1; } else if (d === m) ties++; });
    return { x: v.x, y: v.y, m, ties };
  });
  const votesAt = (x, y) => {
    let s = 0;
    for (const v of near) { const d = (v.x - x) ** 2 + (v.y - y) ** 2; if (d < v.m) s += 1; else if (d === v.m) s += 1 / (v.ties + 1); }
    return s;
  };
  const here = parties[i];
  let best = -Infinity, pick = here;
  for (let x = PLANE.min; x <= PLANE.max; x++) for (let y = PLANE.min; y <= PLANE.max; y++) {
    const v = votesAt(x, y);
    if (v > best + EPS || (Math.abs(v - best) <= EPS && (x - here.x) ** 2 + (y - here.y) ** 2 < d2(pick, here))) { best = v; pick = { x, y }; }
  }
  const now = votesAt(here.x, here.y);
  return { pick: best > now + EPS ? pick : here, value: best, now, gain: best - now };
}

/** Two parties taking turns in the plane, as compete() does on the line. */
export function planeCompete(voters, start, maxMoves = 30) {
  let pos = start.map((p) => ({ ...p }));
  const history = [{ mover: null, positions: pos.map((p) => ({ ...p })) }];
  const seen = new Map([[`${pos.map((p) => `${p.x},${p.y}`).join(";")}|0`, 0]]);
  let idle = 0, turn = 0, moves = 0;
  while (moves < maxMoves) {
    const i = turn % pos.length;
    const br = planeBestResponse(voters, pos, i);
    if (br.gain > EPS) { pos = pos.map((p) => ({ ...p })); pos[i] = br.pick; idle = 0; moves++; history.push({ mover: i, positions: pos.map((p) => ({ ...p })) }); } else idle++;
    turn++;
    if (idle >= pos.length) return { history, outcome: "equilibrium", moves };
    const key = `${pos.map((p) => `${p.x},${p.y}`).join(";")}|${turn % pos.length}`;
    if (seen.has(key)) return { history, outcome: "cycle", moves, cycleFrom: seen.get(key), cycleLength: moves - seen.get(key) };
    seen.set(key, moves);
  }
  return { history, outcome: "limit", moves };
}

/**
 * An agenda from `from` to `to`: a list of points, each beating the one before by majority, ending at `to`.
 * Each step reflects the current point across a line that has more ideal points beyond it than before it, and keeps
 * the reflection that lands furthest from the centre of the ideal points; once far enough out, `to` beats it.
 * The work is done in hundredths, as whole numbers, so every comparison is exact. Each step records its vote.
 */
export function agenda(voters, from, to, maxSteps = 60) {
  const S = 100;
  const V = voters.map((v) => ({ x: v.x * S, y: v.y * S }));
  const up = (p) => ({ x: Math.round(p.x * S), y: Math.round(p.y * S) });
  const down = (p) => ({ x: p.x / S, y: p.y / S });
  const n = V.length;
  const c = { x: V.reduce((s, v) => s + v.x, 0) / n, y: V.reduce((s, v) => s + v.y, 0) / n };
  const dirs = [];
  for (let k = 0; k < 72; k++) dirs.push((k * Math.PI) / 72);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const t = Math.atan2(V[j].y - V[i].y, V[j].x - V[i].x);
    for (const e of [-0.002, 0, 0.002]) dirs.push(t + e);
  }
  const target = up(to);
  let z = up(from);
  const steps = [{ ...down(z), forNew: null, forOld: null }];
  const finish = (ok, reason) => ({ ok, reason, steps, centre: down(c) });
  if (z.x === target.x && z.y === target.y) return finish(false, "same point");
  for (let s = 0; s < maxSteps; s++) {
    const end = compare(V, target, z);
    if (end.beats) { steps.push({ ...down(target), forNew: end.forP, forOld: end.forQ }); return finish(true); }
    let best = null, bestDist = -Infinity;
    for (const t of dirs) {
      const nx = -Math.sin(t), ny = Math.cos(t); // unit normal of a line with direction t
      for (const v of V) {
        // The line through v with this normal; z lies at signed distance s0 from it.
        const s0 = (z.x - v.x) * nx + (z.y - v.y) * ny;
        if (Math.abs(s0) < 10) continue;
        // Move the line 0.05 towards z so that ideal points on it count as beyond it, then reflect z across it.
        const off = s0 - Math.sign(s0) * 5;
        const cand = { x: Math.round(z.x - 2 * off * nx), y: Math.round(z.y - 2 * off * ny) };
        const dist = Math.hypot(cand.x - c.x, cand.y - c.y);
        if (dist <= bestDist) continue;
        const r = compare(V, cand, z);
        if (r.beats) { best = { ...cand, forNew: r.forP, forOld: r.forQ }; bestDist = dist; }
      }
    }
    if (!best) return finish(false, "core");
    steps.push({ ...down(best), forNew: best.forNew, forOld: best.forOld });
    z = { x: best.x, y: best.y };
  }
  return finish(false, "limit");
}
