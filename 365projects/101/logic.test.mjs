import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import { ROLLCALLS } from "../data/rollcalls.js";
import {
  MIN_SHARED, MIN_VOTES, THRESHOLDS, decode, periods, selectPeriod, agreementSteps, finish, neighbours, cohesionSteps, graph,
  components, betweennessSteps, crossParty, topBridges, ranksDesc, spearman, overlap, layoutSteps, findMember, sameScore, sharing, competitionRanks,
} from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const A = ROLLCALLS.alphabet;
const pack = (trits) => { let s = ""; for (let i = 0; i < trits.length; i += 4) s += A[(trits[i] || 0) + 3 * (trits[i + 1] || 0) + 9 * (trits[i + 2] || 0) + 27 * (trits[i + 3] || 0)]; return s; };
/** A hand-made selection: rows of 1 (yes), -1 (no), 0 (none), with one party each. */
function selection(rows, parties) {
  const ps = [...new Set(parties)];
  const ch = {
    parties: ps, votes: rows[0].map((_, j) => [`2025-01-${String(1 + (j % 28)).padStart(2, "0")}`, "t", 0, 0]),
    members: rows.map((r, i) => [`M${i}`, `Place ${i}`, 0, r.length, pack(r.map((v) => (v === 1 ? 1 : v === -1 ? 2 : 0))), [[r.findIndex((v) => v), ps.indexOf(parties[i])]]]),
  };
  return selectPeriod(decode(ch, A), "0000", "9999", 1);
}
/** A graph object from an edge list. */
function edgesToGraph(n, edges) {
  const ag = { n, A: new Float64Array(n * n).fill(0) };
  for (const [a, b] of edges) ag.A[a * n + b] = ag.A[b * n + a] = 1;
  return graph(ag, 0.5);
}

test("agreement counts only the votes both cast, and pairs sharing too few are not compared", () => {
  const sel = selection([[1, 1, -1, 0, 1], [1, -1, -1, 1, 0], [0, 0, 0, 0, 1]], ["P", "P", "Q"]);
  const ag = finish(agreementSteps(sel, 2));
  // Members 0 and 1 both voted on votes 0, 1, 2: agree on 0 and 2.
  close(ag.A[0 * 3 + 1], 2 / 3);
  assert.equal(ag.shared[0 * 3 + 1], 3);
  // Members 0 and 2 share one vote, fewer than 2: not compared.
  assert.ok(Number.isNaN(ag.A[0 * 3 + 2]));
  assert.equal(ag.shared[2 * 3 + 0], 1);
  assert.equal(MIN_SHARED, 20);
  assert.equal(MIN_VOTES, 20);
});

test("agreement by bit counting matches a direct count over 40-odd votes and many members", () => {
  const r = rng(2);
  const rows = Array.from({ length: 30 }, () => Array.from({ length: 77 }, () => r.pick([1, -1, 0, 1, -1])));
  const sel = selection(rows, rows.map((_, i) => (i % 2 ? "P" : "Q")));
  const ag = finish(agreementSteps(sel, 1));
  for (const [i, k] of [[0, 1], [3, 29], [12, 17]]) {
    let both = 0, same = 0;
    for (let j = 0; j < 77; j++) if (rows[i][j] && rows[k][j]) { both++; if (rows[i][j] === rows[k][j]) same++; }
    close(ag.A[i * 30 + k], same / both);
    assert.equal(ag.shared[k * 30 + i], both);
  }
});

test("most and least agreeing members, ties ordered by shared votes", () => {
  const sel = selection([[1, 1, 1, 1], [1, 1, 1, -1], [-1, -1, -1, -1], [1, 1, 1, 1]], ["P", "P", "Q", "P"]);
  sel.rows.forEach((r, i) => { r.i = i; });
  const ag = finish(agreementSteps(sel, 1));
  const nb = neighbours(ag, sel.rows, 0, 2);
  assert.deepEqual(nb.most.map((x) => x.name), ["M3", "M1"]);
  assert.deepEqual(nb.least.map((x) => x.name), ["M2", "M1"]);
  close(nb.most[1].a, 0.75);
  assert.equal(nb.compared, 3);
});

test("the Rice index, unanimity, mean agreement and loyalty by hand", () => {
  // Party P: three members. Vote 0: yes, yes, no (Rice 1/3); vote 1: yes, yes, yes (Rice 1); vote 2: yes, no, none (Rice 0).
  const sel = selection([[1, 1, 1], [1, 1, -1], [-1, 1, 0], [1, -1, 1]], ["P", "P", "P", "Q"]);
  const ag = finish(agreementSteps(sel, 1));
  const c = finish(cohesionSteps(sel, ag));
  const P = c.parties.find((p) => p.party === "P"), Q = c.parties.find((p) => p.party === "Q");
  close(P.rice, (1 / 3 + 1 + 0) / 3);
  close(P.unanimous, 1 / 3);
  assert.equal(P.votes, 3);
  // Pairs: (0,1) agree 2 of 3; (0,2) agree 1 of 2; (1,2) agree 1 of 2.
  close(P.agreement, (2 / 3 + 1 / 2 + 1 / 2) / 3);
  // A party of one has no Rice index.
  assert.ok(Number.isNaN(Q.rice));
  // Loyalty of member 0: vote 0 with the majority (yes), vote 1 yes, vote 2 is a tie in P: 2 of 2.
  close(c.loyalty[0], 1); assert.equal(c.loyaltyVotes[0], 2);
  // Member 2: vote 0 no against a yes majority, vote 1 yes with it: 1 of 2.
  close(c.loyalty[2], 0.5);
});

/** Betweenness by brute force: enumerate every shortest path between every pair. */
function bruteBetweenness(n, edges) {
  const adj = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) { adj[a].push(b); adj[b].push(a); }
  const dist = (s) => { const d = new Array(n).fill(-1); d[s] = 0; const q = [s]; while (q.length) { const v = q.shift(); for (const w of adj[v]) if (d[w] < 0) { d[w] = d[v] + 1; q.push(w); } } return d; };
  const D = Array.from({ length: n }, (_, s) => dist(s));
  const cb = new Array(n).fill(0);
  for (let s = 0; s < n; s++) for (let t = s + 1; t < n; t++) {
    if (D[s][t] < 0) continue;
    const paths = [];
    const walk = (v, path) => { if (v === t) { paths.push(path); return; } for (const w of adj[v]) if (D[s][w] === D[s][v] + 1 && D[w][t] === D[v][t] - 1) walk(w, [...path, w]); };
    walk(s, [s]);
    for (const p of paths) for (const v of p.slice(1, -1)) cb[v] += 1 / paths.length;
  }
  const pairs = ((n - 1) * (n - 2)) / 2;
  return cb.map((x) => x / pairs);
}

test("Brandes' betweenness: a star, a path, and random graphs against counting every shortest path", () => {
  const star = finish(betweennessSteps(edgesToGraph(5, [[0, 1], [0, 2], [0, 3], [0, 4]])));
  close(star[0], 1); close(star[1], 0);
  // Path 0-1-2-3: node 1 lies on (0,2) and (0,3); there are 3 pairs of other nodes.
  const path = finish(betweennessSteps(edgesToGraph(4, [[0, 1], [1, 2], [2, 3]])));
  close(path[1], 2 / 3); close(path[0], 0);
  // A square: each pair of opposite corners has two shortest paths.
  const sq = finish(betweennessSteps(edgesToGraph(4, [[0, 1], [1, 2], [2, 3], [3, 0]])));
  close(sq[0], 0.5 / 3);
  const r = rng(6);
  for (let trial = 0; trial < 4; trial++) {
    const n = 12, edges = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (r() < 0.22) edges.push([a, b]);
    const fast = finish(betweennessSteps(edgesToGraph(n, edges))), slow = bruteBetweenness(n, edges);
    fast.forEach((x, i) => close(x, slow[i], 1e-12));
  }
});

test("links at a threshold, components, cross-party links and the top bridges", () => {
  const ag = { n: 4, A: Float64Array.from([1, 0.9, 0.6, NaN, 0.9, 1, 0.8, 0.2, 0.6, 0.8, 1, 0.75, NaN, 0.2, 0.75, 1]) };
  const g = graph(ag, 0.75);
  assert.equal(g.edges, 3);
  assert.deepEqual([...g.degree], [1, 2, 2, 1]);
  assert.equal(components(g).count, 1);
  assert.equal(components(graph(ag, 0.85)).count, 3);
  const rows = [{ name: "a", party: "P" }, { name: "b", party: "P" }, { name: "c", party: "Q" }, { name: "d", party: "Q" }];
  assert.deepEqual(crossParty(g, rows), [0, 1, 1, 0]);
  const bc = finish(betweennessSteps(g));
  assert.deepEqual(topBridges(bc, rows, 5).map((x) => x.name), ["b", "c"]);
  assert.deepEqual(THRESHOLDS, [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]);
});

test("ties: members in the same position share a score and a rank, and none is singled out", () => {
  // A path 0-1-2-3-4 with two leaves on node 2's far side mirrored: nodes 1 and 3 are symmetric.
  const g = edgesToGraph(5, [[0, 1], [1, 2], [2, 3], [3, 4]]);
  const bc = finish(betweennessSteps(g));
  assert.ok(sameScore(bc[1], bc[3]));
  assert.equal(sharing(bc, bc[1]), 2);
  const { rank, tied } = competitionRanks(bc);
  // Node 2 is first; nodes 1 and 3 share second place; the two ends share fourth, with betweenness 0.
  assert.deepEqual([...rank], [4, 2, 1, 2, 4]);
  assert.deepEqual([...tied], [1, 1, 0, 1, 1]);
  const rows = ["e", "d", "c", "b", "a"].map((name) => ({ name, party: "P" }));
  assert.deepEqual(topBridges(bc, rows, 3).map((x) => x.name), ["c", "b", "d"]);
  // Scores that differ only in the last bits count as the same.
  assert.ok(sameScore(0.1 + 0.2, 0.3) && !sameScore(0.3, 0.3001) && sameScore(0, 0));
});

test("ranks, Spearman, overlap and the layout's ordering", () => {
  assert.deepEqual(ranksDesc([5, 9, 9, 1]), [3, 1.5, 1.5, 4]);
  close(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  close(spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1);
  assert.ok(Number.isNaN(spearman([1, 1, 1], [1, 2, 3])));
  assert.equal(overlap([{ i: 1 }, { i: 2 }], [{ i: 2 }, { i: 3 }]), 1);
  // Two blocs: the layout's first axis separates them.
  const rows = [...Array(6)].map((_, i) => Array.from({ length: 30 }, (_, j) => (i < 3 ? 1 : -1) * (j % 7 === i ? -1 : 1)));
  const sel = selection(rows, ["P", "P", "P", "Q", "Q", "Q"]);
  const xy = finish(layoutSteps(finish(agreementSteps(sel, 1))));
  const side = xy.map((p) => Math.sign(p[0]));
  assert.ok(side.slice(0, 3).every((s) => s === side[0]) && side.slice(3).every((s) => s === -side[0]));
});

test("finding a member, with messages", () => {
  const rows = [{ name: "Ann Smith", from: "Leeds North" }, { name: "Siân Berry", from: "Brighton Pavilion" }];
  assert.equal(findMember(rows, "sian").matches[0].name, "Siân Berry");
  assert.equal(findMember(rows, "LEEDS").matches.length, 1);
  assert.match(findMember(rows, "  ").error, /Type part/);
  assert.match(findMember(rows, "zzz").error, /Nobody/);
  assert.match(findMember(rows, "a".repeat(81)).error, /80 characters/);
  // An exact district wins over districts that merely contain its digits.
  const us = [{ name: "Henry Cuellar", from: "TX-28" }, { name: "Someone Else", from: "TX-2" }];
  assert.deepEqual(findMember(us, "TX-2").matches.map((r) => r.name), ["Someone Else"]);
});

/* ---------- the real data ---------- */

const [UK, US] = ROLLCALLS.chambers;
function whole(ch) {
  const d = decode(ch, A);
  const p = periods(d)[0];
  const sel = selectPeriod(d, p.from, p.to);
  const ag = finish(agreementSteps(sel));
  return { sel, ag, coh: finish(cohesionSteps(sel, ag)) };
}

test("the finding: the US Democrats were more cohesive, and the parties separate above 60%", () => {
  const { sel, ag, coh } = whole(US);
  assert.equal(sel.rows.length, 445);
  const D = coh.parties.find((p) => p.party === "Democrat"), R = coh.parties.find((p) => p.party === "Republican");
  assert.equal(D.rice.toFixed(3), "0.917");
  assert.equal(R.rice.toFixed(3), "0.801");
  assert.equal(Math.round(D.unanimous * 100), 55);
  assert.equal(Math.round(R.unanimous * 100), 35);
  assert.equal(components(graph(ag, 0.6)).count, 1);
  const g65 = graph(ag, 0.65), c65 = components(g65);
  assert.equal(c65.count, 2);
  // The two groups are exactly the two parties.
  const groupOf = (party) => new Set(sel.rows.map((r, i) => (r.party === party ? c65.of[i] : null)).filter((x) => x != null));
  assert.equal(groupOf("Democrat").size, 1); assert.equal(groupOf("Republican").size, 1);
  assert.notDeepEqual([...groupOf("Democrat")], [...groupOf("Republican")]);
  // From 65% up there is no link between the parties at all.
  for (const t of THRESHOLDS.filter((x) => x >= 0.65)) assert.equal(crossParty(graph(ag, t), sel.rows).reduce((s, x) => s + x, 0), 0, `${t}`);
  // Up to 85% the two groups are the two parties; from 90% a few members are cut off from their own party too.
  assert.equal(components(graph(ag, 0.85)).count, 2);
  assert.ok(components(graph(ag, 0.9)).count > 2);
  // At 65% the highest betweenness inside the two clusters is shared by many members, so the page names none of them.
  const bc65 = finish(betweennessSteps(g65));
  assert.ok(sharing(bc65, topBridges(bc65, sel.rows, 1)[0].b) > 10);
});

test("the finding: in the Commons the top bridge changes with the threshold", () => {
  const { sel, ag, coh } = whole(UK);
  assert.equal(sel.rows.length, 644);
  const rice = Object.fromEntries(coh.parties.map((p) => [p.party, p.rice]));
  for (const p of ["Labour", "Conservative", "Liberal Democrat", "Scottish National Party", "Reform UK", "Democratic Unionist Party", "Green Party", "Plaid Cymru"]) assert.ok(rice[p] >= 0.97 && rice[p] <= 1, p);
  const top = (t) => { const g = graph(ag, t); return { g, comp: components(g), top: topBridges(finish(betweennessSteps(g)), sel.rows, 3) }; };
  const t60 = top(0.6), t75 = top(0.75), t80 = top(0.8), t90 = top(0.9), t95 = top(0.95);
  assert.equal(t60.top[0].name, "Ellie Chowns");
  assert.equal(t75.top[0].name, "Colum Eastwood");
  assert.equal(t80.top[0].name, "Colum Eastwood");
  assert.equal(t90.top[0].name, "David Mundell");
  assert.equal(t90.top[0].party, "Conservative");
  for (const t of [t60, t75, t80, t90]) assert.equal(t.comp.count, 1);
  assert.ok(t95.comp.count > 1);
});

test("the data still hold the sources' figures used here", () => {
  // Clerk of the House, 2024 roll call 100: 205 yeas and 213 nays; Commons division 2462: 57 Ayes and 279 Noes.
  const d = decode(US, A), v = d.refs.indexOf(2024100);
  assert.deepEqual([d.members.filter((m) => m.votes[v] > 0).length, d.members.filter((m) => m.votes[v] < 0).length], [205, 213]);
  const u = decode(UK, A), w = u.refs.indexOf(2462);
  assert.deepEqual([u.members.filter((m) => m.votes[w] > 0).length, u.members.filter((m) => m.votes[w] < 0).length], [57, 279]);
});
