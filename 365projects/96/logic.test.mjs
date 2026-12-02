import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import { DISTRICTS } from "./data.js";
import { decode, signedArea, ringLength, convexHull, minCircle, compactness, shares, measures, seatsVotes, favours } from "./logic.js";

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const state = (abbr) => DISTRICTS.states.find((s) => s.abbr === abbr);
const district = (abbr, cd) => state(abbr).districts.find((d) => d.cd === cd);
const square = (s = 1, x = 0, y = 0) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];

/* ---------- geometry by hand ---------- */

test("decoding stored rings: a start point and differences, in units of 100 m", () => {
  assert.deepEqual(decode([[10, 20, 1, 0, 0, 2, -1, -2]]), [[[1000, 2000], [1100, 2000], [1100, 2200], [1000, 2000]]]);
});

test("shoelace areas: anticlockwise positive, clockwise negative; lengths", () => {
  assert.equal(signedArea(square(2)), 4);
  assert.equal(signedArea([...square(2)].reverse()), -4);
  assert.equal(ringLength(square(2)), 8);
  assert.equal(signedArea([[0, 0], [3, 0], [0, 4]]), 6);
});

test("convex hull and the smallest enclosing circle, by hand", () => {
  const hull = convexHull([[0, 0], [2, 0], [2, 2], [0, 2], [1, 1], [1, 0]]);
  assert.equal(hull.length, 4);
  assert.equal(signedArea(hull), 4);
  const c = minCircle(square(2));
  close(c.x, 1, 1e-12); close(c.y, 1, 1e-12); close(c.r, Math.SQRT2, 1e-12);
  // An obtuse triangle: the circle on its longest side.
  const t = minCircle([[0, 0], [10, 0], [5, 1]]);
  close(t.r, 5, 1e-12);
  // An equilateral triangle of side 1: circumradius 1/sqrt(3).
  close(minCircle([[0, 0], [1, 0], [0.5, Math.sqrt(3) / 2]]).r, 1 / Math.sqrt(3), 1e-12);
});

test("the smallest circle agrees with a brute-force search over pairs and triples", () => {
  const r = rng(3);
  for (let k = 0; k < 30; k++) {
    const pts = Array.from({ length: 3 + r.int(0, 9) }, () => [r.uniform(0, 100), r.uniform(0, 100)]);
    const c = minCircle(pts);
    for (const p of pts) assert.ok(Math.hypot(p[0] - c.x, p[1] - c.y) <= c.r + 1e-7);
    // No circle through two or three of the points that holds them all is smaller.
    let best = Infinity;
    const holds = (cx, cy, rad) => pts.every((p) => Math.hypot(p[0] - cx, p[1] - cy) <= rad + 1e-7);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const cx = (pts[i][0] + pts[j][0]) / 2, cy = (pts[i][1] + pts[j][1]) / 2, rad = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) / 2;
      if (holds(cx, cy, rad)) best = Math.min(best, rad);
      for (let m = j + 1; m < pts.length; m++) {
        const [a, b, d] = [pts[i], pts[j], pts[m]];
        const D = 2 * (a[0] * (b[1] - d[1]) + b[0] * (d[1] - a[1]) + d[0] * (a[1] - b[1]));
        if (Math.abs(D) < 1e-9) continue;
        const ux = ((a[0] ** 2 + a[1] ** 2) * (b[1] - d[1]) + (b[0] ** 2 + b[1] ** 2) * (d[1] - a[1]) + (d[0] ** 2 + d[1] ** 2) * (a[1] - b[1])) / D;
        const uy = ((a[0] ** 2 + a[1] ** 2) * (d[0] - b[0]) + (b[0] ** 2 + b[1] ** 2) * (a[0] - d[0]) + (d[0] ** 2 + d[1] ** 2) * (b[0] - a[0])) / D;
        const rad = Math.hypot(a[0] - ux, a[1] - uy);
        if (holds(ux, uy, rad)) best = Math.min(best, rad);
      }
    }
    close(c.r, best, 1e-7);
  }
});

test("compactness by hand: square, near-circle, an L and two separate squares", () => {
  const sq = compactness([square(1)]);
  close(sq.pp, Math.PI / 4, 1e-12);
  close(sq.reock, 2 / Math.PI, 1e-12); // circle of radius sqrt(2)/2 has area pi/2
  close(sq.hull, 1, 1e-12);
  const circle = compactness([Array.from({ length: 2000 }, (_, i) => [Math.cos((2 * Math.PI * i) / 2000), Math.sin((2 * Math.PI * i) / 2000)])]);
  close(circle.pp, 1, 1e-5); close(circle.reock, 1, 1e-5); close(circle.hull, 1, 1e-12);
  // An L of three unit squares: area 3, perimeter 8, hull area 3.5.
  const L = compactness([[[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]]]);
  close(L.pp, (4 * Math.PI * 3) / 64, 1e-12);
  close(L.hull, 3 / 3.5, 1e-12);
  // Two unit squares 2 apart: parts together, so the hull and the circle span both.
  const two = compactness([square(1), square(1, 3, 0)]);
  close(two.area, 2, 1e-12); close(two.perim, 8, 1e-12);
  close(two.pp, (4 * Math.PI * 2) / 64, 1e-12);
  close(two.hull, 2 / 4, 1e-12);
  // A square with a square hole (clockwise): area 4 - 1, perimeter 8 + 4.
  const holed = compactness([square(2), [...square(1, 0.5, 0.5)].reverse()]);
  close(holed.area, 3, 1e-12); close(holed.perim, 12, 1e-12);
});

/* ---------- the data ---------- */

test("the data: 44 states with 429 districts, every score in (0, 1]", () => {
  assert.equal(DISTRICTS.states.length, 44);
  assert.equal(DISTRICTS.states.reduce((s, x) => s + x.districts.length, 0), 429);
  for (const s of DISTRICTS.states) {
    s.districts.forEach((d, i) => assert.equal(d.cd, i + 1));
    for (const d of s.districts) for (const v of [...d.ref.slice(2), ...d.cb.flatMap((c) => c.slice(2)), ...d.drawn]) assert.ok(v > 0 && v <= 1, `${s.abbr}-${d.cd}`);
  }
  assert.ok(DISTRICTS.meta.maxPerimeterDistortion < 0.001);
});

test("the page's geometry code agrees with the data script's (shapely) on every stored outline", () => {
  let worst = 0;
  for (const s of DISTRICTS.states) for (const d of s.districts) {
    const c = compactness(decode(d.rings));
    worst = Math.max(worst, Math.abs(c.pp - d.drawn[0]), Math.abs(c.reock - d.drawn[1]), Math.abs(c.hull - d.drawn[2]));
  }
  assert.ok(worst < 1e-6, String(worst));
});

test("source figures: areas match the Census Bureau's, votes match the FEC's", () => {
  // North Carolina 1st: ALAND20 20,344,636,530 m2 plus AWATER20 1,577,350,776 m2 in the TIGER/Line file.
  close(district("NC", 1).ref[0], (20344636530 + 1577350776) / 1e6, 0.01);
  // Illinois 3rd: Ramirez (D) 121,764, Burau (R) 55,995.
  assert.deepEqual(district("IL", 3).votes, [121764, 55995]);
  // New York 1st: combined totals across party lines, Fleming 141,907 (D, WF), LaLota 177,040 (R, CRV).
  assert.deepEqual(district("NY", 1).votes, [141907, 177040]);
  // Maine 2nd: second ranked-choice round, Golden 165,136, Poliquin 146,142.
  assert.deepEqual(district("ME", 2).votes, [165136, 146142]);
  assert.equal(district("ME", 2).note, "rcv");
  // Florida 5th and Louisiana 4th: Republicans listed as unopposed, no count.
  assert.equal(district("FL", 5).unc, "R");
  assert.equal(district("LA", 4).unc, "R");
  // Winners in the 44 states, from the FEC's flags.
  const won = { D: 0, R: 0 };
  for (const s of DISTRICTS.states) for (const d of s.districts) won[d.win]++;
  assert.equal(won.D + won.R, 429);
});

/* ---------- partisan measures ---------- */

test("measures by hand: a symmetric plan scores zero on all four", () => {
  const m = measures([0.3, 0.4, 0.6, 0.7]);
  close(m.eg, 0, 1e-12); close(m.mm, 0, 1e-12); close(m.bias, 0, 1e-12); close(m.dec, 0, 1e-12);
  assert.equal(m.dSeats, 2);
});

test("measures by hand: one packed district and three cracked ones", () => {
  const m = measures([0.45, 0.45, 0.45, 0.85]);
  close(m.mean, 0.55, 1e-12);
  close(m.mm, 0.1, 1e-12);       // mean 0.55, median 0.45
  close(m.bias, 0.25, 1e-12);    // at a 50-50 vote the Democrats win 1 of 4
  close(m.eg, (1.7 - 0.3) / 4, 1e-12); // D wastes 0.45 x 3 + 0.35, R wastes 0.05 x 3 + 0.15
  close(m.dec, (2 * (Math.atan(0.7 / 0.25) - Math.atan(0.1 / 0.75))) / Math.PI, 1e-12);
  assert.equal(favours(m.eg), "Republicans");
  assert.equal(favours(-m.dec), "Democrats");
  assert.equal(favours(0), "neither party");
});

test("measures: a 50% district counts as a Republican win; the declination is undefined after a sweep", () => {
  assert.equal(measures([0.5, 0.6]).dSeats, 1);
  assert.equal(measures([0.6, 0.7, 0.8]).dec, null);
  assert.equal(measures([0.2, 0.3]).dec, null);
  assert.equal(measures([]), null);
});

test("uncontested districts: imputed share, or as recorded", () => {
  const ds = [{ votes: [60, 40], unc: "" }, { votes: [0, 500], unc: "R" }, { votes: [700, 0], unc: "D" }];
  assert.deepEqual(shares(ds), [0.6, 0.25, 0.75]);
  assert.deepEqual(shares(ds, { imputed: 0.9 }).map((x) => Math.round(x * 1000) / 1000), [0.6, 0.1, 0.9]);
  assert.deepEqual(shares(ds, { imputed: null }), [0.6, 0, 1]);
});

test("the seats-votes curve rises in steps from 0 to 1 and passes through the actual result", () => {
  const p = [0.3, 0.45, 0.55, 0.62, 0.8];
  const c = seatsVotes(p);
  assert.deepEqual(c[0], [0, 0]);
  assert.deepEqual(c.at(-1), [1, 1]);
  for (let i = 1; i < c.length; i++) { assert.ok(c[i][0] >= c[i - 1][0]); assert.ok(c[i][1] >= c[i - 1][1]); }
  const mean = p.reduce((a, b) => a + b) / p.length;
  const at = [...c].reverse().find((q) => q[0] <= mean);
  close(at[1], 3 / 5, 1e-12);
});

test("Maryland and Wisconsin 2022, recomputed by separate code (Python) from the same data", () => {
  const md = measures(shares(state("MD").districts));
  close(md.eg, -0.0283, 5e-5); close(md.mm, 0.0421, 5e-5); close(md.bias, 0.125, 1e-12); close(md.dec, -0.1953, 5e-5);
  assert.equal(md.dSeats, 7);
  const wi = measures(shares(state("WI").districts));
  close(wi.eg, 0.1669, 5e-5); close(wi.mm, 0.0403, 5e-5); close(wi.bias, 0.125, 1e-12); close(wi.dec, 0.4777, 5e-5);
  assert.equal(wi.dSeats, 2);
});

/* ---------- the finding ---------- */

test("finding: Maryland's 1st scores 0.355 on its legal boundary and 0.055, 0.096 and 0.195 on the shoreline at three scales", () => {
  const d = district("MD", 1);
  assert.equal(d.ref[2], 0.35494);
  assert.deepEqual(d.cb.map((c) => c[2]), [0.0547, 0.09581, 0.19511]);
  close(d.ref[2] / d.cb[0][2], 6.5, 0.05);
  // Reock, which ignores the perimeter, stays between 0.271 and 0.343 across the same four boundaries.
  const reock = [d.ref[3], ...d.cb.map((c) => c[3])];
  assert.equal(Math.min(...reock).toFixed(3), "0.271");
  assert.equal(Math.max(...reock).toFixed(3), "0.343");
  // Florida's 27th, the largest swing between the legal boundary and the 1:500,000 shoreline.
  const f = district("FL", 27);
  assert.deepEqual([f.ref[2], f.cb[0][2], f.cb[2][2]], [0.72685, 0.29166, 0.47489]);
  // Across all districts the stored (simplified) outline raises Polsby-Popper every time, by a median of 0.073.
  const rise = [];
  for (const s of DISTRICTS.states) for (const x of s.districts) { assert.ok(x.drawn[0] > x.ref[2], `${s.abbr}-${x.cd}`); rise.push(x.drawn[0] - x.ref[2]); }
  rise.sort((a, b) => a - b);
  close(rise[(rise.length - 1) / 2], 0.073, 0.0005);
  close(rise.at(-1), 0.43, 0.005);
  // The median ratio of Polsby-Popper at 1:20,000,000 to that at 1:500,000 is 1.44.
  const ratio = DISTRICTS.states.flatMap((s) => s.districts.map((x) => x.cb[2][2] / x.cb[0][2])).sort((a, b) => a - b);
  close(ratio[(ratio.length - 1) / 2], 1.44, 0.005);
  const med = (k) => DISTRICTS.states.flatMap((s) => s.districts.map((x) => x.cb[2][k] / x.cb[0][k])).sort((a, b) => a - b)[214];
  close(med(3), 1.003, 0.0005);
  close(med(4), 1.009, 0.0005);
});
