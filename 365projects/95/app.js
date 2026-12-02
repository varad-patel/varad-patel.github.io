// Day 95: Median Voter Model. Interface.
import { $, el, svgEl, fmt, clamp, mount, slider, numberField, select, segmented, checkbox, button, stat, note, chart, palette, reducedMotion, nextFrame } from "../kit/kit.js";
import {
  LINE, PLANE, LINE_PRESETS, PLANE_PRESETS, planePreset, median, tally, bestResponse, checkEquilibrium, compete, equilibriaTwo,
  threeTable, equilibriaThree, entrantReply, entryEquilibria, entryBestResponse, competeEntry, planeVotes, compare, planeCore, winSet, planeBestResponse, agenda,
} from "./logic.js";

mount();

const NAMES = ["A", "B", "C"];
const INK = "#16233b";
const RANDOM_LINE = new Set(["centre", "camps", "skew"]);
const num = (v) => (Number.isInteger(v) ? fmt.int(v) : fmt.auto(v));
const votesWord = (v) => `${num(v)} ${v === 1 ? "vote" : "votes"}`;
const pt = (p) => `(${num(p.x)}, ${num(p.y)})`;
const andList = (a) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : String(a[0]));
// "24, 26 to 74, 76" from a sorted list of whole numbers.
function ranges(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    out.push(j - i >= 2 ? `${list[i]} to ${list[j]}` : j > i ? `${list[i]}, ${list[j]}` : `${list[i]}`);
    i = j;
  }
  return out.join(", ");
}

const state = {
  space: "line",
  line: { preset: "centre", seed: 1, voters: [], selected: 0, parties: [20, 80, 50], k: 2, entry: false, turnout: "all", d: 15, objective: "votes" },
  plane: { preset: "pentagon", seed: 1, voters: [], selected: 0, parties: [{ x: 35, y: 40 }, { x: 65, y: 60 }], target: { x: 95, y: 5 }, shade: true, path: null, trail: null },
};
state.line.voters = LINE_PRESETS[0].make(1);
state.plane.voters = planePreset("pentagon");
let job = null; // the long computation or animation in progress: { stop() }
const stopJob = () => { if (job) { job.stop(); job = null; } };

/* =============================================================== controls */

const spaceSeg = segmented({
  label: "Policy space", value: "line",
  options: [{ value: "line", label: "A line" }, { value: "plane", label: "A plane" }],
  onChange: (v) => { stopJob(); state.space = v; render(); },
});

// The line
const lPreset = select({ label: "Voters", value: "centre", options: LINE_PRESETS.map((p) => ({ value: p.id, label: p.label })), onChange: (v) => { state.line.preset = v; newLineVoters(); } });
const lSeed = numberField({ label: "Seed for the random draw", min: 1, max: 999999, step: 1, value: 1, hint: "Whole number from 1 to 999,999. The same seed gives the same voters.", onInput: (v) => { if (Number.isInteger(v)) { state.line.seed = v; newLineVoters(); } } });
const lSeedMsg = el("p", { class: "d95-msg", "aria-live": "polite" });
lSeed.input.addEventListener("input", () => { const v = lSeed.value; lSeedMsg.textContent = Number.isInteger(v) ? "" : "Enter a whole number from 1 to 999,999."; });
const lPick = select({ label: "Selected voter", options: [], onChange: (v) => { state.line.selected = Number(v); syncLineVoterControls(); drawLine(); } });
const lPos = slider({ label: "Where the selected voter stands", min: 0, max: 100, step: 1, value: 50, onInput: (v) => { const L = state.line; if (!L.voters.length) return; L.voters[L.selected] = v; lineChanged(true); } });
const lAdd = button("Add a voter", () => { const L = state.line; if (L.voters.length >= LINE.maxVoters) return say(`The line holds at most ${LINE.maxVoters} voters.`, true); L.voters.push(50); L.selected = L.voters.length - 1; lineChanged(); lPos.input.focus(); }, { small: true });
const lRemove = button("Remove the selected voter", () => { const L = state.line; if (L.voters.length <= 1) return say("At least one voter is needed.", true); L.voters.splice(L.selected, 1); L.selected = Math.min(L.selected, L.voters.length - 1); lineChanged(); lPick.input.focus(); }, { small: true });
const lMsg = el("p", { class: "d95-msg", role: "alert" });
const lK = segmented({ label: "Parties", value: "2", options: [{ value: "2", label: "Two" }, { value: "3", label: "Three" }], onChange: (v) => { stopJob(); state.line.k = Number(v); if (state.line.k === 3) state.line.entry = false; lEntry.checked = state.line.entry; clearResults(); lineChanged(); } });
const lEntry = checkbox({ label: "A third party, C, may enter after A and B have chosen", onChange: (on) => { stopJob(); state.line.entry = on; clearResults(); lineChanged(); } });
const lTurnout = segmented({
  label: "Who votes", value: "all",
  options: [{ value: "all", label: "Everyone" }, { value: "alienation", label: "Not if every party is far away" }, { value: "indifference", label: "Not if the two nearest look alike" }],
  onChange: (v) => { stopJob(); state.line.turnout = v; clearResults(); lineChanged(); },
});
const lD = slider({ label: "Threshold", min: 0, max: 50, step: 1, value: 15, format: (v) => `${v} points`, onInput: (v) => { state.line.d = v; clearResults(); lineChanged(); } });
const lObjective = segmented({
  label: "Each party wants", value: "votes",
  options: [{ value: "votes", label: "As many votes as it can get" }, { value: "lead", label: "The biggest lead over its strongest rival" }],
  onChange: (v) => { stopJob(); state.line.objective = v; clearResults(); lineChanged(); },
});
const lineControls = el("div", { class: "d95-group", role: "group", "aria-label": "Settings for the line" },
  lPreset.el, el("div", { class: "d95-seed" }, lSeed.el, lSeedMsg),
  el("p", { class: "hint", text: "Drag a voter or a party along the line, or tap the line to add a voter there. From the keyboard, pick a voter below and use the slider, or tab to a party and use the arrow keys." }),
  lPick.el, lPos.el, el("div", { class: "row" }, lAdd, lRemove), lMsg,
  lK.el, lEntry.el, lTurnout.el, lD.el, lObjective.el);

// The plane
const pPreset = select({ label: "Voters", value: "pentagon", options: PLANE_PRESETS.map((p) => ({ value: p.id, label: p.label })), onChange: (v) => { state.plane.preset = v; newPlaneVoters(); } });
const pSeed = numberField({ label: "Seed for the random draw", min: 1, max: 999999, step: 1, value: 1, hint: "Whole number from 1 to 999,999.", onInput: (v) => { if (Number.isInteger(v)) { state.plane.seed = v; newPlaneVoters(); } } });
const pSeedMsg = el("p", { class: "d95-msg", "aria-live": "polite" });
pSeed.input.addEventListener("input", () => { const v = pSeed.value; pSeedMsg.textContent = Number.isInteger(v) ? "" : "Enter a whole number from 1 to 999,999."; });
const pPick = select({ label: "Selected voter", options: [], onChange: (v) => { state.plane.selected = Number(v); syncPlaneVoterControls(); drawPlane(); } });
const pX = slider({ label: "Selected voter: across", min: 0, max: 100, step: 1, value: 50, onInput: (v) => { const P = state.plane; if (!P.voters.length) return; P.voters[P.selected].x = v; planeChanged(true); } });
const pY = slider({ label: "Selected voter: up", min: 0, max: 100, step: 1, value: 50, onInput: (v) => { const P = state.plane; if (!P.voters.length) return; P.voters[P.selected].y = v; planeChanged(true); } });
const pAdd = button("Add a voter", () => { const P = state.plane; if (P.voters.length >= PLANE.maxVoters) return say(`The plane holds at most ${PLANE.maxVoters} voters, so that the exact search for a core stays quick.`, true); P.voters.push({ x: 50, y: 50 }); P.selected = P.voters.length - 1; planeChanged(); pX.input.focus(); }, { small: true });
const pRemove = button("Remove the selected voter", () => { const P = state.plane; if (P.voters.length <= 1) return say("At least one voter is needed.", true); P.voters.splice(P.selected, 1); P.selected = Math.min(P.selected, P.voters.length - 1); planeChanged(); pPick.input.focus(); }, { small: true });
const pMsg = el("p", { class: "d95-msg", role: "alert" });
const pShade = checkbox({ label: "Shade the points that beat A", checked: true, onChange: (on) => { state.plane.shade = on; drawPlane(); } });
const planeControls = el("div", { class: "d95-group", role: "group", "aria-label": "Settings for the plane" },
  pPreset.el, el("div", { class: "d95-seed" }, pSeed.el, pSeedMsg),
  el("p", { class: "hint", text: "Drag a voter, a party or the target T, or tap empty space to add a voter. From the keyboard, tab to a party or T and use the arrow keys (Shift moves 10), or pick a voter below and use the sliders." }),
  pPick.el, pX.el, pY.el, el("div", { class: "row" }, pAdd, pRemove), pMsg, pShade.el);

const jump = el("nav", { class: "row d95-jump", "aria-label": "Jump to the results" },
  el("a", { href: "#d95-figure", text: "Go to the picture" }), el("a", { href: "#d95-results", text: "Go to the results" }));
const controls = el("div", { class: "controls" }, jump, spaceSeg.el, lineControls, planeControls);

/* ================================================================ outputs */

const tiles = [stat("Party A"), stat("Party B"), stat("Party C"), stat("Stayed at home"), stat("Median voter")];
const pTiles = [stat("Party A"), stat("Party B"), stat("Majority core"), stat("Points that beat A")];
const status = el("p", { class: "sr-only", role: "status" });
const verdict = el("div", { class: "d95-verdict" });
const figure = el("div", { class: "d95-figure", id: "d95-figure" });
const figNote = el("p", { class: "small muted d95-fignote" });
const lineButtons = el("div", { class: "row d95-actions" });
const planeButtons = el("div", { class: "row d95-actions" });
const results = el("div", { class: "d95-results", id: "d95-results" });
const progressBox = el("p", { class: "small muted d95-progress" });
const progress = (text) => { progressBox.textContent = text; };
const chartBox = el("div");
const out = el("div", { class: "out" },
  el("div", { class: "stats d95-stats" }, tiles.map((t) => t.el)),
  el("div", { class: "stats d95-pstats" }, pTiles.map((t) => t.el)),
  status, figure, figNote, verdict, lineButtons, planeButtons, progressBox, results, chartBox);
$("#app").append(el("div", { class: "tool-grid" }, controls, out));
const trail = chart(chartBox, { series: [], height: 260 });
chartBox.hidden = true;

let quiet = 0;
function say(text, bad = false) {
  status.textContent = text;
  const box = state.space === "line" ? lMsg : pMsg;
  box.textContent = bad ? text : "";
  clearTimeout(quiet);
  if (bad) quiet = setTimeout(() => { box.textContent = ""; }, 6000);
}
const announce = (() => { let t; return (text) => { clearTimeout(t); t = setTimeout(() => { status.textContent = text; }, 450); }; })();

/* =================================================================== the line */

const lineSvg = svgEl("svg", { class: "d95-svg", role: "group", "aria-label": "The policy line from 0 to 100 with the voters and the parties" });
const gTrack = svgEl("g"), gRegions = svgEl("g", { "aria-hidden": "true" }), gMarks = svgEl("g", { "aria-hidden": "true" }), gVoters = svgEl("g", { "aria-hidden": "true" }), gParties = svgEl("g");
lineSvg.append(gTrack, gRegions, gMarks, gVoters, gParties);
let LG = { W: 600, H: 200, m: 22 };
const lx = (v) => LG.m + (v / 100) * (LG.W - 2 * LG.m);
const lvalue = (clientX) => { const r = lineSvg.getBoundingClientRect(); const px = ((clientX - r.left) * LG.W) / r.width; return clamp(Math.round(((px - LG.m) / (LG.W - 2 * LG.m)) * 100), 0, 100); };

const partyMarks = NAMES.map((name, i) => {
  const g = svgEl("g", { class: "d95-party d95-drag", tabindex: "0", role: "slider", "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": `Party ${name}'s position` },
    svgEl("line", { class: "d95-stem", y1: 0, y2: 0, stroke: palette[i], "stroke-width": 2 }),
    svgEl("circle", { class: "d95-ring", r: 17, fill: "none" }),
    svgEl("circle", { r: 13, fill: "#fff", stroke: palette[i], "stroke-width": 4 }),
    svgEl("text", { class: "d95-letter", "text-anchor": "middle", dy: "0.35em" }, name));
  g.addEventListener("pointerdown", (e) => startDrag(e, { kind: "party", i }));
  g.addEventListener("keydown", (e) => {
    const L = state.line;
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    const to = e.key === "Home" ? 0 : e.key === "End" ? 100 : step != null ? clamp(L.parties[i] + step, 0, 100) : null;
    if (to == null) return;
    e.preventDefault();
    stopJob();
    L.parties[i] = to;
    lineChanged(true);
    announce(lineSummary());
  });
  gParties.append(g);
  return g;
});

let drag = null;
function startDrag(e, what) {
  if (e.button !== undefined && e.button !== 0) return;
  e.preventDefault();
  stopJob();
  const svg = state.space === "line" ? lineSvg : planeSvg;
  drag = what;
  svg.setPointerCapture(e.pointerId);
  if (what.kind === "voter") { if (state.space === "line") { state.line.selected = what.i; syncLineVoterControls(); } else { state.plane.selected = what.i; syncPlaneVoterControls(); } }
  moveDrag(e);
}
const frame = nextFrame(() => { if (state.space === "line") lineChanged(true); else planeChanged(true); });
function moveDrag(e) {
  if (!drag) return;
  if (state.space === "line") {
    const v = lvalue(e.clientX);
    if (drag.kind === "party") state.line.parties[drag.i] = v; else state.line.voters[drag.i] = v;
  } else {
    const p = pvalue(e.clientX, e.clientY);
    if (drag.kind === "party") state.plane.parties[drag.i] = p;
    else if (drag.kind === "target") state.plane.target = p;
    else state.plane.voters[drag.i] = p;
  }
  frame();
}
function endDrag(e) {
  if (!drag) return;
  const svg = state.space === "line" ? lineSvg : planeSvg;
  if (svg.hasPointerCapture?.(e.pointerId)) svg.releasePointerCapture(e.pointerId);
  const was = drag;
  drag = null;
  if (state.space === "line") { lineChanged(); status.textContent = lineSummary(); }
  else { if (was.kind !== "party") state.plane.path = null; planeChanged(); status.textContent = planeSummary(); }
}
for (const svg of [lineSvg]) { svg.addEventListener("pointermove", moveDrag); svg.addEventListener("pointerup", endDrag); svg.addEventListener("pointercancel", endDrag); }

function lineOpts() {
  const L = state.line;
  return { turnout: { mode: L.turnout, d: L.d }, objective: L.objective };
}
const lineParties = () => state.line.parties.slice(0, state.line.k);

function drawLine() {
  const L = state.line;
  const W = Math.max(280, figure.clientWidth || 600);
  const counts = new Map();
  let tallest = 1;
  for (const v of L.voters) { const c = (counts.get(v) || 0) + 1; counts.set(v, c); tallest = Math.max(tallest, c); }
  const gap = tallest > 18 ? Math.max(2.5, 126 / tallest) : 7;
  const H = Math.round(132 + Math.min(tallest, 60) * gap + 28);
  LG = { W, H, m: 24, axis: 92 };
  figNote.textContent = "";
  lineSvg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  lineSvg.setAttribute("height", H);

  // Track: a wide invisible strip that adds a voter when clicked or tapped.
  gTrack.replaceChildren(
    svgEl("rect", { class: "d95-track", x: 0, y: LG.axis - 30, width: W, height: H - LG.axis + 30, fill: "transparent" }),
    svgEl("line", { x1: lx(0), x2: lx(100), y1: LG.axis, y2: LG.axis, stroke: INK, "stroke-width": 1.5 }),
    ...[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].flatMap((t) => [
      svgEl("line", { x1: lx(t), x2: lx(t), y1: LG.axis, y2: LG.axis + 5, stroke: INK }),
      (W > 420 || t % 20 === 0) ? svgEl("text", { class: "d95-tick", x: lx(t), y: LG.axis + 18, "text-anchor": "middle" }, String(t)) : null,
    ]).filter(Boolean));

  // Who wins the voters at each point (a band above the line), from the same rules as the count.
  const parties = lineParties();
  const opts = lineOpts();
  const owner = [];
  for (let v = 0; v <= 100; v++) {
    const ds = parties.map((p) => Math.abs(p - v));
    const best = Math.min(...ds), tied = ds.map((d, j) => (d === best ? j : -1)).filter((j) => j >= 0);
    const sorted = [...ds].sort((a, b) => a - b);
    const away = (opts.turnout.mode === "alienation" && best > opts.turnout.d) || (opts.turnout.mode === "indifference" && (sorted[1] ?? Infinity) - best < opts.turnout.d);
    owner.push(away ? "away" : tied.length > 1 ? "tie" : tied[0]);
  }
  const bands = [];
  for (let v = 0; v <= 100;) {
    let w = v; while (w + 1 <= 100 && owner[w + 1] === owner[v]) w++;
    const fill = owner[v] === "away" ? "#c9d1cb" : owner[v] === "tie" ? "#8a94a3" : palette[owner[v]];
    bands.push(svgEl("rect", { x: lx(Math.max(0, v - 0.5)), y: LG.axis - 10, width: lx(Math.min(100, w + 0.5)) - lx(Math.max(0, v - 0.5)), height: 9, fill, opacity: owner[v] === "away" ? 1 : 0.55 }));
    v = w + 1;
  }
  gRegions.replaceChildren(...bands);

  // Median.
  const m = median(L.voters);
  const marks = [];
  if (m) {
    for (const x of new Set([m.lo, m.hi])) marks.push(svgEl("line", { x1: lx(x), x2: lx(x), y1: LG.axis - 12, y2: H - 22, stroke: INK, "stroke-dasharray": "3 3", opacity: 0.7 }));
    marks.push(svgEl("text", { class: "d95-tick", x: clamp(lx((m.lo + m.hi) / 2), 40, W - 40), y: H - 8, "text-anchor": "middle" }, m.lo === m.hi ? `median ${m.lo}` : `median ${m.lo} to ${m.hi}`));
  }
  // Where an entrant would go.
  const reply = entryReply();
  if (reply) for (const c of reply.positions) marks.push(svgEl("line", { x1: lx(c), x2: lx(c), y1: LG.axis - 22, y2: LG.axis - 12, stroke: palette[2], "stroke-width": 2 }));
  gMarks.replaceChildren(...marks);

  // Voters as stacked dots below the line.
  const seen = new Map();
  gVoters.replaceChildren(...L.voters.map((v, i) => {
    const k = seen.get(v) || 0; seen.set(v, k + 1);
    const cy = LG.axis + 32 + Math.min(k, 60) * gap;
    const sel = i === L.selected;
    const dot = svgEl("g", { class: "d95-voter d95-drag" },
      svgEl("circle", { cx: lx(v), cy, r: Math.max(3.5, Math.min(7, gap)), fill: "transparent" }),
      svgEl("circle", { cx: lx(v), cy, r: sel ? 5 : 3.4, fill: sel ? "#fff" : INK, stroke: INK, "stroke-width": sel ? 2.5 : 0 }));
    dot.addEventListener("pointerdown", (e) => startDrag(e, { kind: "voter", i }));
    return dot;
  }));

  partyMarks.forEach((g, i) => {
    const on = i < L.k;
    g.style.display = on ? "" : "none";
    g.setAttribute("tabindex", on ? "0" : "-1");
    if (!on) return;
    const x = lx(L.parties[i]);
    // Parties at the same point are drawn side by side so each can still be grabbed.
    const same = L.parties.slice(0, L.k).map((p, j) => (p === L.parties[i] ? j : -1)).filter((j) => j >= 0);
    const dx = same.length > 1 ? (same.indexOf(i) - (same.length - 1) / 2) * 28 : 0;
    g.setAttribute("transform", `translate(${x + dx},${30})`);
    const stem = g.querySelector(".d95-stem");
    stem.setAttribute("x1", -dx); stem.setAttribute("x2", 0); stem.setAttribute("y1", LG.axis - 30); stem.setAttribute("y2", 13);
    g.setAttribute("aria-valuenow", L.parties[i]);
    g.setAttribute("aria-valuetext", `Party ${NAMES[i]} at ${L.parties[i]}`);
  });
}

/* Entry: the three-party table, built in slices and kept until the voters or the turnout change. */
let table = null, tableKey = "", building = null;
const keyOfTable = () => `${state.line.voters.join(",")}|${state.line.turnout}|${state.line.d}`;
function entryReply() {
  const L = state.line;
  if (!(L.entry && L.k === 2) || !table || tableKey !== keyOfTable()) return null;
  return entrantReply(table, L.parties[0], L.parties[1], L.objective);
}
function ensureTable(then) {
  const key = keyOfTable();
  if (table && tableKey === key) { then?.(); return; }
  if (building && building.key === key) { if (then) building.then.push(then); return; }
  building?.cancel();
  const gen = threeTable(state.line.voters, lineOpts());
  const b = { key, then: then ? [then] : [], cancelled: false, cancel() { this.cancelled = true; } };
  building = b;
  const tick = () => {
    if (b.cancelled) return;
    const t0 = performance.now();
    let r;
    do r = gen.next(); while (!r.done && performance.now() - t0 < 30);
    if (!r.done) { progress(`Working out where an entrant would go for every pair of positions: ${fmt.pct(r.value, 0)}`); setTimeout(tick, 0); return; }
    table = r.value; tableKey = key; building = null;
    progress("");
    lineChanged();
    for (const f of b.then) f();
  };
  setTimeout(tick, 0);
}

function lineSummary() {
  const L = state.line;
  const t = tally(L.voters, lineParties(), lineOpts().turnout);
  const parts = t.votes.map((v, i) => `${NAMES[i]} at ${L.parties[i]} has ${votesWord(v)}`);
  return `${parts.join(", ")}${t.away ? `; ${votesWord(t.away).replace("vote", "voter")} stay at home` : ""}.`;
}

function lineChanged(fast = false) {
  const L = state.line;
  drawLine();
  syncLineVoterControls(fast);
  const parties = lineParties();
  const opts = lineOpts();
  const t = tally(L.voters, parties, opts.turnout);
  const share = (v) => (t.n ? fmt.pct(v / t.n, 0) : "–");
  const reply = entryReply();
  for (let i = 0; i < 3; i++) {
    const shown = i < L.k || (i === 2 && L.entry);
    tiles[i].el.hidden = !shown;
    if (!shown) continue;
    if (i < L.k) {
      const after = reply ? ` · ${num(reply.votes[i])} expected once C enters` : "";
      tiles[i].set(votesWord(t.votes[i]), `${share(t.votes[i])} of ${fmt.int(t.n)} ${t.n === 1 ? "voter" : "voters"}, at ${L.parties[i]}${after}`);
    } else tiles[2].set(reply ? votesWord(reply.votes[2]) : "–", reply ? `expected; would enter at ${ranges(reply.positions)}` : building ? "working it out" : "tick the box to compute");
  }
  tiles[3].el.hidden = L.turnout === "all";
  tiles[3].set(votesWord(t.away).replace(/votes?/, t.away === 1 ? "voter" : "voters"), `${share(t.away)} of the electorate`);
  const m = median(L.voters);
  tiles[4].set(m.lo === m.hi ? String(m.lo) : `${m.lo} to ${m.hi}`, m.lo === m.hi ? `voter ${Math.floor(L.voters.length / 2) + 1} of ${L.voters.length} in order` : `${L.voters.length} voters, an even number: any point between ties`);
  if (!fast || !drag) lineVerdict(reply);
  if (L.entry && L.k === 2 && !reply && !fast) ensureTable();
  lD.el.hidden = L.turnout === "all";
  lD.el.querySelector("label").textContent = L.turnout === "alienation" ? "Stays at home if the nearest party is further than" : "Stays at home if the two nearest parties differ in distance by less than";
  lEntry.el.hidden = L.k !== 2;
  lineBest[2].hidden = L.k !== 3;
}

function lineVerdict(reply) {
  const L = state.line;
  const opts = lineOpts();
  const parties = lineParties();
  const goal = L.objective === "votes" ? "more votes" : "a bigger lead";
  let text;
  if (L.entry && L.k === 2) {
    if (!reply) { verdict.replaceChildren(note("", "Working out where an entrant would go…")); return; }
    text = `If C enters where it does best (${reply.positions.length === 1 ? `at ${reply.positions[0]}` : `anywhere among ${reply.positions.length} equally good positions: ${ranges(reply.positions)}`}), A expects ${num(reply.votes[0])} votes, B ${num(reply.votes[1])} and C ${num(reply.votes[2])}.`;
    const dev = [0, 1].map((i) => ({ i, br: entryBestResponse(table, L.parties, i, L.objective) })).filter((d) => d.br.gain > 1e-9);
    text += dev.length
      ? ` Not an equilibrium of the entry game: ${dev.map((d) => `${NAMES[d.i]} would gain ${gainWords(d.br.gain, true)} by moving to ${d.br.pick}`).join("; ")}.`
      : ` These positions are an equilibrium of the entry game: neither A nor B can expect ${goal} by moving on its own, knowing C will come.`;
    verdict.replaceChildren(note(dev.length ? "" : "good", text));
    return;
  }
  const eq = checkEquilibrium(L.voters, parties, opts);
  if (eq.ok) text = `These positions are an equilibrium: no party can get ${goal} by moving on its own.`;
  else text = `Not an equilibrium: ${eq.deviations.map((d) => `${NAMES[d.i]} would gain ${gainWords(d.gain)} by moving to ${d.to}`).join("; ")}.`;
  verdict.replaceChildren(note(eq.ok ? "good" : "", text));
}

// With entry switched on, A and B judge positions by what they expect once C has replied, so the table is needed first.
const entryMode = () => state.line.entry && state.line.k === 2;
function withTable(then) {
  if (table && tableKey === keyOfTable()) { then(); return; }
  let cancelled = false;
  job = { stop() { cancelled = true; } };
  progress("Building the table of votes for every arrangement of three parties…");
  ensureTable(() => { if (!cancelled) { job = null; then(); } });
}

function bestMove(i) {
  stopJob();
  const L = state.line;
  if (entryMode()) { withTable(() => showBestMove(i, entryBestResponse(table, L.parties, i, L.objective), true)); return; }
  showBestMove(i, bestResponse(L.voters, lineParties(), i, lineOpts()), false);
}
function showBestMove(i, br, entry) {
  const L = state.line;
  const before = L.parties[i];
  if (br.gain > 1e-9) L.parties[i] = br.pick;
  lineChanged();
  const where = br.all.length > 1 ? ` (best positions: ${ranges(br.all)})` : "";
  const once = entry ? ", once C has replied" : "";
  const text = br.gain > 1e-9 ? `${NAMES[i]} moves from ${before} to ${br.pick} and gains ${gainWords(br.gain, entry)}${once}${where}.` : `${NAMES[i]} is already as well placed as it can be at ${before}${once}${where}.`;
  results.replaceChildren(note("", text));
  status.textContent = text;
}

const gainWords = (g, expected = false) => (state.line.objective === "votes" ? (expected ? `${num(g)} expected ${g === 1 ? "vote" : "votes"}` : votesWord(g)) : `${num(g)} in its ${expected ? "expected " : ""}lead`);

function clearResults() { results.replaceChildren(); chartBox.hidden = true; }

function runCompetition() {
  stopJob();
  const L = state.line;
  if (entryMode() && !(table && tableKey === keyOfTable())) { withTable(runCompetition); return; }
  const start = lineParties();
  const run = entryMode() ? competeEntry(table, start, L.objective) : compete(L.voters, start, lineOpts());
  const h = run.history;
  const k = start.length;
  const outcome = run.outcome === "equilibrium" && run.moves === 0
    ? `Nobody moves: ${andList(h[0].positions)} is already an equilibrium${entryMode() ? " of the entry game" : ""}.`
    : run.outcome === "equilibrium"
    ? `They stop after ${run.moves} ${run.moves === 1 ? "move" : "moves"} at ${andList(h.at(-1).positions)}: an equilibrium${entryMode() ? " of the entry game, with C still to come" : ""}.`
    : run.outcome === "cycle"
      ? `They never settle: after ${run.cycleFrom} ${run.cycleFrom === 1 ? "move" : "moves"} the same ${run.cycleLength} moves repeat for ever.`
      : `No equilibrium was reached in ${run.moves} moves.`;
  const m = median(L.voters);
  chartBox.hidden = false;
  trail.update({
    title: "Positions as the parties take turns",
    subtitle: `Each move is one party jumping to its best reply to the others${entryMode() ? ", judged by what it expects once C has entered" : ""}. The dashed line is the median voter.`,
    label: "Line chart of each party's position after each move",
    x: { label: "Move", domain: [0, Math.max(1, h.length - 1)], format: (v) => fmt.int(v) },
    y: { label: "Position", domain: [0, 100], format: (v) => fmt.int(v) },
    series: start.map((_, i) => ({ name: `Party ${NAMES[i]}`, type: "step", color: i, data: h.map((s, j) => [j, s.positions[i]]) })),
    marks: m ? [{ type: "hline", y: m.lo, text: "median" }] : [],
  });
  results.replaceChildren(note(run.outcome === "equilibrium" ? "good" : "warn", outcome));
  // Animate the markers along the moves (or jump to the end for visitors who asked for reduced motion).
  if (reducedMotion() || h.length < 2) { L.parties.splice(0, k, ...h.at(-1).positions); lineChanged(); status.textContent = outcome; return; }
  let j = 0, timer = 0;
  const delay = clamp(3500 / h.length, 40, 300);
  const stepOn = () => { j++; L.parties.splice(0, k, ...h[j].positions); lineChanged(true); if (j < h.length - 1) timer = setTimeout(stepOn, delay); else { job = null; lineChanged(); status.textContent = outcome; } };
  job = { stop() { clearTimeout(timer); lineChanged(); } };
  timer = setTimeout(stepOn, delay);
}

function findEquilibria() {
  stopJob();
  const L = state.line;
  const opts = lineOpts();
  const show = (list, kind) => {
    const fmtOne = (e) => `(${e.join(", ")})`;
    const head = kind === "entry"
      ? (list.length ? `Equilibria with an entrant to come: ${list.length === 1 ? "one" : fmt.int(list.length)} pair${list.length === 1 ? "" : "s"} of positions for A and B.` : "No pair of positions for A and B is an equilibrium here: whatever they do, one of them gains by moving.")
      : (list.length ? `${list.length === 1 ? "One equilibrium" : `${fmt.int(list.length)} equilibria`} on the grid of whole-number positions.` : `No equilibrium exists on the grid of whole-number positions: from every arrangement, some party gains by moving.`);
    const nearest = list.length ? list.reduce((a, b) => (dist(b) < dist(a) ? b : a)) : null;
    function dist(e) { return e.reduce((s, x, i) => s + Math.abs(x - [...L.parties].slice(0, e.length).sort((p, q) => p - q)[i]), 0); }
    const items = list.slice(0, 12).map(fmtOne).join(", ") + (list.length > 12 ? `, and ${fmt.int(list.length - 12)} more (A from ${Math.min(...list.map((e) => e[0]))} to ${Math.max(...list.map((e) => e[0]))}, ${NAMES[list[0].length - 1]} from ${Math.min(...list.map((e) => e.at(-1)))} to ${Math.max(...list.map((e) => e.at(-1)))})` : "");
    const goTo = nearest ? button("Put the parties at the nearest one", () => { L.parties.splice(0, nearest.length, ...nearest); lineChanged(); partyMarks[0].focus(); }, { small: true }) : null;
    const hadFocus = results.contains(document.activeElement);
    results.replaceChildren(note(list.length ? "good" : "warn", el("p", { text: head }), list.length ? el("p", { class: "small", text: `Positions, lowest first: ${items}.` }) : null, goTo));
    if (hadFocus) (goTo || findBtn).focus(); // the old button was replaced: keep the keyboard user in place
    status.textContent = head;
  };
  if (L.k === 2 && !L.entry) { show(equilibriaTwo(L.voters, opts), "two"); return; }
  let cancelled = false;
  job = { stop() { cancelled = true; } };
  progress("Building the table of votes for every arrangement of three parties…");
  ensureTable(() => {
    if (cancelled) return;
    const gen = L.k === 3 ? equilibriaThree(table, L.objective) : entryEquilibria(table, L.objective);
    const tick = () => {
      if (cancelled) return;
      const t0 = performance.now();
      let r;
      do r = gen.next(); while (!r.done && performance.now() - t0 < 30);
      if (!r.done) { progress(`Checking every arrangement: ${fmt.pct(r.value, 0)}`); setTimeout(tick, 0); return; }
      job = null; progress("");
      show(r.value, L.k === 3 ? "three" : "entry");
    };
    setTimeout(tick, 0);
  });
}

function syncLineVoterControls(fast = false) {
  const L = state.line;
  const have = lPick.input.options.length;
  if (have === L.voters.length - 1 && L.selected === have) {
    // One voter added at the end: append rather than rebuild a list of up to 201.
    lPick.input.append(el("option", { value: have, text: `Voter ${have + 1}, at ${L.voters[have]}` }));
  } else if (!fast || have !== L.voters.length) {
    lPick.input.replaceChildren(...L.voters.map((v, i) => el("option", { value: i, text: `Voter ${i + 1}, at ${v}` })));
  } else {
    const o = lPick.input.options[L.selected];
    if (o) o.textContent = `Voter ${L.selected + 1}, at ${L.voters[L.selected]}`;
  }
  lPick.value = L.selected;
  lPos.value = L.voters[L.selected] ?? 50;
  lSeed.el.parentElement.hidden = !RANDOM_LINE.has(L.preset);
}

function newLineVoters() {
  stopJob();
  const L = state.line;
  const p = LINE_PRESETS.find((q) => q.id === L.preset);
  L.voters = p.make(L.seed);
  L.selected = 0;
  clearResults();
  lineChanged();
}

lineSvg.addEventListener("click", (e) => {
  if (!e.target.classList.contains("d95-track")) return;
  const L = state.line;
  if (L.voters.length >= LINE.maxVoters) { say(`The line holds at most ${LINE.maxVoters} voters.`, true); return; }
  L.voters.push(lvalue(e.clientX));
  L.selected = L.voters.length - 1;
  clearResults();
  lineChanged();
  say(`Added voter ${L.voters.length} at ${L.voters.at(-1)}.`);
});

/* =================================================================== the plane */

const planeSvg = svgEl("svg", { class: "d95-svg d95-plane", role: "group", "aria-label": "The policy plane with the voters, parties A and B and the target T" });
const qBack = svgEl("g"), qShade = svgEl("g", { "aria-hidden": "true" }), qPath = svgEl("g", { "aria-hidden": "true" }), qVoters = svgEl("g", { "aria-hidden": "true" }), qCore = svgEl("g", { "aria-hidden": "true" }), qParties = svgEl("g");
planeSvg.append(qBack, qShade, qPath, qCore, qVoters, qParties);
let PG = { S: 480, m: 26, view: { x0: -5, y0: -5, x1: 105, y1: 105 } };
const px = (x) => PG.m + ((x - PG.view.x0) / (PG.view.x1 - PG.view.x0)) * (PG.S - 2 * PG.m);
const py = (y) => PG.S - PG.m - ((y - PG.view.y0) / (PG.view.y1 - PG.view.y0)) * (PG.S - 2 * PG.m);
function pvalue(clientX, clientY) {
  const r = planeSvg.getBoundingClientRect();
  const sx = ((clientX - r.left) * PG.S) / r.width, sy = ((clientY - r.top) * PG.S) / r.height;
  const k = (PG.view.x1 - PG.view.x0) / (PG.S - 2 * PG.m);
  return { x: clamp(Math.round(PG.view.x0 + (sx - PG.m) * k), 0, 100), y: clamp(Math.round(PG.view.y0 + (PG.S - PG.m - sy) * k), 0, 100) };
}
const planeMarks = [["A", 0], ["B", 1], ["T", null]].map(([name, i]) => {
  const colour = i == null ? INK : palette[i];
  const g = svgEl("g", { class: "d95-party d95-drag", tabindex: "0", role: "button", "aria-roledescription": "movable point" },
    svgEl("circle", { class: "d95-ring", r: 17, fill: "none" }),
    i == null ? svgEl("rect", { x: -12, y: -12, width: 24, height: 24, rx: 3, fill: "#fff", stroke: colour, "stroke-width": 3 }) : svgEl("circle", { r: 13, fill: "#fff", stroke: colour, "stroke-width": 4 }),
    svgEl("text", { class: "d95-letter", "text-anchor": "middle", dy: "0.35em" }, name));
  const what = i == null ? { kind: "target" } : { kind: "party", i };
  g.addEventListener("pointerdown", (e) => startDrag(e, what));
  g.addEventListener("keydown", (e) => {
    const P = state.plane;
    const s = e.shiftKey ? 10 : 1;
    const d = { ArrowRight: [s, 0], ArrowLeft: [-s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
    if (!d) return;
    e.preventDefault();
    stopJob();
    const cur = i == null ? P.target : P.parties[i];
    const next = { x: clamp(cur.x + d[0], 0, 100), y: clamp(cur.y + d[1], 0, 100) };
    if (i == null) P.target = next; else P.parties[i] = next;
    if (i == null || P.path) P.path = null;
    planeChanged(true);
    announce(i == null ? `Target T at ${pt(next)}.` : planeSummary());
  });
  qParties.append(g);
  return g;
});
planeSvg.addEventListener("pointermove", moveDrag);
planeSvg.addEventListener("pointerup", endDrag);
planeSvg.addEventListener("pointercancel", endDrag);
planeSvg.addEventListener("click", (e) => {
  if (!e.target.classList.contains("d95-track")) return;
  const P = state.plane;
  if (P.voters.length >= PLANE.maxVoters) { say(`The plane holds at most ${PLANE.maxVoters} voters, so that the exact search for a core stays quick.`, true); return; }
  P.voters.push(pvalue(e.clientX, e.clientY));
  P.selected = P.voters.length - 1;
  P.path = null;
  planeChanged();
  say(`Added voter ${P.voters.length} at ${pt(P.voters.at(-1))}.`);
});

let core = null, coreKey = "";
function planeCoreNow() {
  const key = state.plane.voters.map((v) => `${v.x},${v.y}`).join(";");
  if (key !== coreKey) { core = planeCore(state.plane.voters); coreKey = key; }
  return core;
}

function drawPlane() {
  const P = state.plane;
  const S = Math.max(280, Math.min(figure.clientWidth || 480, 560));
  // The view is the square of positions, widened to take in an agenda that wanders outside it.
  const pts = [...(P.path?.steps || []), ...(P.trail || [])];
  let x0 = -5, y0 = -5, x1 = 105, y1 = 105;
  for (const p of pts) { x0 = Math.min(x0, p.x - 5); x1 = Math.max(x1, p.x + 5); y0 = Math.min(y0, p.y - 5); y1 = Math.max(y1, p.y + 5); }
  const span = Math.max(x1 - x0, y1 - y0);
  PG = { S, m: 18, view: { x0: (x0 + x1) / 2 - span / 2, x1: (x0 + x1) / 2 + span / 2, y0: (y0 + y1) / 2 - span / 2, y1: (y0 + y1) / 2 + span / 2 } };
  planeSvg.setAttribute("viewBox", `0 0 ${S} ${S}`);
  planeSvg.setAttribute("height", S);
  const zoomed = span > 111;
  qBack.replaceChildren(
    svgEl("rect", { class: "d95-track", x: 0, y: 0, width: S, height: S, fill: "transparent" }),
    svgEl("rect", { x: px(0), y: py(100), width: px(100) - px(0), height: py(0) - py(100), fill: "none", stroke: INK, "stroke-width": 1, "pointer-events": "none" }),
    ...[0, 50, 100].flatMap((t) => [
      svgEl("text", { class: "d95-tick", x: px(t), y: py(0) + 13, "text-anchor": "middle", "pointer-events": "none" }, String(t)),
      t ? svgEl("text", { class: "d95-tick", x: px(0) - 4, y: py(t), dy: "0.32em", "text-anchor": "end", "pointer-events": "none" }, String(t)) : null,
    ]).filter(Boolean),
  );
  figNote.textContent = zoomed ? "Zoomed out to show the whole agenda; the box is the square of positions from 0 to 100." : "";

  // Points that beat A, as one path of horizontal runs.
  const res = 90;
  let d = "";
  if (P.shade) {
    const ws = winSet(P.voters, P.parties[0], PG.view, res);
    const cw = (px(PG.view.x1) - px(PG.view.x0)) / res;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      if (!ws[j * res + i]) continue;
      let k = i; while (k + 1 < res && ws[j * res + k + 1]) k++;
      d += `M${px(PG.view.x0) + i * cw},${py(PG.view.y0) - (j + 1) * cw}h${(k - i + 1) * cw}v${cw}h${-(k - i + 1) * cw}z`;
      i = k;
    }
  }
  qShade.replaceChildren(svgEl("path", { d, fill: palette[1], opacity: 0.22, "pointer-events": "none" }));

  // The core.
  const c = planeCoreNow();
  qCore.replaceChildren(...(c.kind === "segment"
    ? [svgEl("line", { x1: px(c.points[0].x), y1: py(c.points[0].y), x2: px(c.points[1].x), y2: py(c.points[1].y), stroke: palette[2], "stroke-width": 5, "stroke-linecap": "round" })]
    : c.kind === "point" ? [svgEl("path", { d: `M${px(c.points[0].x)},${py(c.points[0].y) - 10}l9,10l-9,10l-9,-10z`, fill: palette[2], stroke: "#fff", "stroke-width": 1.5 })] : []));

  // The agenda path or the competition trail.
  const lines = [];
  if (P.path) {
    const s = P.path.steps;
    lines.push(svgEl("polyline", { points: s.map((p) => `${px(p.x)},${py(p.y)}`).join(" "), fill: "none", stroke: INK, "stroke-width": 1.5, "stroke-dasharray": "5 3" }));
    s.forEach((p, k) => { if (k) lines.push(svgEl("circle", { cx: px(p.x), cy: py(p.y), r: 4, fill: INK })); if (k && k < s.length - 1) lines.push(svgEl("text", { class: "d95-step", x: px(p.x) + 7, y: py(p.y) - 6 }, String(k))); });
  }
  if (P.trail) lines.push(svgEl("polyline", { points: P.trail.map((p) => `${px(p.x)},${py(p.y)}`).join(" "), fill: "none", stroke: palette[0], "stroke-width": 1.5, opacity: 0.8 }));
  qPath.replaceChildren(...lines);

  qVoters.replaceChildren(...P.voters.map((v, i) => {
    const sel = i === P.selected;
    const dot = svgEl("g", { class: "d95-voter d95-drag" },
      svgEl("circle", { cx: px(v.x), cy: py(v.y), r: 12, fill: "transparent" }),
      svgEl("circle", { cx: px(v.x), cy: py(v.y), r: sel ? 7 : 5.5, fill: sel ? "#fff" : INK, stroke: INK, "stroke-width": sel ? 3 : 0 }));
    dot.addEventListener("pointerdown", (e) => startDrag(e, { kind: "voter", i }));
    return dot;
  }));

  const spots = [P.parties[0], P.parties[1], P.target];
  planeMarks.forEach((g, k) => {
    const p = spots[k];
    const dx = k === 1 && P.parties[0].x === P.parties[1].x && P.parties[0].y === P.parties[1].y ? 26 : 0;
    g.setAttribute("transform", `translate(${px(p.x) + dx},${py(p.y)})`);
    g.setAttribute("aria-label", `${k < 2 ? `Party ${NAMES[k]}` : "Target T"} at ${pt(p)}. Arrow keys move it by 1, with Shift by 10.`);
  });
}

function planeSummary() {
  const P = state.plane;
  const v = planeVotes(P.voters, P.parties);
  return `A at ${pt(P.parties[0])} has ${votesWord(v[0])}, B at ${pt(P.parties[1])} has ${votesWord(v[1])}.`;
}

function planeChanged(fast = false) {
  const P = state.plane;
  drawPlane();
  syncPlaneVoterControls(fast);
  const v = planeVotes(P.voters, P.parties);
  const n = P.voters.length;
  pTiles[0].set(votesWord(v[0]), `${fmt.pct(v[0] / n, 0)} of ${n} ${n === 1 ? "voter" : "voters"}, at ${pt(P.parties[0])}`);
  pTiles[1].set(votesWord(v[1]), `${fmt.pct(v[1] / n, 0)}, at ${pt(P.parties[1])}`);
  const c = planeCoreNow();
  pTiles[2].set(c.kind === "empty" ? "Empty" : c.kind === "point" ? pt(c.points[0]) : "A segment", c.kind === "empty" ? "every point loses to some other point" : c.kind === "point" ? "this point beats or ties every other point" : `every point from ${pt(c.points[0])} to ${pt(c.points[1])}`);
  const ws = winSet(P.voters, P.parties[0], { x0: 0, y0: 0, x1: 100, y1: 100 }, 50);
  const share = ws.reduce((s, b) => s + b, 0) / ws.length;
  pTiles[3].set(fmt.pct(share, 0), "of the square, on a 50 by 50 grid");
  const ab = compare(P.voters, P.parties[1], P.parties[0]);
  const ba = compare(P.voters, P.parties[0], P.parties[1]);
  if (!fast || !drag) {
    const lead = ab.beats ? `B beats A, ${ab.forP} to ${ab.forQ}.` : ba.beats ? `A beats B, ${ba.forP} to ${ba.forQ}.` : `A and B tie, ${ba.forP} to ${ba.forQ}.`;
    const coreText = c.kind === "empty"
      ? "No point is a median in every direction, so the core is empty: wherever A stands, B can find a point that beats it."
      : c.kind === "point" ? `${pt(c.points[0])} is a median in every direction, so it beats or ties every other point.` : "Every point on the green segment is a median in every direction.";
    verdict.replaceChildren(note("", `${lead} ${coreText}`));
  }
}

function planeBest(i) {
  stopJob();
  const P = state.plane;
  const br = planeBestResponse(P.voters, P.parties, i);
  const before = P.parties[i];
  if (br.gain > 1e-9) P.parties[i] = br.pick;
  P.trail = null;
  planeChanged();
  const text = br.gain > 1e-9 ? `${NAMES[i]} moves from ${pt(before)} to ${pt(br.pick)} and gains ${votesWord(br.gain)} (searching every whole-number point).` : `${NAMES[i]} cannot get more votes by moving from ${pt(before)}.`;
  results.replaceChildren(note("", text));
  status.textContent = text;
}

function planeRun() {
  stopJob();
  const P = state.plane;
  let pos = P.parties.map((p) => ({ ...p }));
  const seen = new Map();
  let turn = 0, idle = 0, moves = 0, timer = 0;
  P.path = null;
  P.trail = [{ ...pos[0] }];
  results.replaceChildren(note("", "The parties take turns: each jumps to the whole-number point that wins it most votes against the other."));
  const finish = (text, kind) => { job = null; progress(""); results.replaceChildren(note(kind, text)); status.textContent = text; planeChanged(); };
  const step = () => {
    const i = turn % 2;
    const br = planeBestResponse(P.voters, pos, i);
    if (br.gain > 1e-9) { pos = pos.map((p) => ({ ...p })); pos[i] = br.pick; moves++; idle = 0; P.parties = pos.map((p) => ({ ...p })); if (i === 0) P.trail.push({ ...pos[0] }); } else idle++;
    turn++;
    planeChanged(true);
    progress(`Move ${moves}`);
    if (idle >= 2) return finish(`They stop after ${moves} ${moves === 1 ? "move" : "moves"}: neither can win more votes by moving. A is at ${pt(pos[0])}, B at ${pt(pos[1])}.`, "good");
    const key = `${pos.map((p) => `${p.x},${p.y}`).join(";")}|${turn % 2}`;
    if (seen.has(key)) return finish(`They never settle: the same ${moves - seen.get(key)} moves repeat for ever. The blue line traces A.`, "warn");
    seen.set(key, moves);
    if (moves >= 40) return finish("Still moving after 40 moves, with no position safe for either party. The blue line traces A.", "warn");
    timer = setTimeout(step, reducedMotion() ? 0 : 220);
  };
  job = { stop() { clearTimeout(timer); planeChanged(); } };
  step();
}

function buildAgenda() {
  stopJob();
  const P = state.plane;
  P.trail = null;
  const c = planeCoreNow();
  const a = agenda(P.voters, P.parties[0], P.target);
  P.path = a.steps.length > 1 ? a : null;
  planeChanged();
  let body;
  if (a.ok) {
    const rows = a.steps.slice(1).map((s, k) => el("tr", {}, el("th", { scope: "row", text: k === a.steps.length - 2 ? "T" : String(k + 1) }), el("td", { text: pt(s) }), el("td", { class: "num", text: `${s.forNew} to ${s.forOld}` })));
    body = [
      el("p", { text: `From A at ${pt(P.parties[0])} to T at ${pt(P.target)} in ${a.steps.length - 1} majority votes. Each motion beats the one before it; points are rounded to hundredths and every vote is counted exactly.` }),
      el("div", { class: "tbl-wrap" }, el("table", { class: "tbl d95-agenda" }, el("caption", { text: "The agenda, vote by vote" }),
        el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Motion" }), el("th", { scope: "col", text: "Point" }), el("th", { scope: "col", class: "num", text: "Votes for it, against" }))),
        el("tbody", {}, rows))),
    ];
  } else if (a.reason === "same point") body = [el("p", { text: "A and T are at the same point. Move T somewhere else first." })];
  else body = [el("p", { text: c.kind !== "empty"
    ? `No agenda was found. This electorate has a core at ${c.kind === "point" ? pt(c.points[0]) : "a segment"}, so McKelvey's result does not apply: the points that beat a given point need not reach further out.`
    : `No agenda was found within ${a.steps.length - 1} steps. When there is no core and no two voters share a point, McKelvey's result says an agenda exists, but near a configuration with a core each step can only move a little further out. Move a voter and try again.` })];
  results.replaceChildren(note(a.ok ? "good" : "warn", ...body));
  status.textContent = body[0].textContent;
}

function syncPlaneVoterControls(fast = false) {
  const P = state.plane;
  if (!fast || pPick.input.options.length !== P.voters.length) pPick.input.replaceChildren(...P.voters.map((v, i) => el("option", { value: i, text: `Voter ${i + 1}, at ${pt(v)}` })));
  else { const o = pPick.input.options[P.selected]; if (o) o.textContent = `Voter ${P.selected + 1}, at ${pt(P.voters[P.selected])}`; }
  pPick.value = P.selected;
  pX.value = P.voters[P.selected]?.x ?? 50;
  pY.value = P.voters[P.selected]?.y ?? 50;
  pSeed.el.parentElement.hidden = P.preset !== "seven";
}

function newPlaneVoters() {
  stopJob();
  const P = state.plane;
  P.voters = planePreset(P.preset, P.seed);
  P.selected = 0;
  P.path = null; P.trail = null;
  results.replaceChildren();
  planeChanged();
}

/* ================================================================ buttons */

const lineBest = NAMES.map((name, i) => button(`Best move for ${name}`, () => bestMove(i), { small: true }));
const findBtn = button("Find every equilibrium", findEquilibria, { small: true });
lineButtons.append(...lineBest,
  button("Let them take turns", runCompetition, { small: true, primary: true }),
  findBtn,
  button("Stop", () => { const was = !!job; stopJob(); progress(was ? "Stopped." : ""); }, { small: true }),
  button("Reset positions", () => { stopJob(); state.line.parties = [20, 80, 50]; clearResults(); lineChanged(); partyMarks[0].focus(); }, { small: true }));
planeButtons.append(
  button("Best move for A", () => planeBest(0), { small: true }),
  button("Best move for B", () => planeBest(1), { small: true }),
  button("Let them take turns", planeRun, { small: true, primary: true }),
  button("Build an agenda from A to T", buildAgenda, { small: true }),
  button("Stop", () => { const was = !!job; stopJob(); progress(was ? "Stopped." : ""); }, { small: true }),
  button("Reset positions", () => { stopJob(); const P = state.plane; P.parties = [{ x: 35, y: 40 }, { x: 65, y: 60 }]; P.target = { x: 95, y: 5 }; P.path = null; P.trail = null; results.replaceChildren(); planeChanged(); planeMarks[0].focus(); }, { small: true }));

/* ================================================================ layout */

function render() {
  const line = state.space === "line";
  lineControls.hidden = !line;
  planeControls.hidden = line;
  $(".d95-stats").hidden = !line;
  $(".d95-pstats").hidden = line;
  lineButtons.hidden = !line;
  planeButtons.hidden = line;
  results.replaceChildren();
  chartBox.hidden = true;
  figure.replaceChildren(line ? lineSvg : planeSvg);
  if (line) lineChanged(); else planeChanged();
}
new ResizeObserver(nextFrame(() => { if (state.space === "line") drawLine(); else drawPlane(); })).observe(figure);
render();
