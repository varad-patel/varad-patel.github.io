// Day 113: Policy Diffusion Curves. Interface.
import { $, el, fmt, mount, slider, select, segmented, textField, button, stat, note, chart } from "../kit/kit.js";
import { SPID } from "./data.js";
import { decode, eligible, yearsByState, fitPolicySteps, neighbourTestSteps, eventHistorySteps, span } from "./logic.js";

mount();

const D = decode(SPID);
const byId = new Map(D.policies.map((p) => [p.id, p]));
// Sorted once by description (a plain comparison of lower-case text: quick, and the descriptions are plain ASCII).
const SORTED = D.policies.map((p) => ({ p, key: p.description.toLowerCase(), label: `${p.description} (${p.adoptions.length} ${p.adoptions.length === 1 ? "state" : "states"})` }))
  .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
const MAX_SEARCH = 60;
const PRESETS = [
  ["State lotteries", "gambling_lottery_adoptio"],
  ["Old-age assistance (1930s)", "oldagea"],
  ["Seat belt laws", "regulation_mandatory_seatbelt"],
  ["Medical marijuana", "drugs_medical_marijuan"],
  ["Direct primary elections", "dirprim"],
];
// Where each state sits on the tile map (column, row). A layout for reading, not geography: borders come from the data.
const TILES = {
  AK: [0, 0], ME: [10, 0], WI: [5, 1], VT: [9, 1], NH: [10, 1],
  WA: [0, 2], ID: [1, 2], MT: [2, 2], ND: [3, 2], MN: [4, 2], IL: [5, 2], MI: [6, 2], NY: [8, 2], MA: [9, 2],
  OR: [0, 3], NV: [1, 3], WY: [2, 3], SD: [3, 3], IA: [4, 3], IN: [5, 3], OH: [6, 3], PA: [7, 3], NJ: [8, 3], CT: [9, 3], RI: [10, 3],
  CA: [0, 4], UT: [1, 4], CO: [2, 4], NE: [3, 4], MO: [4, 4], KY: [5, 4], WV: [6, 4], VA: [7, 4], MD: [8, 4], DE: [9, 4],
  AZ: [1, 5], NM: [2, 5], KS: [3, 5], AR: [4, 5], TN: [5, 5], NC: [6, 5], SC: [7, 5],
  OK: [3, 6], LA: [4, 6], MS: [5, 6], AL: [6, 6], GA: [7, 6],
  HI: [0, 7], TX: [3, 7], FL: [8, 7],
};

const state = { id: "gambling_lottery_adoptio", topic: "", query: "", ceiling: "free", time: "year", year: null, selected: null };

/* ---------- controls ---------- */
const search = textField({ label: "Find a policy", placeholder: "for example lottery, helmet, compact", hint: `Words in the description, up to ${MAX_SEARCH} characters.`, onInput: (v) => { state.query = v; fillList(); } });
search.input.maxLength = 200; // longer text is refused with a message rather than cut off silently
const searchMsg = el("div", { class: "d113-msg", role: "status" });
const topicSelect = select({ label: "Topic", value: "", options: [{ value: "", label: "All topics" }, ...D.topics.map((t) => ({ value: t, label: t }))], onChange: (v) => { state.topic = v; fillList(); } });
const policySelect = select({ label: "Policy", value: state.id, options: [], onChange: (v) => { if (v) choose(v); } });
const presetRow = el("div", { class: "row d113-presets", role: "group", "aria-label": "Example policies" },
  // Focus stays on the pressed button (moving it to the list forced a layout that cost about 30 ms a click).
  PRESETS.map(([label, id]) => button(label, () => { state.query = ""; search.value = ""; state.topic = ""; topicSelect.value = ""; choose(id); }, { small: true })));
const ceilingSeg = segmented({ label: "Ceiling of the curves", value: "free", options: [{ value: "free", label: "Fitted" }, { value: "all", label: "Every eligible state" }],
  hint: "Fitted: the curves may level off below the number of states. Every eligible state: they must reach all of them.", onChange: (v) => { state.ceiling = v; recompute(); } });
const timeSeg = segmented({ label: "Time in the event-history model", value: "year", options: [{ value: "year", label: "A rate for each year" }, { value: "trend", label: "A smooth trend" }],
  hint: "A rate for each year absorbs anything that hit every state at once, such as a federal law.", onChange: (v) => { state.time = v; recompute(); } });

const controls = el("div", { class: "controls" }, search.el, searchMsg, topicSelect.el, policySelect.el,
  el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Examples" })), presetRow), ceilingSeg.el, timeSeg.el);

/* ---------- outputs ---------- */
const head = el("div", { class: "d113-head" });
const sN = stat("States that adopted");
const sMid = stat("Half-way year (logistic)");
const sSpan = stat("From 10% to 90%");
const sFit = stat("Fit of the two curves");
const status = el("p", { class: "sr-only", role: "status" });
const curveBox = el("div");
const yearlyBox = el("div");
const fitNote = el("div");
const mapSlot = el("div");
const mapDetail = el("div", { class: "d113-detail", "aria-live": "polite" });
const yearSlider = slider({ label: "Map year", min: 1964, max: 2013, step: 1, value: 2013, format: (v) => String(v), onInput: (v) => { state.year = v; drawMap(); } });
const nbBox = el("div", { "aria-live": "polite" });
const nbChartBox = el("div");
const ehBox = el("div", { "aria-live": "polite" });
const progress = el("p", { class: "small muted d113-progress" });
const verdictBox = el("div");

const jump = el("nav", { class: "row d113-jump small", "aria-label": "Jump to a result" },
  el("a", { href: "#d113-h-curve", text: "Curves" }), el("a", { href: "#d113-h-map", text: "Map" }), el("a", { href: "#d113-h-nb", text: "Neighbours" }));
const out = el("div", { class: "out" }, jump, head, el("div", { class: "stats" }, sN.el, sMid.el, sSpan.el, sFit.el), status, progress,
  el("section", { class: "d113-block", "aria-labelledby": "d113-h-curve" }, el("h2", { id: "d113-h-curve", text: "The adoption curve" }), curveBox, fitNote, yearlyBox),
  el("section", { class: "d113-block", "aria-labelledby": "d113-h-map" }, el("h2", { id: "d113-h-map", text: "Where it spread" }), yearSlider.el, mapSlot, mapDetail),
  el("section", { class: "d113-block", "aria-labelledby": "d113-h-nb" }, el("h2", { id: "d113-h-nb", text: "Did states follow their neighbours?" }), nbBox, nbChartBox, ehBox, verdictBox));

$("#app").append(el("div", { class: "tool-grid" }, controls, out));
// Size containment (see the style sheet) keeps a change of policy quick, but a contained list has no height of its own,
// so it gets the height it has without containment, in em so that it follows the text size, measured again once the
// fonts have loaded.
function fixPolicyHeight() {
  const s = policySelect.input;
  s.classList.remove("d113-big");
  s.style.height = "";
  const h = s.getBoundingClientRect().height, fs = parseFloat(getComputedStyle(s).fontSize) || 16;
  if (h > 0) { s.style.height = `${h / fs}em`; s.classList.add("d113-big"); }
}
fixPolicyHeight();
document.fonts?.ready.then(fixPolicyHeight);

const curveChart = chart(curveBox, { height: 300, series: [] });
const yearlyChart = chart(yearlyBox, { height: 220, series: [] });
const nullChart = chart(nbChartBox, { height: 200, series: [] });

/* ---------- the policy list ---------- */
let lastFilter = null;
function fillList() {
  let q = state.query.trim().toLowerCase();
  searchMsg.replaceChildren();
  if (q.length > MAX_SEARCH) {
    searchMsg.replaceChildren(note("bad", `That search is ${fmt.int(q.length)} characters long; use at most ${MAX_SEARCH}. The list ignores it until it is shorter.`));
    q = "";
  }
  const words = q.split(/\s+/).filter(Boolean);
  const filterKey = `${state.topic}|${words.join(" ")}`;
  const present = [...policySelect.input.options].some((o) => o.value === state.id && !o.dataset.extra);
  if (filterKey === lastFilter && present) { policySelect.value = state.id; return; } // the list already fits
  lastFilter = filterKey;
  const hits = SORTED.filter(({ p, key }) => (!state.topic || p.topic === state.topic) && words.every((w) => key.includes(w) || p.id.toLowerCase().includes(w)));
  const list = hits.map((h) => h.p);
  const opts = hits.map(({ p, label }) => { const o = document.createElement("option"); o.value = p.id; o.textContent = label; return o; });
  if (!list.some((p) => p.id === state.id)) {
    const cur = byId.get(state.id);
    opts.unshift(el("option", { value: state.id, text: `${cur.description} (current choice, outside this filter)`, "data-extra": "1" }));
  }
  policySelect.input.replaceChildren(...opts);
  policySelect.value = state.id;
  if (!list.length) searchMsg.replaceChildren(note("warn", "No policy matches. Try fewer or shorter words, or another topic."));
  else if (q || state.topic) searchMsg.replaceChildren(el("p", { class: "small muted", text: `${fmt.int(list.length)} of ${fmt.int(D.policies.length)} policies match.` }));
}

function choose(id) {
  state.id = id;
  fillList();
  state.selected = null;
  state.year = null;
  policySelect.value = id;
  recompute();
}

/* ---------- slicing ---------- */
let job = 0;
function runSliced(gen, onDone) {
  const mine = ++job;
  const step = () => {
    if (mine !== job) return;
    const t0 = performance.now();
    for (;;) {
      const s = gen.next();
      if (s.done) { onDone(s.value); return; }
      if (performance.now() - t0 > 12) break;
    }
    setTimeout(step, 0);
  };
  setTimeout(step, 0);
}

function* everything(policy) {
  const fit = yield* fitPolicySteps(policy, D.states, { ceiling: state.ceiling });
  yield "fitted";
  const nb = yield* neighbourTestSteps(policy, D.states, { perms: 1999, seed: 113 });
  const eh = yield* eventHistorySteps(policy, D.states, { time: state.time });
  return { fit, nb, eh };
}

/* ---------- rendering ---------- */
const yr = (v) => String(Math.round(v));
const pct = (x, d = 0) => fmt.pct(x, d);
const pText = (p, perms) => (p <= 1 / (perms + 1) + 1e-12 ? `below ${fmt.sig(2 / (perms + 1), 1)} (no reshuffle out of ${fmt.int(perms)} gave a gap this large)` : fmt.num(p, 3));

function recompute() {
  const policy = byId.get(state.id);
  const { first, last } = span(policy);
  const pool = eligible(policy, D.states);
  head.replaceChildren(
    el("p", { class: "d113-title", text: policy.description }),
    el("p", { class: "small", text: `${policy.topic}. Recorded adoptions by ${policy.adoptions.length} of the ${pool.length} ${policy.source.noAKHI ? "states the source covers (it leaves out Alaska and Hawaii)" : "states"}, ${first === last ? first : `${first} to ${last}`}.` }),
    el("p", { class: "small muted d113-src", text: `Dates as compiled in SPID v1.2 from: ${policy.source.ref}` }));
  yearSlider.input.min = first - 1;
  yearSlider.input.max = last;
  yearSlider.value = state.year ?? last;
  state.year = yearSlider.value;
  drawMap();
  progress.textContent = "Working: fitting the curves.";
  for (const b of [nbBox, ehBox]) b.setAttribute("aria-busy", "true");
  runSliced(everything(policy), (r) => {
    progress.textContent = "";
    for (const b of [nbBox, ehBox]) b.removeAttribute("aria-busy");
    drawCurves(policy, r.fit);
    drawNeighbours(policy, r.nb);
    drawEventHistory(r.eh);
    drawVerdict(policy, r);
  });
}

function drawCurves(policy, f) {
  const { series, first, last } = f;
  const pts = series.map((s) => [s.year, s.count]);
  sN.set(fmt.int(policy.adoptions.length), `of ${f.pool.length} eligible`);
  if (f.error) {
    sMid.set("–", ""); sSpan.set("–", ""); sFit.set("–", "");
    fitNote.replaceChildren(note("warn", f.error));
    curveChart.update({ title: "Cumulative adoptions", subtitle: "", label: "Cumulative number of states that had adopted", x: { label: "Year", format: yr }, y: { label: "States", zero: true }, series: [{ name: "Adopted", type: "step", data: pts, color: 0 }], marks: [] });
    yearlyChart.update({ title: "Adoptions each year", subtitle: "", x: { label: "Year", format: yr }, y: { label: "States", zero: true }, series: [{ name: "Adoptions", type: "hist", data: series.map((s) => [s.year - 0.5, s.year + 0.5, s.fresh]), color: 0 }], marks: [] });
    status.textContent = `${policy.description}: ${f.error}`;
    return;
  }
  const L = f.logistic, N = f.normal;
  sMid.set(yr(L.t0), L.midAtEdge ? "at the edge of the search range" : `normal curve: ${yr(N.mu)}`);
  sSpan.set(L.steepCap ? "under a year" : `${fmt.num(L.width, 1)} years`, L.steepCap ? "steeper than the tool measures" : `normal curve: ${fmt.num(N.width, 1)} years`);
  sFit.set(`R² ${fmt.num(L.r2, 3)}`, `logistic; normal curve ${fmt.num(N.r2, 3)}`);
  const from = first - 1, to = last;
  const grid = Array.from({ length: Math.max(2, (to - from) * 4 + 1) }, (_, i) => from + i / 4);
  curveChart.update({
    title: "Cumulative number of states that had adopted",
    subtitle: `Steps: the recorded adoptions. Lines: the two fitted curves, ceiling ${state.ceiling === "all" ? "fixed at every eligible state" : `fitted at ${fmt.num(L.K, 1)} (logistic) and ${fmt.num(N.K, 1)} (normal)`}.`,
    label: `Cumulative adoptions of ${policy.description} from ${first} to ${last}, with a logistic curve (half-way in ${yr(L.t0)}) and a cumulative normal curve`,
    x: { label: "Year", format: yr },
    y: { label: "States", zero: true, format: (v) => fmt.int(v) },
    series: [
      { name: "Recorded adoptions", type: "step", data: pts, color: "#8a94a3", width: 2 },
      { name: "Logistic (imitation)", type: "line", data: grid.map((t) => [t, L.at(t)]), color: 0 },
      { name: "Cumulative normal (independent timing)", type: "line", data: grid.map((t) => [t, N.at(t)]), color: 1, dash: true },
    ],
    marks: L.midAtEdge ? [] : [{ type: "vline", x: L.t0, text: `half-way ${yr(L.t0)}` }],
  });
  const inc = series.map((s) => [s.year, L.at(s.year) - L.at(s.year - 1)]);
  yearlyChart.update({
    title: "Adoptions each year",
    subtitle: "Bars: recorded. Line: what the logistic curve implies for each year.",
    label: `Bar chart of the number of states adopting ${policy.description} each year from ${first} to ${last}`,
    x: { label: "Year", format: yr },
    y: { label: "States", zero: true, format: (v) => (Number.isInteger(v) ? fmt.int(v) : fmt.num(v, 1)) },
    series: [
      { name: "Recorded", type: "hist", data: series.map((s) => [s.year - 0.5, s.year + 0.5, s.fresh]), color: "#8a94a3" },
      { name: "Logistic curve", type: "line", data: inc, color: 0 },
    ],
    marks: [],
  });
  const gapR2 = L.r2 - N.r2;
  fitNote.replaceChildren(el("p", { class: "small", text:
    `The logistic curve explains ${pct(L.r2, 1)} of the variation in the cumulative count and the cumulative normal ${pct(N.r2, 1)}. ` +
    (Math.abs(gapR2) < 0.01 ? "The two are within one percentage point of each other, so the shape alone cannot say whether states imitated each other or reached the policy independently. " : `The ${gapR2 > 0 ? "logistic" : "normal"} curve fits better by ${fmt.num(100 * Math.abs(gapR2), 1)} points, which is still weak evidence about the cause. `) +
    `A cumulative count always rises, so high values are easy to get: see the yearly bars for how closely the curve tracks each year. ` +
    `All five starting points of the logistic search ${L.agree === L.starts ? "reached the same best fit" : `did not agree (${L.agree} of ${L.starts} reached the best fit)`}.` }));
  status.textContent = `${policy.description}: ${policy.adoptions.length} states adopted, ${first} to ${last}. Logistic half-way year ${yr(L.t0)}, R squared ${fmt.num(L.r2, 3)}; cumulative normal R squared ${fmt.num(N.r2, 3)}.`;
}

function drawNeighbours(policy, t) {
  if (t.error) {
    nbBox.replaceChildren(note("warn", t.error));
    nullChart.update({ title: "", subtitle: "", series: [], marks: [], empty: "No test for this policy" });
    return;
  }
  nbBox.replaceChildren(
    el("p", { text: `When a state adopted, on average ${pct(t.adopters)} of its neighbours had already adopted. Among all the states still without the policy in those years the average was ${pct(t.atRisk)}: a gap of ${fmt.signed(100 * t.gap, 1)} points.` }),
    el("p", { class: "small", text: `Reshuffling which state got which adoption year (the same years, the same number of adopters, ${fmt.int(t.perms)} times) gives gaps around ${fmt.signed(100 * t.nullMean, 1)} points; 95% of them are below ${fmt.signed(100 * t.null95, 1)}. One-sided p-value: ${pText(t.p, t.perms)}.` }));
  const xs = t.sim;
  const lo = Math.min(...xs, t.gap), hi = Math.max(...xs, t.gap);
  const bins = 30, w = (hi - lo) / bins || 0.01;
  const counts = new Array(bins).fill(0);
  for (const v of xs) counts[Math.min(bins - 1, Math.floor((v - lo) / w))]++;
  nullChart.update({
    title: "Gaps from reshuffled geography",
    subtitle: "Each bar counts reshuffles; the line is the gap actually recorded.",
    label: `Histogram of the neighbour gap in ${t.perms} reshuffles, with the recorded gap of ${fmt.signed(100 * t.gap, 1)} points marked`,
    x: { label: "Gap (percentage points)", format: (v) => fmt.num(100 * v, 0) },
    y: { label: "Reshuffles", zero: true, format: (v) => fmt.int(v) },
    series: [{ name: "Reshuffles", type: "hist", data: counts.map((c, i) => [lo + i * w, lo + (i + 1) * w, c]), color: "#8a94a3" }],
    marks: [{ type: "vline", x: t.gap, text: "recorded" }],
  });
}

function drawEventHistory(e) {
  if (e.error) { ehBox.replaceChildren(note("warn", `Event-history model: ${e.error}`)); return; }
  const verdict = e.orLo > 1 ? "higher, and the 95% interval lies above 1" : e.orHi < 1 ? "lower, and the 95% interval lies below 1" : "not clearly different: the 95% interval includes 1";
  ehBox.replaceChildren(el("div", { class: "panel" },
    el("p", { class: "small", text: `Event-history model (${e.time === "year" ? "a separate rate for each year" : "a smooth trend in time"}), ${fmt.int(e.used)} state-years at risk with ${fmt.int(e.usedEvents)} adoptions${e.time === "year" && e.years != null ? ` in ${fmt.int(e.years)} years that had both adopters and states still waiting` : ""}:` }),
    el("p", { text: `A state whose neighbours had all adopted had ${fmt.sig(e.or, 3)} times the odds of adopting that year of a state whose neighbours had none (95% interval ${fmt.sig(e.orLo, 3)} to ${fmt.sig(e.orHi, 3)}; p ${e.p < 0.001 ? "below 0.001" : `= ${fmt.num(e.p, 3)}`}). The odds were ${verdict}.` })));
}

function drawVerdict(policy, r) {
  const parts = [];
  if (r.fit.error) parts.push("No curve was fitted.");
  if (!r.nb.error) parts.push(r.nb.p < 0.05 ? "Adopters had more neighbours ahead of them than a random reshuffle of the same years usually gives." : "Adopters had no more neighbours ahead of them than a random reshuffle of the same years often gives.");
  if (!r.eh.error) parts.push(r.eh.orLo > 1 ? "The event-history model agrees that a neighbour's adoption went with higher odds of adopting." : "The event-history model finds no clear link with neighbours' adoptions.");
  parts.push("Neighbours share economies, politics and news, so even a clear neighbour effect may be a shared regional cause rather than one state copying another.");
  verdictBox.replaceChildren(note("", el("strong", { text: "Reading the result. " }), parts.join(" ")));
  if (!r.nb.error) status.textContent += ` Neighbour gap ${fmt.signed(100 * r.nb.gap, 1)} points, p ${pText(r.nb.p, r.nb.perms)}.`;
}

/* ---------- the tile map, one tab stop, arrow keys move between states ---------- */
const mapGrid = el("div", { class: "d113-map", role: "group", "aria-label": "Tile map of the states; use the arrow keys to move and Enter to see a state's neighbours" });
const legend = el("div", { class: "d113-legend small" });
mapSlot.append(mapGrid, legend);
const tiles = new Map();
for (const s of D.states) {
  const [c, r] = TILES[s.code];
  const b = el("button", { type: "button", class: "d113-tile", style: { gridColumn: String(c + 1), gridRow: String(r + 1) }, "data-code": s.code, tabindex: "-1", text: s.code });
  b.addEventListener("click", () => { state.selected = state.selected === s.i ? null : s.i; focusTile(s.i); drawMap(); });
  b.addEventListener("keydown", (e) => {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!dir) return;
    e.preventDefault();
    const next = nearestTile(s.code, dir);
    if (next != null) focusTile(next);
  });
  tiles.set(s.i, b);
  mapGrid.append(b);
}
let roving = D.states.find((s) => s.code === "NH").i;
function focusTile(i) {
  roving = i;
  for (const [k, b] of tiles) b.tabIndex = k === i ? 0 : -1;
  tiles.get(i).focus();
}
function nearestTile(code, [dx, dy]) {
  const [x0, y0] = TILES[code];
  let best = null, bd = Infinity;
  for (const s of D.states) {
    const [x, y] = TILES[s.code];
    const ax = (x - x0) * dx + (y - y0) * dy; // distance along the direction
    if (ax <= 0) continue;
    const off = Math.abs((x - x0) * dy) + Math.abs((y - y0) * dx);
    const d = ax + 2 * off;
    if (d < bd) { bd = d; best = s.i; }
  }
  return best;
}

function drawMap() {
  const policy = byId.get(state.id);
  const years = yearsByState(policy, D.states.length);
  const pool = new Set(eligible(policy, D.states));
  const Y = state.year;
  let before = 0, now = 0;
  for (const s of D.states) {
    const b = tiles.get(s.i);
    const y = years[s.i];
    let cls = "wait", what = "had not adopted";
    if (!pool.has(s.i)) { cls = "out"; what = "is not covered by this source"; }
    else if (y != null && y < Y) { cls = "done"; what = `adopted in ${y}`; before++; }
    else if (y === Y) { cls = "now"; what = `adopted in ${y}, this year`; now++; }
    else if (y != null) what = `had not adopted by ${Y} (adopted in ${y})`;
    else what = `had not adopted by ${Y}; no adoption recorded`;
    b.className = `d113-tile ${cls}${state.selected === s.i ? " sel" : ""}`;
    b.setAttribute("aria-label", `${s.code}, ${s.name}: ${what}`);
    b.setAttribute("aria-pressed", state.selected === s.i ? "true" : "false");
    b.tabIndex = s.i === roving ? 0 : -1;
  }
  legend.replaceChildren(...[
    el("span", {}, el("i", { class: "done" }), `Adopted before ${Y} (${before})`),
    el("span", {}, el("i", { class: "now" }), `Adopted in ${Y} (${now})`),
    el("span", {}, el("i", { class: "wait" }), "Not yet, or never recorded"),
    policy.source.noAKHI ? el("span", {}, el("i", { class: "out" }), "Not covered by the source") : null].filter(Boolean));
  const sel = state.selected;
  if (sel == null) { mapDetail.replaceChildren(el("p", { class: "small muted", text: "Choose a state on the map to see when its neighbours adopted." })); return; }
  const s = D.states[sel];
  const y = years[sel];
  const nbs = s.neighbours.map((j) => ({ name: D.states[j].name, y: years[j] }));
  const ahead = y == null ? null : nbs.filter((n) => n.y != null && n.y < y).length;
  mapDetail.replaceChildren(el("div", { class: "panel" },
    el("h3", { text: `${s.name}: ${!pool.has(sel) ? "not covered by this source" : y == null ? "no adoption recorded" : `adopted in ${y}`}` }),
    nbs.length
      ? el("p", { class: "small", text: `Neighbours: ${nbs.map((n) => `${n.name} ${n.y ?? "none recorded"}`).join(", ")}.${ahead == null ? "" : ` ${ahead} of ${nbs.length} had adopted before ${s.name}.`}` })
      : el("p", { class: "small", text: `${s.name} shares no border with another state, so it is left out of the neighbour tests.` })));
}

// Build the long list and run the first analysis in separate tasks, so loading never blocks for long.
setTimeout(() => { fillList(); setTimeout(recompute, 0); }, 0);
