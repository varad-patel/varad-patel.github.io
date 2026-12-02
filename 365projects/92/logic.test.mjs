import test from "node:test";
import assert from "node:assert/strict";
import {
  LETTERS, LIMITS, RULES, CRITERIA, HOLDS, SEARCH, permutations, parseProfile, toGroups, formatGroups, evaluate, rankingText,
  orderingViolation, paretoViolation, condorcetLoser, prefers, checkNow, checkProfile, searchSmall, searchSmallNow, searchSize, compositions,
} from "./logic.js";

const V = (text, n) => { const r = parseProfile(text, n); assert.ok(!r.errors, r.errors?.join(" ")); return r.voters; };
const G = (text, n) => toGroups(V(text, n));
const A = 0, B = 1, C = 2, D = 3;
const L = (cs) => cs.map((c) => LETTERS[c]).join("");
const show = (voters) => formatGroups(toGroups(voters)).replace(/\n/g, ", ");

/* ---------- the rules as rankings ---------- */

test("the rules rank the candidates: Condorcet's 81 voters (Stanford Encyclopedia, Voting Methods, section 3.1.1)", () => {
  const g = G("30: A > B > C\n1: A > C > B\n29: B > A > C\n10: B > C > A\n10: C > A > B\n1: C > B > A", 3);
  // Borda scores from the encyclopedia: A 101, B 109, C 33. The majority ordering is A > B > C.
  assert.deepEqual(evaluate("borda", g, 3).scores, [101, 109, 33]);
  assert.equal(rankingText(evaluate("borda", g, 3).rel), "B > A > C");
  assert.equal(rankingText(evaluate("majority", g, 3).rel), "A > B > C");
  assert.equal(rankingText(evaluate("copeland", g, 3).rel), "A > B > C");
  // Plurality: A 31, B 39, C 11. Instant runoff: C goes, its 10 C > A > B voters lift A to 41 of 81.
  assert.equal(rankingText(evaluate("plurality", g, 3).rel), "B > A > C");
  assert.deepEqual(evaluate("irv", g, 3).winners, [A]);
  assert.equal(rankingText(evaluate("irv", g, 3).rel), "A > B > C");
  assert.equal(rankingText(evaluate("dictator", g, 3).rel), "A > B > C");
});

test("Condorcet's paradox: pairwise majority goes round in a circle, so it is not an ordering", () => {
  const g = G("1: A > B > C\n1: B > C > A\n1: C > A > B", 3);
  const m = evaluate("majority", g, 3);
  assert.deepEqual(m.winners, []);
  assert.ok(orderingViolation(m.rel));
  assert.equal(rankingText(m.rel), null);
  // Every other rule ties all three.
  for (const k of ["plurality", "irv", "borda", "copeland", "schulze"]) assert.equal(rankingText(evaluate(k, g, 3).rel), "A = B = C", k);
});

test("ranking by repeated choice: instant runoff's winner first, then the winner among the rest", () => {
  // 4 A > B > C > D, 3 B > C > D > A, 2 C > D > B > A: D, then C, go; B wins 5-4. Among A, C, D: C wins; then A beats D.
  const g = G("4: A > B > C > D\n3: B > C > D > A\n2: C > D > B > A", 4);
  const r = evaluate("irv", g, 4);
  assert.deepEqual(r.winners, [B]);
  assert.equal(rankingText(r.rel), "B > C > D > A");
});

/* ---------- worked examples from the Stanford Encyclopedia (Pacuit, Voting Methods) ---------- */

test("independence of irrelevant alternatives: moving X reverses the Borda ranking of A, B and C (section 4.2)", () => {
  // Scenario 1: 3 A > B > C > X, 2 B > C > A > X, 2 C > A > B > X. Scores A 15, B 14, C 13, X 0. X is D here.
  const s1 = G("3: A > B > C > D\n2: B > C > A > D\n2: C > A > B > D", 4);
  const s2 = G("3: A > B > C > D\n2: B > C > D > A\n2: C > D > A > B", 4);
  assert.deepEqual(evaluate("borda", s1, 4).scores, [15, 14, 13, 0]);
  assert.deepEqual(evaluate("borda", s2, 4).scores, [11, 12, 13, 6]);
  assert.equal(rankingText(evaluate("borda", s1, 4).rel), "A > B > C > D");
  assert.equal(rankingText(evaluate("borda", s2, 4).rel), "C > B > A > D");
  // The check finds a violation at scenario 1, and what it reports is real.
  const w = checkNow("borda", V("3: A > B > C > D\n2: B > C > A > D\n2: C > A > B > D", 4), 4).iia;
  assert.ok(w.broken);
  const [x, y] = w.pair;
  for (const g of [toGroups(w.profiles[0]), toGroups(w.profiles[1])]) assert.ok(g);
  const before = w.profiles[0], after = w.profiles[1];
  before.forEach((r, i) => assert.equal(r.indexOf(x) < r.indexOf(y), after[i].indexOf(x) < after[i].indexOf(y)));
  assert.notEqual(evaluate("borda", toGroups(before), 4).rel[x][y], evaluate("borda", toGroups(after), 4).rel[x][y]);
  assert.equal(w.m, 1);
});

const RAISE = "6: A > B > C\n5: C > A > B\n4: B > C > A\n2: B > A > C";

test("monotonicity: two voters moving A up make A lose instant runoff (section 3.2, plurality with runoff)", () => {
  assert.deepEqual(evaluate("irv", G(RAISE, 3), 3).winners, [A]);
  assert.deepEqual(evaluate("irv", G("8: A > B > C\n5: C > A > B\n4: B > C > A", 3), 3).winners, [C]);
  const w = checkNow("irv", V(RAISE, 3), 3).monotonicity;
  assert.ok(w.broken);
  // One voter is not enough: A 7, B 5, C 5, and the tie for last place lets A win one way.
  assert.deepEqual(evaluate("irv", G("7: A > B > C\n5: C > A > B\n4: B > C > A\n1: B > A > C", 3), 3).winners, [A, C]);
  assert.equal(w.m, 2);
  assert.equal(w.k, 1);
  assert.deepEqual(w.from, [B, A, C]);
  assert.deepEqual(w.to, [A, B, C]);
  assert.deepEqual(w.results[1].winners, [C]);
});

test("the no-show paradox: two A > B > C voters staying home turn C into B (section 3.3)", () => {
  const P = V("4: A > B > C\n3: B > C > A\n1: C > A > B\n3: C > B > A", 3);
  assert.deepEqual(evaluate("irv", toGroups(P), 3).winners, [C]);
  assert.deepEqual(evaluate("irv", G("2: A > B > C\n3: B > C > A\n1: C > A > B\n3: C > B > A", 3), 3).winners, [B]);
  const w = checkNow("irv", P, 3).participation;
  assert.ok(w.broken);
  // Whatever the search reports must be a real no-show: the voters who join make the result worse for themselves.
  assert.deepEqual(evaluate("irv", toGroups(w.profiles[0]), 3).winners, w.results[0].winners);
  assert.deepEqual(evaluate("irv", toGroups(w.profiles[1]), 3).winners, w.results[1].winners);
  assert.ok(prefers(w.ranking, w.results[0].winners, w.results[1].winners));
  assert.equal(w.profiles[1].length - w.profiles[0].length, w.k);
});

test("consistency: Zwicker's two districts defeat every Condorcet method (section 3.3)", () => {
  const d1 = G("2: A > B > C\n2: B > C > A\n2: C > A > B", 3);
  const d2 = G("1: A > B > C\n2: B > A > C", 3);
  const both = G("3: A > B > C\n2: B > C > A\n2: C > A > B\n2: B > A > C", 3);
  for (const k of ["copeland", "schulze"]) {
    assert.deepEqual(evaluate(k, d1, 3).winners, [A, B, C], k);
    assert.deepEqual(evaluate(k, d2, 3).winners, [B], k);
    assert.deepEqual(evaluate(k, both, 3).winners, [A], k);
  }
  const w = checkNow("copeland", V("3: A > B > C\n2: B > C > A\n2: C > A > B\n2: B > A > C", 3), 3).consistency;
  assert.ok(w.broken);
  assert.equal(w.profiles[0].length + w.profiles[1].length, 9);
  assert.ok(!w.results[2].winners.some((x) => w.both.includes(x)));
});

/* ---------- one-profile criteria ---------- */

test("weak Pareto: a single voter A > B > C; plurality leaves B level with C", () => {
  const w = checkNow("plurality", V("1: A > B > C", 3), 3);
  assert.deepEqual(w.pareto.pair, [B, C]);
  assert.equal(rankingText(w.pareto.result.rel), "A > B = C");
  assert.ok(!checkNow("borda", V("1: A > B > C", 3), 3).pareto.broken);
});

test("Condorcet winner and loser: plurality elects the Condorcet loser (section 3.1.1 notes it can)", () => {
  // 3 A > B > C, 2 B > C > A, 2 C > B > A: A has most first preferences but loses to B and to C 3-4.
  const P = V("3: A > B > C\n2: B > C > A\n2: C > B > A", 3);
  const g = toGroups(P);
  assert.equal(condorcetLoser(g, 3), A);
  const w = checkNow("plurality", P, 3);
  assert.ok(w.condorcetLoser.broken);
  assert.ok(w.condorcetWinner.broken);
  assert.equal(w.condorcetWinner.candidate, B);
  for (const k of ["irv", "borda", "copeland", "schulze", "majority"]) assert.ok(!checkNow(k, P, 3).condorcetLoser.broken, k);
});

/* ---------- non-dictatorship ---------- */

test("non-dictatorship: the dictatorship rule copies voter 1; every other rule overrules every voter somewhere", () => {
  const P = V("2: A > B > C\n1: C > B > A", 3);
  const d = checkNow("dictator", P, 3).dictator;
  assert.ok(d.broken);
  assert.equal(d.per.find((p) => !p.pair).voter, 0);
  for (const k of ["plurality", "irv", "borda", "copeland", "schulze", "majority"]) {
    const r = checkNow(k, P, 3).dictator;
    assert.ok(!r.broken, k);
    for (const p of r.per) {
      assert.ok(p.pair, `${k}: group ${L(p.group.ranking)} has no witness`);
      if (p.at === "built") {
        const q = p.profile, [x, y] = p.pair;
        assert.ok(q[p.voter].indexOf(x) < q[p.voter].indexOf(y));
        assert.notEqual(evaluate(k, toGroups(q), 3).rel[x][y], 1);
      }
    }
  }
  // With a single voter, the Borda ranking copies that voter at every profile: a dictatorship of one.
  // The same holds for every rule here but plurality, which leaves A and C level; the page's reasons say so.
  for (const k of ["irv", "borda", "copeland", "schulze", "majority"]) {
    assert.ok(checkNow(k, V("1: B > A > C", 3), 3).dictator.broken, k);
    assert.match(HOLDS[k].dictator, /^With two or more voters/, k);
  }
  assert.ok(!checkNow("plurality", V("1: B > A > C", 3), 3).dictator.broken);
  assert.ok(!checkNow("plurality", V("1: B > A > C > D", 4), 4).dictator.broken);
});

/* ---------- the search over small profiles ---------- */

const ALL = Object.fromEntries(RULES.map((r) => [r.key, searchSmallNow(r.key)]));

test("the search covers 12,375 profiles of up to 11 voters", () => {
  const s = searchSize();
  assert.equal(s.all, 12375);
  assert.equal(s.iia, 1715);
  assert.equal(compositions(2, 6).length, 21);
  assert.equal(compositions(11, 6).length, 4368);
});

test("nothing the page states as always holding is ever broken in the search", () => {
  for (const [rule, claims] of Object.entries(HOLDS)) for (const crit of Object.keys(claims)) {
    if (crit === "dictator") continue;
    assert.equal(ALL[rule][crit], null, `${rule} is said to satisfy ${crit}, but the search broke it`);
  }
});

test("Arrow's theorem: every rule breaks at least one of social ordering, weak Pareto, independence and non-dictatorship", () => {
  for (const r of RULES) {
    const arrow = ["ordering", "pareto", "iia"].filter((k) => ALL[r.key][k]);
    if (r.key === "dictator") assert.deepEqual(arrow, []);
    else assert.ok(arrow.length >= 1, `${r.key} passed every condition the search tests`);
  }
  // Each escape route gives up exactly one condition: majority loses ordering, the dictatorship loses non-dictatorship,
  // instant runoff, the Borda count, Copeland and Schulze lose independence only (each has a stated reason for
  // ordering and weak Pareto, which the test above holds against the search).
  assert.deepEqual(["ordering", "pareto", "iia"].filter((k) => ALL.majority[k]), ["ordering"]);
  for (const k of ["irv", "borda", "copeland", "schulze"]) {
    assert.deepEqual(["ordering", "pareto", "iia"].filter((c) => ALL[k][c]), ["iia"], k);
    assert.ok(HOLDS[k].ordering && HOLDS[k].pareto, k);
  }
  assert.deepEqual(["ordering", "pareto", "iia"].filter((k) => ALL.plurality[k]), ["pareto", "iia"]);
});

test("the search's first violations, read by hand", () => {
  // Plurality, weak Pareto: one voter A > B > C; B and C both have no first preferences.
  assert.equal(formatGroups(ALL.plurality.pareto.profile), "1: A > B > C");
  // Plurality, independence: one voter, A > B > C then C > A > B. A over B both times, but A is above B only the first time.
  const pi = ALL.plurality.iia;
  assert.deepEqual([formatGroups(pi.profiles[0]), formatGroups(pi.profiles[1]), L(pi.pair)], ["1: A > B > C", "1: C > A > B", "AB"]);
  // Pairwise majority, ordering: A > B > C and B > C > A. B beats C 2-0; A and B tie 1-1, A and C tie 1-1.
  assert.equal(formatGroups(ALL.majority.ordering.profile), "1: A > B > C\n1: B > C > A");
  // Instant runoff, participation: 4 A > B > C, 3 B > A > C, 2 C > B > A elect B (C goes, its voters go to B 5-4).
  // Two more C > B > A voters: C has 4, B is eliminated, B's voters go to A, who wins 7-4.
  const ip = ALL.irv.participation;
  assert.equal(formatGroups(ip.profiles[0]).replace(/\n/g, ", "), "4: A > B > C, 3: B > A > C, 2: C > B > A");
  assert.deepEqual([L(ip.results[0].winners), L(ip.results[1].winners), ip.k, L(ip.ranking)], ["B", "A", 2, "CBA"]);
  // Copeland, consistency: the two electorates elect {A, B, C} and {C}; together they elect B.
  const cc = ALL.copeland.consistency;
  assert.deepEqual(cc.results.map((r) => L(r.winners)), ["ABC", "C", "B"]);
  // The dictatorship: voter 1 ranks A first, but B beats both A and C head to head.
  assert.equal(formatGroups(ALL.dictator.condorcetWinner.profile), "1: A > B > C\n2: B > A > C");
});

test("every witness the search returns is real", () => {
  const n = 3;
  for (const r of RULES) for (const c of CRITERIA) {
    const w = ALL[r.key][c.key];
    if (!w) continue;
    const ev = (g) => evaluate(r.key, g, n);
    if (w.kind === "one") {
      const res = ev(w.profile);
      if (c.key === "ordering") assert.ok(orderingViolation(res.rel));
      if (c.key === "pareto") assert.deepEqual(paretoViolation(w.profile, res.rel, n), w.pair);
      if (c.key === "condorcetWinner") assert.ok(res.winners.join() !== String(w.candidate));
      if (c.key === "condorcetLoser") assert.ok(res.winners.includes(w.candidate));
      continue;
    }
    const res = w.profiles.map(ev);
    if (c.key === "iia") {
      const [x, y] = w.pair;
      assert.notEqual(res[0].rel[x][y], res[1].rel[x][y]);
      // The two profiles differ by one voter whose order of x and y is the same.
      assert.equal(w.from.indexOf(x) < w.from.indexOf(y), w.to.indexOf(x) < w.to.indexOf(y));
    }
    if (c.key === "monotonicity") { assert.deepEqual(res[0].winners, [w.candidate]); assert.ok(!res[1].winners.includes(w.candidate)); }
    if (c.key === "participation") assert.ok(prefers(w.ranking, res[0].winners, res[1].winners));
    if (c.key === "consistency") {
      const both = res[0].winners.filter((x) => res[1].winners.includes(x));
      assert.ok(both.length);
      assert.notDeepEqual(res[2].winners, both);
    }
  }
});

test("the search runs in short steps", () => {
  const it = searchSmall("schulze");
  let longest = 0, last = performance.now(), r = it.next();
  while (!r.done) { const now = performance.now(); longest = Math.max(longest, now - last); last = now; r = it.next(); }
  // Generous for a slow test machine; the page measures its own slices in the browser.
  assert.ok(longest < 200, `a step took ${longest.toFixed(0)} ms`);
});

/* ---------- the check on the visitor's profile ---------- */

test("every violation the profile check reports is real, on random profiles", () => {
  let found = 0;
  const perms = permutations(3);
  let seed = 7;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let t = 0; t < 25; t++) {
    const voters = Array.from({ length: 2 + Math.floor(rand() * 7) }, () => perms[Math.floor(rand() * 6)]);
    for (const r of RULES) {
      const res = checkNow(r.key, voters, 3);
      for (const c of CRITERIA) {
        const w = res[c.key];
        if (!w.broken || c.key === "dictator") continue;
        found++;
        if (w.kind === "two") {
          const [a, b] = w.profiles.map((p) => evaluate(r.key, toGroups(p), 3));
          if (c.key === "iia") assert.notEqual(a.rel[w.pair[0]][w.pair[1]], b.rel[w.pair[0]][w.pair[1]]);
          if (c.key === "monotonicity") { assert.deepEqual(a.winners, [w.candidate]); assert.ok(!b.winners.includes(w.candidate)); }
          if (c.key === "participation") assert.ok(prefers(w.ranking, a.winners, b.winners));
        }
        if (w.kind === "three") {
          assert.equal(w.profiles[0].length + w.profiles[1].length, voters.length);
          const both = w.results[0].winners.filter((x) => w.results[1].winners.includes(x));
          assert.ok(both.length && both.join() !== w.results[2].winners.join());
        }
      }
    }
  }
  assert.ok(found > 50, `only ${found}`);
});

test("too many ways to split the electorate: the consistency check says so instead of running for ever", () => {
  const r = checkNow("borda", V("100: A > B > C\n60: C > B > A\n40: B > A > C", 3), 3);
  assert.ok(!r.consistency.broken);
  assert.equal(r.consistency.tooMany, 101 * 61 * 41 - 2);
  assert.ok(r.consistency.tooMany > LIMITS.splits);
});

/* ---------- reading ballots ---------- */

test("profile text: merging, voter order and every error message", () => {
  const p = parseProfile("2: B > A > C\n1: A > B > C\n1: b a c", 3);
  assert.deepEqual(p.voters.map(L), ["BAC", "BAC", "BAC", "ABC"]);
  assert.match(p.notes[0], /counted with it/);
  assert.match(parseProfile("", 3).errors[0], /no ballots yet/);
  assert.match(parseProfile("A > B > C", 3).errors[0], /start with how many voters/);
  assert.match(parseProfile("2.5: A > B > C", 3).errors[0], /must be a whole number from 0 to 200/);
  assert.match(parseProfile("3: A > B > E", 3).errors[0], /"E" is not a candidate/);
  assert.match(parseProfile("3: A > B > C > D", 3).errors[0], /"D" is not a candidate/);
  assert.match(parseProfile("3: A ; B ; C", 3).errors[0], /";" is not allowed/);
  assert.match(parseProfile("3: A > B > B", 3).errors[0], /B appears twice/);
  assert.match(parseProfile("3: A > B", 3).errors[0], /C is missing/);
  assert.match(parseProfile("3: A > B", 4).errors[0], /C and D are missing/);
  assert.match(parseProfile("201: A > B > C", 3).errors[0], /more than the limit of 200/);
  assert.match(parseProfile("150: A > B > C\n51: C > B > A", 3).errors[0], /add up to 201 voters/);
  assert.match(parseProfile("0: A > B > C", 3).errors[0], /Every count is zero/);
  assert.match(parseProfile("1: A > B > C\n".repeat(25), 3).errors[0], /More than 24 lines/);
  assert.match(parseProfile("y".repeat(4001), 3).errors[0], /longer than 4,000/);
});
