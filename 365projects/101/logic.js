// Day 101: Parliament Voting Network. The model, with no DOM code.
// Who votes with whom: agreement between every pair of members over the votes both cast, party cohesion (the Rice
// index and the mean agreement inside a party), and a network that links members who agree at least as often as a
// threshold, with betweenness centrality to find who bridges between groups. Long work is written as generators so
// the page can run it in slices and the tests can run it to the end.

/** A pair of members is compared only if both cast at least this many of the same votes. */
export const MIN_SHARED = 20;
/** A member is included only with at least this many votes in the period (W-NOMINATE's default, as on day 100). */
export const MIN_VOTES = 20;
/** The thresholds the network is built at: 50% to 95% agreement in steps of 5 points. */
export const THRESHOLDS = Array.from({ length: 10 }, (_, i) => Math.round((0.5 + 0.05 * i) * 100) / 100);

/* ------------------------------------------------------------------ decoding (as on day 100) */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const longDate = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/** Unpack one chamber of ROLLCALLS: each member's votes (1 yes, -1 no, 0 none or not a member) and party at each vote. */
export function decode(chamber, alphabet) {
  const code = new Int16Array(128).fill(-1);
  for (let i = 0; i < alphabet.length; i++) code[alphabet.charCodeAt(i)] = i;
  const m = chamber.votes.length, pow = [1, 3, 9, 27];
  const members = chamber.members.map(([name, from, first, n, packed, changes], id) => {
    if (!(first >= 0 && n >= 1 && first + n <= m && packed.length === Math.ceil(n / 4))) throw new Error(`member ${name}: bad window`);
    const votes = new Int8Array(m);
    for (let t = 0; t < n; t++) {
      const c = code[packed.charCodeAt(t >> 2)];
      if (c < 0) throw new Error(`member ${name}: bad character`);
      const trit = Math.floor(c / pow[t & 3]) % 3;
      votes[first + t] = trit === 1 ? 1 : trit === 2 ? -1 : 0;
    }
    const partyAt = (v) => { let p = changes[0][1]; for (const [at, q] of changes) if (at <= v) p = q; return chamber.parties[p]; };
    return { id, name, from, first, last: first + n - 1, votes, partyAt };
  });
  return { ...chamber, members, dates: chamber.votes.map((v) => v[0]) };
}

/** The whole term, then each calendar year with at least 40 votes. */
export function periods(dec) {
  const d = dec.dates;
  const one = (value, label, list) => ({ value, label, from: list[0], to: list.at(-1), votes: list.length, detail: `${longDate(list[0])} to ${longDate(list.at(-1))}: ${list.length} votes` });
  const out = [one("all", "Whole term", d)];
  for (const y of [...new Set(d.map((x) => x.slice(0, 4)))]) {
    const inYear = d.filter((x) => x.startsWith(y));
    if (inYear.length >= 40) out.push(one(y, `${y} only`, inYear));
  }
  return out;
}

/** The votes in [from, to] and the members with at least minVotes of them; each member's party is the one at their last vote. */
export function selectPeriod(dec, from, to, minVotes = MIN_VOTES) {
  const cols = [];
  dec.dates.forEach((d, j) => { if (d >= from && d <= to) cols.push(j); });
  const rows = [];
  let tooFew = 0;
  for (const mem of dec.members) {
    let cast = 0, last = -1, sat = 0;
    for (const j of cols) { if (j >= mem.first && j <= mem.last) sat++; if (mem.votes[j]) { cast++; last = j; } }
    if (!cast) continue;
    if (cast < minVotes) { tooFew++; continue; }
    rows.push({ ...mem, cast, sat, party: mem.partyAt(last) });
  }
  return { cols, rows, tooFew, from, to };
}

/* ------------------------------------------------------------------ agreement */

const popcount = (x) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

/**
 * Agreement between every pair: the share of the votes both cast on which they took the same side,
 * A_ik = (both yes + both no) / (both voted). Returns { n, A: Float64Array (NaN where fewer than MIN_SHARED votes are
 * shared), shared: Int32Array } through a generator that yields every few members.
 */
export function* agreementSteps(sel, minShared = MIN_SHARED) {
  const n = sel.rows.length, m = sel.cols.length, W = Math.ceil(m / 32);
  const Y = new Uint32Array(n * W), N = new Uint32Array(n * W);
  for (let i = 0; i < n; i++) {
    const votes = sel.rows[i].votes;
    for (let k = 0; k < m; k++) {
      const v = votes[sel.cols[k]];
      if (v > 0) Y[i * W + (k >> 5)] |= 1 << (k & 31);
      else if (v < 0) N[i * W + (k >> 5)] |= 1 << (k & 31);
    }
  }
  yield { done: 0, of: n };
  const A = new Float64Array(n * n), shared = new Int32Array(n * n);
  const rowsPerStep = Math.max(1, Math.floor(150000 / Math.max(1, n * W)));
  for (let i = 0; i < n; i++) {
    A[i * n + i] = 1;
    let s = 0;
    for (let w = 0; w < W; w++) s += popcount(Y[i * W + w] | N[i * W + w]);
    shared[i * n + i] = s;
    for (let k = i + 1; k < n; k++) {
      let both = 0, same = 0;
      for (let w = 0; w < W; w++) {
        const yi = Y[i * W + w], ni = N[i * W + w], yk = Y[k * W + w], nk = N[k * W + w];
        both += popcount((yi | ni) & (yk | nk));
        same += popcount(yi & yk) + popcount(ni & nk);
      }
      const a = both >= minShared ? same / both : NaN;
      A[i * n + k] = A[k * n + i] = a;
      shared[i * n + k] = shared[k * n + i] = both;
    }
    if (i % rowsPerStep === rowsPerStep - 1) yield { done: i + 1, of: n };
  }
  return { n, A, shared };
}

/** Run a step generator to the end. */
export function finish(gen) { for (;;) { const s = gen.next(); if (s.done) return s.value; } }

/** The k members member i agrees with most and least often, among those sharing at least MIN_SHARED votes. */
export function neighbours(ag, rows, i, k = 10) {
  const list = [];
  for (let j = 0; j < ag.n; j++) if (j !== i && Number.isFinite(ag.A[i * ag.n + j])) list.push({ j, name: rows[j].name, party: rows[j].party, a: ag.A[i * ag.n + j], shared: ag.shared[i * ag.n + j] });
  const most = [...list].sort((p, q) => q.a - p.a || q.shared - p.shared || p.name.localeCompare(q.name)).slice(0, k);
  const least = [...list].sort((p, q) => p.a - q.a || q.shared - p.shared || p.name.localeCompare(q.name)).slice(0, k);
  return { most, least, compared: list.length };
}

/* ------------------------------------------------------------------ party cohesion */

/**
 * For each party (by the party each member voted under at each vote): the Rice index, the mean over votes on which at
 * least two of its members voted of |yes - no| / (yes + no); the share of those votes on which every member voting took
 * the same side; and the mean agreement over pairs of its members (party as at their last vote). Also each member's
 * loyalty: the share of their votes cast on the side of their party's majority, over votes where that majority is not
 * a tie. Rice (1925) defined the index as the absolute difference between the percentages voting yes and no.
 * A generator, yielding every 40 votes.
 */
export function* cohesionSteps(sel, ag) {
  const parties = new Map();
  const get = (p) => { if (!parties.has(p)) parties.set(p, { party: p, rice: 0, votes: 0, unanimous: 0, members: 0, pairSum: 0, pairs: 0 }); return parties.get(p); };
  for (const r of sel.rows) get(r.party).members++;
  const loyal = new Int32Array(sel.rows.length), counted = new Int32Array(sel.rows.length);
  let step = 0;
  for (const j of sel.cols) {
    const tally = new Map();
    sel.rows.forEach((r, i) => {
      const v = r.votes[j];
      if (!v) return;
      const p = r.partyAt(j);
      if (!tally.has(p)) tally.set(p, { y: 0, n: 0, who: [] });
      const t = tally.get(p);
      v > 0 ? t.y++ : t.n++;
      t.who.push(i);
    });
    for (const [p, t] of tally) {
      if (t.y + t.n >= 2) {
        const e = get(p);
        e.rice += Math.abs(t.y - t.n) / (t.y + t.n);
        e.votes++;
        if (t.y === 0 || t.n === 0) e.unanimous++;
      }
      if (t.y === t.n) continue;
      const side = t.y > t.n ? 1 : -1;
      for (const i of t.who) { counted[i]++; if (sel.rows[i].votes[j] === side) loyal[i]++; }
    }
    if (++step % 40 === 0) yield { done: step, of: sel.cols.length };
  }
  if (ag) {
    for (let i = 0; i < ag.n; i++) for (let k = i + 1; k < ag.n; k++) {
      if (sel.rows[i].party !== sel.rows[k].party) continue;
      const a = ag.A[i * ag.n + k];
      if (!Number.isFinite(a)) continue;
      const e = get(sel.rows[i].party);
      e.pairSum += a; e.pairs++;
    }
  }
  const out = [...parties.values()].map((e) => ({
    party: e.party, members: e.members, votes: e.votes,
    rice: e.votes ? e.rice / e.votes : NaN, unanimous: e.votes ? e.unanimous / e.votes : NaN,
    agreement: e.pairs ? e.pairSum / e.pairs : NaN,
  })).sort((a, b) => b.members - a.members || a.party.localeCompare(b.party));
  return { parties: out, loyalty: Array.from(loyal, (l, i) => (counted[i] ? l / counted[i] : NaN)), loyaltyVotes: Array.from(counted) };
}

/* ------------------------------------------------------------------ the network */

/** Links between members who agree on at least a share t of the votes both cast (and share MIN_SHARED votes): CSR form. */
export function graph(ag, t) {
  const { n, A } = ag;
  const deg = new Int32Array(n);
  const eps = 1e-12;
  for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) if (A[i * n + k] >= t - eps) { deg[i]++; deg[k]++; }
  const start = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + deg[i];
  const adj = new Int32Array(start[n]), fill = start.slice(0, n);
  for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) if (A[i * n + k] >= t - eps) { adj[fill[i]++] = k; adj[fill[k]++] = i; }
  return { n, t, start, adj, edges: start[n] / 2, degree: deg };
}

/** Connected components: { count, of: Int32Array component of each node, sizes }. */
export function components(g) {
  const of = new Int32Array(g.n).fill(-1), sizes = [];
  for (let s = 0; s < g.n; s++) {
    if (of[s] >= 0) continue;
    const c = sizes.length, queue = [s];
    of[s] = c;
    let size = 0;
    while (queue.length) { const v = queue.pop(); size++; for (let e = g.start[v]; e < g.start[v + 1]; e++) { const w = g.adj[e]; if (of[w] < 0) { of[w] = c; queue.push(w); } } }
    sizes.push(size);
  }
  return { count: sizes.length, of, sizes };
}

/**
 * Betweenness centrality of every node by Brandes' algorithm (2001) for an unweighted, undirected graph: the sum over
 * pairs s, t of other nodes of the share of shortest s-t paths that pass through the node, divided by the number of
 * such pairs, (n - 1)(n - 2) / 2. A node off every shortest path scores 0; the centre of a star scores 1.
 * Yields after every few sources.
 */
export function* betweennessSteps(g) {
  const { n, start, adj } = g;
  const cb = new Float64Array(n);
  const sigma = new Float64Array(n), dist = new Int32Array(n), delta = new Float64Array(n);
  const order = new Int32Array(n), queue = new Int32Array(n);
  // Each node's predecessors on shortest paths from the source, as linked lists in flat arrays, so the backward pass
  // touches only those links and not every link of the graph.
  const predHead = new Int32Array(n), predNext = new Int32Array(Math.max(1, 2 * g.edges)), predVal = new Int32Array(Math.max(1, 2 * g.edges));
  const per = Math.max(1, Math.floor(400000 / Math.max(1, n + 2 * g.edges)));
  for (let s = 0; s < n; s++) {
    sigma.fill(0); dist.fill(-1); delta.fill(0); predHead.fill(-1);
    sigma[s] = 1; dist[s] = 0;
    let head = 0, tail = 0, count = 0, np = 0;
    queue[tail++] = s;
    while (head < tail) {
      const v = queue[head++], dv = dist[v] + 1;
      order[count++] = v;
      for (let e = start[v]; e < start[v + 1]; e++) {
        const w = adj[e];
        if (dist[w] < 0) { dist[w] = dv; queue[tail++] = w; }
        if (dist[w] === dv) { sigma[w] += sigma[v]; predVal[np] = v; predNext[np] = predHead[w]; predHead[w] = np++; }
      }
    }
    for (let c = count - 1; c > 0; c--) {
      const w = order[c], coeff = (1 + delta[w]) / sigma[w];
      for (let p = predHead[w]; p >= 0; p = predNext[p]) { const v = predVal[p]; delta[v] += sigma[v] * coeff; }
      cb[w] += delta[w];
    }
    if (s % per === per - 1) yield { done: s + 1, of: n };
  }
  // Each unordered pair was counted from both ends.
  const pairs = ((n - 1) * (n - 2)) / 2;
  return Array.from(cb, (x) => (pairs > 0 ? x / 2 / pairs : 0));
}

/** Links from each node to members of another party. */
export function crossParty(g, rows) {
  return Array.from({ length: g.n }, (_, i) => { let c = 0; for (let e = g.start[i]; e < g.start[i + 1]; e++) if (rows[g.adj[e]].party !== rows[i].party) c++; return c; });
}

/**
 * Whether two betweenness scores are the same. Members in symmetric positions get the same score, but Brandes' sums
 * can differ in the last bits, so equal means equal to within a relative 1e-9.
 */
export const sameScore = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-300);

/** The k nodes with the highest betweenness (members tied on the same score in alphabetical order), only those above zero. */
export function topBridges(bc, rows, k = 10) {
  return rows.map((r, i) => ({ i, name: r.name, party: r.party, b: bc[i] })).filter((x) => x.b > 0)
    .sort((a, b) => (sameScore(a.b, b.b) ? a.name.localeCompare(b.name) : b.b - a.b)).slice(0, k);
}

/** How many members share a score: the number whose betweenness is the same as x (see sameScore). */
export const sharing = (bc, x) => { let c = 0; for (const v of bc) if (sameScore(v, x)) c++; return c; };

/**
 * Competition ranks for display: 1 + the number of members with a strictly higher score, so members tied on the same
 * score share the best rank of their group; tied[i] is how many others share member i's score.
 */
export function competitionRanks(bc) {
  const n = bc.length, idx = Array.from(bc, (_, i) => i).sort((a, b) => bc[b] - bc[a]);
  const rank = new Int32Array(n), tied = new Int32Array(n);
  for (let s = 0; s < n;) {
    let e = s;
    while (e + 1 < n && sameScore(bc[idx[e + 1]], bc[idx[s]])) e++;
    for (let t = s; t <= e; t++) { rank[idx[t]] = s + 1; tied[idx[t]] = e - s; }
    s = e + 1;
  }
  return { rank, tied };
}

/** Ranks from 1 for the largest, ties sharing their average rank. */
export function ranksDesc(v) {
  const idx = Array.from(v, (_, i) => i).sort((a, b) => v[b] - v[a]);
  const r = new Array(v.length);
  for (let s = 0; s < idx.length;) {
    let e = s;
    while (e + 1 < idx.length && v[idx[e + 1]] === v[idx[s]]) e++;
    for (let t = s; t <= e; t++) r[idx[t]] = (s + e) / 2 + 1;
    s = e + 1;
  }
  return r;
}

/** Spearman's rank correlation; NaN when either vector is constant. */
export function spearman(x, y) {
  const rx = ranksDesc(x), ry = ranksDesc(y), n = x.length;
  const mx = rx.reduce((s, v) => s + v, 0) / n, my = ry.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (rx[i] - mx) * (ry[i] - my); sxx += (rx[i] - mx) ** 2; syy += (ry[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/** How many of the top k at one threshold are also in the top k at another. */
export const overlap = (a, b) => { const s = new Set(a.map((x) => x.i)); return b.filter((x) => s.has(x.i)).length; };

/* ------------------------------------------------------------------ layout */

/**
 * Positions for the drawing by classical scaling of disagreement: the two leading eigenvectors (by power iteration
 * with deflation) of the double-centred matrix J A J, scaled by the square roots of their eigenvalues. Pairs that share
 * too few votes take the average agreement; the layout only places the drawing and enters no result.
 */
export function* layoutSteps(ag, { iterations = 200, seed = 1 } = {}) {
  const { n } = ag;
  // The heavy loops live in small plain functions, which the JavaScript engine optimises on their own; inside the
  // generator they ran unoptimised at its first steps and held the page for a tenth of a second or more.
  const B = centredAgreement(ag);
  yield { dim: 0, it: -1 };
  let a = seed >>> 0;
  const rand = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5; };
  const vecs = [], vals = [];
  const w = new Float64Array(n);
  for (let d = 0; d < 2; d++) {
    const v = new Float64Array(n);
    for (let i = 0; i < n; i++) v[i] = rand();
    let lambda = 0;
    for (let it = 0; it < iterations; it++) {
      lambda = powerStep(B, n, v, w, vecs);
      if (it % 10 === 9) yield { dim: d, it };
    }
    vecs.push(v); vals.push(Math.max(0, lambda));
  }
  return Array.from({ length: n }, (_, i) => [vecs[0][i] * Math.sqrt(vals[0]), vecs[1][i] * Math.sqrt(vals[1])]);
}

/** The double-centred agreement matrix J A J, with pairs who share too few votes given the average agreement. */
function centredAgreement({ n, A }) {
  let total = 0, cnt = 0;
  for (let k = 0; k < n * n; k++) { const x = A[k]; if (x === x) { total += x; cnt++; } }
  const fillValue = cnt ? total / cnt : 0.5;
  const B = new Float64Array(n * n);
  for (let k = 0; k < n * n; k++) { const x = A[k]; B[k] = x === x ? x : fillValue; }
  const rowMean = new Float64Array(n);
  let grand = 0;
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < n; k++) s += B[i * n + k]; rowMean[i] = s / n; grand += s; }
  grand /= n * n;
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) B[i * n + k] += grand - rowMean[i] - rowMean[k];
  return B;
}

/** One round of power iteration with deflation: v <- B v / |B v| after removing the vectors already found. Returns v'Bv. */
function powerStep(B, n, v, w, found) {
  for (const u of found) { let p = 0; for (let i = 0; i < n; i++) p += u[i] * v[i]; for (let i = 0; i < n; i++) v[i] -= p * u[i]; }
  for (let i = 0; i < n; i++) { let s = 0; const row = i * n; for (let k = 0; k < n; k++) s += B[row + k] * v[k]; w[i] = s; }
  let norm = 0, lambda = 0;
  for (let i = 0; i < n; i++) { norm += w[i] * w[i]; lambda += v[i] * w[i]; }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < n; i++) v[i] = w[i] / norm;
  return lambda;
}

/* ------------------------------------------------------------------ search */

const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Find members by name or place: an exact name wins, otherwise every member whose name or place contains every word. */
export function findMember(rows, query) {
  const raw = String(query ?? "");
  if (raw.length > 80) return { matches: [], error: "That is longer than any name here: 80 characters at most." };
  const q = fold(raw);
  if (!q) return { matches: [], error: "Type part of a name or a constituency." };
  // An exact name, or an exact constituency or district ("NY-3" is not "NY-13"), wins.
  const exact = rows.filter((r) => fold(r.name) === q || fold(r.from) === q);
  if (exact.length) return { matches: exact, error: null };
  const words = q.split(" ");
  // Matches on the name come before matches on the place, then alphabetical.
  const matches = rows.filter((r) => { const h = `${fold(r.name)} ${fold(r.from)}`; return words.every((w) => h.includes(w)); })
    .map((r) => ({ r, byName: words.every((w) => fold(r.name).includes(w)) ? 0 : 1 }))
    .sort((a, b) => a.byName - b.byName || a.r.name.localeCompare(b.r.name)).map((x) => x.r);
  return { matches, error: matches.length ? null : "Nobody of that name or place cast enough votes in this period to be included." };
}
