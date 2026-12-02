import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import {
  LETTERS, LIMITS, RULES, winners, permutations, swaps, parseProfile, formatProfile, prefers, whoGains, withoutCandidate,
  spoilers, manipulationSearch, searchNow, lineProfile, analyse,
} from "./logic.js";

const P = (text, n) => { const r = parseProfile(text, n); assert.ok(!r.errors, r.errors?.join(" ")); return r.types; };
const A = 0, B = 1, C = 2, D = 3;
const L = (cs) => cs.map((c) => LETTERS[c]).join("");

/* ---------- worked by hand ---------- */

const SPLIT = "45: A > B > C\n40: B > C > A\n15: C > B > A";

test("splitting the vote: under plurality C (and B) are spoilers; the other five rules elect B and have none", () => {
  const t = P(SPLIT, 3);
  const r = analyse(t, 3);
  assert.equal(r.total, 100);
  // Plurality: A 45, B 40, C 15. Without C, B has 40 + 15 = 55 against A's 45. Without B, C has 40 + 15 = 55.
  assert.deepEqual(r.rules.plurality.winners, [A]);
  assert.deepEqual(r.rules.plurality.without.map((w) => L(w.winners)), ["B", "C", "B"]);
  assert.deepEqual(r.rules.plurality.spoilers, [B, C]);
  // The 55 voters who prefer B to A lose out from C's candidacy; the 45 who rank A first gain from it.
  const eff = r.rules.plurality.without[C].effect;
  assert.equal(eff.gainCount, 55);
  assert.equal(eff.loseCount, 45);
  // Runoff, instant runoff: C goes, B wins 55-45. Borda: A 90, B 140, C 70. B beats both rivals head to head.
  for (const k of ["twoRound", "irv", "borda", "copeland", "schulze"]) {
    assert.deepEqual(r.rules[k].winners, [B], k);
    assert.deepEqual(r.rules[k].spoilers, [], k);
  }
  assert.equal(r.condorcet, B);
});

test("splitting the vote: 6 of the 15 C > B > A voters switching to B > C > A elect B under plurality; 5 only tie", () => {
  const t = P(SPLIT, 3);
  const s = searchNow("plurality", t, 3);
  assert.deepEqual(s.before, [A]);
  assert.equal(s.groups[0], null); // the A > B > C voters already have their favourite
  // B > C > A voters: only C can overtake A, and C needs 46 first preferences: 31 of them switching to C > B > A.
  assert.equal(s.groups[1].m, 31);
  assert.deepEqual(s.groups[1].ballot, [C, B, A]);
  assert.deepEqual(s.groups[1].after, [C]);
  // C > B > A voters: B needs 46. With 5 switching B and A tie on 45, which does not make all of them better off.
  const g = s.groups[2];
  assert.equal(g.m, 6);
  assert.deepEqual(g.ballot, [B, C, A]);
  assert.equal(g.swapped, 1);
  assert.deepEqual(g.after, [B]);
  assert.deepEqual(winners("plurality", P("45: A > B > C\n40: B > C > A\n10: C > B > A\n5: B > C > A", 3), 3), [A, B]);
  assert.equal(g.effect.gainCount, 55);
  assert.equal(g.effect.loseCount, 45);
  // Coalitions: everyone who prefers B to A (55) voting B > A > C elects B; everyone who prefers C to A, C > A > B.
  assert.deepEqual(s.coalitions.found.map((f) => [f.target, f.size, L(f.ballot), L(f.after)]), [[B, 55, "BAC", "B"], [C, 55, "CAB", "C"]]);
});

const SQUEEZE = "35: A > B > C\n33: C > B > A\n32: B > C > A";

test("the centre squeeze: instant runoff elects C, and A is a spoiler: without A, B wins 67-33", () => {
  const t = P(SQUEEZE, 3);
  const r = analyse(t, 3);
  assert.deepEqual(r.rules.irv.winners, [C]);
  assert.deepEqual(r.rules.irv.without.map((w) => L(w.winners)), ["B", "C", "B"]);
  assert.deepEqual(r.rules.irv.spoilers, [A]);
  assert.deepEqual(r.rules.twoRound.spoilers, [A]);
  // Borda: A 70, B 132, C 98. B is the Condorcet winner (65-35 over A, 67-33 over C).
  assert.deepEqual(r.rules.borda.winners, [B]);
  assert.equal(r.condorcet, B);
  assert.deepEqual(r.pairwise[B], [65, 0, 67]);
  // Plurality elects A with 35; without B, C wins 65-35; without C, B wins 65-35.
  assert.deepEqual(r.rules.plurality.spoilers, [B, C]);
});

test("the centre squeeze: two A > B > C voters ranking B first save B from elimination under instant runoff", () => {
  const t = P(SQUEEZE, 3);
  const s = searchNow("irv", t, 3);
  const g = s.groups[0];
  // One voter: A 34, B 33, C 33. B and C tie for last; eliminating B elects C, eliminating C elects B: not better.
  assert.deepEqual(winners("irv", P("34: A > B > C\n1: B > A > C\n33: C > B > A\n32: B > C > A", 3), 3), [B, C]);
  // Two voters: A 33, B 34, C 33. Either way of breaking the tie for last elects B, with 67.
  assert.equal(g.m, 2);
  assert.deepEqual(g.ballot, [B, A, C]);
  assert.deepEqual(g.after, [B]);
  assert.equal(g.effect.gainCount, 67);
  assert.equal(g.effect.loseCount, 33);
  assert.deepEqual(g.effect.gain, [0, 2]);
});

// Pacuit, "Voting Methods", Stanford Encyclopedia of Philosophy, section 4.1: five voters, four candidates.
const PACUIT = "1: C > D > B > A\n1: B > A > C > D\n1: A > C > B > D\n1: A > C > D > B\n1: D > C > A > B";

test("Pacuit's Borda example: C wins 10 to 9; the third voter burying C under B and D elects A", () => {
  const t = P(PACUIT, 4);
  assert.deepEqual(winners("borda", t, 4), [C]);
  // The encyclopedia's scores: A 9, B 5, C 10, D 6; after the switch A 9, B 6, C 8, D 7.
  const swapped = P("1: C > D > B > A\n1: B > A > C > D\n1: A > B > D > C\n1: A > C > D > B\n1: D > C > A > B", 4);
  assert.deepEqual(winners("borda", swapped, 4), [A]);
  const s = searchNow("borda", t, 4);
  const g = s.groups[2];
  assert.equal(g.m, 1);
  assert.deepEqual(g.after, [A]);
  // No ranking one swap away works (A > B > C > D ties A and C on 9; C > A > B > D and A > C > D > B leave C ahead),
  // so the search reports one two swaps away.
  assert.equal(g.swapped, 2);
});

const CYCLE = "4: A > B > C\n3: B > C > A\n2: C > A > B";

test("a majority cycle: Schulze elects A, and B is a spoiler; Copeland ties all three, so it has none", () => {
  const t = P(CYCLE, 3);
  const r = analyse(t, 3);
  assert.equal(r.condorcet, null);
  // A beats B 6-3, B beats C 7-2, C beats A 5-4. Strongest paths: A to C min(6, 7) = 6 against 5, so A wins.
  assert.deepEqual(r.rules.schulze.winners, [A]);
  assert.deepEqual(r.rules.schulze.without.map((w) => L(w.winners)), ["B", "C", "A"]);
  assert.deepEqual(r.rules.schulze.spoilers, [B]);
  assert.deepEqual(r.rules.copeland.winners, [A, B, C]);
  assert.deepEqual(r.rules.copeland.spoilers, []);
  // Borda: A 10, B 10, C 7. Striking C breaks the tie in A's favour, so C is a spoiler too.
  assert.deepEqual(r.rules.borda.winners, [A, B]);
  assert.deepEqual(r.rules.borda.spoilers, [C]);
});

/* ---------- the definitions ---------- */

test("prefers: every new winner above every old one; a tie that keeps the old winner is not better", () => {
  assert.ok(prefers([A, B, C], [A], [B]));
  assert.ok(!prefers([A, B, C], [B], [A]));
  assert.ok(prefers([C, B, A], [C, B], [A]));
  assert.ok(!prefers([C, B, A], [A, B], [A]));
  assert.ok(!prefers([A, B, C], [A, C], [B]));
  const t = P("3: A > B > C\n2: C > B > A\n1: B > A > C", 3);
  const e = whoGains(t, [A], [B]);
  assert.deepEqual([e.gainCount, e.loseCount, e.neitherCount], [3, 3, 0]);
  const tie = whoGains(t, [A], [A, B]);
  assert.deepEqual([tie.gainCount, tie.loseCount, tie.neitherCount], [0, 0, 6]);
});

test("striking a candidate keeps every voter's order of the others", () => {
  const t = P("2: D > A > C > B\n1: B > D > C > A", 4);
  assert.deepEqual(withoutCandidate(t, A).map((x) => x.ranking), [[2, 1, 0], [0, 2, 1]]);
  assert.deepEqual(withoutCandidate(t, D).map((x) => x.ranking), [[A, C, B], [B, C, A]]);
});

test("permutations and swaps", () => {
  assert.equal(permutations(3).length, 6);
  assert.equal(permutations(4).length, 24);
  assert.deepEqual(permutations(3)[0], [A, B, C]);
  assert.equal(swaps([A, B, C], [C, B, A]), 3);
  assert.equal(swaps([A, B, C, D], [A, B, C, D]), 0);
  assert.equal(swaps([B, A, C], [A, B, C]), 1);
});

/* ---------- properties on random profiles ---------- */

function randomProfile(r, n, groups, maxCount) {
  const perms = permutations(n);
  const types = [];
  const used = new Set();
  for (let i = 0; i < groups; i++) {
    const p = r.pick(perms);
    if (used.has(p.join(""))) continue;
    used.add(p.join(""));
    types.push({ ranking: p, count: r.int(1, maxCount) });
  }
  return types;
}

test("Condorcet methods never have a spoiler when there is a Condorcet winner (it stays one when anyone else leaves)", () => {
  const r = rng(91);
  let checked = 0;
  for (let k = 0; k < 400; k++) {
    const n = r.int(3, 4);
    const t = randomProfile(r, n, r.int(2, 7), 9);
    const a = analyse(t, n);
    if (a.condorcet === null) continue;
    checked++;
    assert.deepEqual(a.rules.copeland.spoilers, []);
    assert.deepEqual(a.rules.schulze.spoilers, []);
    assert.deepEqual(a.rules.copeland.winners, [a.condorcet]);
  }
  assert.ok(checked > 150, `only ${checked} profiles with a Condorcet winner`);
});

test("under plurality a candidate nobody ranks first is never a spoiler", () => {
  const r = rng(7);
  for (let k = 0; k < 300; k++) {
    const n = r.int(3, 4);
    const t = randomProfile(r, n, r.int(1, 6), 9);
    const s = spoilers("plurality", t, n);
    for (const x of s.spoilers) assert.ok(t.some((g) => g.ranking[0] === x), `spoiler ${LETTERS[x]} with no first preferences`);
  }
});

test("every manipulation found is real, and none uses more voters than needed (checked by brute force)", () => {
  const r = rng(2026);
  let found = 0;
  for (let k = 0; k < 120; k++) {
    const n = r.int(3, 4);
    const t = randomProfile(r, n, r.int(2, 5), 7);
    for (const rule of RULES) {
      const s = searchNow(rule.key, t, n);
      const before = winners(rule.key, t, n);
      assert.deepEqual(s.before, before);
      s.groups.forEach((m, g) => {
        // Brute force: fewest voters of group g that can switch to any one ranking and gain.
        let fewest = Infinity;
        for (const p of permutations(n)) {
          if (p.join() === t[g].ranking.join()) continue;
          for (let k2 = 1; k2 <= t[g].count && k2 < fewest; k2++) {
            const trial = t.map((x, i) => (i === g ? { ranking: x.ranking, count: x.count - k2 } : x)).filter((x) => x.count);
            trial.push({ ranking: p, count: k2 });
            if (prefers(t[g].ranking, winners(rule.key, trial, n), before)) fewest = k2;
          }
        }
        if (m === null) { assert.equal(fewest, Infinity, `${rule.key}: group ${g} can gain but the search missed it`); return; }
        found++;
        assert.equal(m.m, fewest, `${rule.key}: group ${g}`);
        const trial = t.map((x, i) => (i === g ? { ranking: x.ranking, count: x.count - m.m } : x)).filter((x) => x.count);
        trial.push({ ranking: m.ballot, count: m.m });
        assert.deepEqual(winners(rule.key, trial, n), m.after);
        assert.ok(prefers(t[g].ranking, m.after, before));
        assert.equal(m.effect.gainCount + m.effect.loseCount + m.effect.neitherCount, t.reduce((a, x) => a + x.count, 0));
      });
      for (const f of s.coalitions.found) {
        const trial = t.filter((_, g) => !f.members.includes(g));
        trial.push({ ranking: f.ballot, count: f.size });
        assert.deepEqual(winners(rule.key, trial, n), f.after);
        for (const g of f.members) assert.ok(prefers(t[g].ranking, f.after, before));
      }
    }
  }
  assert.ok(found > 30, `only ${found} manipulations found`);
});

test("the search can be run in slices and gives the same answer", () => {
  const t = P(SPLIT, 3);
  const it = manipulationSearch("borda", t, 3);
  let steps = 0, r = it.next();
  while (!r.done) { steps++; r = it.next(); }
  assert.ok(steps > 10);
  assert.deepEqual(r.value, searchNow("borda", t, 3));
});

test("a rule that already elects a group's favourite leaves that group nothing to gain", () => {
  const t = P("3: A > B > C\n2: B > C > A", 3);
  for (const rule of RULES) {
    const s = searchNow(rule.key, t, 3);
    s.groups.forEach((m, g) => { if (m) assert.notEqual(t[g].ranking[0], s.before[0]); });
  }
  // A unanimous electorate: nobody can gain, under any rule.
  for (const rule of RULES) assert.deepEqual(searchNow(rule.key, P("5: B > A > C", 3), 3).groups, [null]);
});

/* ---------- voters on a line ---------- */

test("voters on a line: 100 voters, A at 20, B at 50, C at 80", () => {
  const g = lineProfile([20, 50, 80], 100);
  // A first for voters below 35, B between 35 and 65, C above 65; second choices split at 50.
  assert.equal(formatProfile(g.types), "35: A > B > C\n35: C > B > A\n15: B > A > C\n15: B > C > A");
  assert.ok(lineProfile([20, 20, 80]).error.includes("A and B stand at the same place"));
  // Every ranking a voter on a line can hold is single-peaked, so there is a Condorcet winner or a tie: never a cycle.
  const r = rng(3);
  for (let k = 0; k < 100; k++) {
    const pos = [...new Set(Array.from({ length: 4 }, () => 2 * r.int(0, 50)))];
    if (pos.length < 3) continue;
    const a = analyse(lineProfile(pos).types, pos.length);
    const d = a.pairwise;
    const n = pos.length;
    for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) {
      if (x === y || y === z || x === z) continue;
      assert.ok(!(d[x][y] > d[y][x] && d[y][z] > d[z][y] && d[z][x] > d[x][z]), "a majority cycle on a line");
    }
  }
});

test("the default line: A at 20, B at 46, C at 74; C wins plurality, and A is a spoiler", () => {
  const t = lineProfile([20, 46, 74]).types;
  // A first below 33 (33 voters), B from 33 to 60 (27), C above 60 (40).
  const a = analyse(t, 3);
  assert.deepEqual(a.rules.plurality.winners, [C]);
  assert.deepEqual(a.rules.plurality.spoilers, [A]);
  assert.deepEqual(a.rules.plurality.without[A].winners, [B]);
  assert.equal(a.condorcet, B);
});

/* ---------- reading ballots ---------- */

test("profile text: counts, letters and every error message", () => {
  assert.deepEqual(P("3: A > B > C\n2 C B A\n1: a,b,c", 3), [{ ranking: [A, B, C], count: 4 }, { ranking: [C, B, A], count: 2 }]);
  assert.match(parseProfile("3: A > B > C\n1: A B C", 3).notes[0], /counted with it as one group/);
  assert.match(parseProfile("", 3).errors[0], /no ballots yet/);
  assert.match(parseProfile("x: A > B > C", 3).errors[0], /start with how many voters/);
  assert.match(parseProfile("-3: A > B > C", 3).errors[0], /must be a whole number/);
  assert.match(parseProfile("2.5: A > B > C", 3).errors[0], /must be a whole number/);
  assert.match(parseProfile("3: A > B > D", 3).errors[0], /"D" is not a candidate. With 3 candidates use the letters A to C/);
  assert.match(parseProfile("3: A | B > C", 3).errors[0], /"\|" is not allowed/);
  assert.match(parseProfile("3: A > A > C", 3).errors[0], /A appears twice/);
  assert.match(parseProfile("3: A > B", 3).errors[0], /C is missing/);
  assert.match(parseProfile("3:", 3).errors[0], /there is a count but no ranking/);
  assert.match(parseProfile("ABC", 3).errors[0], /write a count, a colon and a ranking/);
  assert.match(parseProfile("A > B > C", 3).errors[0], /start with how many voters/);
  assert.match(parseProfile("1001: A > B > C", 3).errors[0], /more than the limit of 1,000/);
  assert.match(parseProfile("600: A > B > C\n500: C > B > A", 3).errors[0], /add up to 1,100 voters/);
  assert.match(parseProfile("0: A > B > C", 3).errors[0], /Every count is zero/);
  assert.match(parseProfile("1: A > B > C\n".repeat(LIMITS.lines + 1), 3).errors[0], /More than 40 lines/);
  assert.match(parseProfile("x".repeat(LIMITS.text + 1), 3).errors[0], /longer than 4,000 characters/);
  assert.match(parseProfile("<b>1</b>: A > B > C", 3).errors[0], /must be a whole number/);
  assert.equal(parseProfile("# a comment\n\n2: A > B > C", 3).total, 2);
  assert.equal(formatProfile(P("2: c > a > b", 3)), "2: C > A > B");
});
