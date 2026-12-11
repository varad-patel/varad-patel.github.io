// Day 112: Corruption and Development. Interface.
import { $, el, fmt, mount, select, segmented, checkbox, slider, button, stat, note, chart, stats } from "../kit/kit.js";
import { DATA } from "./data.js";
import {
  MEASURES, crossSection, usableYears, crossRegression, percentPerStep, withinRegression, seriesOf, simulateMany,
} from "./logic.js";

mount();

const put = (box, ...kids) => box.replaceChildren(...kids.filter((k) => k != null && k !== false));
const byIso = new Map(DATA.countries.map((c) => [c.iso, c]));
const money = (v) => (v >= 1000 ? `$${fmt.sig(v / 1000, 3)}k` : `$${fmt.int(v)}`);
const pctText = (v) => `${fmt.signed(v, 1)}%`;
// Axis labels: a tick prints with one decimal; any other value (a tooltip, the data table) with the measure's precision.
const axisNum = (measure) => (v) => (Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? fmt.num(v, 1) : fmt.num(v, measure === "vdem" ? 3 : 2));
const defaultYear = (measure) => {
  const ys = usableYears(DATA, measure);
  const big = ys.filter((y) => crossSection(DATA, measure, y).length >= 150);
  return (big.length ? big : ys).at(-1);
};
const DEFAULTS = { measure: "vdem", democracy: false, region: false, picks: ["", "", ""] };
const state = { ...DEFAULTS, picks: [...DEFAULTS.picks], year: defaultYear("vdem") };
const withinCache = new Map();

function rtable({ caption, columns, rows }) {
  return el("div", { class: "d112-tw" }, el("table", { class: "tbl rt" },
    caption ? el("caption", { text: caption }) : null,
    el("thead", {}, el("tr", {}, columns.map((c) => el("th", { scope: "col", class: c.num ? "num" : null, text: c.label })))),
    el("tbody", {}, rows.map((r) => el("tr", {}, columns.map((c, i) => (i === 0
      ? el("th", { scope: "row", "data-label": c.label, text: String(r[c.key]) })
      : el("td", { class: c.num ? "num" : null, "data-label": c.label, text: String(r[c.key] ?? "") }))))))));
}

/* ---------- controls ---------- */
const measureSeg = segmented({
  label: "Corruption measure",
  options: [{ value: "vdem", label: "V-Dem index" }, { value: "wgi", label: "World Bank WGI" }],
  value: state.measure,
  hint: "V-Dem: experts' ratings, 0 to 1, higher is more corrupt. WGI: an average of surveys and ratings, higher is less corrupt.",
  onChange: (v) => { state.measure = v; fillYears(); render(); },
});
const yearSelect = select({ label: "Year", options: [], value: "", onChange: (v) => { state.year = Number(v); render(); } });
function fillYears() {
  const ys = usableYears(DATA, state.measure);
  if (!ys.includes(state.year)) state.year = defaultYear(state.measure);
  yearSelect.input.replaceChildren(...ys.map((y) => el("option", { value: y, text: String(y) })));
  yearSelect.value = state.year;
}
const demBox = checkbox({ label: "Electoral democracy (V-Dem)", onChange: (on) => { state.democracy = on; render(); } });
const regBox = checkbox({ label: "Region (V-Dem's six regions)", onChange: (on) => { state.region = on; render(); } });
const countryOptions = [{ value: "", label: "None" }, ...[...DATA.countries].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.iso, label: c.name }))];
// The three lists of 179 countries are filled in a task of their own (see the end of the file), to keep the first
// task of the page short.
const pickers = [0, 1, 2].map((i) => select({ label: `Country ${i + 1}`, options: countryOptions.slice(0, 1), value: "", onChange: (v) => { state.picks[i] = v; render(); } }));
function fillPickers() {
  for (const p of pickers) {
    const keep = p.value;
    p.input.replaceChildren(...countryOptions.map((o) => el("option", { value: o.value, text: o.label })));
    p.value = keep;
  }
}
const resetBtn = button("Reset to the defaults", () => {
  Object.assign(state, { ...DEFAULTS, picks: [...DEFAULTS.picks], year: defaultYear("vdem") });
  measureSeg.value = "vdem"; demBox.checked = false; regBox.checked = false;
  pickers.forEach((p) => { p.value = ""; });
  fillYears(); render();
  // The simulation goes back to its first preset as well, and its samples are drawn again.
  Object.assign(sim, PRESETS.valid);
  for (const k of ["beta", "kappa", "pi", "delta", "n"]) sl[k].value = PRESETS.valid[k];
  runSim();
});
const controls = el("div", { class: "controls" },
  measureSeg.el, yearSelect.el,
  el("div", { class: "field", role: "group", "aria-label": "Hold fixed in the regression" }, el("div", { class: "lab" }, el("span", { text: "Hold fixed in the regression" })), demBox.el, regBox.el),
  el("div", { class: "field", role: "group", "aria-label": "Countries to compare" }, el("div", { class: "lab" }, el("span", { text: "Countries to compare" })), pickers.map((p) => p.el), el("div", { class: "hint", text: "They are marked on the scatter and drawn over time below." })),
  el("div", {}, resetBtn),
  el("p", { class: "small muted d112-src", text: `Data: V-Dem v16 (CC BY-SA 4.0) and World Bank WDI and WGI (CC BY 4.0), retrieved ${fmt.date(DATA.source.retrieved)}.` }));

/* ---------- outputs ---------- */
const sN = stat("Countries");
const sSlope = stat("GDP per person");
const sR2 = stat("Income differences matched");
const sWithin = stat("Within countries");
const status = el("p", { class: "sr-only", role: "status" });
const message = el("div");
const scatterBox = el("div");
const tableBox = el("div");
const causeNote = el("div");
const compareHead = el("h2", { class: "d112-h", text: "Countries over time" });
const compareBox = el("div");
const compareTable = el("div");
const ivHead = el("h2", { class: "d112-h", text: "Instrumental variables, in a simulated world" });
const jump = el("nav", { class: "d112-jump small", "aria-label": "Parts of the tool" },
  el("a", { href: "#d112-cross", text: "Regression" }), el("a", { href: "#d112-time", text: "Over time" }), el("a", { href: "#d112-iv", text: "IV simulation" }));

/* ---------- the simulation's own controls ---------- */
const PRESETS = {
  valid: { label: "A strong, valid instrument", beta: -0.5, kappa: 1, pi: 0.6, delta: 0, n: 100 },
  weak: { label: "A weak instrument", beta: -0.5, kappa: 1, pi: 0.1, delta: 0, n: 100 },
  broken: { label: "A broken exclusion", beta: -0.5, kappa: 1, pi: 0.6, delta: 0.3, n: 100 },
};
const sim = { ...PRESETS.valid };
const sl = {
  beta: slider({ label: "True effect of corruption on income", min: -1, max: 1, step: 0.05, value: sim.beta, format: (v) => fmt.signed(v, 2), onInput: (v) => { sim.beta = v; simStale(); } }),
  kappa: slider({ label: "Confounding", min: 0, max: 2, step: 0.05, value: sim.kappa, format: (v) => fmt.num(v, 2), hint: "How strongly a hidden trait raises corruption and lowers income.", onInput: (v) => { sim.kappa = v; simStale(); } }),
  pi: slider({ label: "Instrument strength", min: 0, max: 1.5, step: 0.05, value: sim.pi, format: (v) => fmt.num(v, 2), hint: "How much the instrument moves corruption.", onInput: (v) => { sim.pi = v; simStale(); } }),
  delta: slider({ label: "Instrument's own path to income", min: -0.5, max: 0.5, step: 0.05, value: sim.delta, format: (v) => fmt.signed(v, 2), hint: "Zero means the exclusion restriction holds.", onInput: (v) => { sim.delta = v; simStale(); } }),
  n: slider({ label: "Countries per sample", min: 50, max: 1000, step: 50, value: sim.n, format: (v) => fmt.int(v), onInput: (v) => { sim.n = v; simStale(); } }),
};
const simBtn = button("Draw 1,000 samples", () => runSim(), { primary: true });
const presetRow = el("div", { class: "row d112-presets" }, Object.entries(PRESETS).map(([key, p]) => button(p.label, () => {
  Object.assign(sim, p);
  for (const k of ["beta", "kappa", "pi", "delta", "n"]) sl[k].value = p[k];
  runSim();
}, { small: true })));
const simStatus = el("p", { class: "small muted d112-progress", "aria-hidden": "true" });
const simStats = el("div", { class: "stats" });
const simNote = el("div");
const histBox = el("div");
const simLive = el("p", { class: "sr-only", role: "status" });

const ivPanel = el("section", { id: "d112-iv", class: "d112-part", "aria-labelledby": "d112-ivh" }, ivHead,
  note("warn", el("strong", { text: "Simulated data. " }), "No real country is in this section. It shows what an instrumental variable does and what it needs, not an estimate of the effect of corruption."),
  el("p", { class: "small", text: "A hidden trait (call it state capacity) raises income and lowers corruption, so the plain regression mixes the two. An instrument is something that moves corruption but reaches income only through corruption. Then the instrument's link with income, divided by its link with corruption, isolates the effect. Set the world and draw samples." }),
  presetRow,
  el("div", { class: "d112-sliders" }, Object.values(sl).map((s) => s.el)),
  el("div", {}, simBtn), simStatus, simLive, simStats, simNote, histBox);

const out = el("div", { class: "out" },
  jump,
  el("div", { class: "stats" }, sN.el, sSlope.el, sR2.el, sWithin.el), status, message,
  el("section", { id: "d112-cross", class: "d112-part", "aria-label": "Regression" }, scatterBox, tableBox, causeNote),
  el("section", { id: "d112-time", class: "d112-part", "aria-labelledby": "d112-th" }, compareHead, compareBox, compareTable),
  ivPanel);
compareHead.id = "d112-th"; ivHead.id = "d112-ivh";
$("#app").append(el("div", { class: "tool-grid" }, controls, out));
// The charts measure the page as they are made, so they are made in a task of their own once the page is built.
let scatter = null, timeChart = null, hist = null;
function makeCharts() {
  if (scatter) return;
  scatter = chart(scatterBox, { series: [], height: 380 });
  timeChart = chart(compareBox, { series: [], height: 300 });
  hist = chart(histBox, { series: [], height: 280 });
}

/* ---------- rendering ---------- */
function within(measure) {
  if (!withinCache.has(measure)) withinCache.set(measure, withinRegression(DATA, measure, { from: 1996, to: 2025 }));
  return withinCache.get(measure);
}

function render() {
  makeCharts();
  const m = MEASURES[state.measure];
  const rows = crossSection(DATA, state.measure, state.year);
  const base = crossRegression(rows);
  const ctrl = state.democracy || state.region ? crossRegression(rows, { democracy: state.democracy, region: state.region }) : null;
  if (base.error) {
    put(message, note("warn", base.error));
    scatter.update({ series: [], marks: [], empty: "Too few countries this year" });
    return;
  }
  const shown = ctrl && !ctrl.error ? ctrl : base;
  put(message, ctrl && ctrl.error ? note("warn", ctrl.error) : null);
  const step = m.step;
  const pc = percentPerStep(shown.slope, step), lo = percentPerStep(shown.slope - 1.96 * shown.se, step), hi = percentPerStep(shown.slope + 1.96 * shown.se, step);
  sN.set(fmt.int(shown.n), `with both measures in ${state.year}`);
  sSlope.el.querySelector(".l").textContent = `GDP per person with ${m.stepText}`;
  sSlope.set(pctText(pc), `95% interval ${pctText(Math.min(lo, hi))} to ${pctText(Math.max(lo, hi))}${shown === ctrl ? ", controls held fixed" : ""}`);
  sR2.set(fmt.pct(shown.r2, 0), shown === ctrl ? `with controls; the measure alone: ${fmt.pct(base.r2, 0)}` : "of the variation in log GDP per person");
  sWithin.set("…", "computing");

  // Scatter with both regression lines.
  const xs = rows.map((r) => r.x);
  const x0 = stats.min(xs), x1 = stats.max(xs);
  const grid = Array.from({ length: 25 }, (_, i) => x0 + ((x1 - x0) * i) / 24);
  const fwd = grid.map((x) => [x, Math.exp(base.simple.intercept + base.simple.slope * x)]);
  const gs = rows.map((r) => r.lgdp);
  const g0 = stats.min(gs), g1 = stats.max(gs);
  const rev = Array.from({ length: 25 }, (_, i) => { const lg = g0 + ((g1 - g0) * i) / 24; return [base.reverse.intercept + base.reverse.slope * lg, Math.exp(lg)]; })
    .filter(([x]) => x >= x0 - 1e-9 && x <= x1 + 1e-9).sort((a, b) => a[0] - b[0]);
  const picks = [...new Set(state.picks.filter(Boolean))]; // a country picked twice is drawn once
  const marks = picks.map((iso) => rows.find((r) => r.iso === iso)).filter(Boolean).map((r) => ({ type: "point", x: r.x, y: r.gdp, text: r.name }));
  scatter.update({
    title: `Corruption and income across countries, ${state.year}`,
    subtitle: `Each dot is a country. ${m.direction}. GDP per person is in constant 2021 international dollars at purchasing power parity, on a logarithmic axis. The two lines are the regression of income on corruption and of corruption on income: they differ, and neither shows which way the influence runs.`,
    label: `Scatter plot of GDP per person against the ${m.label}, ${state.year}`,
    hover: "point",
    x: { label: m.axis, format: axisNum(state.measure) },
    y: { label: "GDP per person (PPP $, log scale)", type: "log", format: money, domain: [Math.exp(g0) / 1.3, Math.exp(g1) * 1.3] },
    series: [
      { name: "Income on corruption", type: "line", data: fwd, color: "#16233b", width: 2, hover: false },
      { name: "Corruption on income", type: "line", data: rev, color: 1, width: 2, dash: true, hover: false },
      { name: "Countries", type: "scatter", data: rows.map((r) => ({ x: r.x, y: r.gdp, label: r.name })), color: 0, r: 4 },
    ],
    marks,
  });
  if (picks.length) {
    const i = DATA.years.indexOf(state.year);
    const missing = picks.filter((iso) => !rows.some((r) => r.iso === iso)).map((iso) => {
      const c = byIso.get(iso);
      const what = [c[m.field][i] == null ? `${m.short} figure` : null, c.gdp[i] == null ? "GDP figure" : null].filter(Boolean).join(" and no ");
      return `${c.name} has no ${what} for ${state.year}`;
    });
    if (missing.length) put(message, note("", `${missing.join("; ")}, so ${missing.length === 1 ? "it is" : "they are"} not on the scatter.`));
  }
  renderTable(base, ctrl, null);
  renderCompare();
  status.textContent = `${fmt.int(shown.n)} countries in ${state.year}. GDP per person ${fmt.signed(pc, 1)} per cent with ${m.stepText}, 95% interval ${fmt.signed(Math.min(lo, hi), 1)} to ${fmt.signed(Math.max(lo, hi), 1)} per cent.`;
  // The within-country fit takes a few tens of milliseconds the first time: it runs in its own task.
  const ticket = ++render.ticket;
  setTimeout(() => {
    if (ticket !== render.ticket) return;
    const w = within(state.measure);
    const wp = percentPerStep(w.slope, step), wl = percentPerStep(w.slope - 1.96 * w.se, step), wh = percentPerStep(w.slope + 1.96 * w.se, step);
    sWithin.set(pctText(wp), `per the same step, ${w.years[0]} to ${w.years[1]}, country and year effects removed; 95% interval ${pctText(Math.min(wl, wh))} to ${pctText(Math.max(wl, wh))}`);
    renderTable(base, ctrl, w);
  }, 0);
}
render.ticket = 0;

function renderTable(base, ctrl, w) {
  const m = MEASURES[state.measure];
  const cell = (f) => {
    if (!f || f.error) return { pc: "–", ci: "–", r2: "–", n: "–" };
    const a = percentPerStep(f.slope, m.step), b = percentPerStep(f.slope - 1.96 * f.se, m.step), c = percentPerStep(f.slope + 1.96 * f.se, m.step);
    return { pc: pctText(a), ci: `${pctText(Math.min(b, c))} to ${pctText(Math.max(b, c))}`, r2: f.r2 != null ? fmt.pct(f.r2, 0) : "–", n: f.countries != null ? `${fmt.int(f.countries)} countries, ${fmt.int(f.n)} country-years` : `${fmt.int(f.n)} countries` };
  };
  const ctrlName = [state.democracy ? "democracy" : null, state.region ? "region" : null].filter(Boolean).join(" and ");
  const rows = [
    { model: `Across countries, ${state.year}`, ...cell(base) },
    ctrl ? { model: `Across countries, ${state.year}, ${ctrlName} held fixed`, ...cell(ctrl) } : null,
    { model: "Within countries over time", ...(w ? cell(w) : { pc: "…", ci: "…", r2: "–", n: "…" }) },
  ].filter(Boolean);
  tableBox.replaceChildren(rtable({
    caption: `Change in GDP per person with ${m.stepText} (95% intervals)`,
    columns: [{ key: "model", label: "Comparison" }, { key: "pc", label: "Change", num: true }, { key: "ci", label: "95% interval", num: true }, { key: "r2", label: "R²", num: true }, { key: "n", label: "Sample" }],
    rows,
  }));
  put(causeNote, el("p", { class: "small muted", text: `Across countries the intervals are robust to unequal variances (HC1); within countries they are clustered by country, and the comparison removes everything about a country that does not change and everything about a year that is common to all countries. A large association across countries and a small one within them is what one would see if the link is mostly about long-run differences between countries, or if income shapes corruption as much as corruption shapes income: these numbers cannot tell the stories apart.` }));
}

function renderCompare() {
  const m = MEASURES[state.measure];
  // The middle half of countries each year, for context.
  const ys = DATA.years;
  const band = [], median = [];
  ys.forEach((y, i) => {
    const vals = DATA.countries.map((c) => c[m.field][i]).filter((v) => v != null).map((v) => v / m.scale);
    if (vals.length >= 30) { band.push([y, stats.quantile(vals, 0.25), stats.quantile(vals, 0.75)]); median.push([y, stats.median(vals)]); }
  });
  const picks = [...new Set(state.picks.filter(Boolean))]; // a country picked twice is drawn once
  const series = [
    { name: "Middle half of countries", type: "range", data: band, color: "#8a94a3" },
    { name: "Median country", type: "line", data: median, color: "#8a94a3", dash: true },
    ...picks.map((iso, k) => ({ name: byIso.get(iso).name, type: "line", data: seriesOf(DATA, iso, state.measure).filter((d) => d.v != null).map((d) => [d.year, d.v]), color: k })),
  ];
  timeChart.update({
    title: `${m.label}, ${ys[0]} to ${ys.at(-1)}`,
    subtitle: picks.length ? `${state.measure === "vdem" ? "Higher is more corrupt." : "Higher is less corrupt; before 2002 the indicators were published every two years."} The table gives each country's interval for ${state.year}.` : "Pick up to three countries on the left to draw them against the median and the middle half of countries.",
    label: `Line chart of the ${m.label} over time`,
    x: { label: "Year", format: (v) => String(v), domain: [ys[0], ys.at(-1)] },
    y: { label: m.short, format: axisNum(state.measure) },
    series,
    marks: [],
  });
  if (!picks.length) { compareTable.replaceChildren(); return; }
  const i = DATA.years.indexOf(state.year);
  compareTable.replaceChildren(rtable({
    caption: `The chosen countries in ${state.year}`,
    columns: [
      { key: "name", label: "Country" },
      { key: "v", label: state.measure === "vdem" ? "V-Dem index (68% interval)" : "WGI estimate (± 1 standard error)", num: true },
      { key: "gdp", label: "GDP per person", num: true },
      { key: "life", label: "Life expectancy", num: true },
      { key: "dem", label: "Electoral democracy", num: true },
    ],
    rows: picks.map((iso) => {
      const s = seriesOf(DATA, iso, state.measure);
      const d = s[i];
      // The World Bank's life expectancy series ends a year or more before the other measures, so the latest
      // figure from the three years up to the chosen one is shown, with its year when it is an earlier one.
      const lifeAt = s.slice(Math.max(0, i - 3), i + 1).reverse().find((x) => x.life != null);
      return {
        name: byIso.get(iso).name,
        v: d.v == null ? "no figure" : `${fmt.num(d.v, state.measure === "vdem" ? 3 : 2)}${d.lo != null ? ` (${fmt.num(d.lo, state.measure === "vdem" ? 3 : 2)} to ${fmt.num(d.hi, state.measure === "vdem" ? 3 : 2)})` : ""}`,
        gdp: d.gdp == null ? "no figure" : money(d.gdp),
        life: !lifeAt ? "no figure" : `${fmt.num(lifeAt.life, 1)} years${lifeAt.year === state.year ? "" : ` (${lifeAt.year})`}`,
        dem: d.dem == null ? "no figure" : fmt.num(d.dem, 3),
      };
    }),
  }));
}

/* ---------- the simulation ---------- */
let simJob = 0;
function simStale() { simStatus.textContent = "Settings changed: draw the samples again to see their effect."; }

function runSim() {
  const id = ++simJob;
  const settings = { ...sim };
  const gen = simulateMany(settings, { reps: 1000, seed: 112, batch: Math.max(5, Math.round(5000 / settings.n)) });
  simStatus.textContent = "Drawing samples…";
  const tick = () => {
    if (id !== simJob) return;
    const t0 = performance.now();
    let r;
    do { r = gen.next(); } while (!r.done && performance.now() - t0 < 15);
    if (id !== simJob) return;
    if (!r.done) { simStatus.textContent = `Drawing samples: ${fmt.int(r.value.done)} of 1,000…`; setTimeout(tick, 0); return; }
    simStatus.textContent = "";
    showSim(r.value, settings);
  };
  setTimeout(tick, 0);
}

function showSim(res, s) {
  makeCharts();
  const S = res.summary, T = res.theory;
  const card = (label, value, sub) => el("div", { class: "stat" }, el("span", { class: "l", text: label }), el("span", { class: "v", text: value }), el("span", { class: "n", text: sub }));
  const ivFinite = Number.isFinite(S.iv.median);
  simStats.replaceChildren(
    card("Plain regression (OLS)", fmt.signed(S.ols.median, 2), `middle 90% of samples ${fmt.signed(S.ols.lo, 2)} to ${fmt.signed(S.ols.hi, 2)}; tends to ${fmt.signed(T.ols, 2)}`),
    card("Instrumental variable (IV)", ivFinite ? fmt.signed(S.iv.median, 2) : "–", ivFinite ? `middle 90% ${fmt.signed(S.iv.lo, 2)} to ${fmt.signed(S.iv.hi, 2)}; ${Number.isFinite(T.iv) ? `tends to ${fmt.signed(T.iv, 2)}` : "no limit when the instrument has no strength"}` : "undefined in these samples"),
    card("First-stage F (median)", fmt.num(S.fMedian, 1), `${fmt.pct(S.weakShare, 0)} of samples below 10, the usual warning line`),
    card("True effect", fmt.signed(s.beta, 2), "set by you"));
  const verdict = [];
  if (Math.abs(T.ols - s.beta) > 0.05) verdict.push(`OLS is off by ${fmt.num(Math.abs(T.ols - s.beta), 2)} even in very large samples, because of ${[s.kappa ? "the confounding" : null, s.delta && s.pi ? "the instrument's own path" : null].filter(Boolean).join(" and ")}.`);
  else if (s.kappa ** 2 / (s.pi ** 2 + s.kappa ** 2 + 1) > 0.05) verdict.push("OLS is close to the truth here only because the confounding and the instrument's own path happen to offset each other.");
  else verdict.push("OLS is close to the truth here, because there is little confounding.");
  if (s.pi === 0) verdict.push("With no instrument strength, IV has nothing to work with.");
  else if (Math.abs(T.iv - s.beta) > 0.05) verdict.push(`IV is off by ${fmt.num(Math.abs(T.iv - s.beta), 2)} however many countries are sampled, because the instrument reaches income by another path (exclusion fails).`);
  else if (S.weakShare > 0.5) verdict.push("IV would reach the truth in very large samples, but with an instrument this weak single estimates scatter widely and their middle is pulled towards OLS.");
  else verdict.push("IV centres on the truth, at the price of much wider scatter than OLS.");
  put(simNote, el("p", { class: "small", text: verdict.join(" ") }));
  // Histograms on one axis around the truth; the rest are counted.
  const lo = s.beta - 2, hi = s.beta + 2, bins = 40, w = (hi - lo) / bins;
  const count = (arr) => { const h = new Array(bins).fill(0); let outside = 0; for (const v of arr) { if (!Number.isFinite(v) || v < lo || v >= hi) { outside++; continue; } h[Math.floor((v - lo) / w)]++; } return { h, outside }; };
  const ho = count(res.ols), hv = count(res.iv);
  hist.update({
    title: "Estimates from 1,000 simulated samples",
    subtitle: `Each bar counts samples whose estimate falls in it. The dashed line is the true effect.${hv.outside ? ` ${fmt.int(hv.outside)} IV estimates fall outside the axis.` : ""}`,
    label: "Histograms of OLS and IV estimates across simulated samples",
    x: { label: "Estimated effect", domain: [lo, hi], format: (v) => fmt.signed(v, 1) },
    y: { label: "Samples", zero: true, format: (v) => fmt.num(v, 0) },
    series: [
      { name: "Plain regression (OLS)", type: "hist", data: ho.h.map((c, i) => [lo + i * w, lo + (i + 1) * w, c]), color: 1, opacity: 0.75 },
      { name: "Instrumental variable (IV)", type: "hist", data: hv.h.map((c, i) => [lo + i * w, lo + (i + 1) * w, c]), color: 0, opacity: 0.6 },
    ],
    marks: [{ type: "vline", x: s.beta, text: "true effect" }],
  });
  simLive.textContent = `Simulation finished. OLS median ${fmt.signed(S.ols.median, 2)}, IV median ${ivFinite ? fmt.signed(S.iv.median, 2) : "undefined"}, true effect ${fmt.signed(s.beta, 2)}.`;

}

fillYears();
// The charts, the first drawing and the first simulation each run in tasks of their own, after the page has been built.
setTimeout(fillPickers, 0);
setTimeout(makeCharts, 0);
setTimeout(render, 0);
setTimeout(runSim, 0);
