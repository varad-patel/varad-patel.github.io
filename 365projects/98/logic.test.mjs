import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import { DATA } from "./data.js";
import { solve, bruteForce, createDP, createSplit, indices, wins, ssWeights, plan, parsePlayers, quotaFrom, winningCount } from "./logic.js";

const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const binom = (n, k) => { let c = 1; for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i; return Math.round(c); };

test("EEC Council 1958: the published Banzhaf and Shapley-Shubik values, and Luxembourg's zero", () => {
  // Weights 4, 4, 4, 2, 2, 1 (France, Germany, Italy, Belgium, Netherlands, Luxembourg), threshold 12 of 17.
  const r = solve({ n: 6, w: [4, 4, 4, 2, 2, 1], q: 12 });
  assert.deepEqual(r.swings, [10, 10, 10, 6, 6, 0]);
  [14, 14, 14, 9, 9, 0].forEach((v, i) => close(r.shapley[i], v / 60));
  [10, 10, 10, 6, 6, 0].forEach((v, i) => close(r.banzhaf[i], v / 42));
  // Petróczy, Rogers and Kóczy (2018), Table 1, in per cent to two decimals: S-S 23.33, 15.00, 0; Bz 23.80, 14.29, 0.
  close(r.shapley[0] * 100, 23.33, 0.005);
  close(r.shapley[3] * 100, 15.0, 0.005);
  close(r.banzhaf[0] * 100, 23.80, 0.011); // 10/42 = 23.81%; the table prints 23.80
  close(r.banzhaf[3] * 100, 14.29, 0.005);
  assert.deepEqual(r.dummies, [5]);
  assert.deepEqual(r.vetoes, []);
});

test("UN Security Council as the weighted game [39; 7 x 5, 1 x 10] matches the closed forms", () => {
  const w = [7, 7, 7, 7, 7, ...Array(10).fill(1)];
  const r = solve({ n: 15, w, q: 39 });
  // A non-permanent member swings when all five permanent members and exactly three of the other nine are with it.
  assert.equal(r.swings[5], binom(9, 3));
  // A permanent member swings when the other four permanent members and at least four non-permanent members are.
  assert.equal(r.swings[0], [4, 5, 6, 7, 8, 9, 10].reduce((s, k) => s + binom(10, k), 0));
  // Shapley-Shubik: the non-permanent member is ninth in line, after the five and three others: C(9,3) 8! 6! / 15!.
  close(r.shapley[5], (binom(9, 3) * 40320 * 720) / 1307674368000);
  close(r.shapley[5], 4 / 2145);
  close(r.shapley[0], 421 / 2145);
  assert.deepEqual(r.vetoes, [0, 1, 2, 3, 4]);
  // Nine yes votes including all five permanent members: 5 * 7 + 4 = 39 passes, 4 * 7 + 10 = 38 does not.
  assert.equal(wins({ n: 15, q: 39 }, 9, 39), true);
  assert.equal(wins({ n: 15, q: 39 }, 14, 38), false);
});

test("the three engines agree with each other on random games, including rules on members", () => {
  const r = rng(98);
  for (let t = 0; t < 60; t++) {
    const n = r.int(2, 12);
    const w = Array.from({ length: n }, () => r.int(0, 30));
    const W = w.reduce((s, v) => s + v, 0) || 1;
    const game = { n, w, q: r.int(1, Math.max(1, W)) };
    if (t % 3 === 0) { game.minMembers = r.int(0, n); game.blocking = r.int(0, 3); }
    const bf = bruteForce(game);
    const sp = createSplit(game); while (!sp.step());
    const s = indices(game, sp.result().swingsBySize, sp.result().winning);
    assert.deepEqual(s.swings, bf.swings);
    s.shapley.forEach((v, i) => close(v, bf.shapley[i], 1e-12));
    assert.equal(s.winning, bf.winning);
    if (!game.minMembers && !game.blocking) {
      const dp = createDP(game); while (!dp.step());
      const d = indices(game, dp.result().swingsBySize, dp.result().winning);
      assert.deepEqual(d.swings, bf.swings);
      d.shapley.forEach((v, i) => close(v, bf.shapley[i], 1e-12));
      assert.equal(d.winning, bf.winning);
    }
    // Shapley-Shubik values add up to 1 whenever someone can be pivotal.
    if (bf.totalSwings > 0) close(bf.shapley.reduce((a, b) => a + b, 0), 1, 1e-9);
  }
});

test("52 equal voters needing 27: every count is exact", () => {
  const r = solve({ n: 52, w: Array(52).fill(1), q: 27 });
  assert.equal(r.engine, "dp");
  // Each voter swings in exactly the coalitions of 26 of the other 51.
  r.swings.forEach((s) => assert.equal(s, 247959266474052)); // C(51, 26)
  r.shapley.forEach((v) => close(v, 1 / 52, 1e-14));
  assert.equal(r.winning, (2 ** 52 - 495918532948104) / 2); // coalitions of 27 or more: (2^52 - C(52, 26)) / 2
  const k = ssWeights(52);
  close(k.reduce((s, v, j) => s + v * binom(51, j), 0), 1, 1e-9);
});

test("the EU Council in 2026: the data, the thresholds and the published 65% line", () => {
  const eu = DATA.eu.states;
  assert.equal(eu.length, 27);
  const W = eu.reduce((s, x) => s + x[1], 0);
  assert.equal(W, 452162974); // the Council's printed EU-27 total
  assert.deepEqual(eu.find((x) => x[0] === "Germany"), ["Germany", 83502300]);
  assert.deepEqual(eu.find((x) => x[0] === "Malta"), ["Malta", 574250]);
  assert.deepEqual(eu.find((x) => x[0] === "Luxembourg"), ["Luxembourg", 680084]);
  // 65% of 452,162,974 is 293,905,933.1, so the smallest whole population that reaches it is 293,905,934.
  // The Council prints the threshold as 293 905 933.
  assert.equal(quotaFrom(65, "percent", W).q, 293905934);
  const game = { n: 27, w: eu.map((x) => x[1]), q: 293905934, minMembers: 15, blocking: 4 };
  // Germany, France and Italy hold 47% of the population but are three members: they cannot block.
  const big3 = eu.slice(0, 3).reduce((s, x) => s + x[1], 0);
  assert.equal(wins(game, 24, W - big3), true);
  // With a fourth large state they can: the other 23 have 15 or more members but less than 65%.
  const big4 = eu.slice(0, 4).reduce((s, x) => s + x[1], 0);
  assert.equal(wins(game, 23, W - big4), false);
  const r = solve(game);
  assert.equal(r.engine, "split");
  assert.deepEqual(r.dummies, []);
  assert.deepEqual(r.vetoes, []);
  // The numbers quoted on the page.
  close(r.banzhaf[0] * 100, 12.029, 0.0005);
  close(r.shapley[0] * 100, 17.537, 0.0005);
  close(r.banzhaf[26] * 100, 1.735, 0.0005);
  assert.equal((r.banzhaf[26] * 100).toFixed(2), "1.74"); // as the page quotes it
  close((eu[26][1] / W) * 100, 0.127, 0.0005);
  close((eu[0][1] / W) * 100, 18.467, 0.0005);
});

test("the US Electoral College for 2024 and 2028: 538 votes, 270 to win", () => {
  const ev = DATA.electors.states;
  assert.equal(ev.length, 51);
  assert.equal(ev.reduce((s, x) => s + x[1], 0), 538);
  assert.deepEqual(ev.find((x) => x[0] === "California"), ["California", 54]);
  assert.deepEqual(ev.find((x) => x[0] === "District of Columbia"), ["District of Columbia", 3]);
  const r = solve({ n: 51, w: ev.map((x) => x[1]), q: 270 });
  assert.equal(r.engine, "dp");
  assert.ok(r.banzhaf[0] > 54 / 538);
  close(r.banzhaf[0] * 100, 11.08, 0.005);
});

test("the parliaments' seats match the official results", () => {
  const p = Object.fromEntries(DATA.parliaments.map((x) => [x.id, Object.fromEntries(x.parties.map((y) => [y[0].split(" ")[0], y[1]]))]));
  // Germany 2005 (the Federal Returning Officer, bundeswahlleiterin.de, Bundestagswahl 2005): CDU 180 + CSU 46, SPD 222, FDP 61, Left 54, Greens 51.
  assert.equal(p.de2005["CDU/CSU"], 226);
  assert.equal(p.de2005.SPD, 222);
  assert.equal(p.de2005.FDP, 61);
  // Netherlands 2003 (Statistics Netherlands, table 70148NED): CDA 44, PvdA 42, VVD 28.
  assert.equal(p.nl2003.CDA, 44);
  assert.equal(p.nl2003.PvdA, 42);
  assert.equal(p.nl2003.VVD, 28);
  // Sweden 2006 (Statistics Sweden, table ME0104C Riksdagsmandat): S 130, M 97, C 29.
  assert.equal(p.se2006.S, 130);
  assert.equal(p.se2006.M, 97);
  assert.equal(p.se2006.C, 29);
});

test("reading voters and quotas, and what cannot be computed", () => {
  assert.equal(parsePlayers("A,3\nB,2").players.length, 2);
  assert.equal(parsePlayers("name,weight\nA,3\nB,2").players.length, 2);
  assert.ok(parsePlayers("").errors[0].includes("empty"));
  assert.ok(parsePlayers("A,2.5\nB,1").errors[0].includes("whole number"));
  assert.ok(parsePlayers("A,-1\nB,1").errors[0].includes("whole number"));
  assert.ok(parsePlayers("A,0\nB,0").errors[0].includes("Every weight is 0"));
  assert.ok(parsePlayers("A,1\nA,1").errors[0].includes("twice"));
  assert.ok(parsePlayers(Array.from({ length: 53 }, (_, i) => `P${i},1`).join("\n")).errors[0].includes("52"));
  assert.equal(quotaFrom(12, "votes", 17).q, 12);
  assert.ok(quotaFrom(18, "votes", 17).error);
  // A huge quota is refused without printing its 309 digits.
  assert.ok(quotaFrom(1e308, "votes", 17).error.length < 120);
  assert.ok(quotaFrom(1.5, "votes", 17).error);
  assert.equal(quotaFrom(50, "percent", 17).q, 9); // 8.5 rounds up to 9
  assert.equal(quotaFrom(50, "percent", 18).q, 9); // exactly half
  assert.ok(quotaFrom(50.123, "percent", 18).error);
  assert.ok(quotaFrom(0, "percent", 18).error);
  // 40 voters with a quota over 20,000 cannot use either engine.
  assert.ok(plan({ n: 40, w: Array(40).fill(1000), q: 20001 }).error);
  assert.equal(plan({ n: 30, w: Array(30).fill(1000), q: 20001 }).engine, "split");
  // A voter with weight 0 is powerless; one with every vote has all the power.
  const r = solve({ n: 3, w: [5, 0, 1], q: 5 });
  assert.deepEqual(r.banzhaf, [1, 0, 0]);
  assert.deepEqual(r.vetoes, [0]);
  // The counting of winning coalitions on its own.
  assert.equal(winningCount({ n: 3, w: [1, 1, 1], q: 2 }), 4);
});
