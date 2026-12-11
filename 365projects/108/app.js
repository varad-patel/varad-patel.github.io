// Day 108: Backsliding Detector. Interface.
import { $, el, fmt, mount, slider, select, segmented, button, numberField, stat, note, chart, debounce, rng } from "../kit/kit.js";
import { DATA } from "./data.js";
import { seriesOf, clip, detect, noise, simulateBatch, SD_FLOOR, FIT_LIMIT } from "./logic.js";

mount();

const MULTS = [0.25, 0.5, 1, 2, 4, 8];
const INDEX = { edi: "Electoral democracy index", ldi: "Liberal democracy index" };
const DEFAULTS = { country: "Chile", index: "edi", model: "level", method: "pelt", mult: 2, minSeg: 1, noiseKind: "vdem" };
const units = [...DATA.countries].sort((a, b) => a.name.localeCompare(b.name));
const unitOf = (name) => DATA.countries.find((c) => c.name === name);
const state = { ...DEFAULTS, from: 1900, to: 2025 };
const signed3 = (v) => fmt.signed(v, 3);
const z2 = (v) => fmt.signed(v, 1);

/* ---------- controls ---------- */
const countrySel = select({ label: "Country", value: state.country, options: units.map((c) => ({ value: c.name, label: `${c.name} (${c.start} to ${c.end})` })), onChange: (v) => { state.country = v; fitYears(true); run(); } });
const indexSeg = segmented({ label: "Index", value: state.index, options: Object.entries(INDEX).map(([value, label]) => ({ value, label })), onChange: (v) => { state.index = v; run(); } });
const fromSlider = slider({ label: "From", min: 1900, max: 2025, step: 1, value: 1900, format: (v) => String(v), onInput: (v) => { state.from = v; runSoon(); } });
const toSlider = slider({ label: "To", min: 1900, max: 2025, step: 1, value: 2025, format: (v) => String(v), onInput: (v) => { state.to = v; runSoon(); } });
const modelSeg = segmented({ label: "What can change at a break", value: state.model, options: [{ value: "level", label: "The level" }, { value: "trend", label: "The level and the trend" }], onChange: (v) => { state.model = v; run(); } });
const methodSeg = segmented({ label: "Search", value: state.method, options: [{ value: "pelt", label: "PELT (exact)" }, { value: "binseg", label: "Binary segmentation" }], onChange: (v) => { state.method = v; run(); } });
const multSlider = slider({ label: "Penalty per shift", min: 0, max: MULTS.length - 1, step: 1, value: state.mult,
  format: (i) => `${fmt.sig(MULTS[i], 2)} × BIC`, hint: "BIC is the Schwarz penalty (k + 1) ln n. A larger penalty asks for stronger evidence before it adds a shift.", onInput: (i) => { state.mult = i; runSoon(); } });
const segSlider = slider({ label: "Shortest segment", min: 1, max: 10, step: 1, value: state.minSeg, format: (v) => `${v} ${v === 1 ? "year" : "years"}`,
  hint: "At one year a single year can stand on its own, such as one split by a coup; a longer minimum forces it in with its neighbours.", onInput: (v) => { state.minSeg = v; runSoon(); } });
const noiseSeg = segmented({ label: "Noise in each year", value: state.noiseKind,
  options: [{ value: "vdem", label: "V-Dem's own standard deviations" }, { value: "series", label: "One estimate from the series" }], onChange: (v) => { state.noiseKind = v; run(); } });
const resetBtn = button("Reset", () => {
  Object.assign(state, DEFAULTS);
  countrySel.value = state.country; indexSeg.value = state.index; modelSeg.value = state.model; methodSeg.value = state.method;
  multSlider.value = state.mult; segSlider.value = state.minSeg; noiseSeg.value = state.noiseKind;
  fitYears(true); run(); countrySel.input.focus();
}, { small: true });

const EXAMPLES = [["Chile", "edi"], ["Portugal", "edi"], ["Greece", "edi"], ["South Korea", "edi"], ["Benin", "ldi"], ["Sweden", "edi"]];
const examples = el("div", { class: "row d108-examples", role: "group", "aria-label": "Examples" },
  el("span", { class: "small muted", text: "Examples:" }),
  EXAMPLES.map(([name, idx]) => button(`${name}, ${idx === "edi" ? "electoral" : "liberal"}`, () => {
    state.country = name; state.index = idx; countrySel.value = name; indexSeg.value = idx; fitYears(true); run();
  }, { small: true })));

/** Keep the year sliders inside the chosen country's span. */
function fitYears(reset) {
  const c = unitOf(state.country);
  for (const s of [fromSlider, toSlider]) { s.input.min = c.start; s.input.max = c.end; }
  if (reset || state.from < c.start || state.from > c.end) state.from = c.start;
  if (reset || state.to > c.end || state.to < c.start) state.to = c.end;
  fromSlider.value = state.from; toSlider.value = state.to;
}

const about = el("p", { class: "small muted d108-source" }, el("strong", { text: "Data. " }),
  `V-Dem Country-Year Dataset v16 (March 2026), CC BY-SA 4.0: the index (v2x_polyarchy or v2x_libdem), its 68% interval (_codelow, _codehigh) and its standard deviation (_sd). Retrieved ${fmt.date(DATA.source.retrieved)}.`);
const controls = el("div", { class: "controls" }, countrySel.el, examples, indexSeg.el, el("div", { class: "grid2 d108-years" }, fromSlider.el, toSlider.el),
  modelSeg.el, methodSeg.el, multSlider.el, segSlider.el, noiseSeg.el, el("div", { class: "row" }, resetBtn), about);

/* ---------- outputs ---------- */
const sCount = stat("Shifts found"), sBig = stat("Largest shift"), sPen = stat("Penalty per shift"), sYears = stat("Years analysed");
const status = el("p", { class: "sr-only", role: "status" });
const message = el("div");
const neutral = note("", el("strong", { text: "What a shift means. " }), "A shift is a statistical statement about the index: the series moved by more than the stated noise and penalty allow. It is not a verdict on any government, and the detector does not know why the index moved.");
const chartBox = el("div");
const agree = el("p", { class: "small" });
const noiseLine = el("p", { class: "small muted" });
const breaksBox = el("div", { class: "d108-tbl", id: "d108-breaks" });
const segBox = el("div", { class: "d108-tbl" });
const segDetails = el("details", { class: "d108-segs" }, el("summary", { text: "Every segment, its fit and the fit check" }), segBox);
const out = el("div", { class: "out" }, el("div", { class: "stats", id: "d108-results" }, sCount.el, sBig.el, sPen.el, sYears.el), status, message, neutral, chartBox, noiseLine, agree, breaksBox, segDetails);
const jump = el("nav", { class: "row d108-jump", "aria-label": "Jump to" }, el("span", { class: "small muted", text: "Jump to:" }),
  [["#d108-results", "results"], ["#d108-breaks", "the shifts"], ["#d108-sim", "test the detector"]].map(([href, text]) => el("a", { href, class: "small", text })));

/* ---------- the simulation check ---------- */
const simCount = select({ label: "Simulated series", value: "400", options: ["100", "400", "1000"].map((v) => ({ value: v, label: fmt.int(Number(v)) })) });
const simSize = slider({ label: "Size of each true shift", min: 0.02, max: 0.3, step: 0.01, value: 0.1, format: (v) => `${fmt.num(v, 2)} index points` });
const simRho = slider({ label: "Correlation of the noise from one year to the next", min: 0, max: 0.9, step: 0.05, value: 0, format: (v) => (v === 0 ? "none (independent)" : `ρ = ${fmt.num(v, 2)}`) });
const simSeed = numberField({ label: "Seed", min: 1, max: 999999999, step: 1, value: 1, hint: "A whole number from 1 to 999,999,999. The same seed and settings always give the same series." });
const simMsg = el("div");
const simProgress = el("p", { class: "small muted d108-progress" });
const simStatus = el("p", { class: "sr-only", role: "status" });
const simOut = el("div", { class: "d108-tbl" });
let simJob = 0;
const simBtn = button("Run the check", () => (simRunning ? stopSim() : startSim()), { primary: true });
let simRunning = false;
const sim = el("section", { class: "panel d108-sim", id: "d108-sim", "aria-labelledby": "d108-sim-h" },
  el("h2", { id: "d108-sim-h", text: "Test the detector on series with known shifts" }),
  el("p", { class: "small", text: "Each simulated series has the same length and the same yearly noise as the series above, and uses the detector's current settings. Half have no shift at all; the other half have two shifts of the chosen size, in either direction, at random years at least five years apart. A found shift counts as right if it is within two years of a true one." }),
  el("div", { class: "grid2 d108-simgrid" }, simCount.el, simSeed.el, simSize.el, simRho.el), simMsg,
  el("div", { class: "row" }, simBtn), simProgress, simStatus, simOut);

$("#app").append(jump, el("div", { class: "tool-grid" }, controls, out), sim);
const plot = chart(chartBox, { series: [], height: 340 });

/* ---------- a table that becomes labelled lines when narrow ---------- */
function listTable({ caption, columns, rows }) {
  return el("table", { class: "tbl d108-rt" },
    el("caption", { text: caption }),
    el("thead", {}, el("tr", {}, columns.map((c) => el("th", { scope: "col", class: c.num ? "num" : null, text: c.label })))),
    el("tbody", {}, rows.map((r) => el("tr", {}, columns.map((c, k) => el(k === 0 ? "th" : "td", { scope: k === 0 ? "row" : null, class: c.num ? "num" : null, "data-label": k === 0 ? null : c.label, text: c.get(r) }))))));
}

const READING = { clear: "Clear of the uncertainty", "independent-only": "Only if errors independent", within: "Within the uncertainty" };
const NOT_FIT = { level: "not level", trend: "not a straight line" };
/** The years of a segment that lie beyond the fit limit, as "1971 +4.3 sd, 1972 +4.1 sd". */
const outsideList = (g) => g.outside.slice(0, 3).map((o) => `${o.year} ${fmt.signed(o.z, 1)} sd`).join(", ") + (g.outside.length > 3 ? ` and ${g.outside.length - 3} more` : "");
const segName = (g) => (g.from === g.to ? String(g.from) : `${g.from} to ${g.to}`);
function readingOf(b, model) {
  if (b.verdict !== "misfit") return READING[b.verdict];
  return b.misfit.map((g) => `Segment ${NOT_FIT[model]}: the series moves inside ${segName(g)} (${outsideList(g)})`).join("; ");
}
function readingKey(model) {
  const fitRule = `"segment ${NOT_FIT[model]}" means the fit check fails for the segment before or after the shift: a year in it lies more than ${FIT_LIMIT} of its own standard deviations from the segment's fitted ${model === "level" ? "level" : "line"}, so the segment's ${model === "level" ? "level" : "line"} is not a fair summary and the shift is not read against the uncertainty.`;
  return el("p", { class: "small muted", text: model === "level"
    ? `Reading: "clear of the uncertainty" means |z| is at least 1.96 even if V-Dem's yearly errors were fully correlated within each segment; "only if errors independent" means it reaches 1.96 only when they are independent; "within the uncertainty" means neither; ${fitRule}`
    : `Reading: "clear of the uncertainty" means the step is at least 1.96 times the standard deviation of the difference between the two years either side of the break; ${fitRule}` });
}

/* ---------- running ---------- */
let current = null;
const runSoon = debounce(() => run(), 120);
function run() {
  const c = unitOf(state.country);
  const full = seriesOf(DATA, c, state.index);
  if (state.from > state.to) {
    message.replaceChildren(note("bad", `"From" (${state.from}) is after "To" (${state.to}). Move one of the sliders.`));
    return clear(`The period is empty: ${state.from} is after ${state.to}.`);
  }
  const s = clip(full, state.from, state.to);
  const mult = MULTS[state.mult];
  const res = detect(s, { model: state.model, method: state.method, mult, minSeg: state.minSeg, noiseKind: state.noiseKind });
  current = { s, res, c };
  if (res.error) {
    message.replaceChildren(note("bad", res.error, " Widen the period or shorten the shortest segment."));
    return clear(res.error, s);
  }
  const gaps = s.years.length - 1 !== s.years.at(-1) - s.years[0];
  message.replaceChildren(...(gaps ? [note("warn", `V-Dem has no value for ${s.years.at(-1) - s.years[0] + 1 - s.years.length} of the years from ${s.years[0]} to ${s.years.at(-1)}; they are skipped, and a segment may span the gap.`)] : []));
  const label = INDEX[state.index];
  const k = res.breaks.length;
  const unread = res.breaks.filter((b) => b.verdict === "misfit").length;
  sCount.set(fmt.int(k), k ? `first in ${res.breaks[0].year}, last in ${res.breaks.at(-1).year}${unread ? `; ${fmt.int(unread)} not read (fit check)` : ""}` : "none at this penalty");
  const big = res.breaks.reduce((b, x) => (!b || Math.abs(x.delta) > Math.abs(b.delta) ? x : b), null);
  sBig.set(big ? signed3(big.delta) : "–", big ? `${state.model === "level" ? "change in level" : "step"} in ${big.year}` : "no shift");
  sPen.set(fmt.num(res.beta, 2), `${fmt.sig(mult, 2)} × (${state.model === "level" ? 1 : 2} + 1) × ln ${res.n}`);
  sYears.set(fmt.int(res.n), `${s.years[0]} to ${s.years.at(-1)}`);

  // Fitted segments, with a gap between them so the line does not join across a break.
  const fitted = [];
  for (const seg of res.segments) {
    for (let i = seg.i0; i < seg.i1; i++) fitted.push([s.years[i], state.model === "level" ? seg.mean : seg.start + seg.slope * (s.years[i] - seg.from)]);
    fitted.push([seg.to + 0.5, null]);
  }
  plot.update({
    title: `${state.country}: ${label}, ${s.years[0]} to ${s.years.at(-1)}`,
    subtitle: k ? `${k} ${k === 1 ? "shift" : "shifts"} found, each marked at the first year of the new segment. The shaded band is V-Dem's 68% interval.` : "No shift found at this penalty. The shaded band is V-Dem's 68% interval.",
    label: `Line chart of ${state.country}'s ${label} by year with V-Dem's 68% interval and the fitted segments`,
    x: { label: "Year", format: (v) => String(Math.round(v)) },
    y: { label: `${label} (0 to 1)`, domain: [0, 1], format: (v) => fmt.num(v, 2) },
    series: [
      { name: "68% interval", type: "range", data: s.years.map((yr, i) => [yr, s.lo[i], s.hi[i]]), color: 0, opacity: 0.18 },
      { name: label, type: "line", data: s.years.map((yr, i) => [yr, s.y[i]]), color: 0 },
      { name: state.model === "level" ? "Fitted levels" : "Fitted trends", type: "line", data: fitted, color: 1, width: 2.5 },
    ],
    marks: res.breaks.map((b) => ({ type: "vline", x: b.year, text: String(b.year) })),
  });

  const sig = [...res.sigma].sort((p, q) => p - q), floored = res.sigma.filter((v) => v <= SD_FLOOR + 1e-12).length;
  noiseLine.textContent = state.noiseKind === "vdem"
    ? `Noise used: V-Dem's standard deviation for each year, median ${fmt.num(sig[Math.floor(sig.length / 2)], 3)}, from ${fmt.num(sig[0], 3)} to ${fmt.num(sig.at(-1), 3)}${floored ? `; ${fmt.int(floored)} ${floored === 1 ? "year is" : "years are"} held at the floor of ${SD_FLOOR}` : ""}.`
    : `Noise used: one value for every year, ${fmt.num(sig[0], 3)}, estimated from the series as 1.4826 × MAD of the yearly changes / √2${floored ? `, held at the floor of ${SD_FLOOR} because most years do not change at all` : ""}.`;
  const otherName = res.other.method === "pelt" ? "PELT" : "Binary segmentation";
  const mine = res.cps.map((i) => s.years[i]), theirs = res.other.cps.map((i) => s.years[i]);
  agree.textContent = mine.join() === theirs.join()
    ? `${otherName} finds the same ${k === 1 ? "year" : "years"} with these settings.`
    : `${otherName} finds ${theirs.length ? theirs.join(", ") : "no shift"}${res.other.method === "pelt" ? `, with a lower penalised cost (${fmt.num(res.other.penalised, 1)} against ${fmt.num(res.penalised, 1)}): binary segmentation is a shortcut that can miss the best split.` : `. PELT's answer has the lowest penalised cost possible (${fmt.num(res.penalised, 1)} against ${fmt.num(res.other.penalised, 1)}).`}`;

  const failing = res.segments.filter((g) => !g.fits);
  const fitNote = failing.length ? note("warn", el("strong", { text: "The fit check fails. " }),
    `${failing.map((g) => `Inside ${segName(g)} the series is ${NOT_FIT[state.model]}: ${outsideList(g)} from the fitted ${state.model === "level" ? "level" : "line"}`).join(". ")}. `,
    `A year more than ${FIT_LIMIT} of its standard deviations away is not noise around one ${state.model === "level" ? "level" : "line"}, so the shifts next to ${failing.length === 1 ? "that segment" : "those segments"} are not read against the uncertainty. `,
    state.minSeg > 1 ? "Lower the shortest segment to let the series split where it moves." : state.model === "level" ? "The level-and-trend model, or a lower penalty, may fit it." : "A lower penalty may split it.") : null;
  if (!k) breaksBox.replaceChildren(...[fitNote, el("p", { class: "small muted", text: "No shift to list. Lower the penalty or the shortest segment to look for smaller ones." })].filter(Boolean));
  else if (state.model === "level") {
    breaksBox.replaceChildren(...[fitNote].filter(Boolean), listTable({
      caption: "Each shift: the mean level of the segment before and after it, and its size against V-Dem's uncertainty",
      columns: [
        { label: "From", get: (b) => String(b.year) },
        { label: "Level before", get: (b) => fmt.num(b.before.mean, 3), num: true },
        { label: "Level after", get: (b) => fmt.num(b.after.mean, 3), num: true },
        { label: "Change", get: (b) => signed3(b.delta), num: true },
        { label: "z if independent", get: (b) => z2(b.zIndep), num: true },
        { label: "z if correlated", get: (b) => z2(b.zCorr), num: true },
        { label: "Reading", get: (b) => readingOf(b, "level") },
      ],
      rows: res.breaks,
    }), readingKey("level"));
  } else {
    breaksBox.replaceChildren(...[fitNote].filter(Boolean), listTable({
      caption: "Each break: the step between the last fitted value before it and the first after, and the trend on either side",
      columns: [
        { label: "From", get: (b) => String(b.year) },
        { label: "Step at the break", get: (b) => signed3(b.delta), num: true },
        { label: "Trend before, per decade", get: (b) => signed3(10 * b.before.slope), num: true },
        { label: "Trend after, per decade", get: (b) => signed3(10 * b.after.slope), num: true },
        { label: "Step against V-Dem's uncertainty (z)", get: (b) => z2(b.zCorr), num: true },
        { label: "Reading", get: (b) => readingOf(b, "trend") },
      ],
      rows: res.breaks,
    }), readingKey("trend"));
  }
  segBox.replaceChildren(listTable({
    caption: `Segments of ${state.country}'s ${label}`,
    columns: [
      { label: "Years", get: (g) => segName(g) },
      { label: "Years of data", get: (g) => fmt.int(g.n), num: true },
      ...(state.model === "level"
        ? [{ label: "Mean level", get: (g) => fmt.num(g.mean, 3), num: true }, { label: "Typical V-Dem sd", get: (g) => fmt.num(g.sdBar, 3), num: true }]
        : [{ label: "Fitted start", get: (g) => fmt.num(g.start, 3), num: true }, { label: "Fitted end", get: (g) => fmt.num(g.end, 3), num: true }, { label: "Trend per decade", get: (g) => signed3(10 * g.slope), num: true }]),
      { label: "Year furthest from the fit", get: (g) => `${g.worst.year}, ${fmt.signed(g.worst.z, 1)} sd` },
      { label: `Fit check (within ${FIT_LIMIT} sd)`, get: (g) => (g.fits ? "passes" : `fails: ${NOT_FIT[state.model]}`) },
    ],
    rows: res.segments,
  }));
  status.textContent = k
    ? `${k} ${k === 1 ? "shift" : "shifts"} in ${state.country}'s ${label} from ${s.years[0]} to ${s.years.at(-1)}: ${res.breaks.map((b) => `${b.year} (${signed3(b.delta)})`).join(", ")}.${unread ? ` ${unread} not read, because the fit check fails for a segment next to ${unread === 1 ? "it" : "them"}.` : ""}`
    : `No shift found in ${state.country}'s ${label} from ${s.years[0]} to ${s.years.at(-1)} at this penalty.`;
  if (simRunning) stopSim();
  if (simOut.childElementCount) { simOut.replaceChildren(); simProgress.textContent = "The detector's settings changed, so the last check no longer applies. Run it again."; }
}

function clear(text, s) {
  current = null;
  for (const st of [sCount, sBig, sPen]) st.set("–", "");
  sYears.set(s ? fmt.int(s.y.length) : "0", "");
  plot.update({ series: [], marks: [], title: "", subtitle: "", empty: "No result for this period" });
  agree.textContent = "";
  noiseLine.textContent = "";
  breaksBox.replaceChildren();
  segBox.replaceChildren();
  status.textContent = text;
}

/* ---------- running the simulation check in slices ---------- */
function startSim() {
  if (!current || current.res.error) { simMsg.replaceChildren(note("bad", "Choose a period with a result above first: the check copies its length and noise.")); return; }
  const seed = simSeed.value;
  if (!Number.isInteger(seed)) { simMsg.replaceChildren(note("bad", "The seed must be a whole number from 1 to 999,999,999.")); simSeed.input.focus(); return; }
  simMsg.replaceChildren();
  const total = Number(simCount.value);
  const settings = { n: current.s.y.length, sigma: noise(current.s, state.noiseKind), model: state.model, method: state.method, mult: MULTS[state.mult], minSeg: state.minSeg, size: simSize.value, rho: simRho.value, breaks: 2 };
  if (settings.n < 2 * Math.max(5, state.minSeg + 2) + 1) { simMsg.replaceChildren(note("bad", "The period is too short to place two shifts at least five years apart. Widen it above.")); return; }
  const r = rng(seed);
  const id = ++simJob;
  simOut.replaceChildren(); // the last result described other settings; do not leave it beside a new run
  simRunning = true;
  simBtn.textContent = "Stop";
  let totals;
  const t0 = performance.now();
  const step = () => {
    if (id !== simJob) return;
    const start = performance.now();
    while (performance.now() - start < 30 && (totals?.series || 0) < total) totals = simulateBatch(r, settings, Math.min(5, total - (totals?.series || 0)), totals);
    simProgress.textContent = `Simulating: ${fmt.int(totals.series)} of ${fmt.int(total)} series.`;
    if (totals.series < total) { setTimeout(step, 0); return; }
    simRunning = false;
    simBtn.textContent = "Run the check";
    simProgress.textContent = `Done: ${fmt.int(total)} series in ${fmt.num((performance.now() - t0) / 1000, 1)} s, seed ${seed}.`;
    showSim(totals, settings, seed);
    simStatus.textContent = `Check finished. A shift was found in ${fmt.int(totals.quietAlarms)} of ${fmt.int(totals.quiet)} series without one, and ${fmt.int(totals.hits)} of ${fmt.int(totals.trueBreaks)} true shifts were found.`;
  };
  simProgress.textContent = `Simulating: 0 of ${fmt.int(total)} series.`;
  setTimeout(step, 0);
}
function stopSim() {
  simJob++;
  simRunning = false;
  simBtn.textContent = "Run the check";
  simProgress.textContent = "Stopped. Run the check again to start over.";
  simStatus.textContent = "Check stopped.";
}
function showSim(t, settings, seed) {
  const pct = (a, b) => (b ? fmt.pct(a / b, 1) : "–");
  simOut.replaceChildren(listTable({
    caption: `${fmt.int(t.series)} simulated series of ${settings.n} years, shifts of ${fmt.num(settings.size, 2)}, ${settings.rho ? `noise correlation ${fmt.num(settings.rho, 2)}` : "independent noise"}, seed ${seed}`,
    columns: [{ label: "Measure", get: (r) => r[0] }, { label: "Result", get: (r) => r[1], num: true }],
    rows: [
      ["Series with no true shift in which the detector finds at least one", `${fmt.int(t.quietAlarms)} of ${fmt.int(t.quiet)} (${pct(t.quietAlarms, t.quiet)})`],
      ["False shifts per series, all series", fmt.num(t.falseBreaks / t.series, 2)],
      ["True shifts found within two years", `${fmt.int(t.hits)} of ${fmt.int(t.trueBreaks)} (${pct(t.hits, t.trueBreaks)})`],
    ],
  }));
  const alarm = t.quietAlarms / t.quiet;
  simOut.append(note(alarm > 0.2 ? "warn" : "", alarm > 0.2
    ? `With these settings the detector reports a shift in ${pct(t.quietAlarms, t.quiet)} of series that have none, so a shift it finds in the real series is weak evidence on its own. Correlated noise is the usual cause: raise the penalty or read only the shifts marked as larger than V-Dem's uncertainty even with fully correlated errors.`
    : `With these settings the detector reports a shift in ${pct(t.quietAlarms, t.quiet)} of series that have none. That holds only if the real noise behaves like the simulated noise.`));
}

fitYears(true);
setTimeout(run, 0);
