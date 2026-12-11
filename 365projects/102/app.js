// Day 102: Polarisation Index. Interface.
import { $, el, fmt, mount, select, segmented, slider, checkbox, button, stat, note, chart } from "../kit/kit.js";
import { VPARTY } from "./data.js";
import { SPEECH } from "./speech.js";
import { DIMENSIONS, MEASURES, measurable, measure, band, trend, coverage } from "./logic.js";

mount();

// Party names are stored once per country; put them back into each election's rows.
for (const c of VPARTY.countries) for (const e of c.elections) for (const p of e.parties) if (typeof p[0] === "number") p[0] = c.names[p[0]];
const F = VPARTY.fields;
const partiesOf = (e) => e.parties.map((r) => Object.fromEntries(F.map((k, i) => [k, r[i]])));
const when = (e) => Number(e.date.slice(0, 4)) + (Number(e.date.slice(5, 7)) - 1) / 12;
const COUNTRIES = VPARTY.countries;
const VERDICT = { rises: "rises", falls: "falls", "no clear trend": "no clear trend", "too few": "too few elections" };
const DEFAULT = { country: "United Kingdom", dim: "econ", measure: "dalton", minVote: 0, band: true };
const state = { ...DEFAULT, from: 0, to: 9999, election: null, kind: "bigram", plugin: true };

/* ---------- controls ---------- */
const countrySel = select({
  label: "Country", value: state.country,
  options: COUNTRIES.map((c) => ({ value: c.name, label: `${c.name} (${c.elections.length} elections)` })),
  onChange: (v) => { state.country = v; state.election = null; resetPeriod(); update(); },
});
const fromSlider = slider({ label: "From", min: 1970, max: 2019, step: 1, value: 1970, format: (v) => String(v), onInput: (v) => { state.from = v; if (state.to < v) { state.to = v; toSlider.value = v; } update(); } });
const toSlider = slider({ label: "To", min: 1970, max: 2019, step: 1, value: 2019, format: (v) => String(v), onInput: (v) => { state.to = v; if (state.from > v) { state.from = v; fromSlider.value = v; } update(); } });
const dimSeg = segmented({
  label: "Position measured", value: state.dim,
  options: [{ value: "econ", label: "Economic left-right" }, { value: "immig", label: "Immigration" }],
  onChange: (v) => { state.dim = v; update(); },
});
const measureSel = select({
  label: "Distance measure", value: state.measure,
  options: Object.entries(MEASURES).map(([value, m]) => ({ value, label: m.label })),
  hint: "Every measure runs from 0 (all parties at one point) to 10 (as far apart as the scale allows).",
  onChange: (v) => { state.measure = v; update(); },
});
const minSlider = slider({
  label: "Leave out parties below", min: 0, max: 15, step: 1, value: 0,
  format: (v) => (v === 0 ? "keep all coded parties" : `${v}% of the vote`),
  onInput: (v) => { state.minVote = v; update(); },
});
const bandBox = checkbox({ label: "Show measurement uncertainty (V-Party's intervals)", checked: true, onChange: (v) => { state.band = v; update(); } });
const resetBtn = button("Reset", () => {
  Object.assign(state, DEFAULT, { election: null });
  countrySel.value = state.country; dimSeg.value = state.dim; measureSel.value = state.measure; minSlider.value = 0; bandBox.checked = true;
  resetPeriod(); update(); countrySel.input.focus();
}, { small: true });

function resetPeriod() {
  const c = COUNTRIES.find((x) => x.name === state.country);
  const ys = c.elections.map((e) => Number(e.date.slice(0, 4)));
  const lo = Math.min(...ys), hi = Math.max(...ys);
  for (const s of [fromSlider, toSlider]) { s.input.min = lo; s.input.max = hi; }
  state.from = lo; state.to = hi;
  fromSlider.value = lo; toSlider.value = hi;
}

const controls = el("div", { class: "controls" }, countrySel.el, fromSlider.el, toSlider.el, dimSeg.el, measureSel.el, minSlider.el, bandBox.el, resetBtn);

/* ---------- outputs ---------- */
const sLast = stat("Latest election in the period");
const sChange = stat("Change, first to last");
const sTrend = stat("Trend per decade");
const sN = stat("Elections measured");
const status = el("p", { class: "sr-only", role: "status" });
const message = el("div");
const chartBox = el("div");
const sensBox = el("div", { class: "d102-rt-box" });
const electionPick = select({ label: "Look at one election", options: [{ value: "", label: "Choose an election" }], value: "", onChange: (v) => { state.election = v || null; drawElection(); } });
const electionBox = el("div", { class: "d102-rt-box" });
const out = el("div", { class: "out" },
  el("div", { class: "stats" }, sLast.el, sChange.el, sTrend.el, sN.el), status, message, chartBox,
  el("h2", { class: "d102-h", id: "d102-sens", text: "How much does the answer depend on the choices?" }), sensBox,
  el("h2", { class: "d102-h", id: "d102-election", text: "The parties behind one election" }), electionPick.el, electionBox);
// On a narrow screen the tool is long: links to its parts sit above it.
$("#app").append(el("nav", { class: "row d102-jump", "aria-label": "Parts of the tool" }, el("span", { class: "small muted", text: "Jump to:" }), el("a", { href: "#d102-sens", text: "Sensitivity" }), el("a", { href: "#d102-election", text: "One election" }), el("a", { href: "#d102-words", text: "Speech" })));
$("#app").append(el("div", { class: "tool-grid" }, controls, out));
const plot = chart(chartBox, { series: [], height: 340 });

/* ---------- speech part ---------- */
// Years in which a chosen calendar day had no chamber debate, so fewer days were counted.
const SHORT = SPEECH.years.filter((y) => y.days < SPEECH.daysPerYear);
const byDays = new Map(SHORT.map((y) => [y.days, SHORT.filter((z) => z.days === y.days)]));
const SHORT_YEARS = SHORT.length ? ` (${[...byDays].map(([d, ys]) => `${d} in ${ys.map((y) => y.year).join(" and ")}`).join("; ")})` : "";
const kindSeg = segmented({
  label: "Counted as", value: state.kind,
  options: [{ value: "bigram", label: "Two-word phrases" }, { value: "word", label: "Single words" }],
  onChange: (v) => { state.kind = v; drawSpeech(); },
});
const pluginBox = checkbox({ label: "Show the plug-in estimate (biased upwards)", checked: true, onChange: (v) => { state.plugin = v; drawSpeech(); } });
const sSpeechFirst = stat(`Leave-out, ${SPEECH.first}`);
const sSpeechLast = stat(`Leave-out, ${SPEECH.last}`);
const sSpeechTrend = stat("Trend per decade");
const speechStatus = el("p", { class: "sr-only", role: "status" });
const speechBox = el("div");
const speechTable = el("div", { class: "d102-rt-box" });
$("#app").append(el("div", { class: "d102-speech" },
  el("h2", { class: "d102-h", id: "d102-words", text: `Polarisation in words: the House of Commons, ${SPEECH.first} to ${SPEECH.last}` }),
  el("p", { class: "small", text: `How well could someone guess whether a Labour or a Conservative MP is speaking from one phrase alone? 0.5 means not at all. Counted from ${SPEECH.daysPerYear} days a year of Hansard${SHORT_YEARS}. This measure exists for the UK only, whatever country is chosen above.` }),
  el("div", { class: "tool-grid" },
    el("div", { class: "controls" }, kindSeg.el, pluginBox.el),
    el("div", { class: "out" }, el("div", { class: "stats" }, sSpeechFirst.el, sSpeechLast.el, sSpeechTrend.el), speechStatus, speechBox, speechTable))));
const speechPlot = chart(speechBox, { series: [], height: 300 });

/* ---------- rendering ---------- */
function elections() {
  const c = COUNTRIES.find((x) => x.name === state.country);
  return c.elections.filter((e) => { const y = Number(e.date.slice(0, 4)); return y >= state.from && y <= state.to; });
}

function series(es, dim, name) {
  return es.map((e) => {
    const ps = measurable(partiesOf(e), dim, { minVote: state.minVote });
    return { e, x: when(e), y: measure(name, ps), ps };
  });
}

const val = (v) => (Number.isFinite(v) ? fmt.num(v, 2) : "–");
const trendText = (t) => (t.verdict === "too few" ? "too few elections" : `${fmt.signed(t.perDecade, 2)} (${fmt.signed(t.lo, 2)} to ${fmt.signed(t.hi, 2)})`);

let bandToken = 0;
function update() {
  const es = elections();
  const s = series(es, state.dim, state.measure);
  const ok = s.filter((p) => Number.isFinite(p.y));
  const dimLabel = DIMENSIONS[state.dim].label.toLowerCase();
  const mLabel = MEASURES[state.measure].label;
  const missing = s.length - ok.length;
  message.replaceChildren(...[
    ok.length < 2 ? note("warn", ok.length ? "Only one election in this period can be measured. Widen the period or lower the vote-share cut." : "No election in this period has two parties with positions on this dimension. Widen the period, lower the vote-share cut or choose the other dimension.") : null,
    missing && ok.length >= 2 ? note("", `${missing} election${missing === 1 ? "" : "s"} in the period ${missing === 1 ? "has" : "have"} fewer than two measurable parties${state.measure === "seats" ? " with seats" : ""} and ${missing === 1 ? "is" : "are"} left out.`) : null,
  ].filter(Boolean));

  const t = trend(ok.map((p) => [p.x, p.y]));
  if (ok.length) {
    const first = ok[0], last = ok.at(-1);
    sLast.set(val(last.y), `${last.e.date.slice(0, 4)}, ${MEASURES[state.measure].short}`);
    sChange.set(ok.length > 1 ? fmt.signed(last.y - first.y, 2) : "–", ok.length > 1 ? `from ${val(first.y)} in ${first.e.date.slice(0, 4)}` : "needs two elections");
  } else { sLast.set("–", ""); sChange.set("–", ""); }
  sTrend.set(t.verdict === "too few" ? "–" : fmt.signed(t.perDecade, 2), t.verdict === "too few" ? "needs four elections" : `95% interval ${fmt.signed(t.lo, 2)} to ${fmt.signed(t.hi, 2)}: ${VERDICT[t.verdict]}`);
  sN.set(fmt.int(ok.length), `of ${s.length} in ${state.from} to ${state.to}`);
  status.textContent = ok.length
    ? `${state.country}, ${dimLabel}, ${mLabel}: ${val(ok.at(-1).y)} in ${ok.at(-1).e.date.slice(0, 4)}. Trend ${VERDICT[t.verdict]}${t.verdict === "too few" ? "" : `, ${fmt.signed(t.perDecade, 2)} per decade`}.`
    : `${state.country}: nothing to measure with these settings.`;

  const pts = ok.map((p) => ({ x: p.x, y: p.y, label: p.e.date }));
  const chartSeries = [{ name: mLabel, type: "line", data: pts.map((p) => [p.x, p.y]), color: 0 }, { name: "Elections", type: "scatter", data: pts, color: 0, r: 4, legend: false }];
  const hiPt = ok.length ? ok.reduce((a, b) => (b.y > a.y ? b : a)) : null, loPt = ok.length ? ok.reduce((a, b) => (b.y < a.y ? b : a)) : null;
  // Labels near the right edge are written leftwards so a narrow chart does not cut them off.
  const x0 = ok.length ? ok[0].x : 0, x1 = ok.length ? ok.at(-1).x : 1;
  const label = (p, text, dy) => { const right = x1 > x0 && (p.x - x0) / (x1 - x0) > 0.6; return { type: "text", x: p.x, y: p.y, text, dx: right ? -6 : 6, dy, anchor: right ? "end" : "start" }; };
  const marks = ok.length > 2 ? [label(hiPt, `high ${hiPt.e.date.slice(0, 4)}`, -6), label(loPt, `low ${loPt.e.date.slice(0, 4)}`, 14)] : [];
  plot.update({
    title: `${state.country}: ${mLabel}; ${dimLabel}`,
    subtitle: `Each point is a national election; parties positioned by V-Party's experts, stretched to 0-10.${state.minVote ? ` Parties below ${state.minVote}% of the vote left out.` : ""}`,
    label: `Line chart of the polarisation measure by election for ${state.country}`,
    hover: "point",
    x: { label: "Election", format: (v) => String(Math.floor(v)) },
    y: { label: "Polarisation (0 to 10)", domain: [0, Math.max(5, Math.ceil(Math.max(0, ...ok.map((p) => p.y)) + 0.5))], format: (v) => fmt.num(v, 0) },
    series: chartSeries, marks, legend: false,
    empty: "Nothing to measure with these settings",
    onClick: ({ point }) => { if (point?.label) { state.election = point.label; electionPick.value = point.label; drawElection(); } },
  });
  // The uncertainty band takes a few hundred random draws per election: it is added in a second task so the chart
  // appears at once and no single task runs long.
  const token = ++bandToken;
  if (state.band && ok.length) setTimeout(() => {
    if (token !== bandToken) return;
    const b = ok.map((p) => [p.x, ...band(state.measure, p.ps, state.dim)]).filter((r) => Number.isFinite(r[1]));
    plot.update({ series: [{ name: "90% of draws within V-Party's intervals", type: "range", data: b, color: 0 }, ...chartSeries], legend: true });
  }, 0);

  drawSensitivity(es);
  electionPick.input.replaceChildren(el("option", { value: "", text: "Choose an election" }), ...es.map((e) => el("option", { value: e.date, text: e.date })));
  if (!es.some((e) => e.date === state.election)) state.election = es.at(-1)?.date ?? null;
  electionPick.value = state.election ?? "";
  drawElection();
}

function drawSensitivity(es) {
  const rows = [];
  let tally = { rises: 0, falls: 0, "no clear trend": 0, "too few": 0 };
  for (const dim of Object.keys(DIMENSIONS)) for (const [name, m] of Object.entries(MEASURES)) {
    const s = series(es, dim, name).filter((p) => Number.isFinite(p.y));
    const t = trend(s.map((p) => [p.x, p.y]));
    tally[t.verdict]++;
    rows.push({ dim: DIMENSIONS[dim].label, m: m.label, first: s[0], last: s.at(-1), t, current: dim === state.dim && name === state.measure });
  }
  const words = { rises: ["rises", "rise"], falls: ["falls", "fall"], "no clear trend": ["shows no clear trend", "show no clear trend"], "too few": ["has too few elections", "have too few elections"] };
  const parts = Object.keys(words).filter((k) => tally[k]).map((k) => `${tally[k]} ${words[k][tally[k] === 1 ? 0 : 1]}`);
  sensBox.replaceChildren(
    el("p", { class: "small", text: `For this country, period and vote-share cut, of the ten combinations of measure and dimension ${parts.join(", ")}. A trend counts only when its 95% interval excludes zero.` }),
    el("table", { class: "tbl d102-rt" },
      el("caption", { text: `${state.country}, ${state.from} to ${state.to}` }),
      el("thead", {}, el("tr", {}, ["Measure", "Dimension", "First", "Last", "Trend per decade (95% interval)", "Verdict"].map((h, i) => el("th", { scope: "col", class: i >= 2 && i <= 4 ? "num" : null, text: h })))),
      el("tbody", {}, rows.map((r) => el("tr", { class: r.current ? "d102-current" : null },
        el("th", { scope: "row" }, r.m, r.current ? el("span", { class: "d102-tag", text: " (shown above)" }) : null),
        el("td", { "data-label": "Dimension", text: r.dim }),
        el("td", { class: "num", "data-label": "First", text: r.first ? `${val(r.first.y)} (${r.first.e.date.slice(0, 4)})` : "–" }),
        el("td", { class: "num", "data-label": "Last", text: r.last ? `${val(r.last.y)} (${r.last.e.date.slice(0, 4)})` : "–" }),
        el("td", { class: "num", "data-label": "Trend per decade", text: trendText(r.t) }),
        el("td", { "data-label": "Verdict", text: VERDICT[r.t.verdict] }))))));
}

function drawElection() {
  const e = elections().find((x) => x.date === state.election);
  if (!e) { electionBox.replaceChildren(); return; }
  const all = partiesOf(e);
  const kept = new Set(measurable(all, state.dim, { minVote: state.minVote }).map((p) => p.name));
  const cov = coverage(measurable(all, state.dim, { minVote: state.minVote }));
  const max = DIMENSIONS[state.dim].max;
  const pos = (p) => (Number.isFinite(p[state.dim]) ? `${fmt.num((p[state.dim] * 10) / max, 1)} (${fmt.num(p[state.dim], 2)} ± ${fmt.num(p[`${state.dim}Sd`] ?? 0, 2)} on 0-${max})` : "not coded");
  electionBox.replaceChildren(
    el("table", { class: "tbl d102-rt" },
      el("caption", { text: `${state.country}, ${e.date}: ${DIMENSIONS[state.dim].label.toLowerCase()} (${DIMENSIONS[state.dim].ends.join(" to ")})` }),
      el("thead", {}, el("tr", {}, ["Party", "Vote share", "Seat share", "Position, 0-10 (V-Party scale ± sd)", "In the measure"].map((h, i) => el("th", { scope: "col", class: i && i < 4 ? "num" : null, text: h })))),
      el("tbody", {}, all.map((p) => el("tr", {},
        el("th", { scope: "row", text: p.name }),
        el("td", { class: "num", "data-label": "Vote share", text: Number.isFinite(p.vote) ? `${fmt.num(p.vote, 1)}%` : "–" }),
        el("td", { class: "num", "data-label": "Seat share", text: Number.isFinite(p.seat) ? `${fmt.num(p.seat, 1)}%` : "–" }),
        el("td", { class: "num", "data-label": "Position", text: pos(p) }),
        el("td", { "data-label": "In the measure", text: kept.has(p.name) ? "yes" : Number.isFinite(p[state.dim]) ? `no, below ${state.minVote}%` : "no position" }))))),
    el("p", { class: "small muted", text: `The measured parties hold ${fmt.num(cov.vote, 1)}% of the vote; their shares are rescaled to sum to 1.${e.uncoded[0] ? ` V-Party lists ${e.uncoded[0]} more part${e.uncoded[0] === 1 ? "y" : "ies"} with ${fmt.num(e.uncoded[1], 1)}% of the vote but no position.` : ""}` }));
}

function drawSpeech() {
  const k = state.kind;
  const ys = SPEECH.years;
  const lo = ys.map((y) => [y.year + 0.5, y[k].leaveOut]);
  const t = trend(lo);
  sSpeechFirst.set(fmt.num(ys[0][k].leaveOut, 3), `plug-in ${fmt.num(ys[0][k].plugin, 3)}`);
  sSpeechLast.set(fmt.num(ys.at(-1)[k].leaveOut, 3), `plug-in ${fmt.num(ys.at(-1)[k].plugin, 3)}`);
  sSpeechTrend.set(fmt.signed(t.perDecade, 3), `95% interval ${fmt.signed(t.lo, 3)} to ${fmt.signed(t.hi, 3)}: ${VERDICT[t.verdict]}`);
  speechStatus.textContent = `${k === "word" ? "Single words" : "Two-word phrases"}: leave-out partisanship ${fmt.num(ys[0][k].leaveOut, 3)} in ${SPEECH.first} and ${fmt.num(ys.at(-1)[k].leaveOut, 3)} in ${SPEECH.last}; trend ${VERDICT[t.verdict]}.`;
  const series2 = [
    { name: "Leave-out estimate", type: "line", data: lo, color: 0 },
    ...(state.plugin ? [{ name: "Plug-in estimate", type: "line", data: ys.map((y) => [y.year + 0.5, y[k].plugin]), color: 1, dash: true }] : []),
    { name: "Leave-out with party labels shuffled", type: "line", data: ys.map((y) => [y.year + 0.5, y[k].shuffled]), color: "#8a94a3" },
  ];
  const top = Math.max(...ys.map((y) => (state.plugin ? y[k].plugin : y[k].leaveOut)));
  speechPlot.update({
    title: `Partisanship of speech, Labour and Conservative MPs, ${k === "word" ? "single words" : "two-word phrases"}`,
    subtitle: "Dashed vertical lines: changes of government (May 2010, July 2024).",
    label: "Line chart of the partisanship of Commons speech by year",
    x: { label: "Year", format: (v) => String(Math.floor(v)), domain: [SPEECH.first, SPEECH.last + 1] },
    y: { label: "Chance of guessing the party from one phrase", domain: [0.49, Math.ceil(top * 100) / 100 + 0.01], format: (v) => fmt.num(v, 2) },
    series: series2,
    marks: [{ type: "vline", x: 2010 + 4 / 12, text: "2010" }, { type: "vline", x: 2024 + 6 / 12, text: "2024" }],
  });
  speechTable.replaceChildren(el("details", { class: "d102-all" }, el("summary", { text: "Speakers and phrases counted each year" }),
    el("table", { class: "tbl d102-rt" },
      el("caption", { text: `${k === "word" ? "Single words" : "Two-word phrases"} used by at least two MPs and at least ${SPEECH.minCount} times in the year` }),
      el("thead", {}, el("tr", {}, ["Year", "Labour MPs", "Conservative MPs", "Phrases counted", "Leave-out", "Plug-in", "Shuffled labels"].map((h, i) => el("th", { scope: "col", class: i ? "num" : null, text: h })))),
      el("tbody", {}, ys.map((y) => el("tr", {},
        el("th", { scope: "row", text: String(y.year) }),
        el("td", { class: "num", "data-label": "Labour MPs", text: fmt.int(y[k].lab) }),
        el("td", { class: "num", "data-label": "Conservative MPs", text: fmt.int(y[k].con) }),
        el("td", { class: "num", "data-label": "Phrases counted", text: fmt.int(y[k].phrasesLab + y[k].phrasesCon) }),
        el("td", { class: "num", "data-label": "Leave-out", text: fmt.num(y[k].leaveOut, 3) }),
        el("td", { class: "num", "data-label": "Plug-in", text: fmt.num(y[k].plugin, 3) }),
        el("td", { class: "num", "data-label": "Shuffled labels", text: fmt.num(y[k].shuffled, 3) })))))));
}

resetPeriod();
update();
drawSpeech();
