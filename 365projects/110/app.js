// Day 110: Protest Trends and Predictors. Interface.
import { $, el, fmt, mount, select, segmented, checkbox, button, stat, note, chart, bars } from "../kit/kit.js";
import { DATA } from "./data.js";
import {
  outcomes, FACTORS, DEFAULT_FACTORS, countsFor, worldSeries, issueMix, poissonTrend, buildRows, fitPooled, fitWithin,
  rateRatios, fittedFor, reportingCheck,
} from "./logic.js";

mount();

const OUTCOMES = outcomes(DATA);
const DEFAULTS = { iso: "all", outcome: "all", model: "pooled", factors: [...DEFAULT_FACTORS] };
const state = { ...DEFAULTS, factors: [...DEFAULTS.factors] };
const byIso = new Map(DATA.countries.map((c) => [c.iso, c]));
const years = DATA.years;
const put = (box, ...kids) => box.replaceChildren(...kids.filter((k) => k != null && k !== false));
const outcomeOf = (key) => OUTCOMES.find((o) => o.key === key);
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);

function rtable({ caption, columns, rows }) {
  return el("div", { class: "d110-tw" }, el("table", { class: "tbl rt" },
    caption ? el("caption", { text: caption }) : null,
    el("thead", {}, el("tr", {}, columns.map((c) => el("th", { scope: "col", class: c.num ? "num" : null, text: c.label })))),
    el("tbody", {}, rows.map((r) => el("tr", {}, columns.map((c, i) => (i === 0
      ? el("th", { scope: "row", "data-label": c.label, text: String(r[c.key]) })
      : el("td", { class: c.num ? "num" : null, "data-label": c.label, text: String(r[c.key] ?? "") }))))))));
}

/* ---------- controls ---------- */
const countrySelect = select({
  label: "Country",
  options: [{ value: "all", label: "All countries in the file" }, ...[...DATA.countries].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.iso, label: c.name }))],
  value: state.iso,
  hint: `${DATA.countries.length} countries. The file has no rows for the United States.`,
  onChange: (v) => { state.iso = v; renderTrend(); renderFit(); },
});
const outcomeSelect = select({
  label: "Issue",
  options: OUTCOMES.map((o) => ({ value: o.key, label: o.label })),
  value: state.outcome,
  hint: "An event that names several demands counts under each of them.",
  onChange: (v) => { state.outcome = v; refit(); },
});
const modelSeg = segmented({
  label: "Compare",
  options: [{ value: "pooled", label: "Across countries" }, { value: "within", label: "Within each country" }],
  value: state.model,
  hint: "Within each country, every country is compared only with its own other years.",
  onChange: (v) => { state.model = v; refit(); },
});
const boxes = FACTORS.map((f) => ({ f, box: checkbox({ label: f.label, checked: !f.off, onChange: (on) => {
  state.factors = FACTORS.map((x) => x.key).filter((k) => (k === f.key ? on : state.factors.includes(k)));
  refit();
} }) }));
for (const { f, box } of boxes) box.el.title = f.detail;
const resetBtn = button("Reset to the defaults", () => {
  Object.assign(state, { ...DEFAULTS, factors: [...DEFAULTS.factors] });
  countrySelect.value = state.iso; outcomeSelect.value = state.outcome; modelSeg.value = state.model;
  for (const { f, box } of boxes) box.checked = !f.off;
  refit();
});
const controls = el("div", { class: "controls" },
  countrySelect.el, outcomeSelect.el, modelSeg.el,
  el("div", { class: "field", role: "group", "aria-label": "Factors in the regression" },
    el("div", { class: "lab" }, el("span", { text: "Factors in the regression" })), boxes.map((b) => b.box.el),
    el("div", { class: "hint", text: "Measured in the year before, except the election year. Freedom of expression starts unticked: it is part of the democracy index." })),
  el("div", {}, resetBtn),
  el("p", { class: "small muted d110-src", text: `Data: Mass Mobilization (CC0), World Bank (CC BY 4.0), V-Dem v16 (CC BY-SA 4.0), retrieved ${fmt.date(DATA.source.retrieved)}.` }));

/* ---------- outputs ---------- */
const sEvents = stat("Events, 1990 to 2019");
const sPeak = stat("Busiest year");
const sTrend = stat("Trend");
const sShare = stat("Share of all events");
const status = el("p", { class: "sr-only", role: "status" });
const rules = el("details", { class: "d110-more" }, el("summary", { text: "How events are counted" }),
  el("ul", { class: "small d110-rules" },
    el("li", { text: "One event is one row of the Mass Mobilization file with protest = 1: in the project's words, 50 or more protesters publicly demonstrating against the government. An event that lasts several days is one row, with a start and an end date." }),
    el("li", { text: "The coding manual leaves out political rallies (parties demonstrating for their positions ahead of an election), demonstrations between rival communities, and strikes in private industry that involve no state policy." }),
    el("li", { text: "An event is counted in the year of its start date. Country-years in the file with no event count as zero; country-years not in the file (before a country existed, Austria after 2015) are missing, not zero." }),
    el("li", { text: "Each event names up to four demands, each one of seven categories coded by the project. It is counted once under each category it names, so the issues add up to more than the total." }),
    el("li", { text: `The file runs to 31 March 2020; the ${DATA.events2020} events of 2020 are left out so that every year is complete.` })));
const trendBox = el("div");
const mixHead = el("p", { class: "chart-title" });
const mixBox = el("div", { class: "d110-mix" });
const fitHead = el("h2", { class: "d110-h", text: "Associated factors" });
const fitMsg = el("div");
const fitTable = el("div");
const fitNote = el("div");
const repHead = el("h2", { class: "d110-h", text: "What media-based counts can and cannot show" });
const repBox = el("div");
const jump = el("nav", { class: "d110-jump small", "aria-label": "Parts of the tool" },
  el("a", { href: "#d110-trend", text: "Trend" }), el("a", { href: "#d110-factors", text: "Factors" }), el("a", { href: "#d110-bias", text: "Reporting" }));
const out = el("div", { class: "out" },
  jump,
  el("div", { class: "stats" }, sEvents.el, sPeak.el, sTrend.el, sShare.el), status,
  el("section", { id: "d110-trend", class: "d110-part", "aria-label": "Trend" }, rules, trendBox, mixHead, mixBox),
  el("section", { id: "d110-factors", class: "d110-part", "aria-labelledby": "d110-fh" }, fitHead, fitMsg, fitTable, fitNote),
  el("section", { id: "d110-bias", class: "d110-part", "aria-labelledby": "d110-rh" }, repHead, repBox));
fitHead.id = "d110-fh"; repHead.id = "d110-rh";
$("#app").append(el("div", { class: "tool-grid" }, controls, out));
// The chart and the bars are made in the first task after this one (see the end of the file): making them reads the
// page width, which would force the first layout of the whole page inside this module's own task.
let trendChart = null, mix = null;

let built = null, fit = null;

function refit() {
  built = buildRows(DATA, { outcome: state.outcome, factors: state.factors });
  // Each fit takes a few tens of milliseconds; it runs in its own task after the trend has been drawn.
  fit = null;
  renderTrend();
  fitMsg.replaceChildren(el("p", { class: "small muted", text: "Fitting…" }));
  const ticket = ++refit.ticket;
  setTimeout(() => {
    if (ticket !== refit.ticket) return;
    const result = state.model === "pooled" ? fitPooled(built.rows) : fitWithin(built.rows);
    // Drawing waits for the next task, so that the fit and the drawing do not block the page together.
    setTimeout(() => {
      if (ticket !== refit.ticket) return;
      fit = result;
      renderFit();
      renderTrend();
    }, 0);
  }, 0);
}
refit.ticket = 0;

function selectionSeries() {
  if (state.iso === "all") {
    const w = worldSeries(DATA, state.outcome);
    return { counts: w.total, covered: w.countries };
  }
  return { counts: countsFor(byIso.get(state.iso), state.outcome), covered: null };
}

function renderTrend() {
  const o = outcomeOf(state.outcome);
  const name = state.iso === "all" ? "all countries in the file" : byIso.get(state.iso).name;
  const { counts } = selectionSeries();
  const known = counts.map((v, i) => [years[i], v]).filter(([, v]) => v != null);
  const total = known.reduce((s, [, v]) => s + v, 0);
  sEvents.set(fmt.int(total), `${lower(o.label)}, ${name}`);
  if (known.length) {
    const peak = known.reduce((a, b) => (b[1] > a[1] ? b : a));
    sPeak.set(total ? String(peak[0]) : "–", total ? `${fmt.int(peak[1])} ${peak[1] === 1 ? "event" : "events"}` : "no events");
  } else sPeak.set("–", "not in the file");
  const tr = poissonTrend(years, counts);
  if (tr.error) sTrend.set("–", tr.error);
  else sTrend.set(`${fmt.signed(tr.perYear * 100, 1)}% a year`, `95% interval ${fmt.signed(tr.lo * 100, 1)}% to ${fmt.signed(tr.hi * 100, 1)}%, ${known[0][0]} to ${known.at(-1)[0]}`);
  const mixData = issueMix(DATA, state.iso);
  if (o.issue != null) {
    const it = mixData.issues[o.issue];
    sShare.set(mixData.n ? fmt.pct(it.share, 0) : "–", mixData.n ? `of ${fmt.int(mixData.n)} ${mixData.n === 1 ? "event names" : "events name"} this issue` : "no events");
  } else if (state.outcome === "violent") {
    sShare.set(mixData.n ? fmt.pct(total / mixData.n, 0) : "–", mixData.n ? `of ${fmt.int(mixData.n)} ${mixData.n === 1 ? "event" : "events"}` : "no events");
  } else {
    sShare.set(state.iso === "all" ? fmt.int(DATA.countries.length) : "100%", state.iso === "all" ? "countries in the file" : "of this country's events");
  }
  if (state.iso === "all") sShare.el.querySelector(".l").textContent = o.issue != null || state.outcome === "violent" ? "Share of all events" : "Countries";
  else sShare.el.querySelector(".l").textContent = "Share of all events";

  // Fitted counts from the regression, summed over the selection, where the regression has them.
  let fittedLine = [];
  // Shown for one country only: summed over all countries it would cover fewer countries than the bars do.
  if (fit && !fit.error && state.iso !== "all") {
    fittedLine = [...fittedFor(fit, built, state.iso).entries()].sort((a, b) => a[0] - b[0]);
  }
  trendChart.update({
    title: `${o.label}: ${name}`,
    subtitle: known.length < years.length && state.iso !== "all" ? `${name} is in the file for ${known.length} of the 30 years.` : state.iso === "all" ? "Bars are counts of events; the dashed line is the Poisson trend. Pick a country to add the regression's fitted counts." : "Bars are counts of events; the dashed line is the Poisson trend, the other line the regression's fitted counts.",
    label: `Bar chart of ${lower(o.label)} per year for ${name}, with a trend line`,
    x: { type: "band", categories: years.map(String), label: "Year" },
    y: { label: "Events", zero: true, format: (v) => (Number.isInteger(v) ? fmt.int(v) : fmt.num(v, 1)) },
    series: [
      { name: "Events", type: "bars", data: known.map(([y, v]) => [String(y), v]), color: 0 },
      ...(tr.error ? [] : [{ name: "Poisson trend", type: "line", data: tr.fitted.filter(([y]) => known.some(([k]) => k === y)).map(([y, v]) => [String(y), v]), color: "#16233b", dash: true }]),
      ...(fittedLine.length ? [{ name: state.model === "pooled" ? "Regression fit, across countries" : "Regression fit, within the country", type: "line", data: fittedLine.map(([y, v]) => [String(y), v]), color: 1 }] : []),
    ],
    marks: [],
    empty: `${name} is not in the file`,
  });
  mixHead.textContent = `Share of events naming each issue: ${name}, 1990 to 2019`;
  mix.update(mixData.n ? mixData.issues.map((it) => ({ label: it.label, value: it.share, highlight: o.issue != null && it.label === o.label, title: `${fmt.int(it.events)} events` })) : []);
  if (!mixData.n) mixBox.querySelector(".hbars")?.replaceChildren(el("p", { class: "small muted", text: "No events recorded." }));
}

function renderFit() {
  const o = outcomeOf(state.outcome);
  if (!fit) return;
  if (fit.error) {
    put(fitMsg, note("warn", fit.error));
    fitTable.replaceChildren(); fitNote.replaceChildren();
    status.textContent = fit.error;
    return;
  }
  const rr = rateRatios(fit, built.keys);
  const years0 = Math.min(...built.rows.map((r) => r.year));
  put(fitMsg, el("p", { class: "small", text: state.model === "pooled"
    ? `Poisson regression of ${lower(o.label)} per country-year on the ticked factors: ${fmt.int(fit.n)} country-years in ${fit.clusters} countries, ${years0} to 2019, ${fmt.int(fit.total)} events.`
    : `Poisson regression with a separate level for each country, so each country is compared only with its own other years: ${fmt.int(fit.n)} country-years in ${fit.clusters} countries, ${fmt.int(fit.total)} events.${fit.droppedCountries ? ` ${fit.droppedCountries} ${fit.droppedCountries === 1 ? "country has" : "countries have"} no events of this kind, or one year only, and add nothing.` : ""}` }));
  fitTable.replaceChildren(rr.length ? rtable({
    caption: `Rate ratios for ${lower(o.label)} (95% intervals, clustered by country)`,
    columns: [
      { key: "label", label: "Factor" },
      { key: "irr", label: "Rate ratio", num: true },
      { key: "ci", label: "95% interval", num: true },
      { key: "unit", label: "For" },
      { key: "reading", label: "Reading" },
    ],
    rows: rr.map((r) => ({
      label: r.label,
      irr: fmt.num(r.irr, 2),
      ci: `${fmt.num(r.lo, 2)} to ${fmt.num(r.hi, 2)}`,
      unit: r.unitText,
      reading: r.lo > 1 ? `${fmt.pct(r.irr - 1, 0)} more events; the interval excludes no change` : r.hi < 1 ? `${fmt.pct(1 - r.irr, 0)} fewer events; the interval excludes no change` : "the interval includes no change",
    })),
  }) : note("", "No factors are ticked: the model is the average count per country-year."));
  put(fitNote, rr.length ? el("p", { class: "small muted", text: "A rate ratio of 1.20 means 20% more events for each step of the factor, the other ticked factors held fixed. These are associations in country-year data, not effects: a factor can travel with how much protest the press reports as well as with how much protest there is." }) : null);
  const show = rr.find((r) => r.key === "elec");
  status.textContent = `Regression fitted on ${fmt.int(fit.n)} country-years.${show ? ` Election year rate ratio ${fmt.num(show.irr, 2)}, 95% interval ${fmt.num(show.lo, 2)} to ${fmt.num(show.hi, 2)}.` : ""}`;
}

function renderReporting() {
  const rc = reportingCheck(DATA);
  const outlets = Object.values(DATA.outlets).sort((a, b) => b.events - a.events).slice(0, 5)
    .map((x) => `${x.name} in ${fmt.pct(x.events / DATA.events, 0)}`);
  const list = `${outlets.slice(0, -1).join(", ")} and ${outlets[outlets.length - 1]}`;
  put(repBox,
    el("p", { class: "small", text: `The project codes events from newspaper and news-agency reports. Of its ${fmt.int(DATA.events)} events, the sources column cites ${list} (The Times only where the citation names London), so the counts follow what that press covered: large, violent and capital-city events, and countries in the news, are likelier to be in the file.` }),
    el("div", { class: "stats" },
      stat("Correlation with V-Dem's expert mobilisation score", fmt.num(rc.across, 2), `log(1 + events) against v2cagenmob, ${fmt.int(rc.n)} country-years`).el,
      stat("The same within countries", fmt.num(rc.within, 2), "each country's own averages removed").el),
    el("p", { class: "small muted", text: "V-Dem's experts are asked how frequent and large mass events were each year, from their own knowledge rather than from one press archive. Their question also takes in strikes and rallies organised by the state; the file counts a strike only when it makes a demand of the state, and leaves pro-government rallies out. The two measures agree only loosely, which is a reminder that a count of reported events is not a count of protests. Tick Freedom of expression to see how a factor that shapes reporting can take over the democracy coefficient." }));
}

// The charts, the first drawing and the reporting check each run in a task of their own, after the page has been built.
setTimeout(() => {
  trendChart = chart(trendBox, { series: [], height: 300 });
  mix = bars(mixBox, { items: [], format: (v) => fmt.pct(v, 0) });
  refit();
}, 0);
setTimeout(renderReporting, 0);
