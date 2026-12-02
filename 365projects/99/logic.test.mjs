import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import { DATA } from "./data.js";
import { createSearch, describe, isMinimalConnected, gamson, posts, parseParties, checkQuota, LIMITS } from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const run = (parties, q, dims) => { const s = createSearch(parties, q, dims); while (!s.step()); return s.result(); };
const names = (parties, c) => c.members.map((i) => parties[i].name).join("+");
const maskOf = (idx) => idx.reduce((m, i) => m | (1 << i), 0);

// A worked example: seats 45, 30, 15, 10 (100 in all, 51 to win) at positions 2, 5, 6 and 9.
const TOY = [{ name: "A", seats: 45, pos: [2] }, { name: "B", seats: 30, pos: [5] }, { name: "C", seats: 15, pos: [6] }, { name: "D", seats: 10, pos: [9] }];

test("the worked example: minimal winning, minimum winning, fewest parties, connected, range and dispersion", () => {
  const r = run(TOY, 51, 1);
  const mw = r.coalitions.filter((c) => c.minimal).map((c) => names(TOY, c)).sort();
  assert.deepEqual(mw, ["A+B", "A+C", "A+D", "B+C+D"]);
  assert.equal(r.winning, 8); // AB, AC, AD, BCD, ABC, ABD, ACD, ABCD
  assert.deepEqual(r.picks.minimum.map((c) => names(TOY, c)).sort(), ["A+D", "B+C+D"]); // 55 seats each
  assert.deepEqual(r.picks.fewest.map((c) => names(TOY, c)).sort(), ["A+B", "A+C", "A+D"]);
  assert.deepEqual(r.picks.range.map((c) => names(TOY, c)), ["A+B"]); // range 3
  // Dispersion of A+B: centre (45·2 + 30·5)/75 = 3.2, (45·1.2² + 30·1.8²)/75 = 2.16; of B+C+D: centre 6, (30·1 + 10·9)/55.
  const ab = r.coalitions.find((c) => names(TOY, c) === "A+B");
  const bcd = r.coalitions.find((c) => names(TOY, c) === "B+C+D");
  close(ab.centre[0], 3.2);
  close(ab.dispersion, 2.16);
  close(bcd.dispersion, 120 / 55);
  assert.deepEqual(r.picks.dispersion.map((c) => names(TOY, c)), ["A+B"]);
  // Connected: A+B (nothing between 2 and 5) and B+C+D; A+C has B between them.
  assert.equal(ab.connected, true);
  assert.equal(r.coalitions.find((c) => names(TOY, c) === "A+C").connected, false);
  // Minimal connected winning: A+B and B+C+D. A+B+C is connected and winning but stays so without C.
  assert.deepEqual(r.coalitions.filter((c) => c.mcw).map((c) => names(TOY, c)).sort(), ["A+B", "B+C+D"]);
  assert.equal(isMinimalConnected(TOY, describe(TOY, maskOf([0, 1, 2]), 51, 1), 51), false);
});

test("Gamson's law and cabinet posts by largest remainder", () => {
  const ab = describe(TOY, maskOf([0, 1]), 51, 1);
  assert.deepEqual(gamson(TOY, ab).map((g) => g.share), [0.6, 0.4]);
  assert.deepEqual(posts(TOY, ab, 10).map((p) => p.posts), [6, 4]);
  // 7 posts: exact shares 4.2 and 2.8, so 4 and 3.
  assert.deepEqual(posts(TOY, ab, 7).map((p) => p.posts), [4, 3]);
  const bcd = describe(TOY, maskOf([1, 2, 3]), 51, 1);
  const p = posts(TOY, bcd, 20);
  assert.equal(p.reduce((s, x) => s + x.posts, 0), 20);
});

test("a separately written brute force agrees on minimal winning coalitions and the theories' picks", () => {
  const r = rng(99);
  for (let t = 0; t < 40; t++) {
    const n = r.int(2, 9);
    const parties = Array.from({ length: n }, (_, i) => ({ name: `P${i}`, seats: r.int(1, 60), pos: [r.int(0, 20) / 2, r.int(0, 20) / 2] }));
    const total = parties.reduce((s, p) => s + p.seats, 0);
    const q = Math.floor(total / 2) + 1;
    const dims = r.int(1, 2);
    const res = run(parties, q, dims);
    // Brute force: list every subset, test minimality by removing each member in turn.
    const mw = [];
    let winning = 0;
    for (let m = 1; m < 1 << n; m++) {
      const mem = parties.map((_, i) => i).filter((i) => m & (1 << i));
      const seats = mem.reduce((s, i) => s + parties[i].seats, 0);
      if (seats < q) continue;
      winning++;
      if (mem.every((i) => seats - parties[i].seats < q)) mw.push({ m, seats, size: mem.length });
    }
    assert.equal(res.winning, winning);
    assert.deepEqual(res.coalitions.filter((c) => c.minimal).map((c) => c.mask).sort((a, b) => a - b), mw.map((x) => x.m).sort((a, b) => a - b));
    const minSeats = Math.min(...mw.map((x) => x.seats));
    assert.deepEqual(res.picks.minimum.map((c) => c.mask).sort((a, b) => a - b), mw.filter((x) => x.seats === minSeats).map((x) => x.m).sort((a, b) => a - b));
  }
});

test("the three parliaments: the governments that formed were minimal winning", () => {
  for (const p of DATA.parliaments) {
    const parties = p.parties.map((x) => ({ name: x[0], seats: x[1], pos: [x[3]] }));
    const q = Math.floor(p.seats / 2) + 1;
    const g = describe(parties, maskOf(p.government.parties), q, 1);
    assert.equal(g.minimal, true, p.label);
  }
});

test("the finding: Sweden 2006, the four-party government had the smallest left-right range of 13 minimal winning coalitions", () => {
  const p = DATA.parliaments.find((x) => x.id === "se2006");
  const parties = p.parties.map((x) => ({ name: x[0].split(" ")[0], seats: x[1], pos: [x[3]] }));
  const r = run(parties, 175, 1);
  assert.equal(r.minimalWinning, 13);
  assert.equal(r.winning, 64);
  const gov = maskOf(p.government.parties);
  assert.deepEqual(r.picks.range.map((c) => c.mask), [gov]);
  assert.deepEqual(r.picks.dispersion.map((c) => c.mask), [gov]);
  const g = r.coalitions.find((c) => c.mask === gov);
  assert.equal(g.seats, 178);
  assert.equal(g.mcw, true);
  close(g.range, 7.8907 - 5.8084, 1e-9); // Moderates 7.8907 minus Centre Party 5.8084 on ParlGov's left-right scale
  assert.equal(names(parties, g), "M+C+FP+KD");
  // The size principle picks two other coalitions with 176 seats, neither of them the government.
  assert.deepEqual(r.picks.minimum.map((c) => names(parties, c)).sort(), ["M+C+FP+V", "S+KD+V"]);
});

test("Germany 2005: the grand coalition was the only two-party majority; the smallest majority was SPD, Left and Greens", () => {
  const p = DATA.parliaments.find((x) => x.id === "de2005");
  const parties = p.parties.map((x) => ({ name: x[0].split(" ")[0], seats: x[1], pos: [x[3]] }));
  const r = run(parties, 308, 1);
  assert.deepEqual(r.picks.fewest.map((c) => names(parties, c)), ["CDU/CSU+SPD"]);
  assert.deepEqual(r.picks.minimum.map((c) => c.seats), [327]);
});

test("the parliaments' data: seats match the official results, positions are ParlGov's", () => {
  const get = (id) => DATA.parliaments.find((x) => x.id === id);
  const seats = (id) => Object.fromEntries(get(id).parties.map((x) => [x[0].split(" ")[0], x[1]]));
  assert.deepEqual(seats("de2005"), { "CDU/CSU": 226, SPD: 222, FDP: 61, The: 54, Greens: 51 });
  const nl = seats("nl2003");
  assert.equal(nl.CDA, 44); assert.equal(nl.PvdA, 42); assert.equal(nl.VVD, 28); assert.equal(nl.SP, 9); assert.equal(nl.D66, 6);
  const se = seats("se2006");
  assert.deepEqual([se.S, se.M, se.C, se.FP, se.KD, se.V, se.MP], [130, 97, 29, 28, 24, 22, 19]);
  // ParlGov's left-right positions for the Swedish Moderates and Social Democrats.
  assert.equal(get("se2006").parties.find((x) => x[0].startsWith("M ("))[3], 7.8907);
  assert.equal(get("se2006").parties.find((x) => x[0].startsWith("S ("))[3], 3.4447);
  for (const p of DATA.parliaments) assert.equal(p.parties.reduce((s, x) => s + x[1], 0), p.seats);
});

test("reading the list and the majority", () => {
  const ok = parseParties("name,seats,x\nA,10,2\nB,5,4.5");
  assert.equal(ok.errors, null);
  assert.equal(ok.dims, 1);
  assert.equal(parseParties("A,10,2,3\nB,5,4,1").dims, 2);
  assert.ok(parseParties("").errors[0].includes("empty"));
  assert.ok(parseParties("A,10,2,3\nB,5,4").errors[0].includes("every party"));
  assert.ok(parseParties("A,10.5,2\nB,5,4").errors[0].includes("whole number"));
  assert.ok(parseParties("A,0,2\nB,5,4").errors[0].includes("whole number"));
  assert.ok(parseParties("A,10,left\nB,5,4").errors[0].includes("position"));
  assert.ok(parseParties("A,10,2\nA,5,4").errors[0].includes("twice"));
  assert.ok(parseParties("A,10,1e9\nB,5,4").errors[0].includes("position"));
  assert.ok(parseParties(Array.from({ length: LIMITS.parties + 1 }, (_, i) => `P${i},1,1`).join("\n")).errors[0].includes(String(LIMITS.parties)));
  assert.equal(checkQuota(51, 100), "");
  assert.ok(checkQuota(101, 100));
  assert.ok(checkQuota(50.5, 100));
  // A huge majority is refused without printing its 309 digits.
  assert.ok(checkQuota(1e308, 349).length < 80);
  // A quota of the whole house: only the coalition of everyone wins, and it is minimal.
  const r = run(TOY, 100, 1);
  assert.equal(r.winning, 1);
  assert.equal(r.minimalWinning, 1);
});
