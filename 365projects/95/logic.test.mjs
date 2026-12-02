import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import {
  LINE, LINE_PRESETS, PLANE_PRESETS, planePreset, median, histogram, votes6, payoff, tally, bestResponse, checkEquilibrium,
  compete, competeEntry, equilibriaTwo, threeTable, runAll, equilibriaThree, entrantReply, entryEquilibria, entryBestResponse,
  planeVotes, compare, isTotalMedian, planeCore, winSet, planeBestResponse, planeCompete, agenda,
} from "./logic.js";

const ALL = { mode: "all" };
const preset = (id, seed = 1) => LINE_PRESETS.find((p) => p.id === id).make(seed);
const FIVE = [10, 30, 45, 70, 90];

/* ---------- counting votes on the line ---------- */

test("votes by hand: nearest party wins the voter, ties are shared", () => {
  assert.deepEqual(tally(FIVE, [20, 60], ALL).votes, [2, 3]);
  // The voter at 30 is 10 from both: half a vote each.
  assert.deepEqual(tally(FIVE, [20, 40], ALL).votes, [1.5, 3.5]);
  // Three parties, one voter equidistant from two of them.
  assert.deepEqual(tally([10, 20, 30], [10, 20, 30], ALL).votes, [1, 1, 1]);
  assert.deepEqual(tally([15, 50], [10, 20, 90], ALL).votes, [0.5, 1.5, 0]);
  // Two parties in the same place split everything.
  assert.deepEqual(tally(FIVE, [50, 50], ALL).votes, [2.5, 2.5]);
});

test("abstention by alienation and by indifference, by hand", () => {
  // Alienation at 10: voters 45 (15 from B) and 90 (30 from B) stay at home.
  const a = tally(FIVE, [20, 60], { mode: "alienation", d: 10 });
  assert.deepEqual(a.votes, [2, 1]);
  assert.equal(a.away, 2);
  // Indifference at 5: the voter at 38 is 18 and 22 away, a gap of 4, so she stays at home; 45 (gap 10) votes.
  const b = tally([38, 45], [20, 60], { mode: "indifference", d: 5 });
  assert.deepEqual(b.votes, [0, 1]);
  assert.equal(b.away, 1);
  // Threshold 0 means nobody abstains for indifference, even a voter exactly halfway.
  assert.deepEqual(tally([40], [20, 60], { mode: "indifference", d: 0 }).votes, [0.5, 0.5]);
});

test("payoffs: own votes, or the lead over the strongest rival", () => {
  const v = votes6(histogram(FIVE), [20, 60, 80], ALL);
  assert.equal(payoff(v, 0, "votes"), 12); // 2 voters x 6
  // B has 45 and half of 70 (tied with C at 80): 1.5 votes; its strongest rival, A, has 2.
  assert.equal(payoff(v, 1, "lead"), (1.5 - 2) * 6);
});

/* ---------- Black's median voter theorem and Downs's convergence ---------- */

test("median: unique for an odd count, an interval for an even count, null for nobody", () => {
  assert.deepEqual(median(FIVE), { lo: 45, hi: 45 });
  assert.deepEqual(median([10, 30, 45, 70]), { lo: 30, hi: 45 });
  assert.equal(median([]), null);
});

test("with an odd number of voters, the median beats every other position and both parties end there (Osborne 2025, Props 1.4 and 8.1)", () => {
  const r = rng(7);
  for (let k = 0; k < 6; k++) {
    const n = 2 * r.int(1, 20) + 1;
    const voters = Array.from({ length: n }, () => r.int(0, 100));
    const m = median(voters).lo;
    for (let x = 0; x <= 100; x++) if (x !== m) {
      const t = tally(voters, [m, x], ALL).votes;
      assert.ok(t[0] > t[1], `median ${m} should beat ${x}`);
    }
    assert.deepEqual(equilibriaTwo(voters, { turnout: ALL }), [[m, m]]);
  }
});

test("with an even number of voters, the equilibria are exactly the pairs inside the median interval", () => {
  const voters = [10, 30, 45, 70];
  const want = [];
  for (let a = 30; a <= 45; a++) for (let b = a; b <= 45; b++) want.push([a, b]);
  assert.deepEqual(equilibriaTwo(voters, { turnout: ALL }), want);
  // Maximising the lead gives the same equilibria when everyone votes (one party's share is one minus the other's).
  assert.deepEqual(equilibriaTwo(voters, { turnout: ALL, objective: "lead" }), want);
});

test("edge cases: one voter, and every voter in one place", () => {
  assert.deepEqual(equilibriaTwo([37], { turnout: ALL }), [[37, 37]]);
  assert.deepEqual(equilibriaTwo([5, 5, 5], { turnout: ALL }), [[5, 5]]);
  assert.deepEqual(equilibriaTwo([0], { turnout: ALL }), [[0, 0]]);
  assert.deepEqual(equilibriaTwo([100, 100], { turnout: ALL }), [[100, 100]]);
});

test("best responses and the equilibrium check", () => {
  // Against B at 90 with an even spread, A's best reply is 89: it takes everyone from 0 to 89.
  const even = preset("even");
  const br = bestResponse(even, [10, 90], 0, { turnout: ALL });
  assert.deepEqual(br.all, [89]);
  assert.equal(br.value, 90);
  assert.equal(br.gain, 90 - 50.5); // at 10 it had 0 to 49 and half of the voter at 50
  assert.equal(checkEquilibrium(even, [50, 50], { turnout: ALL }).ok, true);
  const no = checkEquilibrium(even, [40, 60], { turnout: ALL });
  assert.equal(no.ok, false);
  assert.equal(no.deviations.length, 2);
});

test("taking turns at best replies, two parties meet at the median; three keep leapfrogging", () => {
  for (const id of ["even", "centre", "skew", "camps"]) {
    const v = preset(id);
    const m = median(v).lo;
    const run = compete(v, [10, 90], { turnout: ALL });
    assert.equal(run.outcome, "equilibrium", id);
    assert.deepEqual(run.history.at(-1).positions, [m, m], id);
  }
  const three = compete(preset("even"), [10, 50, 90], { turnout: ALL });
  assert.equal(three.outcome, "cycle");
  assert.ok(three.cycleLength > 0);
});

test("alienation lets two vote-seeking parties settle apart in a divided electorate", () => {
  const camps = preset("camps");
  assert.deepEqual(median(camps), { lo: 50, hi: 50 });
  assert.deepEqual(equilibriaTwo(camps, { turnout: ALL }), [[50, 50]]);
  const apart = equilibriaTwo(camps, { turnout: { mode: "alienation", d: 15 } });
  assert.ok(apart.length > 0);
  for (const [a, b] of apart) { assert.ok(a < 35 && b > 65, `${a}, ${b}`); }
});

/* ---------- three parties and entry ---------- */

test("three parties on an even spread have no pure equilibrium (Eaton and Lipsey 1975), under either aim", () => {
  const T = runAll(threeTable(preset("even"), { turnout: ALL }));
  assert.deepEqual(runAll(equilibriaThree(T, "votes")), []);
  assert.deepEqual(runAll(equilibriaThree(T, "lead")), []);
});

test("three parties: the table agrees with direct counting", () => {
  const v = preset("centre");
  const T = runAll(threeTable(v, { turnout: ALL }));
  const r = rng(3);
  for (let k = 0; k < 200; k++) {
    const x = r.int(0, 100), y = r.int(0, 100), z = r.int(0, 100);
    const direct = tally(v, [x, Math.min(y, z), Math.max(y, z)], ALL).votes;
    const reply = entrantReply(T, Math.min(y, z), Math.max(y, z));
    assert.ok(reply.positions.length > 0);
    // Index check through a one-position search: x's own votes from the table.
    const N = 101, lo = Math.min(y, z), hi = Math.max(y, z);
    const pi = lo * N - (lo * (lo - 1)) / 2 + (hi - lo);
    assert.equal(T[(pi * N + x) * 3] / 6, direct[0]);
  }
});

test("entry: on an even spread the only equilibrium puts A and B at 25 and 75, as Palfrey (1984) found for a uniform electorate", () => {
  const T = runAll(threeTable(preset("even"), { turnout: ALL }));
  const spe = runAll(entryEquilibria(T, "votes"));
  assert.deepEqual(spe, [[25, 75]]);
  const r = entrantReply(T, 25, 75);
  // The entrant gets 25 votes anywhere from 26 to 74, or just outside at 24 or 76; A and B expect 38 each.
  assert.equal(r.positions.length, 51);
  assert.ok(r.positions.includes(50) && r.positions.includes(24) && r.positions.includes(76));
  assert.ok(Math.abs(r.votes[0] - 38) < 1e-9 && Math.abs(r.votes[1] - 38) < 1e-9 && Math.abs(r.votes[2] - 25) < 1e-9);
  // Without the entrant the two parties would sit at the median, where an entrant beside them takes half the vote.
  const at50 = entrantReply(T, 50, 50);
  assert.deepEqual(at50.positions, [49, 51]);
  assert.equal(at50.votes[2], 50);
});

test("entry: best moves and turns use the votes expected after C replies, and agree with the equilibrium search", () => {
  const T = runAll(threeTable(preset("even"), { turnout: ALL }));
  for (const i of [0, 1]) assert.equal(entryBestResponse(T, [25, 75], i).gain, 0);
  // At the median pair an entrant beside them takes half the vote; A expects 25.25 there and does better elsewhere.
  const br = entryBestResponse(T, [50, 50], 0);
  assert.ok(br.gain > 0 && Math.abs(br.now - entrantReply(T, 50, 50).votes[0]) < 1e-9);
  // By hand: A at 26, B at 75. Between them C would get 24.5 votes, just right of B 25, just left of A at 25 the 26
  // voters from 0 to 25; so C goes to 25 and A keeps 26 to 50, 25 votes, far below the 38 it expects at 25.
  assert.deepEqual(entrantReply(T, 26, 75), { positions: [25], votes: [25, 50, 26], payoff: [25, 50] });
  assert.equal(entryBestResponse(T, [26, 75], 0).now, 25);
  assert.equal(entryBestResponse(T, [26, 75], 0).pick, 25);
  const run = competeEntry(T, [10, 90]);
  assert.equal(run.outcome, "equilibrium");
  assert.deepEqual(run.history.at(-1).positions, [25, 75]);
  // Without entry the same start ends at the median.
  assert.deepEqual(compete(preset("even"), [10, 90], { turnout: ALL }).history.at(-1).positions, [50, 50]);
});

/* ---------- the plane ---------- */

test("plane votes and pairwise comparisons by hand", () => {
  const v = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 10 }];
  assert.deepEqual(planeVotes(v, [{ x: 0, y: 0 }, { x: 10, y: 0 }]), [1.5, 1.5]);
  assert.deepEqual(compare(v, { x: 5, y: 5 }, { x: 50, y: 50 }), { forP: 3, forQ: 0, beats: true });
  assert.deepEqual(compare(v, { x: 5, y: 0 }, { x: 5, y: 0 }), { forP: 0, forQ: 0, beats: false });
});

test("median in every direction, by hand (Osborne 2025, Prop 1.8)", () => {
  const sq = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  assert.equal(isTotalMedian(sq, 5, 5), true);
  assert.equal(isTotalMedian(sq, 6, 5), false);
  // Five voters: centre plus two opposed pairs (Plott's symmetry).
  const plott = planePreset("plott");
  assert.equal(isTotalMedian(plott, 50, 50), true);
  assert.equal(isTotalMedian(plott, 20, 30), false);
});

test("the core: Plott's symmetry, four voters, a line, two voters, and empty cores", () => {
  assert.deepEqual(planeCore(planePreset("plott")), { kind: "point", points: [{ x: 50, y: 50 }] });
  // Four voters in convex position: the crossing of the diagonals, worked out separately.
  const [p1, p2, p3, p4] = planePreset("four");
  const cross = (a, b, c, d) => {
    const den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
    const t = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / den;
    return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
  };
  const want = cross(p1, p3, p2, p4);
  const four = planeCore(planePreset("four"));
  assert.equal(four.kind, "point");
  assert.ok(Math.abs(four.points[0].x - want.x) < 1e-12 && Math.abs(four.points[0].y - want.y) < 1e-12);
  assert.deepEqual(planeCore(planePreset("pentagon")).kind, "empty");
  assert.deepEqual(planeCore(planePreset("line")).kind, "empty");
  // Exactly in a line, the middle voter is the core (Osborne's remark after Prop 1.8, n = 3).
  assert.deepEqual(planeCore([{ x: 15, y: 50 }, { x: 50, y: 50 }, { x: 85, y: 50 }]), { kind: "point", points: [{ x: 50, y: 50 }] });
  // Two voters: every point between them.
  assert.deepEqual(planeCore([{ x: 10, y: 10 }, { x: 40, y: 30 }]), { kind: "segment", points: [{ x: 10, y: 10 }, { x: 40, y: 30 }] });
  assert.deepEqual(planeCore([{ x: 3, y: 4 }]), { kind: "point", points: [{ x: 3, y: 4 }] });
  assert.equal(planeCore([]).kind, "empty");
});

test("four voters always have a core (Osborne's remark after Prop 1.8)", () => {
  const r = rng(13);
  for (let k = 0; k < 60; k++) {
    const v = Array.from({ length: 4 }, () => ({ x: r.int(0, 100), y: r.int(0, 100) }));
    assert.notEqual(planeCore(v).kind, "empty", JSON.stringify(v));
  }
});

test("an odd number of voters in general position never has a core", () => {
  const r = rng(11);
  let tried = 0;
  while (tried < 40) {
    const n = [3, 5, 7, 9][tried % 4];
    const v = Array.from({ length: n }, () => ({ x: r.int(0, 100), y: r.int(0, 100) }));
    let collinear = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
      if ((v[j].x - v[i].x) * (v[k].y - v[i].y) - (v[j].y - v[i].y) * (v[k].x - v[i].x) === 0) collinear = true;
    }
    if (collinear) continue;
    tried++;
    assert.equal(planeCore(v).kind, "empty");
  }
});

test("a core point is beaten by no other point; any other point is beaten (checked by sampling)", () => {
  const r = rng(5);
  for (const id of ["plott", "four"]) {
    const v = planePreset(id);
    const c = planeCore(v).points[0];
    for (let k = 0; k < 2000; k++) {
      const p = { x: r.uniform(-20, 120), y: r.uniform(-20, 120) };
      assert.equal(compare(v, p, c).beats, false, `${id}: ${p.x},${p.y}`);
    }
  }
  // Four voters at random in convex position always have a core (Osborne's remark after Prop 1.8).
  for (const id of ["pentagon", "seven"]) {
    const v = planePreset(id, 1);
    for (const q of [{ x: 50, y: 50 }, { x: 35, y: 40 }, ...v]) assert.ok(winSet(v, q, { x0: -50, y0: -50, x1: 150, y1: 150 }, 120).some((b) => b), id);
  }
});

test("in the plane, two parties settle at a core point and keep moving when there is none", () => {
  const plott = planeCompete(planePreset("plott"), [{ x: 35, y: 40 }, { x: 65, y: 60 }]);
  assert.equal(plott.outcome, "equilibrium");
  assert.deepEqual(plott.history.at(-1).positions, [{ x: 50, y: 50 }, { x: 50, y: 50 }]);
  const pent = planeCompete(planePreset("pentagon"), [{ x: 35, y: 40 }, { x: 65, y: 60 }], 20);
  assert.notEqual(pent.outcome, "equilibrium");
  const br = planeBestResponse(planePreset("plott"), [{ x: 50, y: 50 }, { x: 50, y: 50 }], 1);
  assert.equal(br.gain, 0);
});

test("agendas: every step beats the one before by majority, recounted exactly in hundredths", () => {
  const recount = (voters, p, q) => {
    let forP = 0, forQ = 0;
    const P = { x: Math.round(p.x * 100), y: Math.round(p.y * 100) }, Q = { x: Math.round(q.x * 100), y: Math.round(q.y * 100) };
    for (const v of voters) {
      const V = { x: v.x * 100, y: v.y * 100 };
      const dp = (V.x - P.x) ** 2 + (V.y - P.y) ** 2, dq = (V.x - Q.x) ** 2 + (V.y - Q.y) ** 2;
      if (dp < dq) forP++; else if (dq < dp) forQ++;
    }
    return [forP, forQ];
  };
  for (const [id, from, to] of [["pentagon", { x: 35, y: 40 }, { x: 95, y: 5 }], ["seven", { x: 50, y: 50 }, { x: 0, y: 100 }], ["line", { x: 50, y: 50 }, { x: 100, y: 0 }]]) {
    const v = planePreset(id, 1);
    const a = agenda(v, from, to);
    assert.equal(a.ok, true, id);
    assert.deepEqual(a.steps[0].x, from.x);
    assert.deepEqual({ x: a.steps.at(-1).x, y: a.steps.at(-1).y }, to);
    for (let k = 1; k < a.steps.length; k++) {
      const [forNew, forOld] = recount(v, a.steps[k], a.steps[k - 1]);
      assert.ok(forNew > forOld, `${id} step ${k}`);
      assert.equal(forNew, a.steps[k].forNew);
    }
  }
  // With a core the construction need not finish; it says why it stopped.
  const plott = agenda(planePreset("plott"), { x: 35, y: 40 }, { x: 95, y: 5 }, 20);
  assert.equal(plott.ok, false);
  assert.equal(agenda(planePreset("pentagon"), { x: 5, y: 5 }, { x: 5, y: 5 }).reason, "same point");
});

test("presets are valid: whole numbers inside the limits, and seeded draws repeat", () => {
  for (const p of LINE_PRESETS) {
    const v = p.make(42);
    assert.ok(v.length >= 1 && v.length <= LINE.maxVoters, p.id);
    for (const x of v) assert.ok(Number.isInteger(x) && x >= 0 && x <= 100, p.id);
    assert.deepEqual(p.make(42), v);
  }
  for (const p of PLANE_PRESETS) for (const q of planePreset(p.id, 3)) assert.ok(Number.isInteger(q.x) && Number.isInteger(q.y) && q.x >= 0 && q.x <= 100 && q.y >= 0 && q.y <= 100);
});
