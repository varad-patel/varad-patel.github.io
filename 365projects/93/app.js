// Day 93: Condorcet Cycle Probability. Interface.
import { $, el, fmt, mount, select, numberField, button, stat, note, chart, debounce, randomSeed } from "../kit/kit.js";
import { CULTURES, LIMITS, exactWinner, exactMethod, icLimit, IAC_LIMIT, simulate, wilson, workOf, PUBLISHED } from "./logic.js";

mount();

/* ---------- presets ---------- */
const PRESETS = [
  { label: "3 candidates, 101 voters", culture: "ic", m: 3, N: 101 },
  { label: "5 candidates, 7 voters", culture: "ic", m: 5, N: 7 },
  { label: "3 candidates, 10,001 voters", culture: "ic", m: 3, N: 10001 },
  { label: "Anonymous culture", culture: "iac", m: 3, N: 101 },
  { label: "Voters on a map", culture: "spatial", m: 3, N: 101 },
  { label: "10 candidates, 101 voters", culture: "ic", m: 10, N: 101 },
];
const CURVE_N = [1, 3, 5, 7, 9, 11, 13, 15, 21, 25, 31, 41, 51, 61, 71, 81, 101, 151, 201, 301, 501, 1001, 2001, 5001, 10001];

/* ---------- state ---------- */
const state = { culture: "ic", m: 3, N: 101, trials: 10000, seed: 1, exact: null, sim: null, points: [], curves: {}, job: 0, simJob: 0, curveJob: 0 };

/* ---------- controls ---------- */
const presetRow = el("div", { class: "row d93-presets", role: "group", "aria-label": "Presets" },
  PRESETS.map((p) => button(p.label, () => loadPreset(p), { small: true })));
const cultureSel = select({ label: "How voters' rankings are drawn", value: "ic", options: CULTURES.map((c) => ({ value: c.value, label: c.label })), onChange: (v) => { state.culture = v; changed(); } });
const cultureHint = el("p", { class: "small muted d93-hint" });
const mBox = numberField({ label: "Candidates", min: LIMITS.minM, max: LIMITS.maxM, step: 1, value: 3 });
const nBox = numberField({ label: "Voters", min: 1, max: LIMITS.maxN, step: 1, value: 101, hint: "Odd numbers avoid head-to-head ties." });
const trialsSel = select({ label: "Simulated electorates", value: "10000", options: [1000, 10000, 100000].map((v) => ({ value: String(v), label: fmt.int(v) })), onChange: (v) => { state.trials = Number(v); changed(); } });
const seedBox = numberField({ label: "Seed", min: 1, max: 1e9, step: 1, value: 1, hint: "Electorate k uses seed + k − 1, so a run can be repeated exactly." });
// Every keystroke is checked, including invalid ones, so that the message appears as soon as a value is wrong.
for (const f of [mBox, nBox, seedBox]) { f.input.inputMode = "numeric"; f.input.addEventListener("input", () => changed()); }
const inputMsg = el("div", { class: "d93-msg", "aria-live": "polite" });
const runBtn = button("Simulate again", () => runSim(), { primary: true, small: true });
const newSeedBtn = button("New seed", () => { seedBox.value = 1 + (randomSeed() % 999999); changed(); }, { small: true });
const stopBtn = button("Stop", () => stopSim(), { small: true });
stopBtn.hidden = true;
const clearBtn = button("Clear the simulated points", () => { state.points = []; drawChart(); clearBtn.blur(); runBtn.focus(); }, { small: true });
const controls = el("div", { class: "controls" },
  el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Presets" })), presetRow),
  cultureSel.el, cultureHint, mBox.el, nBox.el, trialsSel.el, seedBox.el, inputMsg,
  el("div", { class: "row" }, runBtn, newSeedBtn, stopBtn), clearBtn);

/* ---------- outputs ---------- */
const sNoCw = stat("No Condorcet winner");
const sCycle = stat("A majority cycle somewhere");
const sLimit = stat("No winner, as voters grow");
const sRun = stat("Simulated electorates");
const status = el("p", { class: "sr-only", role: "status" });
const summary = el("p", { class: "d93-summary" });
const progress = el("p", { class: "small d93-progress", tabindex: "-1" });
const chartBox = el("div");
const breakdownBox = el("div", { class: "d93-rt-box" });
const pubBox = el("div", { class: "d93-pub" });
const out = el("div", { class: "out", id: "d93-results" },
  el("div", { class: "stats" }, sNoCw.el, sCycle.el, sLimit.el, sRun.el), status, summary, progress, chartBox, breakdownBox, pubBox);
$("#app").append(el("div", { class: "tool-grid" }, controls, out));

const plot = chart(chartBox, { series: [], height: 320 });

/* ---------- words ---------- */
const pct = (p, d = 2) => fmt.pct(p, d);
const cultureOf = (k) => CULTURES.find((c) => c.value === k);
const HINTS = {
  ic: "Every voter's ranking is drawn independently, each of the m! rankings equally likely.",
  iac: "Every way of splitting the voters among the m! rankings is equally likely, which makes groups of like-minded voters more common. Up to 6 candidates.",
  spatial: "Voters and candidates are scattered on a two-dimensional map (standard normal in each direction); each voter ranks candidates from nearest to furthest.",
};

/* ---------- reading the inputs ---------- */
function readInputs() {
  const errors = [];
  const m = mBox.value, N = nBox.value, seed = seedBox.value;
  const maxM = state.culture === "iac" ? LIMITS.maxMIac : LIMITS.maxM;
  if (!Number.isInteger(m) || m < LIMITS.minM || m > maxM) errors.push(`Candidates: enter a whole number from ${LIMITS.minM} to ${maxM}${state.culture === "iac" ? " (anonymous culture lists every ranking, so it stops at 6)" : ""}.`);
  if (!Number.isInteger(N) || N < 1 || N > LIMITS.maxN) errors.push(`Voters: enter a whole number from 1 to ${fmt.int(LIMITS.maxN)}.`);
  if (!Number.isInteger(seed) || seed < 1 || seed > 1e9) errors.push("Seed: enter a whole number from 1 to 1,000,000,000.");
  mBox.input.classList.toggle("invalid", errors.some((e) => e.startsWith("Candidates")));
  nBox.input.classList.toggle("invalid", errors.some((e) => e.startsWith("Voters")));
  seedBox.input.classList.toggle("invalid", errors.some((e) => e.startsWith("Seed")));
  return { errors, m, N, seed };
}

/* ---------- presets and changes ---------- */
function loadPreset(p) {
  state.culture = p.culture; cultureSel.value = p.culture;
  mBox.value = p.m; nBox.value = p.N;
  changed(true);
}
const debounced = debounce(() => apply(), 400);
function changed(now = false) { if (now) apply(); else debounced(); }

function apply() {
  cultureHint.textContent = HINTS[state.culture];
  const r = readInputs();
  if (r.errors.length) {
    state.job++; state.simJob++;
    stopBtn.hidden = true;
    inputMsg.replaceChildren(note("bad", el("ul", {}, r.errors.map((e) => el("li", { text: e })))));
    progress.textContent = "";
    summary.textContent = "Fix the settings above to see the probabilities. What is shown below is from the last valid settings.";
    status.textContent = r.errors.join(" ");
    return;
  }
  inputMsg.replaceChildren();
  const comboChanged = state.m !== r.m || state.cultureShown !== state.culture;
  state.m = r.m; state.N = r.N; state.seed = r.seed;
  state.cultureShown = state.culture;
  if (comboChanged) state.points = [];
  state.exact = null; state.sim = null;
  drawStats();
  runExact();
  runSim();
  // The exact curves depend only on the number of candidates: a change of voters, seed or culture must not throw away
  // a curve half computed (the last point, 10,001 voters, takes several seconds).
  if (state.curveFor !== state.m) { state.curveFor = state.m; runCurves(); }
}

/* ---------- the exact value ---------- */
function runExact() {
  const id = ++state.job;
  const { culture, m, N } = state;
  const method = exactMethod(culture, m, N);
  if (!method && N > 1) { state.exact = { value: null }; drawStats(); return; }
  const it = exactWinner(culture, m, N);
  const slice = () => {
    if (id !== state.job) return;
    const t0 = performance.now();
    let step;
    do step = it.next(); while (!step.done && performance.now() - t0 < 25);
    if (!step.done) { setTimeout(slice, 0); return; }
    state.exact = { value: step.value, method };
    drawStats();
    drawChart();
  };
  setTimeout(slice, 0);
}

/* ---------- the exact curves for the chart ---------- */
function runCurves() {
  const id = ++state.curveJob;
  const jobs = [];
  for (const culture of ["ic", "iac"]) {
    if (culture === "iac" && state.m !== 3) continue;
    const key = `${culture}|${state.m}`;
    if (state.curves[key]?.done) continue;
    state.curves[key] = state.curves[key] || { points: [], done: false };
    const Ns = CURVE_N.filter((n) => exactMethod(culture, state.m, n) || n === 1).filter((n) => !state.curves[key].points.some((p) => p[0] === n));
    jobs.push({ key, culture, Ns });
  }
  let j = 0, i = 0, it = null;
  const slice = () => {
    if (id !== state.curveJob) return;
    const t0 = performance.now();
    while (j < jobs.length && performance.now() - t0 < 25) {
      const job = jobs[j];
      if (i >= job.Ns.length) { state.curves[job.key].done = true; j++; i = 0; drawChart(); continue; }
      it ||= exactWinner(job.culture, state.m, job.Ns[i]);
      const step = it.next();
      if (step.done) { state.curves[job.key].points.push([job.Ns[i], 1 - step.value]); it = null; i++; }
    }
    if (j < jobs.length) { setTimeout(slice, 0); return; }
    drawChart();
    drawPublished();
  };
  setTimeout(slice, 0);
}

/* ---------- the simulation ---------- */
function runSim() {
  const r = readInputs();
  if (r.errors.length) return;
  const { culture, m, N, seed, trials } = state;
  if (workOf(culture, m, N, trials) > LIMITS.work) {
    state.simJob++;
    stopBtn.hidden = true;
    state.sim = { tooBig: true };
    progress.textContent = `Simulating ${fmt.int(trials)} electorates of ${fmt.int(N)} voters and ${m} candidates would take too long here. Choose fewer electorates or fewer voters.`;
    drawStats();
    return;
  }
  const id = ++state.simJob;
  const it = simulate({ culture, m, N, trials, seed });
  let last = { trials: 0, cw: 0, cycle: 0, noCwNoCycle: 0 };
  stopBtn.hidden = false;
  const finish = (stopped) => {
    if (document.activeElement === stopBtn) progress.focus();
    stopBtn.hidden = true;
    state.sim = { ...last, culture, m, N, seed, stopped };
    if (last.trials) state.points = [...state.points.filter((p) => p.N !== N), { N, ...last }];
    progress.textContent = last.trials
      ? `${stopped ? `Stopped after ${fmt.int(last.trials)} of ${fmt.int(trials)}` : `${fmt.int(last.trials)}`} electorates simulated, seeds ${fmt.int(seed)} to ${fmt.int(seed + last.trials - 1)}.`
      : "Stopped before any electorate was simulated.";
    drawStats();
    drawChart();
    announce();
  };
  state.stop = () => { if (id === state.simJob) { state.simJob++; finish(true); } };
  const slice = () => {
    if (id !== state.simJob) return;
    const t0 = performance.now();
    let step;
    do { step = it.next(); if (!step.done) last = { ...step.value }; } while (!step.done && performance.now() - t0 < 25);
    if (!step.done) { progress.textContent = `Simulating: ${fmt.int(last.trials)} of ${fmt.int(trials)} electorates…`; setTimeout(slice, 0); return; }
    last = { ...step.value };
    finish(false);
  };
  progress.textContent = `Simulating: 0 of ${fmt.int(trials)} electorates…`;
  setTimeout(slice, 0);
}
function stopSim() { state.stop?.(); }

/* ---------- drawing ---------- */
function limitOf(culture, m) {
  if (culture === "ic") return { value: 1 - icLimit(m), note: m === 3 ? "Guilbaud's limit" : "normal approximation, exact in the limit" };
  if (culture === "iac" && IAC_LIMIT[m]) return { value: 1 - IAC_LIMIT[m], note: m === 3 ? "1/16" : "1 − 1717/2048 (Gehrlein 2001)" };
  if (culture === "iac") return { value: null, note: "not known in closed form for this many candidates" };
  return { value: null, note: "depends on how voters and candidates are spread" };
}
function drawStats() {
  const { culture, m, N, exact, sim } = state;
  const lim = limitOf(culture, m);
  sLimit.set(lim.value === null ? "–" : pct(lim.value), lim.note);
  const simOk = sim && !sim.tooBig && sim.trials;
  const ci = (k) => wilson(k, sim.trials).map((v) => pct(v)).join(" to ");
  if (exact?.value != null) {
    sNoCw.set(pct(1 - exact.value), `exact${simOk ? `; simulated ${pct((sim.trials - sim.cw) / sim.trials)}` : ""}`);
  } else if (simOk) {
    sNoCw.set(pct((sim.trials - sim.cw) / sim.trials), `simulated; 95% interval ${ci(sim.trials - sim.cw)}`);
  } else sNoCw.set("…", exact && !exact.value ? "no exact method here; simulating" : "computing");
  const exactCycle = exact?.value != null && m === 3 && N % 2 === 1;
  if (exactCycle) sCycle.set(pct(1 - exact.value), "exact: with three candidates and no ties, no winner means a cycle");
  else if (N === 1 || m < 3) sCycle.set(pct(0), "one voter's ranking cannot cycle");
  else if (simOk) sCycle.set(pct(sim.cycle / sim.trials), `simulated; 95% interval ${ci(sim.cycle)}`);
  else sCycle.set("…", sim?.tooBig ? "too long to simulate" : "simulating");
  sRun.set(simOk ? fmt.int(sim.trials) : "–", simOk ? `seeds ${fmt.int(sim.seed)} to ${fmt.int(sim.seed + sim.trials - 1)}` : "");

  const parts = [`With ${m} candidates and ${fmt.int(N)} ${N === 1 ? "voter" : "voters"} under ${cultureOf(culture).short}`];
  if (exact?.value != null) parts.push(`, there is no Condorcet winner in ${pct(1 - exact.value)} of electorates (exact)`);
  else if (simOk) parts.push(`, there is no Condorcet winner in ${pct((sim.trials - sim.cw) / sim.trials)} of the simulated electorates`);
  else parts.push(", the probability is being worked out");
  if (simOk && !exactCycle && N > 1) parts.push(`; majority preferences cycle somewhere in ${pct(sim.cycle / sim.trials)}`);
  if (simOk && sim.noCwNoCycle) parts.push(`; in ${pct(sim.noCwNoCycle / sim.trials)} head-to-head ties leave no winner without a cycle`);
  if (lim.value !== null) parts.push(`. As the number of voters grows, the share with no winner tends to ${pct(lim.value)}`);
  summary.textContent = `${parts.join("")}.`;
  drawBreakdown();
  drawPublished();
}
function announce() { status.textContent = summary.textContent; }

function drawBreakdown() {
  const sim = state.sim;
  if (!sim || sim.tooBig || !sim.trials) { breakdownBox.replaceChildren(); return; }
  const rows = [
    { label: "A Condorcet winner", k: sim.cw },
    { label: "No Condorcet winner", k: sim.trials - sim.cw },
    { label: "A cycle somewhere in the majority relation", k: sim.cycle },
    { label: "No winner and no cycle (ties)", k: sim.noCwNoCycle },
  ];
  breakdownBox.replaceChildren(el("table", { class: "tbl d93-rt" },
    el("caption", { text: `${fmt.int(sim.trials)} simulated electorates` }),
    el("thead", {}, el("tr", {}, ["Outcome", "Electorates", "Share", "95% interval"].map((h, i) => el("th", { scope: "col", class: i ? "num" : null, text: h })))),
    el("tbody", {}, rows.map((r) => el("tr", {},
      el("th", { scope: "row", text: r.label }),
      el("td", { class: "num", "data-label": "Electorates", text: fmt.int(r.k) }),
      el("td", { class: "num", "data-label": "Share", text: pct(r.k / sim.trials) }),
      el("td", { class: "num", "data-label": "95% interval", text: wilson(r.k, sim.trials).map((v) => pct(v)).join(" to ") }))))));
}

// The disclosure is built once, so that redrawing its table does not close it.
const pubBody = el("div", { class: "d93-more-body" });
const pubSummary = el("summary");
pubBox.append(el("details", { class: "d93-more" }, pubSummary, pubBody));
function drawPublished() {
  const m = state.m, row = PUBLISHED[m];
  pubBox.hidden = !row;
  if (!row) return;
  const ns = Object.keys(row).map(Number);
  const cached = (n) => (n === Infinity ? icLimit(m) : (state.curves[`ic|${m}`]?.points.find((p) => p[0] === n)?.[1] ?? null));
  pubSummary.textContent = `Check against the published values for ${m} candidates`;
  pubBody.replaceChildren(...[
    el("p", { class: "small muted", text: "Probability of a Condorcet winner under impartial culture, from Table 1 of Harrison-Trainor (2022; arXiv version of 2020), which compiles the values computed by Gehrlein and Fishburn (1976) and others; the last row is the limit as the number of voters grows." }),
    el("div", { class: "d93-rt-box" }, el("table", { class: "tbl d93-rt d93-pubt" },
      el("caption", { text: `Probability of a Condorcet winner, ${m} candidates` }),
      el("thead", {}, el("tr", {}, ["Voters", "Published", "This page", "Difference"].map((h, i) => el("th", { scope: "col", class: i ? "num" : null, text: h })))),
      el("tbody", {}, ns.map((n) => {
        const c = cached(n);
        const d = n === Infinity ? 4 : 5;
        const ours = n === Infinity ? c : c === null ? null : 1 - c;
        return el("tr", {},
          el("th", { scope: "row", text: n === Infinity ? "Limit (many voters)" : `${n} voters` }),
          el("td", { class: "num", "data-label": "Published", text: row[n].toFixed(d) }),
          el("td", { class: "num", "data-label": "This page", text: ours === null ? "computing…" : ours.toFixed(d) }),
          el("td", { class: "num", "data-label": "Difference", text: ours === null ? "–" : fmt.signed(Number(ours.toFixed(d)) - row[n], d) }));
      })))),
    m === 6 ? el("p", { class: "small", text: "For 13 voters the compiled table prints 0.70194; the exact value is 0.70794, which fits the steady fall from 0.71231 at 11 voters to 0.70476 at 15. One digit differs, so the printed value looks like a misprint." }) : null,
    m === 8 ? el("p", { class: "small", text: "For 7 voters the compiled table prints 0.64090; the exact value is 0.6409090, which rounds to 0.64091, so the printed figure was cut rather than rounded." }) : null,
  ].filter(Boolean));
}

function drawChart() {
  const { culture, m, N } = state;
  const series = [];
  const ic = state.curves[`ic|${m}`]?.points.slice().sort((a, b) => a[0] - b[0]) || [];
  if (ic.length) series.push({ name: "Impartial culture, exact", type: "line", data: ic, color: 0 });
  const iac = m === 3 ? state.curves[`iac|${m}`]?.points.slice().sort((a, b) => a[0] - b[0]) || [] : [];
  if (iac.length) series.push({ name: "Anonymous culture, exact", type: "line", data: iac, color: 1 });
  const pts = state.points.map((p) => {
    const [lo, hi] = wilson(p.trials - p.cw, p.trials);
    return { x: p.N, y: (p.trials - p.cw) / p.trials, label: `${fmt.int(p.N)} voters: ${pct((p.trials - p.cw) / p.trials)} simulated (95% interval ${pct(lo)} to ${pct(hi)}, ${fmt.int(p.trials)} electorates)` };
  });
  if (pts.length) series.push({ name: `${cultureOf(culture).label}, simulated`, type: "scatter", data: pts, color: culture === "ic" ? 0 : culture === "iac" ? 1 : 2, r: 4.5 });
  const marks = [];
  const lic = 1 - icLimit(m);
  marks.push({ type: "hline", y: lic, text: `impartial culture limit ${pct(lic, 1)}` });
  if (m <= 4 && IAC_LIMIT[m] && (culture === "iac" || iac.length)) marks.push({ type: "hline", y: 1 - IAC_LIMIT[m], text: `anonymous culture limit ${pct(1 - IAC_LIMIT[m], 1)}` });
  marks.push({ type: "vline", x: N, text: `${fmt.int(N)} voters` });
  const ys = [...ic, ...iac].map((p) => p[1]).concat(pts.map((p) => p.y), lic);
  plot.update({
    title: `No Condorcet winner, ${m} candidates`,
    subtitle: "Share of electorates in which no candidate beats every other head to head. Lines are exact; dots are simulations you have run with these settings.",
    label: `Chart of the probability of no Condorcet winner against the number of voters, ${m} candidates`,
    x: { label: "Voters (log scale)", type: "log", domain: [1, 10001], format: (v) => fmt.int(v) },
    y: { label: "No Condorcet winner", domain: [0, Math.min(1, Math.max(0.1, ...ys) * 1.15)], format: (v) => fmt.pct(v, Math.abs(v * 100 - Math.round(v * 100)) < 1e-9 ? 0 : 2) },
    series,
    marks,
    empty: "Working out the exact values…",
  });
}

loadPreset(PRESETS[0]);
