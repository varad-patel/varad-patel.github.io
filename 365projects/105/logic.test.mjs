import test from "node:test";
import assert from "node:assert/strict";
import { SEATS } from "./data.js";
import { PUBLISHED, SPEAKER, unitsOf, indices, rows, allocate, withSeats, parseElection } from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const P = (name, votes, seats) => ({ name, votes, seats, kind: "party", n: 1, sumSq: votes * votes });
const byId = (id) => SEATS.elections.find((e) => e.id === id);
const seatsOf = (a) => Object.fromEntries([...a.seats].filter(([, s]) => s > 0));

test("hand-computed: two parties, 60/40 of the votes and 80/20 of the seats", () => {
  const r = indices([P("A", 60, 80), P("B", 40, 20)]);
  close(r.lsq, 20);           // sqrt(0.5 * (20^2 + 20^2))
  close(r.lh, 20);            // 0.5 * (20 + 20)
  close(r.enep, 1 / 0.52);    // 1 / (0.6^2 + 0.4^2)
  close(r.enpp, 1 / 0.68);    // 1 / (0.8^2 + 0.2^2)
});

test("hand-computed: three parties, and LSq differs from LH when gaps are uneven", () => {
  const r = indices([P("A", 50, 60), P("B", 30, 30), P("C", 20, 10)]);
  close(r.lsq, 10);
  close(r.lh, 10);
  close(r.enep, 1 / 0.38);
  close(r.enpp, 1 / 0.46);
  // One large gap and many small ones: LH adds them all, LSq is dominated by the large one.
  const u = [P("A", 40, 50), ...Array.from({ length: 10 }, (_, i) => P(`s${i}`, 6, 5))];
  const x = indices(u);
  close(x.lh, 10);
  close(x.lsq, Math.sqrt(0.5 * (100 + 10 * 1)));
  assert.ok(x.lsq < x.lh);
});

test("perfect proportionality gives zero, and the same shares at any scale give the same indices", () => {
  const r = indices([P("A", 500, 50), P("B", 300, 30), P("C", 200, 20)]);
  close(r.lsq, 0); close(r.lh, 0); close(r.enep, r.enpp);
  const big = indices([P("A", 5e8, 5), P("B", 3e8, 3), P("C", 2e8, 2)]);
  close(big.lsq, 0, 1e-9);
});

test("one party with every seat: LSq and LH reach their bounds for that vote", () => {
  const r = indices([P("A", 40, 10), P("B", 35, 0), P("C", 25, 0)]);
  close(r.lh, 60);
  close(r.lsq, Math.sqrt(0.5 * (60 ** 2 + 35 ** 2 + 25 ** 2)));
  close(r.enpp, 1);
});

test("an aggregate of zero-seat candidates gives exactly the indices of listing each one", () => {
  const cands = [120, 45, 3000, 7, 999];
  const listed = [P("A", 5000, 6), P("B", 4000, 4), ...cands.map((v, i) => P(`i${i}`, v, 0))];
  const agg = [P("A", 5000, 6), P("B", 4000, 4), { name: "inds", votes: cands.reduce((s, v) => s + v, 0), seats: 0, kind: "independents", n: cands.length, sumSq: cands.reduce((s, v) => s + v * v, 0) }];
  const a = indices(listed), b = indices(agg);
  for (const k of ["lsq", "lh", "enep", "enpp"]) close(a[k], b[k], 1e-12);
  assert.equal(b.parties, 7);
  assert.throws(() => indices([{ ...agg[2], seats: 1 }, P("A", 1, 1)]));
});

test("bad input: nothing, zero votes, zero seats", () => {
  assert.match(indices([]).error, /no parties/);
  assert.match(indices([P("A", 0, 3)]).error, /votes add up to zero/);
  assert.match(indices([P("A", 3, 0)]).error, /seats add up to zero/);
  const one = indices([P("A", 10, 3)]);
  close(one.lsq, 0); close(one.enep, 1);
});

test("highest averages and largest remainder on the textbook case (100, 80, 30, 20 thousand votes, 8 seats)", () => {
  const u = [P("A", 100000, 0), P("B", 80000, 0), P("C", 30000, 0), P("D", 20000, 0)];
  assert.deepEqual(seatsOf(allocate(u, 8, { method: "dhondt" })), { A: 4, B: 3, C: 1 });
  assert.deepEqual(seatsOf(allocate(u, 8, { method: "sainte-lague" })), { A: 3, B: 3, C: 1, D: 1 });
  assert.deepEqual(seatsOf(allocate(u, 8, { method: "hare" })), { A: 3, B: 3, C: 1, D: 1 });
  // A 10% threshold removes D (8.7%).
  assert.deepEqual(seatsOf(allocate(u, 8, { method: "sainte-lague", threshold: 0.1 })), { A: 4, B: 3, C: 1 });
  assert.equal(allocate(u, 8, { method: "dhondt" }).tie, false);
});

test("allocation edges: a tie for the last seat is reported, and bad seat numbers are refused", () => {
  const tie = allocate([P("A", 100, 0), P("B", 100, 0)], 3, { method: "dhondt" });
  assert.equal(tie.tie, true);
  assert.deepEqual(seatsOf(tie), { A: 2, B: 1 });
  assert.equal(allocate([P("A", 100, 0), P("B", 100, 0)], 3, { method: "hare" }).tie, true);
  assert.match(allocate([P("A", 1, 0)], 0).error, /at least 1/);
  assert.match(allocate([P("A", 1, 0)], 2.5).error, /whole number/);
  assert.match(allocate([P("A", 1, 0), P("B", 99, 0)], 5, { threshold: 1.5 }).error, /No party/);
});

test("pooling small parties into Others lowers the effective number of parties, as Gallagher warns", () => {
  const e = byId("united-kingdom-2024");
  const all = indices(unitsOf(e));
  const pooled = indices(unitsOf(e, { othersBelow: 0.01 }));
  assert.ok(pooled.enep < all.enep);
  const u = unitsOf(e, { othersBelow: 0.01 });
  assert.equal(u.filter((x) => x.kind === "others").length, 1);
  assert.match(u.find((x) => x.kind === "others").name, /^Others \(\d+ below 1%\)$/);
  close(u.reduce((s, x) => s + x.votes, 0), all.V);
  close(u.reduce((s, x) => s + x.seats, 0), 650);
  // Pooling independents as one party changes ENEP a little.
  assert.ok(Math.abs(indices(unitsOf(e, { poolIndependents: true })).enep - all.enep) < 0.05);
});

test("data: anchors from each source", () => {
  assert.equal(SEATS.elections.length, 19);
  const uk = byId("united-kingdom-2024");
  assert.deepEqual(uk.parties.find((p) => p[0] === "Labour").slice(1), [9708716, 411]);
  assert.deepEqual(uk.parties.find((p) => p[0] === "Reform UK").slice(1), [4117610, 5]);
  assert.deepEqual(uk.parties.find((p) => p[0] === SPEAKER).slice(1), [25238, 1]);
  assert.equal(byId("india-2014").parties.find((p) => p[0] === "BJP")[2], 282);
  assert.deepEqual(byId("germany-2025").parties.find((p) => p[0] === "CDU").slice(1), [11196374, 164]);
  assert.equal(byId("netherlands-2023").parties.find((p) => p[0].startsWith("PVV"))[2], 37);
  for (const e of SEATS.elections) {
    const s = e.parties.reduce((t, p) => t + p[2], 0) + e.indWinners.length;
    const want = { "United Kingdom": 650, Germany: 630, Netherlands: 150 }[e.country];
    if (want) assert.equal(s, want, e.id);
  }
  assert.deepEqual(byId("india-1980").parties.reduce((t, p) => t + p[2], 0) + byId("india-1980").indWinners.length, 529);
});

test("published values: agrees with Gallagher's election indices (16 June 2025)", () => {
  for (const [id, g] of Object.entries(PUBLISHED)) {
    const r = indices(unitsOf(byId(id)));
    // ENPP to the published two decimals everywhere but UK 2010 (one hundredth).
    close(r.enpp, g.enpp, id === "united-kingdom-2010" ? 0.0151 : 0.0051);
    if (id === "india-2004") {
      // His 2004 figures differ: LSq 4.53 against 4.82 here, ENEP 7.59 against 7.56. His source is not stated.
      close(r.lsq, 4.82, 0.005); close(r.enep, 7.56, 0.005);
      continue;
    }
    close(r.lsq, g.lsq, 0.061);
    close(r.enep, g.enep, 0.015);
  }
  // Exact to the published two decimals for these.
  for (const id of ["united-kingdom-2024", "india-2014", "germany-2025", "netherlands-2023"]) {
    const r = indices(unitsOf(byId(id))), g = PUBLISHED[id];
    assert.equal(r.lsq.toFixed(2), g.lsq.toFixed(2), id);
    assert.equal(r.enep.toFixed(2), g.enep.toFixed(2), id);
    assert.equal(r.enpp.toFixed(2), g.enpp.toFixed(2), id);
  }
});

test("India: one row per party, and 2004 totals as the Election Commission printed them", () => {
  for (const e of SEATS.elections.filter((x) => x.country === "India")) {
    // A party's candidates are grouped by name or abbreviation; no party row may carry the independents' code.
    assert.ok(!e.parties.some((p) => /\(IND\)$/.test(p[0])), e.id);
    assert.equal(new Set(e.parties.map((p) => p[0])).size, e.parties.length, e.id);
  }
  // 2009: in Mahbubnagar (Andhra Pradesh) the source's abbreviation column is shifted and codes the parties' candidates
  // as IND; grouped by name, Congress has all its votes and the indices match Gallagher's to two decimals.
  const i09 = byId("india-2009"), inc = i09.parties.find((p) => p[0].startsWith("Indian National Congress"));
  assert.deepEqual(inc.slice(1), [119110823, 206]);
  const r09 = indices(unitsOf(i09));
  assert.deepEqual([r09.lsq.toFixed(2), r09.enep.toFixed(2), r09.enpp.toFixed(2)], ["7.82", "7.74", "5.01"]);
  // 2004 against Statistical Abstract India 2006, chapter 38 (source: Election Commission of India).
  const i04 = byId("india-2004");
  const valid = i04.parties.reduce((t, p) => t + p[1], 0) + i04.indWinners.reduce((t, w) => t + w[1], 0) + i04.indLosers[1];
  assert.equal(valid, 389779784);
  assert.equal(i04.parties.find((p) => p[0] === "INC")[1], 103408949);
  assert.equal(i04.parties.find((p) => p[0] === "BJP")[1], 86371561);
  assert.equal(i04.indWinners.reduce((t, w) => t + w[1], 0) + i04.indLosers[1], 16549900);
  // Neither counting independents as one party nor lumping small parties gives his 4.53.
  close(indices(unitsOf(i04, { poolIndependents: true })).lsq, 5.354, 0.001);
});

test("Gallagher's illustration: UK 2024 votes shared by Sainte-Lague among the parties", () => {
  const e = byId("united-kingdom-2024");
  const parties = unitsOf(e).filter((u) => u.kind === "party");
  const a = allocate(parties, 650, { method: "sainte-lague" });
  const s = seatsOf(a);
  assert.equal(a.tie, false);
  // "Labour 225, Conservatives 158, Reform 95, Liberal Democrats 82, England and Wales Greens 43 (with a further 2 for
  // the Scottish Greens), SNP 17"
  assert.deepEqual([s.Labour, s.Conservative, s["Reform UK"], s["Liberal Democrat"], s["Green Party"], s["Scottish Green Party"], s["Scottish National Party"]], [225, 158, 95, 82, 43, 2, 17]);
  const pr = indices(withSeats(unitsOf(e), a.seats));
  assert.ok(pr.lsq < 2, `${pr.lsq}`);
});

test("the finding: UK 2024 against the Netherlands 2025", () => {
  const uk = rows(unitsOf(byId("united-kingdom-2024")));
  const lab = uk.find((r) => r.name === "Labour"), ref = uk.find((r) => r.name === "Reform UK");
  assert.equal((lab.v * 100).toFixed(1), "33.7");
  assert.equal((lab.s * 100).toFixed(1), "63.2");
  assert.equal((ref.v * 100).toFixed(1), "14.3");
  assert.equal((ref.s * 100).toFixed(1), "0.8");
  const all = SEATS.elections.map((e) => [e.id, indices(unitsOf(e)).lsq]).sort((a, b) => b[1] - a[1]);
  assert.equal(all[0][0], "united-kingdom-2024");
  assert.equal(all[0][1].toFixed(2), "23.64");
  assert.equal(all.at(-1)[0], "netherlands-2025");
  assert.equal(all.at(-1)[1].toFixed(2), "0.98");
  const ix = indices(unitsOf(byId("united-kingdom-2024")));
  assert.equal(ix.lh.toFixed(1), "30.7");
});

test("rows: shares, gaps and advantage ratios", () => {
  const r = rows([P("B", 40, 20), P("A", 60, 80)]);
  assert.deepEqual(r.map((x) => x.name), ["A", "B"]);
  close(r[0].gap, 20); close(r[0].ratio, 0.8 / 0.6); close(r[1].ratio, 0.5);
  assert.equal(rows([P("A", 0, 1), P("B", 5, 0)]).find((x) => x.name === "A").ratio, null);
});

test("parsing a typed election: header, separators, and every error names the line", () => {
  const ok = parseElection("party,votes,seats\nRed,600,8\nBlue,400,2\n");
  assert.equal(ok.units.length, 2);
  assert.deepEqual(parseElection("Red\t1,200\t8\nBlue\t800\t2").units.map((u) => u.votes), [1200, 800]);
  assert.deepEqual(parseElection("Red;1 200;8\nBlue;800;2").units.map((u) => u.votes), [1200, 800]);
  assert.match(parseElection("").error, /at least two lines/);
  assert.match(parseElection("Red,600,8").error, /at least two parties/);
  assert.match(parseElection("Red,600,8\nBlue,-4,2").error, /Line 2: votes must be a whole number/);
  assert.match(parseElection("Red,600,8\nBlue,4.5,2").error, /Line 2: votes/);
  assert.match(parseElection("Red,600,8\nBlue,4,two").error, /Line 2: seats must be/);
  assert.match(parseElection("Red,1,200,8\nBlue,4,2").error, /Line 1 has 4 values/);
  assert.match(parseElection("Red,600,8\nred,4,2").error, /appears twice/);
  assert.match(parseElection(`${"x".repeat(300)},600,8\nBlue,4,2`).error, /300 characters long/);
  assert.match(parseElection("Red,3000000000,8\nBlue,4,2").error, /limit of 2,000,000,000/);
  assert.match(parseElection("Red,30,80000\nBlue,4,2").error, /limit of 10,000/);
  assert.match(parseElection("Red,0,8\nBlue,0,2").error, /zero votes/);
  assert.match(parseElection("Red,5,0\nBlue,4,0").error, /zero seats/);
  assert.match(parseElection("A,abc,3\nB,4,2").error, /Line 1: votes/);
  assert.match(parseElection(Array.from({ length: 302 }, (_, i) => `p${i},1,1`).join("\n")).error, /limit is 300/);
  // 301 lines: allowed with a header (300 parties), refused without one.
  assert.match(parseElection(Array.from({ length: 301 }, (_, i) => `p${i},1,1`).join("\n")).error, /301 parties\. The limit is 300/);
  assert.equal(parseElection(["party,votes,seats", ...Array.from({ length: 300 }, (_, i) => `p${i},1,1`)].join("\n")).units.length, 300);
  assert.match(parseElection("x".repeat(60001)).error, /60,000/);
  assert.equal(parseElection("<b>Red</b>,6,1\nBlue,4,1").units[0].name, "<b>Red</b>");
});
