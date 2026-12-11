import test from "node:test";
import assert from "node:assert/strict";
import { rng } from "../kit/kit.js";
import { DATA } from "./data.js";
import {
  decodePair, seriesOf, clip, noise, mad, SD_FLOOR, makeCost, penaltyFor, pelt, optimalPartitioning,
  binarySegmentation, penalisedCost, describe, detect, simulate, score, simulateBatch, FIT_LIMIT,
} from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const unit = (name) => DATA.countries.find((c) => c.name === name);
const range = (n) => Array.from({ length: n }, (_, i) => i);

test("the data module decodes to V-Dem v16's own figures", () => {
  const chile = seriesOf(DATA, unit("Chile"), "edi");
  const at = (s, year) => s.years.indexOf(year);
  // v2x_polyarchy, _codelow, _codehigh, _sd for Chile.
  let i = at(chile, 1973);
  assert.deepEqual([chile.y[i], chile.lo[i], chile.hi[i], chile.sd[i]], [0.311, 0.283, 0.342, 0.03]);
  i = at(chile, 1974);
  assert.deepEqual([chile.y[i], chile.lo[i], chile.hi[i], chile.sd[i]], [0.071, 0.067, 0.074, 0.004]);
  i = at(chile, 1990);
  assert.deepEqual([chile.y[i], chile.lo[i], chile.hi[i], chile.sd[i]], [0.721, 0.685, 0.779, 0.046]);
  const chileL = seriesOf(DATA, unit("Chile"), "ldi");
  i = at(chileL, 1974);
  assert.deepEqual([chileL.y[i], chileL.sd[i]], [0.032, 0.01]);
  const sweden = seriesOf(DATA, unit("Sweden"), "edi");
  assert.deepEqual([sweden.years[0], sweden.y[0], sweden.sd[0]], [1900, 0.316, 0.017]);
  // Units that ended keep their own span: the German Democratic Republic runs from 1949 to 1990.
  const ddr = seriesOf(DATA, unit("German Democratic Republic"), "edi");
  assert.deepEqual([ddr.years[0], ddr.years.at(-1)], [1949, 1990]);
  assert.equal(DATA.countries.length, 183);
  assert.equal(decodePair("!!", 0, DATA.alphabet), null);
  assert.throws(() => decodePair("!#", 0, DATA.alphabet));
});

test("every decoded interval contains its point estimate and every sd is positive", () => {
  for (const c of DATA.countries) for (const key of ["edi", "ldi"]) {
    const s = seriesOf(DATA, c, key);
    s.y.forEach((v, i) => {
      assert.ok(v >= 0 && v <= 1, `${c.name} ${key} ${s.years[i]}`);
      assert.ok(s.lo[i] <= v + 1e-9 && v <= s.hi[i] + 1e-9, `${c.name} ${key} ${s.years[i]} interval`);
      assert.ok(s.sd[i] == null || s.sd[i] > 0, `${c.name} ${key} ${s.years[i]} sd ${s.sd[i]}`);
    });
  }
});

test("segment costs by hand", () => {
  // Level, equal weights: y = 1, 2, 3 around their mean 2 leaves 1 + 0 + 1 = 2.
  close(makeCost([1, 2, 3], [1, 1, 1], [0, 1, 2], "level").cost(0, 3), 2);
  // Level, weights 1 and 4: the weighted mean is 0.8 and the cost 1(0.8)^2 + 4(0.2)^2 = 0.8.
  close(makeCost([0, 1], [1, 0.5], [0, 1], "level").cost(0, 2), 0.8);
  // Trend: points on a line cost nothing; 0, 1, 0 has slope 0 and costs 2/3.
  close(makeCost([0.1, 0.2, 0.3, 0.4], [1, 1, 1, 1], [0, 1, 2, 3], "trend").cost(0, 4), 0, 1e-12);
  close(makeCost([0, 1, 0], [1, 1, 1], [0, 1, 2], "trend").cost(0, 3), 2 / 3);
  // One observation, or two for a trend, fit exactly.
  assert.equal(makeCost([5], [1], [0], "level").cost(0, 1), 0);
  assert.equal(makeCost([1, 9], [1, 1], [0, 1], "trend").cost(0, 2), 0);
  // The fitted level and slope.
  const f = makeCost([1, 2, 3], [1, 1, 1], [10, 11, 12], "trend").fit(0, 3);
  close(f.a, 1); close(f.b, 1);
});

test("the Schwarz penalty (k + 1) ln n", () => {
  close(penaltyFor("level", 126), 2 * Math.log(126));
  close(penaltyFor("trend", 126), 3 * Math.log(126));
  close(penaltyFor("level", 100, 4), 8 * Math.log(100));
  assert.equal(penaltyFor("level", 126).toFixed(2), "9.67");
});

// Every segmentation of 0..n-1 into pieces of at least m, by enumeration.
function bruteForce(cost, n, beta, m) {
  let best = { penalised: Infinity, cps: [] };
  const walk = (start, cps, acc) => {
    if (start === n) { const v = acc + beta * cps.length; if (v < best.penalised - 1e-12) best = { penalised: v, cps: cps.slice() }; return; }
    for (let e = start + m; e <= n; e++) {
      if (e < n && n - e < m) continue;
      walk(e, e < n ? [...cps, e] : cps, acc + cost(start, e));
    }
  };
  walk(0, [], 0);
  return best;
}

test("PELT finds the same minimum as optimal partitioning and as enumerating every segmentation", () => {
  const r = rng(11);
  for (let trial = 0; trial < 300; trial++) {
    const n = r.int(4, 11), m = r.int(1, 3), model = r.bool() ? "level" : "trend";
    const y = range(n).map((t) => (t > n / 2 ? 0.6 : 0.3) + r.normal(0, 0.05) + (model === "trend" ? 0.01 * t : 0));
    const sigma = range(n).map(() => r.uniform(0.01, 0.06));
    const C = makeCost(y, sigma, range(n), model);
    const beta = r.uniform(0.5, 30);
    const a = pelt(C.cost, n, beta, m), b = optimalPartitioning(C.cost, n, beta, m), c = bruteForce(C.cost, n, beta, m);
    if (n < 2 * m) { assert.deepEqual(a.cps, []); continue; }
    close(a.penalised, c.penalised, 1e-7);
    close(b.penalised, c.penalised, 1e-7);
    assert.deepEqual(a.cps, b.cps, `trial ${trial}`);
    close(penalisedCost(C.cost, n, beta, a.cps), a.penalised, 1e-7);
    // Binary segmentation is a heuristic: never better than the minimum.
    const bs = binarySegmentation(C.cost, n, beta, m);
    assert.ok(bs.penalised >= a.penalised - 1e-7);
    for (const cp of a.cps) assert.ok(cp >= m && cp <= n - m);
  }
});

test("on long series PELT agrees with optimal partitioning and prunes most candidates", () => {
  const r = rng(3);
  const n = 200;
  const y = range(n).map((t) => (t < 70 ? 0.7 : t < 140 ? 0.4 : 0.55) + r.normal(0, 0.02));
  const sigma = range(n).map(() => 0.02);
  const C = makeCost(y, sigma, range(n), "level");
  const beta = penaltyFor("level", n);
  const a = pelt(C.cost, n, beta, 3), b = optimalPartitioning(C.cost, n, beta, 3);
  assert.deepEqual(a.cps, b.cps);
  assert.deepEqual(a.cps, [70, 140]);
  assert.ok(a.evaluations < (n * n) / 6, `${a.evaluations} evaluations`);
});

test("known breaks are found where they are, in both models and with both methods", () => {
  const r = rng(5);
  const t = range(90).map((i) => 1950 + i);
  const s = { years: t, y: t.map((_, i) => (i < 30 ? 0.2 : i < 60 ? 0.75 : 0.45) + r.normal(0, 0.01)), lo: [], hi: [], sd: t.map(() => 0.01) };
  s.lo = s.y.map((v) => v - 0.01); s.hi = s.y.map((v) => v + 0.01);
  for (const method of ["pelt", "binseg"]) {
    const res = detect(s, { model: "level", method, minSeg: 3 });
    assert.deepEqual(res.breaks.map((b) => b.year), [1980, 2010], method);
    assert.ok(res.breaks.every((b) => b.verdict === "clear"));
    close(res.breaks[0].delta, 0.55, 0.02);
  }
  const trend = detect(s, { model: "trend", minSeg: 3 });
  assert.deepEqual(trend.breaks.map((b) => b.year), [1980, 2010]);
});

test("the two readings of V-Dem's uncertainty, by hand", () => {
  // Two flat segments of 4 years at 0.3 and 0.4, every sd 0.05.
  const s = { years: range(8), y: [0.3, 0.3, 0.3, 0.3, 0.4, 0.4, 0.4, 0.4], sd: range(8).map(() => 0.05), lo: [], hi: [] };
  const sigma = noise(s);
  const { breaks, segments } = describe(s, sigma, [4], "level");
  close(segments[0].mean, 0.3); close(segments[1].mean, 0.4);
  // Independent errors: each mean has se 0.05 / 2, so z = 0.1 / sqrt(2 * 0.025^2) = 2.83.
  close(breaks[0].zIndep, 0.1 / Math.hypot(0.025, 0.025));
  // Fully correlated errors: each mean is as uncertain as one year, z = 0.1 / sqrt(2 * 0.05^2) = 1.41.
  close(breaks[0].zCorr, 0.1 / Math.hypot(0.05, 0.05));
  assert.equal(breaks[0].verdict, "independent-only");
  assert.equal(breaks[0].year, 4);
});

test("the fit check: a segment fails when a year lies more than 3 of its sd from the fit, and the shifts beside it are not read", () => {
  assert.equal(FIT_LIMIT, 3);
  // 126 flat years at 0.5, every sd 0.02, with year 1970 moved up by k sd (the penalty is 2 ln 126 = 9.67, as for Chile).
  const flat = (k) => {
    const y = Array(126).fill(0.5); y[70] += k * 0.02;
    return { years: range(126).map((i) => 1900 + i), y, sd: Array(126).fill(0.02), lo: y.map((v) => v - 0.02), hi: y.map((v) => v + 0.02) };
  };
  let r = detect(flat(2.9), { minSeg: 1 });
  assert.deepEqual(r.breaks, []);
  assert.ok(r.segments[0].fits);
  // At 4.3 sd the year fails the check but does not pay for two shifts: its squared residual, 4.3^2 x 125/126 = 18.3,
  // is below twice the penalty, 19.3. The page says a lone year needs about 4.4 sd.
  r = detect(flat(4.3), { minSeg: 1 });
  assert.deepEqual(r.breaks, []);
  assert.equal(r.segments[0].fits, false);
  close(r.segments[0].worst.z, 4.3 * 125 / 126, 1e-9);
  assert.deepEqual(r.segments[0].outside.map((o) => o.year), [1970]);
  close(Math.sqrt(2 * penaltyFor("level", 126) * 126 / 125), 4.42, 0.005);
  // At 4.6 sd it does: one shift in and one out, and a one-year segment fits trivially.
  r = detect(flat(4.6), { minSeg: 1 });
  assert.deepEqual(r.breaks.map((b) => b.year), [1970, 1971]);
  assert.ok(r.segments.every((g) => g.fits));
  // A clear step at 1930 whose second segment holds one year 3.5 sd high (1945): the step stays, but is not read.
  const y = range(60).map((i) => (i < 30 ? 0.3 : 0.7)); y[45] += 3.5 * 0.02;
  const s = { years: range(60).map((i) => 1900 + i), y, sd: Array(60).fill(0.02), lo: [], hi: [] };
  const res = detect(s, { minSeg: 1 });
  assert.deepEqual(res.breaks.map((b) => b.year), [1930]);
  assert.equal(res.breaks[0].zVerdict, "clear");
  assert.equal(res.breaks[0].verdict, "misfit");
  assert.deepEqual(res.breaks[0].misfit.map((g) => [g.from, g.to]), [[1930, 1959]]);
  close(res.breaks[0].misfit[0].outside[0].z, 3.5 * 29 / 30, 1e-9);
  // The trend model tests the residuals from each segment's line.
  const tr = range(40).map((i) => 0.2 + 0.01 * i); tr[20] += 0.1;
  const rt = detect({ years: range(40).map((i) => 1950 + i), y: tr, sd: Array(40).fill(0.02), lo: [], hi: [] }, { model: "trend", minSeg: 1, mult: 8 });
  assert.equal(rt.breaks.length, 0);
  assert.equal(rt.segments[0].worst.year, 1970);
  assert.equal(rt.segments[0].fits, false);
});

test("the noise: V-Dem's sd with a floor, or one robust estimate from the series", () => {
  const s = { years: range(5), y: [0.5, 0.5, 0.5, 0.9, 0.9], sd: [0.02, null, 0.001, 0.03, 0], lo: [0.48, 0.47, 0.5, 0.86, 0.89], hi: [0.52, 0.53, 0.5, 0.94, 0.91] };
  // A missing or zero sd falls back to half the 68% interval, and nothing goes below the floor.
  noise(s, "vdem").forEach((v, i) => close(v, [0.02, 0.03, SD_FLOOR, 0.03, 0.01][i], 1e-12));
  // First differences 0, 0, 0.4, 0: the median absolute deviation is 0, so the floor applies.
  assert.deepEqual(noise(s, "series"), Array(5).fill(SD_FLOOR));
  close(mad([1, 2, 3, 4, 100]), 1);
});

test("bad input gives a message, not a result", () => {
  const short = { years: [2000, 2001, 2002, 2003, 2004], y: [0.1, 0.2, 0.3, 0.4, 0.5], sd: Array(5).fill(0.02), lo: Array(5).fill(0), hi: Array(5).fill(1) };
  const r = detect(short, { minSeg: 3 });
  assert.match(r.error, /5 years of data; at least 6/);
  assert.match(detect({ ...short, years: [2000], y: [0.1], sd: [0.02], lo: [0], hi: [1] }, { minSeg: 3 }).error, /1 year of data/);
  assert.match(detect({ ...short, y: [0.1, NaN, 0.3, 0.4, 0.5, 0.6], years: range(6), sd: Array(6).fill(0.02), lo: Array(6).fill(0), hi: Array(6).fill(1) }, { minSeg: 3 }).error, /not a number/);
  // A flat series has no break.
  const flat = { years: range(40), y: Array(40).fill(0.5), sd: Array(40).fill(0.02), lo: Array(40).fill(0.48), hi: Array(40).fill(0.52) };
  assert.deepEqual(detect(flat).breaks, []);
});

test("matching found breaks to true ones", () => {
  assert.deepEqual(score([10, 30], [11, 29]), { hits: 2, misses: 0, false: 0 });
  assert.deepEqual(score([10, 30], [13, 30, 50]), { hits: 1, misses: 1, false: 2 });
  assert.deepEqual(score([], [5]), { hits: 0, misses: 0, false: 1 });
  // One found break cannot be credited to two true ones.
  assert.deepEqual(score([10, 12], [11]), { hits: 1, misses: 1, false: 0 });
});

test("simulated series have the breaks they claim and the noise they were given", () => {
  const r = rng(9);
  const sigma = Array(2000).fill(0.03);
  const sim = simulate(r, { n: 2000, sigma, breaks: 0, rho: 0.8 });
  const y = sim.y.map((v) => v - 0.5);
  const sd = Math.sqrt(y.reduce((s, v) => s + v * v, 0) / y.length);
  close(sd, 0.03, 0.006);
  let num = 0, den = 0;
  for (let i = 1; i < y.length; i++) { num += y[i] * y[i - 1]; den += y[i - 1] ** 2; }
  close(num / den, 0.8, 0.05);
  const two = simulate(rng(1), { n: 100, sigma: Array(100).fill(0.01), breaks: 2, size: 0.2, gap: 5 });
  assert.equal(two.truth.length, 2);
  assert.ok(two.truth[1] - two.truth[0] >= 5);
});

test("One finding: Chile's electoral democracy index, 1900 to 2025, default settings", () => {
  const s = clip(seriesOf(DATA, unit("Chile"), "edi"), 1900, 2025);
  const res = detect(s, { model: "level", method: "pelt", mult: 1, minSeg: 1, noiseKind: "vdem" });
  assert.equal(res.n, 126);
  assert.deepEqual(res.breaks.map((b) => b.year), [1925, 1932, 1950, 1959, 1973, 1974, 1988, 1990, 1994]);
  // Every segment passes the fit check, so every shift is read by its z-scores.
  assert.ok(res.segments.every((g) => g.fits));
  assert.ok(res.breaks.every((b) => b.verdict === b.zVerdict));
  // The coup of 11 September 1973: 1973 is a day-weighted mix (0.311), 1974 the first year wholly after it (0.071).
  const at = (y) => s.y[s.years.indexOf(y)];
  assert.deepEqual([at(1971), at(1972), at(1973), at(1974)], [0.705, 0.688, 0.311, 0.071]);
  const by = (y) => res.breaks.find((b) => b.year === y);
  assert.deepEqual([by(1973).delta.toFixed(2), by(1974).delta.toFixed(2), by(1990).delta.toFixed(2)], ["-0.27", "-0.24", "0.66"]);
  assert.deepEqual([by(1973).verdict, by(1974).verdict, by(1990).verdict], ["clear", "clear", "clear"]);
  assert.deepEqual([by(1973).after.from, by(1973).after.to], [1973, 1973]);
  // The largest shift is the rise from 1990.
  assert.equal(res.breaks.reduce((m, b) => (Math.abs(b.delta) > Math.abs(m.delta) ? b : m)).year, 1990);
  // Binary segmentation adds 1933.
  assert.deepEqual(res.other.cps.map((i) => s.years[i]), [1925, 1932, 1933, 1950, 1959, 1973, 1974, 1988, 1990, 1994]);
  // With a three-year minimum 1973 joins 1971 and 1972; the fit check fails (each year more than 4 sd from the mean,
  // 0.433), so the shifts from 1971 and 1974 are not read, though their z-scores alone would say "clear".
  const three = detect(s, { model: "level", method: "pelt", mult: 1, minSeg: 3, noiseKind: "vdem" });
  assert.deepEqual(three.breaks.map((b) => b.year), [1925, 1932, 1950, 1959, 1971, 1974, 1987, 1990, 1994]);
  const bad = three.segments.filter((g) => !g.fits);
  assert.deepEqual(bad.map((g) => [g.from, g.to, g.mean.toFixed(3)]), [[1971, 1973, "0.433"]]);
  assert.deepEqual(bad[0].outside.map((o) => [o.year, o.z.toFixed(1)]), [[1971, "4.3"], [1972, "4.1"], [1973, "-4.1"]]);
  assert.ok(bad[0].outside.every((o) => Math.abs(o.z) > 4));
  assert.deepEqual(three.breaks.filter((b) => b.verdict === "misfit").map((b) => [b.year, b.zVerdict]), [[1971, "clear"], [1974, "clear"]]);
});

test("One finding: the detector on 400 simulated series with Chile's noise, seed 1", () => {
  const s = clip(seriesOf(DATA, unit("Chile"), "edi"), 1900, 2025);
  const sigma = noise(s, "vdem");
  const base = { n: s.y.length, sigma, model: "level", mult: 1, minSeg: 1, size: 0.1, breaks: 2 };
  const indep = simulateBatch(rng(1), { ...base, rho: 0 }, 400);
  const corr = simulateBatch(rng(1), { ...base, rho: 0.5 }, 400);
  assert.equal(indep.series, 400);
  assert.equal(indep.quiet, 200);
  // Independent noise: a false shift in 14 of the 200 series without a break; 393 of 400 true breaks found.
  // (Recomputed in Python with a port of the kit's mulberry32 generator and exact optimal partitioning.)
  assert.equal(indep.quietAlarms, 14);
  assert.equal(indep.hits, 393);
  assert.equal(indep.trueBreaks, 400);
  // Autocorrelated noise (rho 0.5): a false shift in 133 of the 200.
  assert.equal(corr.quietAlarms, 133);
  // A three-year minimum gives about the same false-alarm rate: 11 of 200.
  assert.equal(simulateBatch(rng(1), { ...base, minSeg: 3, rho: 0 }, 400).quietAlarms, 11);
  // Slicing the run into batches gives exactly the same totals as one run.
  const r = rng(1);
  let t;
  for (let i = 0; i < 20; i++) t = simulateBatch(r, { ...base, rho: 0 }, 20, t);
  assert.deepEqual(t, indep);
});

test("How it works: the fit check on every unit and both indices, one-year against three-year minimum", () => {
  const run = (minSeg) => {
    let series = 0, failing = 0, clear = 0, unread = 0;
    for (const c of DATA.countries) for (const key of ["edi", "ldi"]) {
      const r = detect(seriesOf(DATA, c, key), { model: "level", method: "pelt", mult: 1, minSeg, noiseKind: "vdem" });
      if (r.error) continue;
      series++;
      if (r.segments.some((g) => !g.fits)) failing++;
      clear += r.breaks.filter((b) => b.zVerdict === "clear").length;
      unread += r.breaks.filter((b) => b.zVerdict === "clear" && b.verdict === "misfit").length;
    }
    return { series, failing, clear, unread };
  };
  // The page: 13 of the 366 series have a segment that fails with a one-year minimum, 150 with a three-year minimum,
  // where 324 of the 1,349 shifts that would read as clear are not read. (Recomputed in Python, exact optimal partitioning.)
  assert.deepEqual(run(1), { series: 366, failing: 13, clear: 1624, unread: 21 });
  assert.deepEqual(run(3), { series: 366, failing: 150, clear: 1349, unread: 324 });
});
