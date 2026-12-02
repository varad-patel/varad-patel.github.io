import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import { DATA } from "./data.js";
import {
  METHODS, apportion, hamilton, divisor, quotas, quotaCheck, quotaParts, comparePriority, roundingPoint, feasibility,
  alabamaScan, populationSearchStep, populationPairs, newStatesCheck, parseStates, solve, GROWTH_STEPS,
} from "./logic.js";

const US = DATA.usa.states;
const usPops = US.map((s) => s[1]);
const STATES = DATA.india.units.filter((u) => u[4] === "state");

// An independent Hamilton, written separately: floating quotas, at least `m` seats by removing low states, ties to
// the state listed first. Used only to check the logic on cases without near-ties.
function hamiltonPlain(pops, h, m = 0) {
  let fixed = new Set();
  for (;;) {
    const rest = pops.map((_, i) => i).filter((i) => !fixed.has(i));
    const H = h - m * fixed.size;
    const P = rest.reduce((s, i) => s + pops[i], 0);
    const low = rest.filter((i) => (H * pops[i]) / P < m);
    if (!low.length) {
      const q = rest.map((i) => (H * pops[i]) / P);
      const a = q.map(Math.floor);
      const order = q.map((v, k) => [v - Math.floor(v), k]).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
      let left = H - a.reduce((s, v) => s + v, 0);
      for (const [, k] of order) { if (left-- <= 0) break; a[k] += 1; }
      const out = pops.map(() => m);
      rest.forEach((i, k) => { out[i] = a[k]; });
      return out;
    }
    low.forEach((i) => fixed.add(i));
  }
}

test("Hamilton on a hand-computed case, and the textbook Alabama paradox 6, 6, 2", () => {
  // Quotas 5.7, 3.0, 1.3 for 10 seats: floors 5, 3, 1 and the spare seat to the largest remainder (A's 0.7).
  assert.deepEqual(hamilton([57, 30, 13], 10).seats, [6, 3, 1]);
  // 10 seats: quotas 4.29, 4.29, 1.43, so C's remainder 0.43 wins the spare seat. 11 seats: 4.71, 4.71, 1.57: A and B win.
  assert.deepEqual(hamilton([6, 6, 2], 10).seats, [4, 4, 2]);
  assert.deepEqual(hamilton([6, 6, 2], 11).seats, [5, 5, 1]);
  const scan = alabamaScan([6, 6, 2], 0, 3, 20);
  assert.ok(scan.hits.some((x) => x.h === 10 && x.losers.includes(2)));
});

test("the five divisor methods on a hand-computed case (57, 30, 13 people, 10 seats)", () => {
  // Worked by hand from the priority lists p / D(a); see the comments in the write-up's "How it works".
  assert.deepEqual(divisor("jefferson", [57, 30, 13], 10).seats, [6, 3, 1]);
  assert.deepEqual(divisor("webster", [57, 30, 13], 10).seats, [6, 3, 1]);
  assert.deepEqual(divisor("adams", [57, 30, 13], 10).seats, [5, 3, 2]);
  assert.deepEqual(divisor("dean", [57, 30, 13], 10).seats, [6, 3, 1]);
  assert.deepEqual(divisor("hh", [57, 30, 13], 10).seats, [6, 3, 1]);
  // Rounding points: Dean's D(2) = 12/5, Huntington-Hill's D(2) = √6.
  assert.equal(roundingPoint("dean", 2), 2.4);
  assert.equal(roundingPoint("hh", 2), Math.sqrt(6));
});

test("exact comparisons: priorities that are equal in exact arithmetic compare as equal", () => {
  // Webster: 3/(1 + 0.5) = 2 = 1/(0 + 0.5).
  assert.equal(comparePriority("webster", 3, 1, 1, 0), 0);
  // Huntington-Hill: 1/√(1·2) and 6/√(8·9) are both 1/√2; floating point need not agree to the last digit.
  assert.equal(comparePriority("hh", 1, 1, 6, 8), 0);
  assert.equal(comparePriority("hh", 2, 1, 2, 2), 1);
  assert.equal(comparePriority("jefferson", 10, 1, 5, 0), 0);
  assert.equal(comparePriority("adams", 1, 0, 1000, 5), 1);
  const q = quotaParts(3, 1, 3);
  assert.deepEqual(q, { floor: 1, rem: 0 });
});

test("ties at the cut are reported, for Hamilton and for a divisor method", () => {
  assert.ok(hamilton([1, 1], 1).tie);
  assert.ok(divisor("webster", [1, 1], 1).tie);
  assert.equal(hamilton([2, 1], 1).tie, null);
  assert.equal(divisor("webster", [4, 1], 2).tie, null);
  // Three equal states and 2 seats: all three tie for both seats, under every method that can share them.
  assert.deepEqual(hamilton([1, 1, 1], 2).tie, { states: [0, 1, 2], seats: 2 });
  assert.deepEqual(divisor("jefferson", [1, 1, 1], 2).tie, { states: [0, 1, 2], seats: 2 });
  // 530 seats among three equal states: 176 each and two left, so the tie is for the last 2 seats among all three.
  assert.deepEqual(divisor("jefferson", [1, 1, 1], 530).tie, { states: [0, 1, 2], seats: 2 });
  assert.deepEqual(hamilton([1, 1, 1], 530).tie, { states: [0, 1, 2], seats: 2 });
  // Webster with 5, 3 and 1 people and 2 seats: priorities 10, 6, 2, then 10/3 for the first state's second seat; no tie.
  assert.equal(divisor("webster", [5, 3, 1], 2).tie, null);
});

test("the divisor methods agree with a separately written exact version (fractions compared by cross-multiplying)", () => {
  // D(a) as a fraction num/den: Jefferson a+1, Webster (2a+1)/2, Adams a, Dean 2a(a+1)/(2a+1); Huntington-Hill compares
  // squared priorities p²/(a(a+1)). Ties go to the state listed first.
  const frac = { jefferson: (a) => [a + 1, 1], webster: (a) => [2 * a + 1, 2], adams: (a) => [a, 1], dean: (a) => [2 * a * (a + 1), 2 * a + 1] };
  const better = (key, p, a, q, b) => {
    if (key === "hh") {
      if (a === 0 || b === 0) return a === 0 && b > 0;
      return BigInt(p) * BigInt(p) * BigInt(b * (b + 1)) > BigInt(q) * BigInt(q) * BigInt(a * (a + 1));
    }
    const [n1, d1] = frac[key](a), [n2, d2] = frac[key](b);
    if (n1 === 0 || n2 === 0) return n1 === 0 && n2 > 0;
    return BigInt(p) * BigInt(d1) * BigInt(n2) > BigInt(q) * BigInt(d2) * BigInt(n1);
  };
  const plain = (key, pops, h, m) => {
    const start = Math.max(m, ["adams", "dean", "hh"].includes(key) ? 1 : 0);
    const s = pops.map(() => start);
    for (let k = start * pops.length; k < h; k++) {
      let best = 0;
      for (let i = 1; i < pops.length; i++) if (better(key, pops[i], s[i], pops[best], s[best])) best = i;
      s[best] += 1;
    }
    return s;
  };
  const r = rng(941);
  for (let t = 0; t < 80; t++) {
    const n = r.int(2, 15);
    const pops = Array.from({ length: n }, () => (t % 4 === 0 ? r.int(1, 6) : r.int(1000, 9000000)));
    const m = r.int(0, 2);
    const h = r.int(n * Math.max(m, 1), 300);
    for (const key of ["jefferson", "webster", "adams", "dean", "hh"]) assert.deepEqual(divisor(key, pops, h, m).seats, plain(key, pops, h, m), `${key} ${pops} ${h} ${m}`);
  }
});

test("Huntington-Hill with one seat each reproduces the official 2020 apportionment of the US House", () => {
  const r = apportion("hh", usPops, 435, 1);
  assert.deepEqual(r.seats, US.map((s) => s[2]));
  assert.equal(r.tie, null);
  // The source's own figures: California 39,576,757 people and 52 seats, Montana 1,085,407 and 2, New York 20,215,751 and 26.
  const get = (name) => US.find((s) => s[0] === name);
  assert.deepEqual(get("California").slice(1), [39576757, 52]);
  assert.deepEqual(get("Montana").slice(1), [1085407, 2]);
  assert.deepEqual(get("New York").slice(1), [20215751, 26]);
});

test("the order in which Huntington-Hill gives seats 51 to 435 matches the Census Bureau's priority values", () => {
  const seats = usPops.map(() => 1);
  for (const [state, houseSeat, stateSeat, value] of DATA.usa.priority) {
    if (houseSeat > 435) break;
    let best = 0;
    for (let i = 1; i < usPops.length; i++) if (comparePriority("hh", usPops[i], seats[i], usPops[best], seats[best]) > 0) best = i;
    assert.equal(best, state, `House seat ${houseSeat}`);
    seats[best] += 1;
    assert.equal(seats[best], stateSeat);
    const mine = usPops[best] / Math.sqrt((stateSeat - 1) * stateSeat);
    assert.ok(Math.abs(mine - value) < 1e-3, `priority ${mine} vs ${value}`);
  }
  // Seat 435 went to Minnesota; the next, 436, would have gone to New York.
  const p = DATA.usa.priority;
  assert.equal(US[p.find((r) => r[1] === 435)[0]][0], "Minnesota");
  assert.equal(US[p.find((r) => r[1] === 436)[0]][0], "New York");
});

test("Jefferson exceeds the upper quota and Adams falls below the lower quota for the 2020 US populations", () => {
  const qs = quotas(usPops, 435);
  const ca = US.findIndex((s) => s[0] === "California");
  assert.equal(qs[ca].lower, 51);
  assert.equal(qs[ca].upper, 52);
  const jeff = quotaCheck(apportion("jefferson", usPops, 435, 1).seats, qs, 1);
  const adams = quotaCheck(apportion("adams", usPops, 435, 1).seats, qs, 1);
  assert.ok(jeff.some((o) => o.i === ca && o.side === "above"));
  assert.ok(adams.some((o) => o.i === ca && o.side === "below"));
  assert.ok(jeff.every((o) => o.side === "above"), "Jefferson never goes below lower quota");
  assert.ok(adams.every((o) => o.side === "below"), "Adams never goes above upper quota");
});

test("random problems: Hamilton keeps to quota and matches the separate implementation; divisor methods are house monotone and have a divisor", () => {
  const r = rng(94);
  for (let trial = 0; trial < 150; trial++) {
    const n = r.int(2, 12);
    const pops = Array.from({ length: n }, () => r.int(1000, 5000000));
    const h = r.int(n, 120);
    const m = r.int(0, 1);
    const qs = quotas(pops, h);
    const ham = hamilton(pops, h, m).seats;
    assert.equal(ham.reduce((s, v) => s + v, 0), h);
    if (m === 0) assert.deepEqual(quotaCheck(ham, qs, 0), []);
    assert.deepEqual(ham, hamiltonPlain(pops, h, m));
    for (const meth of METHODS.filter((x) => x.divisor)) {
      if (feasibility(meth.key, n, h + 1, m)) continue;
      const a = divisor(meth.key, pops, h, m).seats;
      const b = divisor(meth.key, pops, h + 1, m).seats;
      if (feasibility(meth.key, n, h, m) === "") assert.ok(a.every((v, i) => b[i] >= v), `${meth.key} house monotone`);
      // A divisor λ exists: the smallest priority among seats given is at least the largest among seats not given.
      const floor = Math.max(m, meth.key === "adams" || meth.key === "dean" || meth.key === "hh" ? 1 : 0);
      let minIn = Infinity, maxOut = 0;
      b.forEach((v, i) => {
        if (v > floor) minIn = Math.min(minIn, pops[i] / roundingPoint(meth.key, v - 1));
        maxOut = Math.max(maxOut, pops[i] / roundingPoint(meth.key, v));
      });
      assert.ok(minIn >= maxOut * (1 - 1e-12), `${meth.key}: ${minIn} < ${maxOut}`);
    }
  }
});

test("the finding: Hamilton on the 28 states' 2011 populations takes a seat from Uttarakhand when the House grows from 529 to 530", () => {
  const pops = STATES.map((u) => u[2]);
  const uk = STATES.findIndex((u) => u[0] === "Uttarakhand");
  assert.equal(hamilton(pops, 529, 1).seats[uk], 5);
  assert.equal(hamilton(pops, 530, 1).seats[uk], 4);
  assert.equal(hamiltonPlain(pops, 529, 1)[uk], 5);
  assert.equal(hamiltonPlain(pops, 530, 1)[uk], 4);
  const scan = alabamaScan(pops, 1, 28, 1060);
  assert.ok(scan.hits.some((x) => x.h === 529 && x.losers.includes(uk)));
  // The minimum matters: without it Sikkim (quota 0.27) gets no seat and Uttarakhand gets 4 in both houses.
  assert.equal(hamilton(pops, 529, 0).seats[uk], 4);
  assert.equal(hamilton(pops, 530, 0).seats[uk], 4);
  assert.equal(scan.hits.length, 102); // house sizes 28 to 1,059 at which a state loses a seat, as the page reports
  // No divisor method can do this: each one gives Uttarakhand the same or more at 530 than at 529.
  for (const meth of METHODS.filter((x) => x.divisor)) assert.ok(divisor(meth.key, pops, 530, 1).seats[uk] >= divisor(meth.key, pops, 529, 1).seats[uk]);
});

test("the US Alabama paradox nearest to 435 seats: Rhode Island loses its second seat going from 437 to 438", () => {
  const ri = US.findIndex((s) => s[0] === "Rhode Island");
  assert.equal(hamilton(usPops, 437, 1).seats[ri], 2);
  assert.equal(hamilton(usPops, 438, 1).seats[ri], 1);
  assert.equal(hamiltonPlain(usPops, 438, 1)[ri], 1);
});

test("the population-paradox search finds a strict example for the 28 states in 2011, and it holds when recomputed", () => {
  const pops = STATES.map((u) => u[2]);
  let ex = null;
  for (const t of GROWTH_STEPS) { ex = populationSearchStep(pops, 530, 1, t).find((f) => f.strict); if (ex) break; }
  assert.ok(ex);
  const a = hamiltonPlain(pops, 530, 1), b = hamiltonPlain(ex.pops, 530, 1);
  assert.ok(b[ex.i] < a[ex.i] && b[ex.j] > a[ex.j]);
  // i grew by a larger factor than j, and j did not change.
  assert.ok(ex.pops[ex.i] / pops[ex.i] > ex.pops[ex.j] / pops[ex.j]);
  assert.equal(ex.pops[ex.j], pops[ex.j]);
  assert.ok(ex.pops[ex.k] / pops[ex.k] > ex.pops[ex.i] / pops[ex.i]);
  // Webster is population monotone: the same change moves no seat from i to j.
  const wa = divisor("webster", pops, 530, 1).seats, wb = divisor("webster", ex.pops, 530, 1).seats;
  assert.ok(!(wb[ex.i] < wa[ex.i] && wb[ex.j] > wa[ex.j]));
  // The page searches one growing state at a time; the pieces add up to the whole step, in the same order.
  const t = GROWTH_STEPS[0], base = hamilton(pops, 530, 1).seats;
  assert.deepEqual(pops.flatMap((_, k) => populationSearchStep(pops, 530, 1, t, base, [k])), populationSearchStep(pops, 530, 1, t, base));
  // The example the page shows for the 2011 preset: Uttar Pradesh grows 0.5%, Andhra Pradesh by 423 people.
  const name = (i) => STATES[i][0];
  assert.deepEqual([name(ex.k), name(ex.i), name(ex.j), ex.t, ex.add], ["Uttar Pradesh", "Andhra Pradesh", "Uttarakhand", 0.005, 423]);
});

test("population paradox between two censuses is detected only when the faster grower loses to the slower", () => {
  // State 0 grows by 10%, state 1 by 5%; 0 loses a seat and 1 gains: a paradox. The reverse growth is not.
  assert.equal(populationPairs([100, 100, 100], [110, 105, 100], [4, 3, 3], [3, 4, 3]).length, 1);
  assert.equal(populationPairs([100, 100, 100], [105, 110, 100], [4, 3, 3], [3, 4, 3]).length, 0);
  // Between the 1971 and 2011 censuses, no method shows it for the 28 states with 530 seats.
  const p71 = STATES.map((u) => u[1]), p11 = STATES.map((u) => u[2]);
  for (const meth of METHODS) assert.equal(populationPairs(p71, p11, apportion(meth.key, p71, 530, 1).seats, apportion(meth.key, p11, 530, 1).seats).length, 0);
});

test("new-states paradox: Hamilton shows it for the 28 states in 2011, a divisor method does not", () => {
  const pops = STATES.map((u) => u[2]);
  const ham = newStatesCheck("hamilton", pops, 530, 1, hamilton(pops, 530, 1).seats);
  assert.ok(ham.length > 0);
  const jk = STATES.findIndex((u) => u[0] === "Jammu and Kashmir");
  const ex = ham.find((x) => x.k === jk);
  assert.ok(ex);
  // Take Jammu and Kashmir out with its seats: the others' seats are recomputed separately and differ.
  const others = pops.filter((_, i) => i !== jk);
  const seatsJK = hamilton(pops, 530, 1).seats[jk];
  const without = hamiltonPlain(others, 530 - seatsJK, 1);
  const withJK = hamilton(pops, 530, 1).seats.filter((_, i) => i !== jk);
  assert.notDeepEqual(without, withJK);
  for (const key of ["webster", "hh", "jefferson"]) assert.equal(newStatesCheck(key, pops, 530, 1, divisor(key, pops, 530, 1).seats).length, 0);
});

test("the Indian data: totals match the census table and the schedule", () => {
  const units = DATA.india.units;
  assert.equal(units.length, 35);
  assert.equal(units.reduce((s, u) => s + u[1], 0), 548159652);
  assert.equal(units.reduce((s, u) => s + u[2], 0), 1210854977);
  assert.equal(units.reduce((s, u) => s + u[3], 0), 543);
  assert.equal(STATES.length, 28);
  assert.equal(STATES.reduce((s, u) => s + u[3], 0), 530);
  const get = (n) => units.find((u) => u[0] === n);
  // The census table's own figures and the schedule's seats.
  assert.deepEqual(get("Uttar Pradesh").slice(1, 4), [83848797, 199812341, 80]);
  assert.deepEqual(get("Kerala").slice(1, 4), [21347375, 33406061, 20]);
  assert.deepEqual(get("Lakshadweep").slice(1, 5), [31810, 64473, 1, "ut"]);
  assert.deepEqual(get("Tamil Nadu").slice(1, 4), [41199168, 72147030, 39]);
});

test("reading the list: header, no header, and every kind of bad line", () => {
  const ok = parseStates("name,population\nA,100\nB,200");
  assert.equal(ok.errors, null);
  assert.equal(ok.states.length, 2);
  assert.equal(parseStates("A,100\nB,200").states.length, 2);
  assert.equal(parseStates("A,\"1,000\"\nB,2000").states[0].pop, 1000);
  assert.ok(parseStates("").errors[0].includes("empty"));
  assert.ok(parseStates("A,100").errors[0].includes("two states"));
  assert.ok(parseStates("A,10.5\nB,3").errors[0].includes("whole number"));
  assert.ok(parseStates("A,-5\nB,3").errors[0].includes("whole number"));
  assert.ok(parseStates("A,0\nB,3").errors[0].includes("at least 1"));
  assert.ok(parseStates("A,1e3\nB,3").errors[0].includes("whole number"));
  assert.ok(parseStates("A,99999999999\nB,3").errors[0].includes("limit"));
  assert.ok(parseStates("A,5\nA,3").errors[0].includes("twice"));
  assert.ok(parseStates(`${"x".repeat(61)},5\nB,3`).errors[0].includes("60"));
  assert.ok(parseStates("5,A\n3,B").errors[0].includes("first column"));
  assert.ok(parseStates("x".repeat(20001)).errors[0].includes("limit"));
  assert.ok(parseStates(Array.from({ length: 101 }, (_, i) => `S${i},5`).join("\n")).errors[0].includes("100"));
  const partial = parseStates("name,population,later\nA,5,6\nB,3,");
  assert.equal(partial.states[0].later, undefined);
  assert.equal(partial.warnings.length, 1);
  const full = parseStates("name,population,later,current\nA,5,6,1\nB,3,4,2");
  assert.deepEqual(full.states[1], { name: "B", pop: 3, later: 4, current: 2 });
});

test("problems that cannot be solved say why", () => {
  assert.match(feasibility("adams", 5, 4, 0), /at least 5 seats/);
  assert.match(feasibility("hamilton", 5, 4, 1), /5 seats are needed/);
  // With a minimum of 5, Adams needs 500 seats for 100 states, not 100.
  assert.match(feasibility("adams", 100, 400, 5), /500 seats are needed/);
  assert.match(feasibility("hh", 100, 400, 5), /500 seats are needed/);
  assert.equal(feasibility("hh", 100, 500, 5), "");
  assert.equal(feasibility("hamilton", 5, 4, 0), "");
  const s = solve([{ name: "A", pop: 5 }, { name: "B", pop: 3 }, { name: "C", pop: 1 }], 2, 0);
  assert.ok(s.results.find((r) => r.method.key === "hh").error);
  assert.deepEqual(s.results.find((r) => r.method.key === "hamilton").seats, [1, 1, 0]);
  // Hamilton with a minimum: every state gets it and the seats add up.
  const m = hamilton([1000, 10, 10, 10], 10, 2).seats;
  assert.deepEqual(m, [4, 2, 2, 2]);
});
