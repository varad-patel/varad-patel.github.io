import test from "node:test";
import assert from "node:assert/strict";
import { rng, stats } from "../kit/kit.js";
import { DATA } from "./data.js";
import { at, valueOf, buildPanel, fit, verdict, specTable, partialPoints, SPECS } from "./logic.js";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const country = (name) => DATA.countries.find((c) => c.name === name);
const DEFAULT = { demo: "edi", dev: "gdp", direction: "up", lag: 5, step: 5, from: 1960, to: 2025 };

test("the data module holds the sources' own figures (World Bank WDI, V-Dem v16)", () => {
  const chile = country("Chile"), india = country("India");
  // NY.GDP.PCAP.KD: 12680.776 (Chile 2020) and 369.192 (India 1970), to whole dollars.
  assert.equal(at(chile.gdp, 2020), 12681);
  assert.equal(at(india.gdp, 1970), 369);
  // SP.DYN.LE00.IN 79.349, SP.URB.TOTL.IN.ZS 88.295, SP.DYN.IMRT.IN 5.8 (Chile 2020), to one decimal.
  assert.equal(at(chile.life, 2020), 79.3);
  assert.equal(at(chile.urban, 2020), 88.3);
  assert.equal(at(chile.imr, 2020), 5.8);
  assert.equal(at(india.imr, 1970), 134.8);
  // v2x_polyarchy 0.837 and v2x_libdem 0.766 (Chile 2020), in thousandths.
  assert.equal(at(chile.edi, 2020), 837);
  assert.equal(at(chile.ldi, 2020), 766);
  // The World Bank already publishes 2025 for most countries: 14904.644 for Chile.
  assert.equal(at(chile.gdp, 2025), 14905);
  assert.equal(at(chile.gdp, 1950), null);
  assert.equal(at(chile.gdp, 2026), null);
  assert.ok(DATA.countries.length >= 165);
  assert.ok(!DATA.countries.some((c) => ["TWN", "PSE", "PSG", "SML", "ZZB"].includes(c.id)));
});

test("variables enter the model on the stated scale", () => {
  const chile = country("Chile");
  close(valueOf(chile, "edi", 2020), 0.837);
  close(valueOf(chile, "gdp", 2020), Math.log(12681));
  close(valueOf(chile, "imr", 2020), Math.log(5.8));
  close(valueOf(chile, "life", 2020), 79.3);
  assert.equal(valueOf(chile, "gdp", 1959), null);
  assert.equal(valueOf(chile, "life", 2030), null);
});

// A made-up panel: 40 countries, years 2000 to 2030, where countries that are richer are more democratic,
// but within a country democracy does not follow income at all (the pattern Acemoglu et al. 2008 report).
function toy({ within = 0, between = 0.1, seed = 4 } = {}) {
  const r = rng(seed);
  const countries = Array.from({ length: 40 }, (_, i) => {
    const level = r.uniform(6, 11);
    const gdp = [], edi = [];
    for (let t = 0; t <= 30; t++) {
      const lg = level + 0.02 * t + r.normal(0, 0.15);
      gdp.push(Math.round(Math.exp(lg)));
      edi.push(Math.round(1000 * Math.min(1, Math.max(0, 0.05 + between * (level - 6) + within * (lg - level) + r.normal(0, 0.02)))));
    }
    return { name: `C${i}`, id: `C${i}`, gdp: [2000, gdp], edi: [2000, edi], ldi: [2000, edi], life: null, urban: null, imr: null };
  });
  return { years: [2000, 2030], countries };
}

test("the panel lines up each outcome with the measure L years earlier, on multiples of the step", () => {
  const d = toy();
  const { rows } = buildPanel(d, { ...DEFAULT, lag: 5, step: 5, to: 2030 });
  assert.deepEqual([...new Set(rows.map((r) => r.year))], [2005, 2010, 2015, 2020, 2025, 2030]);
  assert.deepEqual([...new Set(buildPanel(d, { ...DEFAULT, lag: 3, step: 5, from: 2006, to: 2021 }).rows.map((r) => r.year))], [2010, 2015, 2020]);
  const r0 = rows.find((r) => r.id === "C0" && r.year === 2010);
  close(r0.y, at(d.countries[0].edi, 2010) / 1000);
  close(r0.x, Math.log(at(d.countries[0].gdp, 2005)));
  const down = buildPanel(d, { ...DEFAULT, direction: "down", lag: 1, step: 1, laggedY: true }).rows;
  const r1 = down.find((r) => r.id === "C1" && r.year === 2003);
  close(r1.y, Math.log(at(d.countries[1].gdp, 2003)));
  close(r1.x, at(d.countries[1].edi, 2002) / 1000);
  close(r1.ylag, Math.log(at(d.countries[1].gdp, 2002)));
  assert.equal(down[0].year, 2001);
});

test("between-country correlation without a within-country effect: pooled finds it, country effects do not", () => {
  const d = toy({ within: 0, between: 0.1 });
  const { rows } = buildPanel(d, DEFAULT);
  const pooled = fit(rows, SPECS[0]), both = fit(rows, SPECS[4]);
  close(pooled.b, 0.1, 0.01);
  assert.equal(verdict(pooled), "positive");
  close(both.b, 0, 0.02);
  assert.equal(verdict(both), "unclear");
  // A real within-country effect survives the fixed effects.
  const d2 = toy({ within: 0.08, between: 0.1, seed: 6 });
  const fe = fit(buildPanel(d2, { ...DEFAULT, lag: 0 }).rows, SPECS[4]);
  close(fe.b, 0.08, 0.02);
  assert.equal(verdict(fe), "positive");
});

test("country and year effects match a regression with a dummy for every country and year", () => {
  const d = toy({ within: 0.05, seed: 8 });
  // Make the panel unbalanced.
  d.countries.forEach((c, i) => { if (i % 3 === 0) c.edi[1] = c.edi[1].map((v, t) => (t < 12 ? null : v)); });
  const { rows } = buildPanel(d, { ...DEFAULT, lag: 1, step: 2, laggedY: true });
  const ids = [...new Set(rows.map((r) => r.id))], years = [...new Set(rows.map((r) => r.year))].sort((a, b) => a - b);
  const X = rows.map((r) => [r.x, r.ylag, ...ids.slice(1).map((g) => (r.id === g ? 1 : 0)), ...years.slice(1).map((t) => (r.year === t ? 1 : 0))]);
  const full = stats.ols(X, rows.map((r) => r.y));
  const f = fit(rows, { yearFE: true, countryFE: true, laggedY: true });
  close(f.b, full.beta[1], 1e-9);
  close(f.rho, full.beta[2], 1e-9);
  // Year effects alone: the same as dummies for each year.
  const Xy = rows.map((r) => [r.x, ...years.slice(1).map((t) => (r.year === t ? 1 : 0))]);
  close(fit(rows, SPECS[1]).b, stats.ols(Xy, rows.map((r) => r.y)).beta[1], 1e-9);
});

test("clustered standard errors by hand for a one-variable regression", () => {
  const d = toy({ seed: 12 });
  const { rows } = buildPanel(d, DEFAULT);
  const f = fit(rows, SPECS[0]);
  const N = rows.length, G = new Set(rows.map((r) => r.id)).size;
  const mx = stats.mean(rows.map((r) => r.x)), my = stats.mean(rows.map((r) => r.y));
  const sxx = rows.reduce((s, r) => s + (r.x - mx) ** 2, 0);
  const b = rows.reduce((s, r) => s + (r.x - mx) * (r.y - my), 0) / sxx;
  const a = my - b * mx;
  const byG = new Map();
  for (const r of rows) byG.set(r.id, (byG.get(r.id) || 0) + (r.x - mx) * (r.y - a - b * r.x));
  const meat = [...byG.values()].reduce((s, v) => s + v * v, 0);
  const se = Math.sqrt((G / (G - 1)) * ((N - 1) / (N - 2)) * meat / sxx ** 2);
  close(f.b, b, 1e-12);
  close(f.se, se, 1e-12);
  close(f.lo, b - 1.96 * se, 1e-12);
});

test("the long-run effect of a model with a lagged outcome, and its delta-method error", () => {
  const d = toy({ within: 0.05, seed: 14 });
  const f = fit(buildPanel(d, { ...DEFAULT, laggedY: true }).rows, SPECS[5]);
  close(f.longRun, f.b / (1 - f.rho), 1e-12);
  assert.ok(f.seLongRun > 0);
});

test("the added-variable points have exactly the model's slope", () => {
  const d = toy({ within: 0.03, seed: 3 });
  for (const spec of SPECS) {
    const { rows } = buildPanel(d, { ...DEFAULT, laggedY: spec.laggedY });
    const pp = partialPoints(rows, spec);
    const sxy = pp.points.reduce((s, p) => s + p.x * p.y, 0), sxx = pp.points.reduce((s, p) => s + p.x * p.x, 0);
    close(sxy / sxx, pp.fit.b, 1e-9);
  }
});

test("too few countries, and a lagged outcome with no lag, are refused with a message", () => {
  const d = toy();
  d.countries = d.countries.slice(0, 20);
  const f = fit(buildPanel(d, DEFAULT).rows, SPECS[0]);
  assert.match(f.error, /Only 20 countries have enough data/);
  assert.equal(verdict(f), "none");
  const tab = specTable(toy(), { ...DEFAULT, lag: 0 });
  assert.match(tab.find((s) => s.key === "bothLag").fit.error, /lag of at least one year/);
  assert.match(fit([], SPECS[0]).error, /^No country has enough data/);
});

test("the real panel against an independent fit (NumPy, a dummy for every country and year)", () => {
  // Rows with a lagged outcome: 1,909 observations in 173 countries. The country-effect models drop the one country
  // observed once, leaving 1,908 in 172.
  const { rows } = buildPanel(DATA, { ...DEFAULT, laggedY: true });
  assert.equal(rows.length, 1909);
  const expect = { pooled: [0.10658, 0.011896], year: [0.103148, 0.01235], yearLag: [0.008461, 0.002861], country: [0.104357, 0.016697], both: [0.00825, 0.017707], bothLag: [-0.001687, 0.008671] };
  for (const s of SPECS) {
    const f = fit(rows, s);
    close(f.b, expect[s.key][0], 5e-7);
    close(f.se, expect[s.key][1], 5e-7);
  }
});

test("One finding: GDP per person and electoral democracy five years later, every five years from 1965 to 2025", () => {
  const tab = specTable(DATA, DEFAULT);
  const pooled = tab.find((s) => s.key === "pooled").fit, both = tab.find((s) => s.key === "both").fit;
  assert.equal(pooled.N, 1920);
  assert.equal(pooled.G, 173);
  assert.equal(pooled.b.toFixed(3), "0.106");
  assert.equal(pooled.lo.toFixed(3), "0.083");
  assert.equal(pooled.hi.toFixed(3), "0.130");
  // Per doubling of GDP per person: b ln 2.
  assert.equal((pooled.b * Math.LN2).toFixed(3), "0.074");
  assert.equal(both.b.toFixed(3), "0.010");
  assert.equal(both.lo.toFixed(3), "-0.025");
  assert.equal(both.hi.toFixed(3), "0.044");
  // The page shows these per doubling (times ln 2): 0.074 (0.057 to 0.090) pooled, 0.007 (-0.017 to 0.031) with both effects.
  const d = (v) => (v * Math.LN2).toFixed(3);
  assert.deepEqual([d(pooled.lo), d(pooled.hi)], ["0.057", "0.090"]);
  assert.deepEqual([d(both.b), d(both.lo), d(both.hi)], ["0.007", "-0.017", "0.031"]);
  assert.equal(d(tab.find((s) => s.key === "country").fit.b), "0.073");
  assert.equal(verdict(pooled), "positive");
  assert.equal(verdict(both), "unclear");
  // Country effects without year effects keep most of the link, because in most countries both variables rose:
  // in the default panel, 123 of the 173 countries (71%) have both a higher index and a higher GDP per person at
  // their last observation than at their first (recomputed in Python with pandas from the same panel).
  assert.equal(tab.find((s) => s.key === "country").fit.b.toFixed(3), "0.105");
  const { rows } = buildPanel(DATA, DEFAULT);
  const span = new Map();
  for (const r of rows) {
    const s = span.get(r.id);
    if (!s) span.set(r.id, { first: r, last: r });
    else { if (r.year < s.first.year) s.first = r; if (r.year > s.last.year) s.last = r; }
  }
  const rose = [...span.values()].filter((s) => s.last.y > s.first.y && s.last.x > s.first.x).length;
  assert.equal(span.size, 173);
  assert.equal(rose, 123);
});
