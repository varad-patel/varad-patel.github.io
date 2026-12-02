import test from "node:test";
import assert from "node:assert/strict";
import {
  LIMITS, majorityFacts, exactWinner, exactNow, exactMethod, icDpCost, icLimit, GUILBAUD, IAC_LIMIT, simulate, simulateNow, wilson, workOf, PUBLISHED,
} from "./logic.js";

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

/* ---------- an independent count: every profile, written out ---------- */

function perms(m) {
  const out = [];
  const go = (p, rest) => { if (!rest.length) { out.push(p); return; } rest.forEach((c, i) => go([...p, c], [...rest.slice(0, i), ...rest.slice(i + 1)])); };
  go([], Array.from({ length: m }, (_, i) => i));
  return out;
}
function marginsOf(ballots, m) {
  const d = Array.from({ length: m }, () => new Array(m).fill(0));
  for (const b of ballots) for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) { d[b[i]][b[j]]++; d[b[j]][b[i]]--; }
  return d;
}
/** Impartial culture by brute force: every ordered list of N ballots, equally likely. */
function bruteIC(m, N) {
  const P = perms(m);
  let total = 0, cw = 0, cycle = 0;
  const go = (list) => {
    if (list.length === N) { const f = majorityFacts(marginsOf(list, m), m); total++; if (f.cw) cw++; if (f.cycle) cycle++; return; }
    for (const p of P) go([...list, p]);
  };
  go([]);
  return { total, cw, cycle };
}
/** Impartial anonymous culture by brute force: every count vector over the rankings, equally likely. */
function bruteIAC(m, N) {
  const P = perms(m), K = P.length;
  let total = 0, cw = 0;
  const go = (i, left, counts) => {
    if (i === K - 1) {
      const c = [...counts, left];
      const ballots = c.flatMap((k, j) => Array.from({ length: k }, () => P[j]));
      total++;
      if (majorityFacts(marginsOf(ballots, m), m).cw) cw++;
      return;
    }
    for (let k = 0; k <= left; k++) go(i + 1, left - k, [...counts, k]);
  };
  go(0, N, []);
  return { total, cw };
}

/* ---------- the majority relation ---------- */

test("majority facts: a Condorcet winner, a cycle, and ties that give neither", () => {
  const P = perms(3); // ABC ACB BAC BCA CAB CBA
  const paradox = marginsOf([P[0], P[3], P[4]], 3); // A > B > C, B > C > A, C > A > B
  assert.deepEqual(majorityFacts(paradox, 3), { cw: false, cycle: true });
  assert.deepEqual(majorityFacts(marginsOf([P[0], P[0], P[5]], 3), 3), { cw: true, cycle: false });
  // Two opposite voters: every contest ties, so no winner and no strict cycle.
  assert.deepEqual(majorityFacts(marginsOf([P[0], P[5]], 3), 3), { cw: false, cycle: false });
  // Four candidates: A beats everyone, and B, C, D cycle below A.
  const d = [[0, 1, 1, 1], [-1, 0, 1, -1], [-1, -1, 0, 1], [-1, 1, -1, 0]];
  assert.deepEqual(majorityFacts(d, 4), { cw: true, cycle: true });
});

/* ---------- exact values against brute force ---------- */

test("three voters, three candidates: 12 of the 216 profiles cycle, so P(Condorcet winner) = 17/18", () => {
  const b = bruteIC(3, 3);
  assert.deepEqual(b, { total: 216, cw: 204, cycle: 12 });
  close(exactNow("ic", 3, 3), 17 / 18, 1e-12);
});

test("impartial culture, three candidates: the formula agrees with every profile written out, odd and even", () => {
  for (const N of [1, 2, 3, 4, 5, 6]) {
    const b = bruteIC(3, N);
    close(exactNow("ic", 3, N), b.cw / b.total, 1e-12);
  }
  // Two voters have a Condorcet winner only when they share a favourite: probability 1/3.
  close(exactNow("ic", 3, 2), 1 / 3, 1e-12);
});

test("impartial culture, four or more candidates: the dynamic programme agrees with every profile written out", () => {
  for (const [m, N] of [[4, 2], [4, 3], [5, 2], [6, 2]]) {
    const b = bruteIC(m, N);
    assert.equal(exactMethod("ic", m, N), "dp");
    close(exactNow("ic", m, N), b.cw / b.total, 1e-12);
  }
  // 4 candidates, 3 voters: 8/9, the first entry of the published table's second column.
  close(exactNow("ic", 4, 3), 8 / 9, 1e-12);
});

test("impartial anonymous culture, three candidates: the count agrees with every count vector written out", () => {
  for (const N of [1, 2, 3, 4, 5, 6, 7]) {
    const b = bruteIAC(3, N);
    close(exactNow("iac", 3, N), b.cw / b.total, 1e-12);
  }
  // Three voters: 56 equally likely count vectors, 54 with a Condorcet winner.
  assert.deepEqual(bruteIAC(3, 3), { total: 56, cw: 54 });
});

/* ---------- published values ---------- */

test("Gehrlein and Fishburn's values (Harrison-Trainor 2022, Table 1): every entry to five decimals", () => {
  for (const [m, row] of Object.entries(PUBLISHED)) for (const [n, value] of Object.entries(row)) {
    if (n === "Infinity") continue;
    const ours = exactNow("ic", Number(m), Number(n));
    if (m === "6" && n === "13") {
      // The compiled table prints 0.70194, which breaks the steady fall from 0.71231 (11 voters) to 0.70476 (15).
      // The exact value is 0.70794: one digit differs, which looks like a misprint in the compilation.
      close(ours, 0.70794, 5e-6);
      continue;
    }
    close(ours, value, 1e-5);
  }
  // Six candidates, thirteen voters, a second way: count the orderings of 13 ballots (720^13 of them) in which
  // candidate 1 beats all five rivals, in exact whole numbers, keeping the full (unsorted) list of how many voters put
  // each rival above candidate 1. A set S of rivals above candidate 1 is cast by |S|! (5 - |S|)! of the 720 rankings.
  {
    const r = 5, T = 6, base = T + 1, size = base ** r, fact = [1n, 1n, 2n, 6n, 24n, 120n];
    let cur = new Array(size).fill(0n);
    cur[0] = 1n;
    for (let v = 0; v < 13; v++) {
      const next = new Array(size).fill(0n);
      for (let k = 0; k < size; k++) {
        if (!cur[k]) continue;
        const x = []; for (let j = 0, q = k; j < r; j++, q = Math.floor(q / base)) x.push(q % base);
        for (let S = 0; S < 1 << r; S++) {
          let ok = true, to = 0, s = 0;
          for (let j = r - 1; j >= 0; j--) { const up = (S >> j) & 1; s += up; if (x[j] + up > T) ok = false; to = to * base + x[j] + up; }
          if (ok) next[to] += cur[k] * fact[s] * fact[r - s];
        }
      }
      cur = next;
    }
    const wins = cur.reduce((a, b) => a + b, 0n);
    const p = Number((6n * wins * 10n ** 15n) / 720n ** 13n) / 1e15;
    close(p, 0.7079371380613, 1e-12);
    close(exactNow("ic", 6, 13), p, 1e-12);
  }
  // Eight candidates, seven voters: the table's 0.64090 is the exact 0.6409090 cut, not rounded, to five decimals.
  close(exactNow("ic", 8, 7), 0.640909, 5e-7);
  assert.equal(exactNow("ic", 8, 7).toFixed(5), "0.64091");
});

test("the limits as voters grow: Guilbaud's 0.9123 for three candidates, and the table's row down to ten", () => {
  close(icLimit(3), GUILBAUD, 1e-9);
  assert.equal((1 - GUILBAUD).toFixed(4), "0.0877");
  assert.equal(GUILBAUD.toFixed(4), "0.9123");
  for (let m = 3; m <= 10; m++) close(icLimit(m), PUBLISHED[m].Infinity, 5e-5);
  // The exact value creeps down to the limit: 1,001 voters are within 0.0001 of it.
  const big = exactNow("ic", 3, 1001);
  assert.ok(big > GUILBAUD && big - GUILBAUD < 1e-4, String(big));
  assert.ok(exactNow("ic", 3, 101) > exactNow("ic", 3, 1001));
});

test("the encyclopedia's figures: five candidates and seven voters, 21.5% without a Condorcet winner; 25.1% in the limit", () => {
  assert.equal((1 - exactNow("ic", 5, 7)).toFixed(3), "0.215");
  assert.equal((1 - icLimit(5)).toFixed(3), "0.251");
});

test("impartial anonymous culture, three candidates: 15(n+3)^2 / (16(n+2)(n+4)) for odd n, tending to 15/16", () => {
  for (let N = 1; N <= 201; N += 2) close(exactNow("iac", 3, N), (15 * (N + 3) ** 2) / (16 * (N + 2) * (N + 4)), 1e-12);
  close(exactNow("iac", 3, 10001), IAC_LIMIT[3], 1e-6);
  assert.equal(IAC_LIMIT[3], 0.9375);
  assert.equal(IAC_LIMIT[4], 1717 / 2048);
});

/* ---------- which method ---------- */

test("exact when feasible, simulated otherwise", () => {
  assert.equal(exactMethod("ic", 3, 10001), "formula");
  assert.equal(exactMethod("iac", 3, 10001), "count");
  assert.equal(exactMethod("iac", 4, 11), null);
  assert.equal(exactMethod("spatial", 3, 11), null);
  assert.equal(exactMethod("ic", 4, 81), "dp");
  // The largest electorates the exact method takes, as the page states them: 86, 44, 28, 20, 16, 13 and 10.
  for (const [m, top] of [[4, 86], [5, 44], [6, 28], [7, 20], [8, 16], [9, 13], [10, 10]]) {
    for (let N = 1; N <= top; N++) assert.equal(exactMethod("ic", m, N), "dp", `${m} candidates, ${N} voters`);
    assert.equal(exactMethod("ic", m, top + 1), null, `${m} candidates, ${top + 1} voters`);
  }
  assert.equal(exactMethod("ic", 4, 101), null);
  assert.ok(icDpCost(4, 101) > LIMITS.budget);
  assert.equal(exactNow("spatial", 3, 11), null);
  assert.equal(exactNow("ic", 7, 1), 1);
});

test("the exact calculations run in short steps", () => {
  for (const [c, m, N] of [["ic", 3, 2001], ["ic", 4, 41], ["ic", 6, 15], ["iac", 3, 10001]]) {
    const it = exactWinner(c, m, N);
    let longest = 0, last = performance.now(), r = it.next();
    while (!r.done) { const now = performance.now(); longest = Math.max(longest, now - last); last = now; r = it.next(); }
    // Generous for a busy test machine; the page's own slices are measured in the browser.
    assert.ok(longest < 100, `${c} ${m} ${N}: a step took ${longest.toFixed(0)} ms`);
  }
});

/* ---------- simulation ---------- */

test("simulation is reproducible, and electorate k does not depend on how many were drawn before", () => {
  const a = simulateNow({ culture: "ic", m: 4, N: 25, trials: 300, seed: 9 });
  const b = simulateNow({ culture: "ic", m: 4, N: 25, trials: 300, seed: 9 });
  assert.deepEqual(a, b);
  const first = simulateNow({ culture: "ic", m: 4, N: 25, trials: 100, seed: 9 });
  const rest = simulateNow({ culture: "ic", m: 4, N: 25, trials: 200, seed: 109 });
  assert.equal(first.cw + rest.cw, a.cw);
  assert.equal(first.cycle + rest.cycle, a.cycle);
});

test("simulation agrees with the exact values", () => {
  for (const [c, m, N, trials] of [["ic", 3, 101, 20000], ["ic", 5, 7, 20000], ["iac", 3, 51, 20000], ["ic", 4, 25, 20000]]) {
    const s = simulateNow({ culture: c, m, N, trials, seed: 2 });
    const p = exactNow(c, m, N);
    const se = Math.sqrt((p * (1 - p)) / trials);
    close(s.cw / s.trials, p, 4 * se);
  }
  // Four candidates, anonymous culture: Gehrlein's limit 1717/2048 = 0.8384, approached at 10,001 voters.
  const s = simulateNow({ culture: "iac", m: 4, N: 10001, trials: 20000, seed: 3 });
  close(s.cw / s.trials, IAC_LIMIT[4], 4 * Math.sqrt(0.84 * 0.16 / 20000) + 0.002);
});

test("with an odd number of voters there are no ties, so every electorate has a Condorcet winner or a cycle", () => {
  for (const c of ["ic", "iac", "spatial"]) {
    const s = simulateNow({ culture: c, m: 5, N: 11, trials: 2000, seed: 4 });
    assert.equal(s.noCwNoCycle, 0, c);
    assert.ok(s.cw + s.cycle >= s.trials);
  }
  // With an even number, ties leave some electorates with neither.
  const e = simulateNow({ culture: "ic", m: 3, N: 4, trials: 3000, seed: 4 });
  assert.ok(e.noCwNoCycle > 0);
});

test("one voter always gives a Condorcet winner: their favourite", () => {
  for (const c of ["ic", "iac", "spatial"]) assert.equal(simulateNow({ culture: c, m: 6, N: 1, trials: 200, seed: 1 }).cw, 200);
});

/* ---------- the finding ---------- */

test("the finding: three candidates, 101 voters, seed 1, 10,000 electorates", () => {
  assert.equal((1 - exactNow("ic", 3, 101)).toFixed(4), "0.0869");
  assert.equal((1 - exactNow("iac", 3, 101)).toFixed(4), "0.0624");
  const ic = simulateNow({ culture: "ic", m: 3, N: 101, trials: 10000, seed: 1 });
  assert.equal(ic.trials - ic.cw, 866);
  assert.equal(ic.cycle, 866);
  const sp = simulateNow({ culture: "spatial", m: 3, N: 101, trials: 10000, seed: 1 });
  assert.equal(sp.cycle, 20);
  // Five candidates, seven voters: no Condorcet winner 21.5% (exact), a cycle somewhere in 42.0% (simulated).
  const five = simulateNow({ culture: "ic", m: 5, N: 7, trials: 10000, seed: 1 });
  assert.equal(five.cycle, 4199);
  assert.equal((1 - exactNow("ic", 5, 7)).toFixed(4), "0.2153");
});

test("Wilson's interval and the work limit", () => {
  const [lo, hi] = wilson(866, 10000);
  assert.ok(lo < 0.0866 && hi > 0.0866 && hi - lo < 0.012);
  assert.deepEqual(wilson(0, 0), [0, 1]);
  const [z0, z1] = wilson(0, 100);
  assert.equal(z0, 0);
  assert.ok(z1 > 0.03 && z1 < 0.04);
  assert.ok(workOf("ic", 10, 10001, 100000) > LIMITS.work);
  assert.ok(workOf("ic", 3, 101, 10000) < LIMITS.work);
});
