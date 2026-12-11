// Day 109: Regime Instability Model. Interface.
import { $, el, fmt, mount, select, segmented, checkbox, button, stat, note, chart } from "../kit/kit.js";
import { DATA } from "./data.js";
import {
  EVENTS, DRIVERS, buildPanel, fitSteps, predictInterval, oddsRatio, averageEffect, democracyPeak, democracyCurve,
  contributions, outOfSample, evaluate, byYear, mostEvents, changesOf,
} from "./logic.js";

mount();

const DEFAULTS = { event: "coup", drivers: DRIVERS.map((d) => d.key), start: 1990, window: "all" };
const defaultCountry = mostEvents(DATA, "coup").iso;
const state = { ...DEFAULTS, drivers: [...DEFAULTS.drivers], iso: defaultCountry };
const byIso = new Map(DATA.countries.map((c) => [c.iso, c]));
const pct = (p, d = 1) => (p < 0.001 && p > 0 ? "under 0.1%" : fmt.pct(p, d));
const pct2 = (p) => (p < 0.0001 && p > 0 ? "under 0.01%" : p < 0.01 ? fmt.pct(p, 2) : fmt.pct(p, 1));
const odds = (c) => `×${fmt.sig(Math.exp(c), 2)}`;
const an = (w) => (/^[aeiou]/i.test(w) ? `an ${w}` : `a ${w}`);
// Labels for a percentage axis whose largest value is top: ticks get enough decimals that no two read the same, and
// any other value (in a tooltip or the data table) keeps its own precision.
const pctAxis = (top) => {
  const d = top < 0.005 ? 2 : top < 0.05 ? 1 : 0;
  return (v) => { const u = v * 10 ** (d + 2); return Math.abs(u - Math.round(u)) < 1e-6 ? fmt.pct(v, d) : pct2(v); };
};
const codesText = (key) => EVENTS[key].codes.map((c) => `${c}: ${DATA.endTypes[c]}`).join("; ");

// replaceChildren prints the word "null" for an empty value, so empty values are dropped first.
const put = (box, ...kids) => box.replaceChildren(...kids.filter((k) => k != null && k !== false));

/* ---------- a table that turns into labelled lines when its box is narrow ---------- */
function rtable({ caption, columns, rows }) {
  return el("div", { class: "d109-tw" }, el("table", { class: "tbl rt" },
    caption ? el("caption", { text: caption }) : null,
    el("thead", {}, el("tr", {}, columns.map((c) => el("th", { scope: "col", class: c.num ? "num" : null, text: c.label })))),
    el("tbody", {}, rows.map((r) => el("tr", {}, columns.map((c, i) => {
      const v = c.format ? c.format(r[c.key], r) : r[c.key];
      return i === 0
        ? el("th", { scope: "row", "data-label": c.label }, v instanceof Node ? v : String(v ?? ""))
        : el("td", { class: c.num ? "num" : null, "data-label": c.label }, v instanceof Node ? v : String(v ?? ""));
    }))))));
}

// A table behind a disclosure that remembers whether the visitor opened it.
let openChanges = false, openCal = false;
function disclose(summary, content, open) {
  const d = el("details", { class: "d109-more", open: open || null }, el("summary", { text: summary }), content);
  d.addEventListener("toggle", () => { if (summary.startsWith("Regime")) openChanges = d.open; else openCal = d.open; });
  return d;
}

/* ---------- controls ---------- */
const countrySelect = select({
  label: "Country",
  options: [...DATA.countries].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.iso, label: c.name })),
  value: state.iso,
  hint: `Opens on ${byIso.get(defaultCountry).name}, the country with the most coups in the data since 1962.`,
  onChange: (v) => { state.iso = v; renderCountry(); announceCountry(); },
});
const eventHint = el("div", { class: "hint" });
const eventSelect = select({
  label: "Event",
  options: Object.entries(EVENTS).map(([value, e]) => ({ value, label: e.label })),
  value: state.event,
  onChange: (v) => { state.event = v; run(); },
});
eventSelect.el.append(eventHint);
const boxes = DRIVERS.map((d) => ({ d, box: checkbox({ label: d.label, checked: true, onChange: (on) => {
  state.drivers = DRIVERS.map((x) => x.key).filter((k) => (k === d.key ? on : state.drivers.includes(k)));
  run();
} }) }));
for (const { d, box } of boxes) box.el.title = d.detail;
const driverHint = el("div", { class: "hint", text: "Each is measured in the year before the year at risk. Untick one to refit without it." });
const startSelect = select({
  label: "Test the model from",
  options: [1970, 1980, 1990, 2000, 2010].map((y) => ({ value: y, label: `${y} to ${DATA.to}` })),
  value: state.start,
  hint: "For each of these years the model is refitted on earlier years only and then scored on that year.",
  onChange: (v) => { state.start = Number(v); run(); },
});
const windowSeg = segmented({
  label: "Each refit learns from",
  options: [{ value: "all", label: "All earlier years" }, { value: "20", label: "The 20 years before" }],
  value: state.window,
  onChange: (v) => { state.window = v; run(); },
});
const resetBtn = button("Reset to the defaults", () => {
  Object.assign(state, { ...DEFAULTS, drivers: [...DEFAULTS.drivers], iso: defaultCountry });
  countrySelect.value = state.iso; eventSelect.value = state.event; startSelect.value = state.start; windowSeg.value = state.window;
  for (const { box } of boxes) box.checked = true;
  run();
});

const controls = el("div", { class: "controls" },
  countrySelect.el, eventSelect.el,
  el("div", { class: "field", role: "group", "aria-label": "Drivers in the model" }, el("div", { class: "lab" }, el("span", { text: "Drivers in the model" })), boxes.map((b) => b.box.el), driverHint),
  startSelect.el, windowSeg.el, el("div", {}, resetBtn),
  el("p", { class: "small muted d109-src", text: `Data: V-Dem v16 (CC BY-SA 4.0) and World Bank (CC BY 4.0), retrieved ${fmt.date(DATA.source.retrieved)}.` }));

/* ---------- outputs ---------- */
const sRisk = stat("Modelled yearly risk");
const sAvg = stat("Average country-year");
const sN = stat("Country-years in the fit");
const sAuc = stat("Out-of-sample ranking (AUC)");
const status = el("p", { class: "sr-only", role: "status" });
const caution = note("", el("strong", { text: "Not a forecast. " }), "Every risk here is a statistical association in historical regime data: how often regimes in similar conditions ended this way in the following year. It is not a prediction about any current government, and it ranks no country above another on merit.");
const message = el("div");
const countryHead = el("h2", { class: "d109-h" });
const countryChartBox = el("div");
const driversBox = el("div");
const changesBox = el("div");
const modelHead = el("h2", { class: "d109-h", text: "The model across all countries" });
const modelBox = el("div");
const curveBox = el("div");
const testHead = el("h2", { class: "d109-h", text: "Out-of-sample test" });
const progress = el("p", { class: "small muted d109-progress", "aria-hidden": "true" });
const testStats = el("div", { class: "stats" });
const testNote = el("div");
const calBox = el("div");
const calTableBox = el("div");
const yearBox = el("div");
const jump = el("nav", { class: "d109-jump small", "aria-label": "Parts of the tool" },
  el("a", { href: "#d109-country", text: "Country" }), el("a", { href: "#d109-model", text: "Model" }), el("a", { href: "#d109-test", text: "Test" }));

const out = el("div", { class: "out" },
  jump,
  el("div", { class: "stats" }, sRisk.el, sAvg.el, sN.el, sAuc.el), status, caution, message,
  el("section", { id: "d109-country", class: "d109-part", "aria-labelledby": "d109-ch" }, countryHead, countryChartBox, driversBox, changesBox),
  el("section", { id: "d109-model", class: "d109-part", "aria-labelledby": "d109-mh" }, modelHead, modelBox, curveBox),
  el("section", { id: "d109-test", class: "d109-part", "aria-labelledby": "d109-th" }, testHead, progress, testStats, testNote, calBox, calTableBox, yearBox));
countryHead.id = "d109-ch"; modelHead.id = "d109-mh"; testHead.id = "d109-th";
$("#app").append(el("div", { class: "tool-grid" }, controls, out));

// The charts measure the page as they are made, so they are made in a task of their own once the page is built.
let countryChart = null, curveChart = null, calChart = null, yearChart = null;
function makeCharts() {
  if (countryChart) return;
  countryChart = chart(countryChartBox, { series: [], height: 300 });
  curveChart = chart(curveBox, { series: [], height: 260 });
  calChart = chart(calBox, { series: [], height: 260 });
  yearChart = chart(yearBox, { series: [], height: 260 });
}

/* ---------- the job: fit, then test, in short slices ---------- */
let job = 0;
let model = null; // { panel, fit, ames, oos: [], ev, done }

function slices(gen, onYield, onDone, id) {
  const tick = () => {
    if (id !== job) return;
    const t0 = performance.now();
    let r;
    do {
      r = gen.next();
      if (!r.done && r.value) onYield(r.value);
    } while (!r.done && performance.now() - t0 < 15);
    if (id !== job) return;
    if (r.done) onDone(r.value); else setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}

// Runs each step in its own task, so that no single task blocks the page for long; a newer job cancels the rest.
function chain(id, ...steps) {
  const next = () => {
    if (id !== job || !steps.length) return;
    steps.shift()();
    setTimeout(next, 0);
  };
  setTimeout(next, 0);
}

function run() {
  const id = ++job;
  eventHint.textContent = `Counts V-Dem regime end types ${codesText(state.event)}.`;
  model = { panel: null, fit: null, ames: {}, oos: [], ev: null, done: false };
  progress.textContent = "Fitting the model…";
  chain(id, () => {
    model.panel = buildPanel(DATA, { event: state.event, drivers: state.drivers });
    slices(fitSteps(model.panel.rows), () => {}, (fit) => {
      if (fit.error) {
        model.fit = null;
        message.replaceChildren(note("bad", fit.error));
        status.textContent = fit.error;
        clearOutputs();
        return;
      }
      message.replaceChildren();
      model.fit = fit;
      model.ames = {};
      // One driver's average effect per task: each is a pass over every country-year.
      const effects = model.panel.drivers.map((key) => () => { model.ames[key] = averageEffect(fit, model.panel, key); });
      chain(id, ...effects, renderModel, renderCurve, () => { renderCountry(); announceCountry(); }, () => startTest(id));
    }, id);
  });
}

function startTest(id) {
  const window = state.window === "all" ? null : Number(state.window);
  const gen = outOfSample(model.panel, { start: state.start, window });
  const skipped = [];
  testStats.replaceChildren();
  testNote.replaceChildren();
  slices(gen, (step) => {
    if (step.kind !== "year") return;
    if (step.skipped) skipped.push(`${step.year} (${step.skipped})`);
    model.oos.push(...step.preds);
    progress.textContent = `Testing: refitted for ${step.year}…`;
  }, () => {
    chain(id, () => { model.done = true; progress.textContent = ""; model.ev = evaluate(model.oos); }, () => renderTest(skipped), renderCountry);
  }, id);
}

function clearOutputs() {
  makeCharts();
  for (const s of [sRisk, sAvg, sN, sAuc]) s.set("–", "");
  countryHead.textContent = "";
  countryChart.update({ series: [], marks: [], empty: "No model to show" });
  driversBox.replaceChildren(); changesBox.replaceChildren(); modelBox.replaceChildren();
  curveChart.update({ series: [], marks: [], title: "", empty: "No model to show" });
  testStats.replaceChildren(); testNote.replaceChildren(); calTableBox.replaceChildren();
  calChart.update({ series: [], title: "", empty: "No model to show" });
  yearChart.update({ series: [], title: "", empty: "No model to show" });
  progress.textContent = "";
}

/* ---------- the model across all countries ---------- */
function renderModel() {
  const { panel, fit } = model;
  const e = EVENTS[state.event];
  const years = panel.rows.map((r) => r.year);
  const y0 = Math.min(...years), y1 = Math.max(...years);
  sN.set(fmt.int(fit.n), `${fmt.int(fit.events)} ${fit.events === 1 ? e.short : e.plural}, ${y0} to ${y1}, ${fit.clusters} countries`);
  const rows = panel.drivers.map((key) => {
    const d = DRIVERS.find((x) => x.key === key);
    const or = oddsRatio(fit, panel.terms, key);
    const ame = model.ames[key] || averageEffect(fit, panel, key);
    const range = d.contrast ? `${d.contrast[0]} to ${d.contrast[1]} events` : key === "gdp" ? `$${fmt.int(2 ** ame.lo)} to $${fmt.int(2 ** ame.hi)}` : key === "age" ? `${fmt.num(2 ** ame.lo - 1, 1)} to ${fmt.num(2 ** ame.hi - 1, 1)} years` : key === "growth" ? `${fmt.num(ame.lo, 1)}% to ${fmt.num(ame.hi, 1)}%` : `${fmt.num(ame.lo, 2)} to ${fmt.num(ame.hi, 2)}`;
    return {
      label: d.label,
      or: or ? `${fmt.num(or.or, 2)} (${fmt.num(or.lo, 2)} to ${fmt.num(or.hi, 2)})` : "see the chart below",
      unit: d.unitText,
      ame: `${fmt.signed(ame.ame * 100, 2)} points (${fmt.signed(ame.ciLo * 100, 2)} to ${fmt.signed(ame.ciHi * 100, 2)})`,
      range,
    };
  });
  put(modelBox,
    rows.length
      ? rtable({
        caption: `Drivers of ${an(e.short)} in a given year, fitted on all ${fmt.int(fit.n)} country-years (95% intervals, clustered by country)`,
        columns: [
          { key: "label", label: "Driver" },
          { key: "or", label: "Odds ratio" },
          { key: "unit", label: "Odds ratio is" },
          { key: "ame", label: "Change in yearly risk" },
          { key: "range", label: "When the driver moves from" },
        ],
        rows,
      })
      : note("", "No drivers are ticked, so the model is the plain share of country-years with an event, the same for everyone."),
    rows.length ? el("p", { class: "small muted", text: "An odds ratio below 1 means lower risk as the driver rises. The change in yearly risk is in percentage points, averaged over every country-year in the fit, when the driver moves from its 25th to its 75th percentile (for recent events, from none to one) and everything else stays as it was." }) : null);
}

function renderCurve() {
  makeCharts();
  const { panel, fit } = model;
  const e = EVENTS[state.event];
  const curve = democracyCurve(fit, panel);
  const peak = democracyPeak(fit, panel.terms);
  if (curve) {
    curveChart.update({
      title: `Yearly risk of ${an(e.short)} along the electoral democracy index`,
      subtitle: peak ? `Other drivers at their averages. Risk peaks at ${fmt.num(peak.peak, 2)} (95% interval ${fmt.num(peak.lo, 2)} to ${fmt.num(peak.hi, 2)}) on V-Dem's 0 to 1 scale.` : "Other drivers at their averages.",
      label: "Line chart of modelled yearly risk against the electoral democracy index, with a 95% band",
      x: { label: "Electoral democracy index (V-Dem, 0 to 1)", domain: [0, 1], format: (v) => fmt.num(v, Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? 1 : 2) },
      y: { label: "Yearly risk", format: pctAxis(Math.max(...curve.map((c) => c.hi))), zero: true },
      series: [
        { name: "95% interval", type: "range", data: curve.map((c) => [c.dem, c.lo, c.hi]), color: 0 },
        { name: "Modelled risk", type: "line", data: curve.map((c) => [c.dem, c.p]), color: 0 },
      ],
      marks: [],
      legend: false,
    });
  } else {
    curveChart.update({ title: "Risk along the electoral democracy index", subtitle: "", series: [], marks: [], empty: "Tick Electoral democracy to see this curve" });
  }
}

/* ---------- one country ---------- */
function latestRow(iso) {
  const rows = buildPanel(DATA, { event: state.event, drivers: state.drivers, extra: true, only: iso }).rows;
  return rows.length ? rows[rows.length - 1] : null;
}

function renderCountry() {
  makeCharts();
  if (!model || !model.fit) return;
  const { panel, fit } = model;
  const e = EVENTS[state.event];
  const c = byIso.get(state.iso);
  countryHead.textContent = c.name;
  const row = latestRow(state.iso);
  const codes = new Set(e.codes);
  const changes = changesOf(DATA, state.iso, 1951);
  const eventYears = changes.filter((x) => codes.has(x.code)).map((x) => x.year);
  const avg = contributions(fit, panel, panel.rows[0].x).average;
  sAvg.set(pct2(avg), "the same model, every driver at its sample mean");

  if (!row) {
    sRisk.set("–", `${c.name} has no year with every chosen measure`);
    driversBox.replaceChildren(note("warn", `${c.name} has no year in which every ticked driver is measured${state.drivers.some((k) => k === "gdp" || k === "growth") ? ". The World Bank has no GDP series for it here: untick Income and Economic growth to include it" : ""}.`));
  } else {
    const pi = predictInterval(fit.beta, fit.robust, row.x);
    const future = row.year > DATA.to;
    sRisk.set(pct2(pi.p), `${c.name}, ${row.year}, from ${row.year - 1} conditions; 95% interval ${pct2(pi.lo)} to ${pct2(pi.hi)}`);
    const parts = contributions(fit, panel, row.x).parts;
    const maxAbs = Math.max(1, ...parts.map((p) => Math.max(Math.abs(p.lo), Math.abs(p.hi))));
    const pos = (v) => `${50 + (v / maxAbs) * 50}%`;
    put(driversBox, 
      el("p", { class: "chart-title", text: `What moves ${c.name}'s risk for ${row.year} away from the average country-year` }),
      el("p", { class: "chart-sub", text: future
        ? `${row.year} is not in the data yet: this shows what the formula gives for the conditions of ${row.year - 1}. It is an illustration of the method, not a forecast.`
        : `Conditions in ${row.year - 1}. ${row.y === 1 ? `${an(e.short).replace(/^a/, "A")} did happen in ${row.year}.` : `No ${e.short} happened in ${row.year}.`}` }),
      parts.length ? el("ul", { class: "d109-drivers" }, parts.map((p) => el("li", {},
        el("span", { class: "d109-dl", text: p.label }),
        el("span", { class: "d109-track", "aria-hidden": "true" },
          el("i", { class: "d109-zero" }),
          el("i", { class: "d109-ci", style: { left: pos(Math.min(p.lo, p.hi)), width: `${(Math.abs(p.hi - p.lo) / maxAbs) * 50}%` } }),
          el("i", { class: `d109-bar ${p.c >= 0 ? "up" : "down"}`, style: { left: pos(Math.min(0, p.c)), width: `${(Math.abs(p.c) / maxAbs) * 50}%` } })),
        el("span", { class: "d109-dv", text: `${odds(p.c)} odds (${fmt.sig(Math.exp(p.lo), 2)} to ${fmt.sig(Math.exp(p.hi), 2)})` })))) : null,
      parts.length ? el("p", { class: "small muted", text: "Each line multiplies the odds of the average country-year. Above ×1 (bar to the right) the driver raises the risk; below ×1 it lowers it. Thin lines are 95% intervals." }) : null);
  }

  // Path over time.
  const fitted = panel.rows.filter((r) => r.iso === state.iso).map((r) => [r.year, predictInterval(fit.beta, fit.robust, r.x).p]);
  const tested = model.oos.filter((d) => d.iso === state.iso).map((d) => [d.year, d.p]);
  const all = [...fitted.map((d) => d[1]), ...tested.map((d) => d[1])];
  countryChart.update({
    title: `Yearly risk of ${an(e.short)} in ${c.name}`,
    subtitle: eventYears.length
      ? `Dashed lines mark the years in which V-Dem records one (${eventYears.join(", ")}).`
      : `V-Dem records no ${e.short} in ${c.name} since 1951.`,
    label: `Line chart of the modelled yearly risk of ${an(e.short)} in ${c.name}`,
    x: { label: "Year at risk", domain: [1960, DATA.to + 1], format: (v) => String(v) },
    y: { label: "Yearly risk", format: pctAxis(all.length ? Math.max(...all) : 1), zero: true },
    series: [
      { name: "Fitted on all years", type: "line", data: fitted, color: "#8a94a3", dash: true },
      { name: model.done ? `Fitted on earlier years only (from ${state.start})` : "Fitted on earlier years only (testing…)", type: "line", data: tested, color: 0 },
    ],
    marks: eventYears.filter((y) => y >= 1960).map((y) => ({ type: "vline", x: y })),
    empty: `${c.name} has no year with every chosen measure`,
  });

  const nChanges = changes.length;
  changesBox.replaceChildren(nChanges
    ? disclose(`Regime changes in ${c.name} since 1951 (${nChanges})`, rtable({
      caption: `Regime changes in ${c.name} since 1951, as V-Dem records them`,
      columns: [
        { key: "year", label: "Year" },
        { key: "regime", label: "Regime that ended" },
        { key: "how", label: "How it ended" },
        { key: "counts", label: `Counts as ${an(e.short)}` },
      ],
      rows: changes.map((x) => ({
        year: x.year,
        regime: x.regime || "Not named in V-Dem",
        how: x.code === 13 ? "Not recorded (V-Dem codes the earlier regime as still existing)" : `${x.code}: ${DATA.endTypes[x.code]}`,
        counts: x.code === 13 ? "Unknown, so the year is left out" : codes.has(x.code) ? "Yes" : "No",
      })),
    }), openChanges)
    : el("p", { class: "small muted", text: `V-Dem records no regime change in ${c.name} since 1951.` }));
}

function announceCountry() {
  if (!model || !model.fit) return;
  const row = latestRow(state.iso);
  const c = byIso.get(state.iso);
  if (!row) { status.textContent = `${c.name} has no year with every chosen measure.`; return; }
  const pi = predictInterval(model.fit.beta, model.fit.robust, row.x);
  status.textContent = `Model fitted on ${fmt.int(model.fit.n)} country-years. Modelled yearly risk of ${an(EVENTS[state.event].short)} for ${c.name} in ${row.year}: ${pct2(pi.p)}, 95% interval ${pct2(pi.lo)} to ${pct2(pi.hi)}.`;
}

/* ---------- the out-of-sample test ---------- */
function renderTest(skipped) {
  makeCharts();
  const ev = model.ev;
  const e = EVENTS[state.event];
  if (!ev) {
    sAuc.set("–", "no year could be tested");
    testNote.replaceChildren(note("warn", `No year could be tested${skipped.length ? `: ${skipped.join("; ")}` : ""}.`));
    calChart.update({ series: [], title: "", empty: "Nothing to score" });
    yearChart.update({ series: [], title: "", empty: "Nothing to score" });
    calTableBox.replaceChildren();
    return;
  }
  const years = byYear(model.oos);
  const y0 = years[0].year, y1 = years[years.length - 1].year;
  const aucText = Number.isFinite(ev.auc) ? fmt.num(ev.auc, 2) : "–";
  sAuc.set(aucText, `${y0} to ${y1}; 0.5 is guessing, 1 is perfect`);
  // With no driver ticked the model is the base rate itself, and the two scores differ only by rounding error.
  const same = Math.abs(ev.skill) < 5e-4, better = !same && ev.brier < ev.brier0;
  const s = (label, value, sub) => el("div", { class: "stat" }, el("span", { class: "l", text: label }), el("span", { class: "v", text: value }), el("span", { class: "n", text: sub }));
  testStats.replaceChildren(
    s("Expected against observed", `${fmt.num(ev.expected, 1)} : ${fmt.int(ev.events)}`, `sum of yearly risks against ${e.plural} that happened, ${fmt.int(ev.n)} country-years; the base rate expected ${fmt.num(ev.expected0, 1)}`),
    s("Riskiest tenth of scores", `${fmt.int(ev.topEvents)} of ${fmt.int(ev.events)}`, `${ev.events ? fmt.pct(ev.topShare, 0) : "–"} of the ${e.plural}; a blind guess would catch about 10%`),
    s("Brier score", fmt.num(ev.brier, 5), `base rate alone: ${fmt.num(ev.brier0, 5)} (${same ? "the same" : `${better ? "better by" : "worse by"} ${fmt.pct(Math.abs(ev.skill), 1)}`})`),
  );
  // Every clause below is decided by a computed comparison: the model's expected total, the base rate's, and the
  // bands of the calibration table.
  const ratio = ev.events ? ev.expected / ev.events : NaN, ratio0 = ev.events ? ev.expected0 / ev.events : NaN;
  let level;
  if (!ev.events) level = `No ${e.plural} happened in the years scored, so its expected total (${fmt.num(ev.expected, 1)}) has nothing to be compared with.`;
  else {
    level = ratio > 1.25 ? `It expected ${fmt.num(ratio, 1)} times as many ${e.plural} as happened.` : ratio < 0.8 ? `It expected only ${fmt.pct(ratio, 0)} of the ${e.plural} that happened.` : "Its expected total is within a quarter of the observed one.";
    level += ` The base rate, learned from the same earlier years, expected ${fmt.num(ev.expected0, 1)}${ratio0 > 1.25 ? `, so those years had more ${e.plural} per country-year than the years scored.` : ratio0 < 0.8 ? `, so those years had fewer ${e.plural} per country-year than the years scored.` : ", close to the observed number."}`;
    if (ev.bandsFilled > 1) level += ev.bandsOver === ev.bandsFilled ? ` In all ${ev.bandsFilled} bands of predicted risk that have country-years, fewer ${e.plural} happened than predicted.`
      : ev.bandsUnder === ev.bandsFilled ? ` In all ${ev.bandsFilled} bands of predicted risk that have country-years, more ${e.plural} happened than predicted.`
      : ` Of the ${ev.bandsFilled} bands of predicted risk that have country-years, fewer ${e.plural} happened than predicted in ${ev.bandsOver} and more in ${ev.bandsUnder}.`;
  }
  put(testNote,
    el("p", { class: "small", text: `Each year from ${y0} to ${y1} the model was refitted on ${state.window === "all" ? "all earlier years" : "the 20 years before"} and scored on that year only, with that year's outcomes unseen. The comparison is the share of the same earlier country-years that had an event. ${level} ${same ? "Its Brier score is the base rate's." : better ? "Its Brier score beats the base rate's." : `Its Brier score does not beat the base rate's, so as probabilities its risks are no better than the base rate, whatever its ranking (area under the curve ${aucText}).`}` }),
    skipped.length ? el("p", { class: "small muted", text: `Not scored: ${skipped.join("; ")}.` }) : null);

  const labels = ev.bins.map((b) => `${fmt.pct(b.lo, b.lo < 0.01 && b.lo > 0 ? 1 : 0)} to ${fmt.pct(b.hi, b.hi < 0.01 ? 1 : 0)}`);
  calChart.update({
    title: "Calibration: predicted against observed, by band of predicted risk",
    subtitle: "For well-calibrated risks the two bars in each band match. The table gives each band's size and a 95% interval for the observed share.",
    label: "Bar chart comparing the average predicted risk with the observed share of events in each band of predicted risk",
    x: { type: "band", categories: labels, label: "Band of predicted yearly risk" },
    y: { label: "Share of country-years", format: pctAxis(Math.max(...ev.bins.filter((b) => b.n).flatMap((b) => [b.meanP, b.rate]))), zero: true },
    series: [
      { name: "Average predicted risk", type: "bars", data: ev.bins.filter((b) => b.n).map((b) => [labels[ev.bins.indexOf(b)], b.meanP]), color: 0 },
      { name: "Observed share", type: "bars", data: ev.bins.filter((b) => b.n).map((b) => [labels[ev.bins.indexOf(b)], b.rate]), color: 1 },
    ],
    marks: [],
  });
  calTableBox.replaceChildren(disclose("Calibration table: size of each band and the observed share with its interval", rtable({
    caption: "Calibration table",
    columns: [
      { key: "band", label: "Predicted risk" },
      { key: "n", label: "Country-years", num: true },
      { key: "events", label: "Events", num: true },
      { key: "meanP", label: "Average predicted", num: true },
      { key: "rate", label: "Observed (95% interval)", num: true },
    ],
    rows: ev.bins.map((b, i) => ({
      band: labels[i], n: fmt.int(b.n), events: fmt.int(b.events),
      meanP: b.n ? pct2(b.meanP) : "–",
      rate: b.n ? `${pct2(b.rate)} (${pct2(b.ci.lo)} to ${pct2(b.ci.hi)})` : "–",
    })),
  }), openCal));
  yearChart.update({
    title: `${e.plural[0].toUpperCase() + e.plural.slice(1)} each year: observed and expected out of sample`,
    subtitle: "Expected is the sum of that year's predicted risks.",
    label: `Bars of observed ${e.plural} per year with a line of the number expected by the model`,
    x: { type: "band", categories: years.map((d) => String(d.year)), label: "Year" },
    y: { label: e.plural[0].toUpperCase() + e.plural.slice(1), zero: true, format: (v) => (Number.isInteger(v) ? fmt.int(v) : fmt.num(v, 1)) },
    series: [
      { name: "Observed", type: "bars", data: years.map((d) => [String(d.year), d.observed]), color: 1 },
      { name: "Expected", type: "line", data: years.map((d) => [String(d.year), d.expected]), color: 0 },
    ],
    marks: [],
  });
  status.textContent = `Out-of-sample test finished for ${y0} to ${y1}: area under the curve ${aucText}; ${fmt.num(ev.expected, 1)} ${e.plural} expected and ${ev.events} observed.`;
}

setTimeout(makeCharts, 0);
run();
