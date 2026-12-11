// Day 107: Democracy and Development. Interface.
import { $, el, fmt, mount, slider, select, segmented, checkbox, button, stat, note, chart, debounce, rng } from "../kit/kit.js";
import { DATA } from "./data.js";
import { DEMOCRACY, DEVELOPMENT, buildPanel, fit, partialPoints, verdict, SPECS } from "./logic.js";

mount();

const FIRST = DATA.years[0], LAST = DATA.years[1];
const MAX_DOTS = 1500;
/** A fixed random subset of at most n points (the same every time for the same input). */
function thin(points, n) {
  if (points.length <= n) return points;
  const r = rng(107);
  const idx = points.map((_, i) => i);
  for (let i = 0; i < n; i++) { const j = i + Math.floor(r() * (idx.length - i)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, n).sort((a, b) => a - b).map((i) => points[i]);
}
const DEFAULTS = { direction: "up", demo: "edi", dev: "gdp", lag: 5, step: 5, from: FIRST, to: LAST, yearFE: false, countryFE: false, laggedY: false };
const state = { ...DEFAULTS };

/* ---------- reading a coefficient in plain units ---------- */
function units(choice) {
  const d = DEVELOPMENT[choice.dev], D = DEMOCRACY[choice.demo];
  const lag = choice.lag === 0 ? "in the same year" : `${choice.lag} ${choice.lag === 1 ? "year" : "years"} earlier`;
  if (choice.direction === "up") {
    if (d.log) return { f: (b) => b * Math.LN2, fmt: (v) => fmt.signed(v, 3), unit: `${D.short} index points per doubling of ${d.short} ${lag}` };
    return { f: (b) => b, fmt: (v) => fmt.signed(v, 4), unit: `${D.short} index points per ${choice.dev === "life" ? "extra year of life expectancy" : "percentage point of urban share"} ${lag}` };
  }
  if (d.log) return { f: (b) => 100 * (Math.exp(0.1 * b) - 1), fmt: (v) => `${fmt.signed(v, 1)}%`, unit: `change in ${d.short} for 0.1 more on the ${D.short} index ${lag}` };
  return { f: (b) => 0.1 * b, fmt: (v) => fmt.signed(v, 2), unit: `${choice.dev === "life" ? "years of life expectancy" : "percentage points of urban share"} for 0.1 more on the ${D.short} index ${lag}` };
}
const VERDICT = {
  positive: "The 95% interval lies above zero.",
  negative: "The 95% interval lies below zero.",
  unclear: "The 95% interval includes zero: the data cannot tell this association from none.",
};

/* ---------- controls ---------- */
const dirSeg = segmented({ label: "Question", value: state.direction,
  options: [{ value: "up", label: "Does development come before democracy?" }, { value: "down", label: "Does democracy come before development?" }], onChange: (v) => { state.direction = v; changed(); } });
const demoSel = select({ label: "Democracy measure (V-Dem)", value: state.demo, options: Object.entries(DEMOCRACY).map(([value, d]) => ({ value, label: d.label })), onChange: (v) => { state.demo = v; changed(); } });
const devSel = select({ label: "Development measure (World Bank)", value: state.dev, options: Object.entries(DEVELOPMENT).map(([value, d]) => ({ value, label: `${d.label}${d.log ? " (log)" : ""}` })), onChange: (v) => { state.dev = v; changed(); } });
const lagSlider = slider({ label: "Lag", min: 0, max: 10, step: 1, value: state.lag, format: (v) => (v === 0 ? "none (same year)" : `${v} ${v === 1 ? "year" : "years"}`),
  hint: "How many years the explaining measure is taken before the outcome.", onInput: (v) => { state.lag = v; changedSoon(); } });
const stepSeg = segmented({ label: "Observations", value: String(state.step), options: [{ value: "5", label: "Every 5 years" }, { value: "1", label: "Every year" }], onChange: (v) => { state.step = Number(v); changed(); } });
const fromSlider = slider({ label: "Outcomes from", min: FIRST, max: LAST, step: 1, value: state.from, format: String, onInput: (v) => { state.from = v; changedSoon(); } });
const toSlider = slider({ label: "to", min: FIRST, max: LAST, step: 1, value: state.to, format: String, onInput: (v) => { state.to = v; changedSoon(); } });
const yearBox = checkbox({ label: "Year effects: take out what every country shared in a year", checked: false, onChange: (on) => { state.yearFE = on; changed(); } });
const countryBox = checkbox({ label: "Country fixed effects: compare each country only with itself", checked: false, onChange: (on) => { state.countryFE = on; changed(); } });
const lagBox = checkbox({ label: "Lagged outcome: hold fixed where the outcome already was", checked: false, onChange: (on) => { state.laggedY = on; changed(); } });

function setAll(o) {
  Object.assign(state, o);
  dirSeg.value = state.direction; demoSel.value = state.demo; devSel.value = state.dev; lagSlider.value = state.lag; stepSeg.value = String(state.step);
  fromSlider.value = state.from; toSlider.value = state.to; yearBox.checked = state.yearFE; countryBox.checked = state.countryFE; lagBox.checked = state.laggedY;
  changed();
}
const PRESETS = [
  { label: "The raw cross-country link", o: { ...DEFAULTS } },
  { label: "Country and year effects (Acemoglu et al. 2008)", o: { ...DEFAULTS, yearFE: true, countryFE: true } },
  { label: "The same with a lagged outcome", o: { ...DEFAULTS, yearFE: true, countryFE: true, laggedY: true } },
  { label: "The reverse question, same models", o: { ...DEFAULTS, direction: "down", yearFE: true, countryFE: true, laggedY: true } },
  { label: "Infant mortality, every year, one-year lag", o: { ...DEFAULTS, dev: "imr", step: 1, lag: 1 } },
];
const presets = el("div", { class: "row d107-presets", role: "group", "aria-label": "Examples" }, el("span", { class: "small muted", text: "Examples:" }),
  PRESETS.map((p) => button(p.label, () => setAll(p.o), { small: true })));
const resetBtn = button("Reset", () => { setAll({ ...DEFAULTS }); dirSeg.el.querySelector("input:checked")?.focus(); }, { small: true });

const about = el("p", { class: "small muted d107-source" }, el("strong", { text: "Data. " }),
  `V-Dem Country-Year Dataset v16 (CC BY-SA 4.0) and World Bank World Development Indicators (CC BY 4.0), ${FIRST} to ${LAST}, ${DATA.countries.length} countries with both. Life expectancy, urban share and infant mortality are UN estimates published by the World Bank, not direct counts. Retrieved ${fmt.date(DATA.source.retrieved)}.`);
const controls = el("div", { class: "controls" }, dirSeg.el, presets, demoSel.el, devSel.el, lagSlider.el, stepSeg.el, el("div", { class: "grid2 d107-years" }, fromSlider.el, toSlider.el),
  el("div", { class: "field", role: "group", "aria-labelledby": "d107-model" }, el("div", { class: "lab", id: "d107-model" }, el("span", { text: "Model" })), yearBox.el, countryBox.el, lagBox.el),
  el("div", { class: "row" }, resetBtn), about);

/* ---------- outputs ---------- */
const sEst = stat("Estimate"), sCi = stat("95% interval"), sN = stat("Sample"), sR2 = stat("Variation explained");
const status = el("p", { class: "sr-only", role: "status" });
const message = el("div");
const reading = el("div");
const chartBox = el("div");
const specBox = el("div", { class: "d107-tbl", id: "d107-specs" });
const progress = el("p", { class: "small muted d107-progress" });
const caveats = el("section", { class: "panel d107-caveats", id: "d107-caveats", "aria-labelledby": "d107-cav-h" });
const out = el("div", { class: "out" }, el("div", { class: "stats", id: "d107-results" }, sEst.el, sCi.el, sN.el, sR2.el), status, message, reading, chartBox, specBox, progress);
const jump = el("nav", { class: "row d107-jump", "aria-label": "Jump to" }, el("span", { class: "small muted", text: "Jump to:" }),
  [["#d107-results", "results"], ["#d107-specs", "every model"], ["#d107-caveats", "why this is not causation"]].map(([href, text]) => el("a", { href, class: "small", text })));
$("#app").append(jump, el("div", { class: "tool-grid" }, controls, out), caveats);
const plot = chart(chartBox, { series: [], height: 360 });

function listTable({ caption, columns, rows, mark }) {
  return el("table", { class: "tbl d107-rt" },
    el("caption", { text: caption }),
    el("thead", {}, el("tr", {}, columns.map((c) => el("th", { scope: "col", class: c.num ? "num" : null, text: c.label })))),
    el("tbody", {}, rows.map((r) => el("tr", { class: mark?.(r) ? "d107-current" : null }, columns.map((c, k) => el(k === 0 ? "th" : "td", { scope: k === 0 ? "row" : null, class: c.num ? "num" : null, "data-label": k === 0 ? null : c.label, text: c.get(r) }))))));
}

/* ---------- running ---------- */
let job = 0;
const changedSoon = debounce(() => changed(), 150);
function choice() { return { demo: state.demo, dev: state.dev, direction: state.direction, lag: state.lag, step: state.step, from: state.from, to: state.to }; }
const names = (c) => ({ y: c.direction === "up" ? DEMOCRACY[c.demo].label : DEVELOPMENT[c.dev].label, x: c.direction === "up" ? DEVELOPMENT[c.dev].label : DEMOCRACY[c.demo].label });
/** Lower-case the first letter for use inside a sentence, unless the word is an abbreviation such as GDP. */
const lc = (s) => (/^[A-Z]{2}/.test(s) ? s : s[0].toLowerCase() + s.slice(1));

function changed() {
  const id = ++job;
  const c = choice();
  const spec = { yearFE: state.yearFE, countryFE: state.countryFE, laggedY: state.laggedY };
  const problems = [];
  if (state.from > state.to) problems.push(`"Outcomes from" (${state.from}) is after "to" (${state.to}). Move one of the sliders.`);
  if (state.laggedY && state.lag === 0) problems.push("A lagged outcome needs a lag of at least one year: with no lag it would be the outcome itself. Raise the lag or untick the box.");
  if (problems.length) return fail(problems.join(" "));
  const { rows } = buildPanel(DATA, { ...c, laggedY: state.laggedY });
  const pp = partialPoints(rows, spec);
  if (pp.error) return fail(pp.error);
  const f = pp.fit, u = units(c), n = names(c);
  message.replaceChildren();
  const lo = u.f(f.lo), hi = u.f(f.hi);
  sEst.set(u.fmt(u.f(f.b)), u.unit);
  sCi.set(`${u.fmt(lo)} to ${u.fmt(hi)}`, `clustered by country; raw coefficient ${fmt.signed(f.b, 4)} ± ${fmt.num(1.96 * f.se, 4)}`);
  sN.set(`${fmt.int(f.G)} countries`, `${fmt.int(f.N)} country-years, outcomes ${f.years[0]} to ${f.years.at(-1)}`);
  sR2.set(fmt.pct(f.r2, 0), f.r2Kind === "overall" ? "of all the variation in the outcome" : f.r2Kind === "within years" ? "of the variation left once year averages are removed" : "of the variation within countries, after the effects");
  const v = verdict(f);
  const lr = state.laggedY ? (f.longRun != null
    ? ` With the outcome's own past held fixed (persistence ${fmt.num(f.rho, 2)}), the implied long-run association is ${u.fmt(u.f(f.longRun))} (${u.fmt(u.f(f.longRun - 1.96 * f.seLongRun))} to ${u.fmt(u.f(f.longRun + 1.96 * f.seLongRun))}).`
    : ` The outcome's persistence is ${fmt.num(f.rho, 2)}, at or above 1, so no long-run association is defined.`) : "";
  reading.replaceChildren(note(v === "unclear" ? "" : "good", el("strong", { text: `${VERDICT[v]} ` }),
    `${modelWords(spec)}, the estimate is ${u.fmt(u.f(f.b))} ${u.unit}.${lr} `,
    el("strong", { text: "This is an association, not an effect: " }), "a lag does not rule out reverse causality, and the effects remove only some omitted causes. ", el("a", { href: "#d107-caveats", text: "Why" }), "."));
  status.textContent = `${modelWords(spec)}: ${u.fmt(u.f(f.b))} ${u.unit}, 95% interval ${u.fmt(lo)} to ${u.fmt(hi)}, ${fmt.int(f.G)} countries. ${VERDICT[v]}`;

  setTimeout(() => { if (id === job) draw(id, pp, f, c, n, spec); }, 0);
}

/** The chart, then the six models, each in a task of its own. */
function draw(id, pp, f, c, n, spec) {
  const u = units(c);
  const xs = pp.points.map((p) => p.x);
  let x0 = Infinity, x1 = -Infinity;
  for (const v of xs) { if (v < x0) x0 = v; if (v > x1) x1 = v; }
  const partial = state.yearFE || state.countryFE || state.laggedY;
  // Drawing more than about 1,500 dots in SVG blocks the page, so a larger sample is thinned for display only.
  const shown = thin(pp.points, MAX_DOTS);
  plot.update({
    title: partial ? `${n.y} against ${lc(n.x)}, after the model's other terms are taken out` : `${n.y} against ${lc(n.x)} ${c.lag ? `${c.lag} ${c.lag === 1 ? "year" : "years"} earlier` : "in the same year"}`,
    subtitle: `Each dot is a country-year, shown relative to ${partial ? "what the model's other terms predict" : "the sample average"}. The line's slope is the estimate (Frisch-Waugh-Lovell).${shown.length < pp.points.length ? ` For speed the chart shows ${fmt.int(shown.length)} of the ${fmt.int(pp.points.length)} country-years, picked at random with a fixed seed; the line and every number use all of them.` : ""}`,
    label: `Scatter plot of ${n.y} against ${n.x} with the fitted line`,
    hover: "point",
    x: { label: `${n.x}${DEVELOPMENT[c.dev].log && c.direction === "up" ? " (log), relative" : ", relative"}`, format: (v) => fmt.signed(v, Math.abs(x1 - x0) < 2 ? 2 : 1) },
    y: { label: `${n.y}${DEVELOPMENT[c.dev].log && c.direction === "down" ? " (log), relative" : ", relative"}`, format: (v) => fmt.signed(v, 2) },
    series: [
      { name: "Country-years", type: "scatter", data: shown, color: 0, r: 2.6, opacity: 0.55 },
      { name: "Fitted line", type: "line", data: [[x0, f.b * x0], [x1, f.b * x1]], color: "#16233b", width: 2, hover: false },
    ],
    legend: false,
    marks: [],
  });

  // The six specifications, one per slice so no single task blocks the page.
  const results = [];
  specBox.replaceChildren();
  progress.textContent = "Fitting the six models…";
  let k = 0;
  const step = () => {
    if (id !== job) return;
    const s = SPECS[k];
    if (s.laggedY && c.lag < 1) results.push({ ...s, fit: { error: "needs a lag of at least one year" } });
    else results.push({ ...s, fit: fit(buildPanel(DATA, { ...c, laggedY: s.laggedY }).rows, s) });
    k++;
    if (k < SPECS.length) { setTimeout(step, 0); return; }
    progress.textContent = "";
    specBox.replaceChildren(listTable({
      caption: `The same question under six models: ${lc(n.y)} and ${lc(n.x)} ${c.lag ? `${c.lag} ${c.lag === 1 ? "year" : "years"} earlier` : "in the same year"}, ${c.step === 5 ? "every 5 years" : "every year"}. Estimates in ${u.unit}.`,
      columns: [
        { label: "Model", get: (r) => (r.yearFE === spec.yearFE && r.countryFE === spec.countryFE && r.laggedY === spec.laggedY ? `${r.label} (chosen)` : r.label) },
        { label: "Estimate", get: (r) => (r.fit.error ? "–" : u.fmt(u.f(r.fit.b))), num: true },
        { label: "95% interval", get: (r) => (r.fit.error ? "–" : `${u.fmt(u.f(r.fit.lo))} to ${u.fmt(u.f(r.fit.hi))}`), num: true },
        { label: "Countries", get: (r) => (r.fit.error ? "–" : fmt.int(r.fit.G)), num: true },
        { label: "Country-years", get: (r) => (r.fit.error ? "–" : fmt.int(r.fit.N)), num: true },
        { label: "Reading", get: (r) => (r.fit.error ? `Not fitted: ${r.fit.error.replace(/\.$/, "")}` : { positive: "above zero", negative: "below zero", unclear: "includes zero" }[verdict(r.fit)]) },
      ],
      rows: results,
      mark: (r) => r.yearFE === spec.yearFE && r.countryFE === spec.countryFE && r.laggedY === spec.laggedY,
    }), el("p", { class: "small muted", text: "The row marked \"chosen\" is the model chosen on the left. Models with a lagged outcome drop the country-years whose outcome is missing L years earlier, so their samples can be slightly smaller." }));
  };
  setTimeout(step, 0);
}

function modelWords(spec) {
  const parts = [];
  if (spec.countryFE) parts.push("country fixed effects");
  if (spec.yearFE) parts.push("year effects");
  if (spec.laggedY) parts.push("the lagged outcome");
  return parts.length ? `With ${parts.join(", ").replace(/, ([^,]*)$/, " and $1")}` : "Pooling every country-year with no controls";
}

function fail(text) {
  job++;
  message.replaceChildren(note("bad", text));
  for (const s of [sEst, sCi, sR2]) s.set("–", "");
  sN.set("–", "");
  reading.replaceChildren();
  specBox.replaceChildren();
  progress.textContent = "";
  plot.update({ series: [], marks: [], title: "", subtitle: "", empty: "No model for these choices" });
  status.textContent = text;
}

/* ---------- the caveats, stated once ---------- */
caveats.append(
  el("h2", { id: "d107-cav-h", text: "Why none of these numbers is a causal effect" }),
  el("ul", { class: "d107-list" },
    el("li", {}, el("strong", { text: "Reverse causality. " }), "Taking the explaining measure five years earlier does not make it a cause. If people expect political change, investment and growth can respond before the change shows in the index, and a shock that lasts (a war, a commodity boom) moves both series for years. Ask the reverse question with the same model: a lagged association in both directions is what feedback looks like."),
    el("li", {}, el("strong", { text: "Omitted variables. " }), "Country fixed effects remove whatever is constant within a country (geography, colonial history, long-lived institutions); year effects remove what all countries share in a year (the end of the Cold War, global recessions). Neither removes a cause that changes within one country over time, such as a new leader, a civil war or an oil discovery, and either kind can drive both democracy and development."),
    el("li", {}, el("strong", { text: "What fixed effects throw away. " }), "Modernisation theory is a claim about rich and poor countries. With country effects only changes within each country are used, and five-year changes in income are small and partly measurement error, which pulls an estimate towards zero. A zero within countries does not show that the cross-country link is spurious, only that this data cannot separate it from the omitted causes."),
    el("li", {}, el("strong", { text: "A lagged outcome with country effects. " }), "In a panel with few periods per country, the estimated persistence is biased downwards (Nickell 1981), and anything computed from it, such as the long-run association, is biased too. Acemoglu and colleagues also used GMM estimators designed for this; this tool does not."),
    el("li", {}, el("strong", { text: "Who is in the sample. " }), "Countries enter when the World Bank has their data; many poor and conflict-hit countries have no GDP figures for the 1960s, so the early years are not a random sample of the world.")));

setTimeout(changed, 0);
