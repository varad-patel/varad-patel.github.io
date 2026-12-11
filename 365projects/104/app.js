// Day 104: Turnout Predictor. Interface.
import { $, el, fmt, mount, select, segmented, slider, checkbox, button, stat, note, chart, bars, palette, stats, debounce } from "../kit/kit.js";
import { TURNOUT } from "./data.js";
import { FEATURES, rowsOf, model, predict, folds, foldStep, summarise, oneAtATime } from "./logic.js";

mount();

const ROWS = rowsOf(TURNOUT);
const BY_CODE = new Map(ROWS.map((r) => [r.code, r]));
const AVERAGE = "";
const pts = (x, d = 1) => `${fmt.num(x * 100, d)}%`;

// Slider ranges: the observed range, widened a little, so a visitor can try a district a bit outside it.
const RANGE = Object.fromEntries(FEATURES.map((f) => {
  const v = ROWS.map((r) => r[f.key]);
  if (f.share) return [f.key, { min: 0, max: Math.min(1, Math.ceil(stats.max(v) * 20 + 1) / 20), lo: stats.min(v), hi: stats.max(v) }];
  return [f.key, { min: 1, max: 4.5, lo: Math.log10(stats.min(v)), hi: Math.log10(stats.max(v)) }]; // log10 density
}));
const mean = (k) => stats.mean(ROWS.map((r) => (k === "density" ? Math.log10(r[k]) : r[k])));
// Opens on the constituency with the lowest turnout in 2024, so the drivers have something to show.
const START = ROWS.reduce((a, b) => (b.turnout < a.turnout ? b : a)).code;
const state = { place: START, keys: FEATURES.map((f) => f.key), x: Object.fromEntries(FEATURES.map((f) => [f.key, mean(f.key)])), scheme: "random" };

/* ---------- controls ---------- */
const placeSel = select({
  label: "Start from a constituency",
  value: START,
  options: [{ value: AVERAGE, label: "The average constituency" }, ...ROWS.map((r) => ({ value: r.code, label: `${r.name} (${r.region})` }))],
  hint: "Loads its Census 2021 figures into the sliders. Then change any of them.",
  onChange: (v) => { state.place = v; load(v); update(); },
});
const sliders = Object.fromEntries(FEATURES.map((f) => {
  const R = RANGE[f.key];
  return [f.key, slider({
    label: f.label, min: R.min, max: R.max, step: "any", value: state.x[f.key],
    format: (v) => (f.share ? pts(v) : `${fmt.int(10 ** v)} per km²`),
    hint: f.detail,
    onInput: (v) => { state.x[f.key] = v; changed(); },
  })];
}));
const changed = debounce(() => update(), 60);
const featureBoxes = FEATURES.map((f) => ({ f, box: checkbox({ label: f.label, checked: true, onChange: () => { refit(); update(); } }) }));
const schemeSeg = segmented({
  label: "Held-out test",
  value: state.scheme,
  options: [{ value: "random", label: "10 random folds" }, { value: "region", label: "One region at a time" }],
  onChange: (v) => { state.scheme = v; evaluate(); update(); },
});
const resetBtn = button("Reset", () => {
  state.place = START; placeSel.value = START;
  for (const b of featureBoxes) b.box.checked = true;
  state.scheme = "random"; schemeSeg.value = "random";
  refit(); load(START); update(); placeSel.input.focus();
}, { small: true });

function load(code) {
  const r = BY_CODE.get(code);
  for (const f of FEATURES) {
    const v = r ? (f.key === "density" ? Math.log10(r[f.key]) : r[f.key]) : mean(f.key);
    state.x[f.key] = v;
    sliders[f.key].value = v;
  }
}

const controls = el("div", { class: "controls" },
  placeSel.el,
  el("div", { class: "field", role: "group", "aria-label": "The district's characteristics" }, el("div", { class: "lab" }, el("span", { text: "The district's characteristics" })), ...FEATURES.map((f) => sliders[f.key].el)),
  el("details", { class: "d104-model" }, el("summary", { text: "Model settings" }),
    el("div", { class: "field", role: "group", "aria-label": "Characteristics in the model" }, el("div", { class: "lab" }, el("span", { text: "Characteristics in the model" })), featureBoxes.map((b) => b.box.el)),
    schemeSeg.el),
  resetBtn);

/* ---------- outputs ---------- */
const sPred = stat("Predicted turnout");
const sRange = stat("Range for a real district");
const sActual = stat("Actual turnout, 2024");
const sTest = stat("Held-out error");
const status = el("p", { class: "sr-only", role: "status" });
const message = el("div");
const driverBox = el("div", { class: "d104-drivers" });
const ameBox = el("div", { class: "d104-rt-box" });
const fitBox = el("div");
const caution = note("warn", el("strong", { text: "Districts, not people. " }), "These are relationships between constituencies. A constituency with more students having lower turnout does not show that students vote less: the non-students around them might. The model cannot say how any individual behaves.");
const out = el("div", { class: "out" },
  el("div", { class: "stats" }, sPred.el, sRange.el, sActual.el, sTest.el), status, message, caution, driverBox,
  el("h2", { class: "d104-h", id: "d104-drivers", text: "The drivers across all 575 constituencies" }), ameBox,
  el("h2", { class: "d104-h", id: "d104-test", text: "How well it predicts constituencies it has not seen" }), fitBox);
// On a narrow screen the tool is long: links to its parts sit above it.
$("#app").append(el("nav", { class: "row d104-jump", "aria-label": "Parts of the tool" }, el("span", { class: "small muted", text: "Jump to:" }), el("a", { href: "#d104-drivers", text: "Drivers" }), el("a", { href: "#d104-test", text: "Held-out test" })));
$("#app").append(el("div", { class: "tool-grid" }, controls, out));
// One row per characteristic, every label visible at any width (a ranking list rather than a bar chart).
const driverSub = el("p", { class: "chart-sub" });
driverBox.append(el("p", { class: "chart-title", text: "What moves this prediction" }), driverSub);
const drivers = bars(driverBox, { items: [], format: (v) => `${fmt.signed(v, 1)} points` });
const fitPlot = chart(fitBox, { series: [], height: 340 });

let M = null, CV = null;
function refit() {
  const keys = featureBoxes.filter((b) => b.box.checked).map((b) => b.f.key);
  state.keys = keys;
  M = model(ROWS, keys);
  for (const f of FEATURES) sliders[f.key].input.disabled = !keys.includes(f.key);
  evaluate();
}
// Cross-validation refits the model once per fold: one fold per task, so the page never stalls.
let cvToken = 0;
function evaluate() {
  CV = null;
  const token = ++cvToken;
  if (!M || M.error) return;
  const foldOf = folds(ROWS, state.scheme), labels = [...new Set(foldOf)], steps = [];
  const next = () => {
    if (token !== cvToken) return;
    steps.push(foldStep(ROWS, M.keys, foldOf, labels[steps.length]));
    if (steps.length < labels.length) setTimeout(next, 0);
    else { CV = summarise(ROWS, steps); update(); }
  };
  setTimeout(next, 0);
}

const label = (k) => FEATURES.find((f) => f.key === k).label;

function update() {
  if (M.error) {
    message.replaceChildren(note("bad", M.error));
    for (const s of [sPred, sRange, sActual, sTest]) s.set("–", "");
    status.textContent = M.error;
    drivers.update([]); driverSub.textContent = ""; ameBox.replaceChildren(); fitPlot.update({ series: [], marks: [], empty: "No model" });
    drawnFor.model = null; drawnFor.fit = null;
    return;
  }
  const x = M.keys.map((k) => state.x[k]);
  const p = predict(x, M.beta, M.V);
  const outside = M.keys.filter((k) => state.x[k] < RANGE[k].lo - 1e-9 || state.x[k] > RANGE[k].hi + 1e-9);
  message.replaceChildren(...(outside.length ? [note("warn", `${outside.map(label).join(", ")} ${outside.length === 1 ? "is" : "are"} outside the range of any constituency in England and Wales. The prediction there is an extrapolation of the fitted curve, not something the data show.`)] : []));
  sPred.set(pts(p.p), `95% interval for the expected value ${pts(p.lo)} to ${pts(p.hi)}`);
  if (CV) {
    const lo = Math.max(0, p.p + CV.q05), hi = Math.min(1, p.p + CV.q95);
    sRange.set(`${fmt.num(lo * 100, 0)}% to ${fmt.num(hi * 100, 0)}%`, "90% of held-out constituencies missed by no more than this");
  } else sRange.set("…", "testing on held-out constituencies");
  const r = BY_CODE.get(state.place);
  const untouched = r && M.keys.every((k) => Math.abs(state.x[k] - (k === "density" ? Math.log10(r[k]) : r[k])) < 1e-9);
  const off = r ? (p.p - r.turnout) * 100 : 0;
  // The fit used every constituency, this one included; the held-out chart below shows its out-of-sample prediction.
  if (r) sActual.set(pts(r.turnout), untouched ? `${r.name}; the model fitted on all ${M.n} predicts ${fmt.num(Math.abs(off), 1)} points too ${off >= 0 ? "high" : "low"}` : `${r.name}, before your changes`);
  else sActual.set("–", "choose a constituency to compare");
  if (CV) sTest.set(`${fmt.num(CV.rmse * 100, 2)} points`, `typical miss (root mean square); guessing the average misses by ${fmt.num(CV.baseRmse * 100, 2)}`);
  else sTest.set("…", "testing on held-out constituencies");
  status.textContent = `Predicted turnout ${pts(p.p)}, interval ${pts(p.lo)} to ${pts(p.hi)}.${r ? ` Actual turnout in ${r.name} in 2024: ${pts(r.turnout)}.` : ""}`;

  // One characteristic at a time against the average constituency.
  const one = oneAtATime(x, M).map((o) => ({ ...o, label: label(o.key) })).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  driverSub.textContent = `Each bar sets one characteristic to this district's value and leaves the rest at the average constituency (predicted turnout ${pts(predict(M.means, M.beta, M.V).p)}). Blue raises the prediction, orange lowers it; the bars need not add up to the total.`;
  drivers.update(one.map((o) => ({ label: o.label, value: o.change * 100, color: o.change >= 0 ? palette[0] : palette[1], title: `${o.label}: ${fmt.signed(o.change * 100, 1)} points` })));

  // The table and the held-out chart change only with the model, the test or the chosen constituency, not with sliders.
  if (drawnFor.model !== M) { drawnFor.model = M; drawAmes(); }
  const fitKey = `${cvToken}|${CV ? "done" : "running"}|${state.place}`;
  if (drawnFor.fit !== fitKey) { drawnFor.fit = fitKey; drawFit(); }
}

const drawnFor = { model: null, fit: null };
function drawAmes() {
  ameBox.replaceChildren(el("table", { class: "tbl d104-rt" },
    el("caption", { text: `Average marginal effects, fractional logit on ${fmt.int(M.n)} constituencies (in-sample R² ${fmt.num(M.r2, 2)})` }),
    el("thead", {}, el("tr", {}, ["Characteristic", "One typical gap (1 SD)", "Effect on turnout", "95% interval"].map((h, i) => el("th", { scope: "col", class: i ? "num" : null, text: h })))),
    el("tbody", {}, M.keys.map((k, j) => {
      const f = FEATURES.find((q) => q.key === k), a = M.ames[j];
      const sd = stats.sd(M.X.map((r) => r[j]));
      const e = a.effect * sd * 100, se = a.se * sd * 100;
      const sig = Math.abs(e) > 1.96 * se;
      return el("tr", {},
        el("th", { scope: "row", text: f.label }),
        el("td", { class: "num", "data-label": "One typical gap (1 SD)", text: f.share ? `${fmt.num(sd * 100, 1)} points` : `density × ${fmt.num(10 ** sd, 1)}` }),
        el("td", { class: "num", "data-label": "Effect on turnout", text: `${fmt.signed(e, 2)} points${sig ? "" : " (interval includes 0)"}` }),
        el("td", { class: "num", "data-label": "95% interval", text: `${fmt.signed(e - 1.96 * se, 2)} to ${fmt.signed(e + 1.96 * se, 2)}` }));
    }))),
    el("p", { class: "small muted", text: "Each effect is the average, over all constituencies, of the change in predicted turnout when one characteristic rises by one standard deviation across constituencies, the others held fixed. Intervals use robust standard errors and the delta method. Correlated characteristics (degrees, health, homeownership) share credit, so a single effect can shrink or flip sign when another is removed: try it under Model settings." }));

}

function drawFit() {
  if (!CV) { fitPlot.update({ series: [], marks: [], empty: "Testing the model on constituencies it has not seen…" }); return; }
  const sel = state.place && BY_CODE.has(state.place) ? ROWS.findIndex((q) => q.code === state.place) : -1;
  const data = ROWS.map((q, i) => ({ x: CV.pred[i] * 100, y: q.turnout * 100, label: q.name }));
  const lo2 = Math.floor(Math.min(...data.map((d) => Math.min(d.x, d.y))) / 5) * 5, hi2 = Math.ceil(Math.max(...data.map((d) => Math.max(d.x, d.y))) / 5) * 5;
  fitPlot.update({
    title: `Held-out predictions against actual turnout, ${state.scheme === "random" ? "10 random folds" : "each region predicted from the others"}`,
    subtitle: `Each dot is a constituency predicted by a model that never saw it. Root mean square error ${fmt.num(CV.rmse * 100, 2)} points (mean absolute ${fmt.num(CV.mae * 100, 2)}); predicting the average turnout of the other folds gives ${fmt.num(CV.baseRmse * 100, 2)}. Out-of-sample R² ${fmt.num(CV.r2, 2)}.`,
    label: "Scatter plot of actual against held-out predicted turnout",
    hover: "point",
    x: { label: "Predicted turnout (%)", domain: [lo2, hi2], format: (v) => fmt.num(v, 0) },
    y: { label: "Actual turnout, 2024 (%)", domain: [lo2, hi2], format: (v) => fmt.num(v, 0) },
    series: [{ name: "Perfect prediction", type: "line", data: [[lo2, lo2], [hi2, hi2]], color: "#16233b", width: 1, dash: true, hover: false }, { name: "Constituencies", type: "scatter", data, color: 0, r: 3 }],
    marks: sel >= 0 ? [{ type: "point", x: data[sel].x, y: data[sel].y, text: data[sel].label }] : [],
    legend: false,
    onClick: ({ point }) => { if (!point?.label) return; const q = ROWS.find((r) => r.name === point.label); if (q) { state.place = q.code; placeSel.value = q.code; load(q.code); update(); } },
  });
}


// Fit first, draw in the next task: the page's first paint is not held up by the charts.
refit();
load(START);
setTimeout(update, 0);
