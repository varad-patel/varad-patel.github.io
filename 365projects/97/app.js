// Day 97: Redistricting Ensemble. Interface.
import { $, el, svgEl, fmt, mount, select, numberField, segmented, button, stat, note, chart, palette, nextFrame } from "../kit/kit.js";
import {
  N, CELLS, K, SIZE, EDGES, VOTE_PRESETS, PLAN_PRESETS, CHAINS, STARTS, check, cutEdges, seats, exact, ensemble, rescore,
  splitRhat, ess, histogramOf, tv, rank,
} from "./logic.js";

mount();

const INK = "#16233b";
// Light tints of the first six palette colours, so ink text on them stays readable.
const tint = (hex, a = 0.3) => { const n = parseInt(hex.slice(1), 16); const mix = (c) => Math.round(255 - (255 - c) * a); return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`; };
const FILL = palette.slice(0, K).map((c) => tint(c));
const SEAT_CATS = Array.from({ length: 2 * K + 1 }, (_, i) => i / 2);
const seatWord = (s) => `${fmt.auto(s)} ${s === 1 ? "seat" : "seats"}`;
// Shares that are not exactly 0 or 1 never print as "0%" or "100%".
const pct = (x) => (x === 0 || x === 1 ? fmt.pct(x, 0) : x < 0.001 ? "under 0.1%" : x > 0.999 ? "over 99.9%" : fmt.pct(x, x < 0.01 || x > 0.99 ? 1 : 0));

const state = {
  votePreset: "city", voteSeed: 1, votes: VOTE_PRESETS[0].make(1),
  plan: Int8Array.from(PLAN_PRESETS[0].plan), brush: 0, focus: 0,
  chain: "recom", perChain: 1000, chainSeed: 1,
  sample: null, scored: null, diag: null, exact: null,
};
let ensembleJob = null, exactJob = null;

/* =============================================================== controls */

const votePick = select({ label: "Party A's vote in each cell", value: "city", options: VOTE_PRESETS.map((p) => ({ value: p.id, label: p.label })), onChange: (v) => { state.votePreset = v; newVotes(); } });
const voteSeed = numberField({ label: "Seed for the votes", min: 1, max: 999999, step: 1, value: 1, hint: "Whole number from 1 to 999,999.", onInput: (v) => { if (Number.isInteger(v)) { state.voteSeed = v; newVotes(); } } });
const voteMsg = el("p", { class: "d97-msg", "aria-live": "polite" });
voteSeed.input.addEventListener("input", () => { voteMsg.textContent = Number.isInteger(voteSeed.value) ? "" : "Enter a whole number from 1 to 999,999."; });

const brush = segmented({ label: "Paint with district", value: "0", options: Array.from({ length: K }, (_, d) => ({ value: String(d), label: String(d + 1) })), onChange: (v) => { state.brush = Number(v); } });
brush.el.classList.add("d97-brush");
const startPick = select({ label: "Start from a map", value: "blocks23", options: PLAN_PRESETS.map((p) => ({ value: p.id, label: p.label })) });
const loadBtn = button("Load this map", () => { state.plan = Int8Array.from(PLAN_PRESETS.find((p) => p.id === startPick.value).plan); planChanged(); }, { small: true });

const chainSeg = segmented({ label: "Markov chain", value: "recom", options: [{ value: "recom", label: "ReCom" }, { value: "swap", label: "Swap, uniform target" }], onChange: (v) => { state.chain = v; } });
const sizePick = select({ label: "Maps recorded per chain (4 chains)", value: "1000", options: [{ value: "250", label: "250 (1,000 maps)" }, { value: "1000", label: "1,000 (4,000 maps)" }, { value: "2500", label: "2,500 (10,000 maps)" }], onChange: (v) => { state.perChain = Number(v); } });
const chainSeed = numberField({ label: "Seed for the chains", min: 1, max: 999999, step: 1, value: 1, hint: "Chain j uses this seed plus j. Same seed, same ensemble.", onInput: (v) => { if (Number.isInteger(v)) state.chainSeed = v; } });
const chainMsg = el("p", { class: "d97-msg", "aria-live": "polite" });
chainSeed.input.addEventListener("input", () => { chainMsg.textContent = Number.isInteger(chainSeed.value) ? "" : "Enter a whole number from 1 to 999,999."; });
const runBtn = button("Run the ensemble", () => runEnsemble(), { primary: true, small: true });
const stopBtn = button("Stop sampling", () => { if (!ensembleJob) return; ensembleJob.stop(); ensembleJob = null; say(); progress.textContent = state.sample ? "Stopped. The results below are from the last finished run." : "Stopped before any ensemble was finished."; }, { small: true });

const controls = el("div", { class: "controls" },
  el("nav", { class: "row d97-jump", "aria-label": "Jump to the results" }, el("a", { href: "#d97-grid", text: "Go to the map" }), el("a", { href: "#d97-rank", text: "Go to the ranking" }), el("a", { href: "#d97-diag", text: "Go to the diagnostics" })),
  votePick.el, el("div", {}, voteSeed.el, voteMsg),
  el("h2", { class: "d97-h", text: "Draw your map" }),
  startPick.el, el("div", { class: "row" }, loadBtn),
  el("h2", { class: "d97-h", text: "Random maps" }),
  chainSeg.el, sizePick.el, el("div", {}, chainSeed.el, chainMsg), el("div", { class: "row" }, runBtn, stopBtn));

/* ================================================================ outputs */

const tYours = stat("Your map"), tEns = stat("Against the ensemble"), tUni = stat("Against all 451,206 maps"), tTree = stat("Against all maps, weighted by spanning trees");
const status = el("p", { class: "sr-only", role: "status" });
const gridBox = el("div", { class: "d97-gridbox", id: "d97-grid" });
const validity = el("div", { class: "d97-valid" });
const extremes = el("div", { class: "row d97-actions" });
const progress = el("p", { class: "small muted d97-progress" });
const seatChartBox = el("div", { id: "d97-rank" });
const shareChartBox = el("div");
const aboutBox = el("div");
const diagBox = el("div", { class: "d97-diag", id: "d97-diag" });
const traceBox = el("div");
const out = el("div", { class: "out" },
  el("div", { class: "stats" }, tYours.el, tEns.el, tUni.el, tTree.el), status,
  el("div", { class: "d97-paint" }, brush.el, el("p", { class: "hint", text: "Pick a district, then click, tap or drag across cells to paint them. From the keyboard: tab to the map, move with the arrow keys, press 1 to 6 to paint the cell with that district, or Space to paint it with the district chosen here." })),
  el("div", { class: "d97-mapwrap" }, gridBox, el("div", { class: "d97-side" }, validity, el("p", { class: "small muted", text: "Each number in a cell is party A's share of the vote there, in per cent; party B has the rest. Every cell has the same population. The small number in the corner is the cell's district; thick lines are district borders." }), extremes)),
  progress, seatChartBox, shareChartBox, aboutBox, diagBox, traceBox);
$("#app").append(el("div", { class: "tool-grid" }, controls, out));

const seatChart = chart(seatChartBox, { series: [], height: 280 });
const shareChart = chart(shareChartBox, { series: [], height: 300 });
const traceChart = chart(traceBox, { series: [], height: 260 });

/* ================================================================ the grid */

const svg = svgEl("svg", { class: "d97-svg", role: "group", "aria-label": "The 6 by 6 map. Arrow keys move between cells; 1 to 6 paint a cell." });
// The cells are the buttons; their numbers are drawn in a separate layer so each button's name is its label alone.
const gCells = svgEl("g"), gLabels = svgEl("g", { "aria-hidden": "true" }), gBorders = svgEl("g", { "aria-hidden": "true" });
svg.append(gCells, gLabels, gBorders);
gridBox.append(svg);
const cellNodes = Array.from({ length: CELLS }, (_, i) => {
  const g = svgEl("g", { class: "d97-cell", role: "button", tabindex: i === 0 ? "0" : "-1" },
    svgEl("rect", { class: "d97-fill" }), svgEl("rect", { class: "d97-ring", fill: "none" }));
  g.addEventListener("keydown", (e) => keyCell(e, i));
  g.addEventListener("focus", () => { state.focus = i; });
  gCells.append(g);
  return g;
});
const labelNodes = Array.from({ length: CELLS }, () => {
  const pair = [svgEl("text", { class: "d97-d" }), svgEl("text", { class: "d97-v", "text-anchor": "middle" })];
  gLabels.append(...pair);
  return pair;
});
let S = 60; // cell size in drawing units
function drawGrid() {
  const w = Math.min(gridBox.clientWidth || 360, 420);
  S = Math.floor((w - 4) / N);
  const W = S * N + 4;
  svg.setAttribute("viewBox", `0 0 ${W} ${W}`);
  svg.setAttribute("width", W);
  svg.setAttribute("height", W);
  const p = state.plan, v = state.votes;
  cellNodes.forEach((g, i) => {
    const r = Math.floor(i / N), c = i % N, x = 2 + c * S, y = 2 + r * S;
    const [fill, ring] = g.children;
    const [dText, vText] = labelNodes[i];
    Object.entries({ x, y, width: S, height: S }).forEach(([k, val]) => { fill.setAttribute(k, val); ring.setAttribute(k, val); });
    fill.setAttribute("fill", FILL[p[i]] || "#fff");
    ring.setAttribute("x", x + 3); ring.setAttribute("y", y + 3); ring.setAttribute("width", S - 6); ring.setAttribute("height", S - 6);
    dText.setAttribute("x", x + 5); dText.setAttribute("y", y + 14); dText.textContent = String(p[i] + 1);
    vText.setAttribute("x", x + S / 2); vText.setAttribute("y", y + S / 2 + 7); vText.textContent = String(v[i]);
    g.setAttribute("aria-label", `Row ${r + 1}, column ${c + 1}: district ${p[i] + 1}, party A ${v[i]}%`);
  });
  const lines = [];
  for (const [a, b] of EDGES) {
    if (p[a] === p[b]) continue;
    const ra = Math.floor(a / N), ca = a % N;
    if (b === a + 1) lines.push(`M${2 + (ca + 1) * S},${2 + ra * S}v${S}`);
    else lines.push(`M${2 + ca * S},${2 + (ra + 1) * S}h${S}`);
  }
  gBorders.replaceChildren(
    svgEl("rect", { x: 2, y: 2, width: N * S, height: N * S, fill: "none", stroke: INK, "stroke-width": 3 }),
    svgEl("path", { d: lines.join(""), stroke: INK, "stroke-width": 3.5, "stroke-linecap": "square", fill: "none" }));
}
function paint(i, d) {
  if (state.plan[i] === d) return false;
  state.plan[i] = d;
  return true;
}
function keyCell(e, i) {
  const r = Math.floor(i / N), c = i % N;
  const move = { ArrowUp: r > 0 ? i - N : i, ArrowDown: r < N - 1 ? i + N : i, ArrowLeft: c > 0 ? i - 1 : i, ArrowRight: c < N - 1 ? i + 1 : i, Home: r * N, End: r * N + N - 1 }[e.key];
  if (move !== undefined) { e.preventDefault(); focusCell(move); return; }
  const digit = /^[1-6]$/.test(e.key) ? Number(e.key) - 1 : null;
  if (digit !== null || e.key === " " || e.key === "Enter") {
    e.preventDefault();
    const d = digit ?? state.brush;
    if (digit !== null) { state.brush = d; brush.value = String(d); }
    if (paint(i, d)) planChanged();
    status.textContent = `Row ${r + 1}, column ${c + 1} is now in district ${d + 1}. ${validityText()}`;
  }
}
function focusCell(i) {
  cellNodes[state.focus].setAttribute("tabindex", "-1");
  state.focus = i;
  cellNodes[i].setAttribute("tabindex", "0");
  cellNodes[i].focus();
}
// Painting by mouse, pen or finger: press on a cell and drag across others.
let painting = false;
const cellAt = (e) => {
  const box = svg.getBoundingClientRect(), scale = (S * N + 4) / box.width;
  const c = Math.floor(((e.clientX - box.left) * scale - 2) / S), r = Math.floor(((e.clientY - box.top) * scale - 2) / S);
  return r >= 0 && r < N && c >= 0 && c < N ? r * N + c : -1;
};
const repaint = nextFrame(() => planChanged(true));
svg.addEventListener("pointerdown", (e) => {
  if (e.button !== undefined && e.button !== 0) return;
  const i = cellAt(e);
  if (i < 0) return;
  e.preventDefault();
  painting = true;
  svg.setPointerCapture(e.pointerId);
  cellNodes[state.focus].setAttribute("tabindex", "-1");
  state.focus = i;
  cellNodes[i].setAttribute("tabindex", "0");
  if (paint(i, state.brush)) repaint();
});
svg.addEventListener("pointermove", (e) => { if (!painting) return; const i = cellAt(e); if (i >= 0 && paint(i, state.brush)) repaint(); });
const endPaint = (e) => { if (!painting) return; painting = false; if (svg.hasPointerCapture?.(e.pointerId)) svg.releasePointerCapture(e.pointerId); planChanged(); status.textContent = validityText(); };
svg.addEventListener("pointerup", endPaint);
svg.addEventListener("pointercancel", endPaint);

/* ================================================================ results */

const share = () => state.votes.reduce((a, b) => a + b, 0) / CELLS;
function validityText() {
  const c = check(state.plan);
  return c.ok ? "The map is valid: six districts of six cells, each in one piece." : `The map is not valid yet. ${c.problems.join(" ")}`;
}

function planChanged(fast = false) {
  drawGrid();
  const c = check(state.plan);
  validity.replaceChildren(note(c.ok ? "good" : "warn", c.ok ? "Valid: six districts of six cells, each in one piece." : el("span", {}, "Not valid yet: ", el("span", { text: c.problems.join(" ") }))));
  if (!fast) refresh();
}

function refresh() {
  const c = check(state.plan);
  const mine = c.ok ? seats(state.plan, state.votes) : null;
  tYours.set(mine ? `${seatWord(mine.seats)} of 6` : "–", mine ? `for party A, with ${fmt.num(share(), 1)}% of the vote; ${cutEdges(state.plan)} cut edges` : "fix the map first");
  // Against the ensemble.
  if (state.scored && mine) {
    const r = rank(mine.seats, state.scored.seats);
    tEns.set(`${pct(r.above)} give A more`, `${pct(r.same)} the same, ${pct(r.below)} fewer, of ${fmt.int(state.scored.seats.length)} ${CHAINS[state.sample.chain].label} maps`);
  } else tEns.set("–", state.scored ? "fix the map first" : "run the ensemble");
  for (const [tile, key, total] of [[tUni, "seatsUniform", "plans"], [tTree, "seatsTree", "treeTotal"]]) {
    if (state.exact && mine) {
      const h = state.exact[key], T = state.exact[total];
      const below = h.slice(0, mine.seats2).reduce((a, b) => a + b, 0) / T, same = h[mine.seats2] / T;
      tile.set(`${pct(1 - below - same)} give A more`, `${pct(same)} the same, ${pct(below)} fewer`);
    } else tile.set("–", state.exact ? "fix the map first" : "counting…");
  }
  drawCharts(mine);
}

function drawCharts(mine) {
  const used = SEAT_CATS.filter((s, i) => Number.isInteger(s) || (state.exact && (state.exact.seatsUniform[i] > 0)) || (state.scored && state.scored.seats.some((x) => x === s)));
  const label = (s) => fmt.auto(s);
  const series = [];
  if (state.scored) { const h = histogramOf([...state.scored.seats], used); const n = state.scored.seats.length; series.push({ name: `Ensemble (${CHAINS[state.sample.chain].label})`, type: "bars", color: 0, data: used.map((s, i) => [label(s), (100 * h[i]) / n]) }); }
  if (state.exact) {
    const e = state.exact;
    series.push({ name: "All maps, counted equally", type: "bars", color: 1, data: used.map((s) => [label(s), (100 * e.seatsUniform[2 * s]) / e.plans]) });
    series.push({ name: "All maps, weighted by spanning trees", type: "bars", color: 2, data: used.map((s) => [label(s), (100 * e.seatsTree[2 * s]) / e.treeTotal]) });
  }
  seatChart.update({
    title: "Seats for party A",
    subtitle: mine ? `The dashed line is your map: ${seatWord(mine.seats)}. A district at exactly 50% counts as half a seat.` : "Draw a valid map to see where it falls.",
    label: "Bar chart of the share of maps giving party A each number of seats",
    x: { type: "band", categories: used.map(label), label: "Seats for A" },
    y: { label: "Share of maps (%)", zero: true, format: (v) => fmt.num(v, 0) },
    series,
    marks: mine ? [{ type: "vline", x: label(mine.seats), text: "your map" }] : [],
    empty: "Working out the distributions…",
  });

  const s2 = [];
  if (state.scored) {
    // Each district rank's shares, sorted once (typed arrays sort numerically).
    const sorted = state.scored.shares.map((col) => Float64Array.from(col).sort());
    const q = (s, p) => { const pos = (s.length - 1) * p, lo = Math.floor(pos); return s[lo] + (s[Math.ceil(pos)] - s[lo]) * (pos - lo); };
    s2.push({ name: "Middle 90% of the ensemble", type: "range", color: 0, data: sorted.map((col, d) => [d + 1, q(col, 0.05), q(col, 0.95)]) });
    s2.push({ name: "Ensemble median", type: "line", color: 0, data: sorted.map((col, d) => [d + 1, q(col, 0.5)]) });
  }
  if (mine) s2.push({ name: "Your map", type: "scatter", color: 1, r: 5, data: mine.shares.map((v, d) => ({ x: d + 1, y: v, label: `District ranked ${d + 1}` })) });
  shareChart.update({
    title: "Party A's share in each district, from its weakest to its strongest",
    subtitle: "A dot far above the band at the top end and below it lower down is the signature of packing; dots pressed just under 50% suggest cracking.",
    label: "Chart of party A's vote share by district rank, the ensemble's middle 90% as a band and your map as dots",
    x: { label: "District, ranked by A's share", domain: [0.7, 6.3], format: (v) => (Number.isInteger(v) ? String(v) : "") },
    y: { label: "A's share (%)", domain: [0, 100], format: (v) => fmt.int(v) },
    series: s2,
    marks: [{ type: "hline", y: 50, text: "50%" }],
    empty: "Run the ensemble",
  });
}

function drawDiagnostics() {
  const smp = state.sample;
  if (!smp) { diagBox.replaceChildren(); aboutBox.replaceChildren(); return; }
  const d = state.diag;
  const fmtR = (x) => (Number.isFinite(x) ? fmt.num(x, 3) : "not defined (no variation)");
  const fmtE = (x) => (Number.isFinite(x.value) ? `${fmt.int(x.value)}${x.capped ? ` or fewer (the autocorrelation was still positive at lag ${x.lag}, the last checked)` : ""}` : "not defined (no variation)");
  const total = smp.checks.maps;
  const rows = [
    ["Maps recorded", `${fmt.int(total)}: 4 chains of ${fmt.int(smp.perChain)}, after discarding the first ${smp.burn} of each`],
    ["Steps taken", `${fmt.int(smp.steps)}${smp.thin > 1 ? `, one map recorded every ${smp.thin} steps` : ", every step recorded"}`],
    [smp.chain === "recom" ? "Steps that found a balanced cut" : "Proposed swaps accepted", `${fmt.pct(smp.accepted / smp.steps, 1)}${smp.chain === "recom" ? `; ${fmt.num(smp.treeTries / smp.steps, 2)} spanning trees drawn per step; ${fmt.int(smp.failed)} ${smp.failed === 1 ? "step" : "steps"} given up after 100 trees` : ""}`],
    ["Different maps among those recorded", fmt.int(smp.distinct)],
    ["Recorded maps checked for balance and contiguity", `${fmt.int(smp.checks.valid)} of ${fmt.int(total)} valid`],
    ["Split R-hat: seats, cut edges", `${fmtR(d.rSeats)}, ${fmtR(d.rCut)}`],
    ["Effective sample size: seats, cut edges", `${fmtE(d.eSeats)}; ${fmtE(d.eCut)}`],
  ];
  if (state.exact) {
    const e = state.exact;
    const hs = histogramOf([...state.scored.seats], SEAT_CATS), hc = histogramOf(smp.cutTrace.flat(), [...Array(61).keys()]);
    rows.push(["Distance from the uniform distribution: seats, cut edges", `${fmt.num(tv(hs, e.seatsUniform), 3)}, ${fmt.num(tv(hc, e.cutUniform), 3)}`]);
    rows.push(["Distance from the spanning tree distribution: seats, cut edges", `${fmt.num(tv(hs, e.seatsTree), 3)}, ${fmt.num(tv(hc, e.cutTree), 3)}`]);
  }
  diagBox.replaceChildren(
    el("h2", { class: "d97-h", text: "Is the chain mixing?" }),
    el("div", { class: "tbl-wrap" }, el("table", { class: "tbl d97-dt" },
      el("caption", { text: `Diagnostics for the ${CHAINS[smp.chain].label} ensemble, chain seed ${smp.seed}` }),
      el("tbody", {}, rows.map(([k, v]) => el("tr", {}, el("th", { scope: "row", text: k }), el("td", { text: v })))))),
    verdictNote(d),
    el("p", { class: "small muted", text: "R-hat near 1 (below about 1.01) says the four chains, started from four different maps, agree; it cannot prove they have explored everything. Distances are total variation, from 0 (identical) to 1 (no overlap), against the exact distributions over all 451,206 maps." }));
  traceChart.update({
    title: "Cut edges along each chain",
    subtitle: "Fewer cut edges means more compact districts. Chains that have mixed wander over the same range.",
    label: "Line chart of the number of cut edges in each recorded map, one line per chain",
    x: { label: "Recorded map", format: (v) => fmt.int(v) },
    y: { label: "Cut edges", domain: [16, 32], format: (v) => fmt.int(v) },
    series: smp.cutTrace.map((c, j) => ({ name: `Chain ${j + 1} (from ${PLAN_PRESETS.find((p) => p.id === STARTS[j]).label.toLowerCase()})`, type: "line", color: j, width: 1, data: c.map((v, k) => [k + 1, v]) })),
  });
  const what = smp.chain === "recom"
    ? "This ensemble comes from ReCom. Its long-run distribution has no exact formula: it approximately favours maps in proportion to the product of the numbers of spanning trees of their districts, which rewards compact districts. Against that distribution a map looks different from how it looks when every valid map counts the same; the bars above show both."
    : "This ensemble comes from the swap chain, whose long-run distribution is exactly uniform over the 451,206 valid maps: every map counts the same, however straggly. That is a choice, not a neutral default; ReCom's distribution, which favours compact districts, is another.";
  aboutBox.replaceChildren(note("", el("strong", { text: "What the ensemble is. " }), what));
}

// A computed verdict on the two R-hats: both defined and at most 1.01, or not.
function verdictNote(d) {
  const r = [d.rSeats, d.rCut];
  if (r.some((x) => !Number.isFinite(x))) return note("warn", "One statistic never varied within a chain, so its R-hat is not defined. The chains may be stuck; try another seed or longer chains.");
  const worst = Math.max(...r);
  return worst <= 1.01
    ? note("good", `Both R-hats are at most 1.01 (the larger is ${fmt.num(worst, 3)}): the four chains agree on these statistics.`)
    : note("warn", `The larger R-hat is ${fmt.num(worst, 3)}, above 1.01: the chains have not yet agreed. Record more maps per chain before relying on the ranking.`);
}

function updateExtremes() {
  // If one of these buttons has focus when a new ensemble replaces them, the new button in its place gets it.
  const had = [...extremes.children].indexOf(document.activeElement);
  extremes.replaceChildren();
  if (!state.scored) return;
  const s = state.scored.seats;
  let hi = 0, lo = 0;
  for (let i = 1; i < s.length; i++) { if (s[i] > s[hi]) hi = i; if (s[i] < s[lo]) lo = i; }
  const load = (i, what) => { state.plan = Int8Array.from(state.sample.plans.subarray(i * CELLS, (i + 1) * CELLS)); planChanged(); status.textContent = `Loaded the sampled map with ${what}. ${validityText()}`; cellNodes[state.focus].focus(); };
  extremes.append(
    button(`Load a sampled map giving A the most seats (${fmt.auto(s[hi])})`, () => load(hi, `the most seats for A, ${fmt.auto(s[hi])}`), { small: true }),
    button(`Load one giving A the fewest (${fmt.auto(s[lo])})`, () => load(lo, `the fewest seats for A, ${fmt.auto(s[lo])}`), { small: true }));
  if (had >= 0) extremes.children[had]?.focus();
}

/* ================================================================ long work, in slices */

function slices(gen, onProgress, onDone) {
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    const t0 = performance.now();
    let r;
    do r = gen.next(); while (!r.done && performance.now() - t0 < 25);
    if (r.done) onDone(r.value); else { onProgress(r.value); setTimeout(tick, 0); }
  };
  setTimeout(tick, 0);
  return { stop() { stopped = true; } };
}
const say = () => { progress.textContent = [ensembleJob?.text, exactJob?.text].filter(Boolean).join(" "); };

function runEnsemble() {
  if (!Number.isInteger(chainSeed.value)) { chainMsg.textContent = "Enter a whole number from 1 to 999,999 for the seed first."; chainSeed.input.focus(); return; }
  ensembleJob?.stop();
  const opts = { chain: state.chain, seed: state.chainSeed, perChain: state.perChain, burn: 100 };
  const job = { text: "Sampling maps…" };
  ensembleJob = job;
  say();
  Object.assign(job, slices(ensemble(opts), (p) => { job.text = `Sampling maps: ${fmt.pct(p, 0)}.`; say(); }, (smp) => {
    state.sample = smp;
    scoreAndDiagnose();
    ensembleJob = null; say();
    status.textContent = `Ensemble ready: ${fmt.int(smp.checks.maps)} maps from ${CHAINS[smp.chain].label}, all ${smp.checks.valid === smp.checks.maps ? "valid" : "checked"}. ${tEns.el.querySelector(".v").textContent}.`;
  }));
}
function scoreAndDiagnose() {
  const smp = state.sample;
  if (!smp) return;
  state.scored = rescore(smp, state.votes);
  state.diag = { rSeats: splitRhat(state.scored.byChain), rCut: splitRhat(smp.cutTrace), eSeats: ess(state.scored.byChain), eCut: ess(smp.cutTrace) };
  updateExtremes();
  refresh();
  // The diagnostics table and trace chart are drawn in the next task, so neither blocks the page for long.
  const smpNow = smp;
  setTimeout(() => { if (state.sample === smpNow) drawDiagnostics(); }, 0);
}
function runExact() {
  exactJob?.stop();
  const job = { text: "Counting every valid map…" };
  exactJob = job;
  say();
  let n = 0;
  Object.assign(job, slices(exact(state.votes), () => { n++; job.text = `Counting every valid map (${fmt.int(n * 2000)} partial maps checked)…`; say(); }, (ex) => {
    state.exact = ex;
    exactJob = null; say();
    refresh();
    drawDiagnostics();
  }));
}
function newVotes() {
  const p = VOTE_PRESETS.find((q) => q.id === state.votePreset);
  state.votes = p.make(state.voteSeed);
  state.exact = null;
  planChanged(true);
  if (state.sample) { state.scored = rescore(state.sample, state.votes); state.diag = { ...state.diag, rSeats: splitRhat(state.scored.byChain), eSeats: ess(state.scored.byChain) }; updateExtremes(); }
  refresh();
  drawDiagnostics();
  runExact();
}

new ResizeObserver(nextFrame(drawGrid)).observe(gridBox);
planChanged();
runEnsemble();
runExact();
