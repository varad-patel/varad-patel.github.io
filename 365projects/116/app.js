// Day 116: P-Hacking Game. Interface.
import { $, el, fmt, mount, slider, numberField, select, segmented, checkbox, button, stat, note, chart, randomSeed, palette } from "../kit/kit.js";
import * as M from "./logic.js";

mount();

const ALPHAS = [0.05, 0.01, 0.005];
const SPECS = M.allSpecs();
const SEED_MAX = 4294967295;
const state = {
  alpha: 0.05,
  seed: 116, study: M.makeStudy(116), spec: { ...M.PREREGISTERED }, log: [], method: "none", last: null, allRun: false,
  forks: new Set(M.FORKS.map((f) => f.id)), studies: 2000, simSeed: 116, sim: null,
  k: 20, share: 0, d: 0.5, n: 20, rounds: 2000, testSeed: 116, tests: null,
};

// The next slice is queued with a message rather than setTimeout, which browsers delay by at least 4 ms once
// timers nest; the page still draws and answers input between slices.
const nextTask = (() => {
  const ch = new MessageChannel(), queue = [];
  ch.port1.onmessage = () => queue.shift()?.();
  return (fn) => { queue.push(fn); ch.port2.postMessage(0); };
})();
/* ---------- formatting ---------- */
const pText = (p) => (p < 0.0001 ? "below 0.0001" : fmt.num(p, p < 0.001 ? 4 : 3));
const pEq = (p) => (p < 0.0001 ? "p < 0.0001" : `p = ${pText(p)}`);
const alphaText = () => String(state.alpha);
const pct = (x, d = 1) => fmt.pct(x, d);
const plural = (n, one, many) => `${fmt.int(n)} ${n === 1 ? one : many}`;
const groupShort = ["No walk", "10 min", "20 min"];
const unitOf = (s) => (s.compare === "trend" ? "points per step" : "points");
const methodLabel = (id) => M.METHODS.find((m) => m.id === id).label;

/* ---------- top: significance level and jump links ---------- */
const alphaSel = select({
  label: "Significance level, α", value: "0.05",
  options: ALPHAS.map((a) => ({ value: String(a), label: `${a}${a === 0.05 ? " (the usual convention)" : ""}` })),
  hint: "A result counts as significant when its p-value is below α. Used in all three parts.",
  onChange: (v) => { state.alpha = Number(v); drawGame(); drawForks(); scheduleTests(0); },
});
const jumps = el("nav", { class: "row ph-jump small", "aria-label": "Parts of the tool" },
  el("a", { href: "#ph-game" }, "1. Your study"), el("a", { href: "#ph-forks" }, "2. Many studies"), el("a", { href: "#ph-tests" }, "3. Many hypotheses"));
const top = el("div", { class: "ph-top" }, el("div", { class: "ph-alpha" }, alphaSel.el), jumps);

/* ======================================================================= part 1 */

const seedField = numberField({ label: "Study number (the random seed)", min: 0, max: SEED_MAX, step: 1, value: state.seed, hint: "The same number always gives the same students and scores." });
seedField.input.addEventListener("input", () => readSeed());
const seedMsg = el("div", { class: "ph-msg" });
const newStudyBtn = button("New study", () => {
  setStudy(randomSeed());
  seedField.value = state.seed;
  seedMsg.replaceChildren();
}, { small: true });

const outcomeSel = select({ label: "Outcome", value: "0", options: M.DESIGN.outcomes.map((o, i) => ({ value: String(i), label: o })), onChange: (v) => { state.spec.outcome = Number(v); } });
const compareSel = select({ label: "Which groups", value: "2v0", options: M.COMPARISONS.map((c) => ({ value: c.id, label: c.label })), onChange: (v) => { state.spec.compare = v; } });
const nSeg = segmented({
  label: "Students per group", value: "20",
  options: [{ value: "20", label: "First 20" }, { value: "30", label: "All 30 (recruit 10 more)" }],
  onChange: (v) => { state.spec.n = Number(v); },
});
const whoSeg = segmented({ label: "Who", value: "all", options: M.WHO.map((w) => ({ value: w.id, label: w.label })), onChange: (v) => { state.spec.who = v; syncCovariate(); } });
const covSel = select({ label: "Adjustment", value: "none", options: M.COVARIATES.map((c) => ({ value: c.id, label: c.label })), onChange: (v) => { state.spec.covariate = v; } });
const covHint = el("div", { class: "hint" });
covSel.el.append(covHint);
const outlierBox = checkbox({ label: "Drop outliers: scores more than 2 SD from their group's mean", onChange: (on) => { state.spec.outliers = on; } });
const runBtn = button("Run this analysis", () => { runOne(); }, { primary: true });
const preBtn = button("Back to the preregistered analysis", () => { state.spec = { ...M.PREREGISTERED }; syncSpec(); runOne(); preBtn.focus(); }, { small: true });
const allBtn = button(`Try all ${SPECS.length} analyses`, () => { runAll(); }, { small: true });

function syncCovariate() {
  const all = state.spec.who === "all";
  covSel.input.disabled = !all;
  if (!all) { state.spec.covariate = "none"; covSel.value = "none"; }
  covHint.textContent = all ? "Gender is recorded for every student." : "An adjustment for gender needs both genders: choose Everyone to use it.";
}
function syncSpec() {
  outcomeSel.value = String(state.spec.outcome);
  compareSel.value = state.spec.compare;
  nSeg.value = String(state.spec.n);
  whoSeg.value = state.spec.who;
  covSel.value = state.spec.covariate;
  outlierBox.checked = state.spec.outliers;
  syncCovariate();
}

const gameControls = el("div", { class: "controls" },
  el("p", { class: "small ph-story" }, "You ran an experiment to test whether a walk before a test helps students. Each of three groups (no walk, a 10-minute walk, a 20-minute walk) had 20 students, with 10 more on a waiting list. In this simulation the walk does nothing: every score is random noise. Before seeing the data you registered one analysis: the memory test, 20-minute walk against no walk, 20 per group."),
  el("div", { class: "field" }, seedField.el, seedMsg, el("div", { class: "row" }, newStudyBtn)),
  outcomeSel.el, compareSel.el, nSeg.el, whoSeg.el, covSel.el, outlierBox.el,
  el("div", { class: "row" }, runBtn), el("div", { class: "row" }, preBtn, allBtn));

const resultBox = el("div", { class: "ph-result" });
const gameStatus = el("p", { class: "sr-only", role: "status" });
const dotBox = el("div");
const corrSeg = segmented({ label: "Correct for the number of analyses you ran", value: "none", options: M.METHODS.map((m) => ({ value: m.id, label: m.label })), onChange: (v) => { state.method = v; drawLog(); } });
const logSummary = el("p", { class: "small" });
const logBox = el("div", { class: "ph-logbox" });
const clearBtn = button("Clear the list of analyses", () => { state.log = []; state.allRun = false; runOne(); runBtn.focus(); }, { small: true });
const gameOut = el("div", { class: "out" }, resultBox, gameStatus, dotBox,
  el("div", { class: "ph-logwrap" }, el("h3", { class: "ph-h3", text: "Every analysis you ran on this study" }), corrSeg.el, logSummary, logBox, el("div", { class: "row" }, clearBtn)));

const dotChart = chart(dotBox, { height: 300, series: [], hover: "point" });

function readSeed() {
  const raw = seedField.input.value.trim(), v = Number(raw);
  if (raw === "" || !Number.isInteger(v) || v < 0 || v > SEED_MAX) {
    seedField.input.classList.add("invalid");
    seedMsg.replaceChildren(note("bad", `Study number: give a whole number from 0 to ${fmt.int(SEED_MAX)}. The study below is still number ${fmt.int(state.seed)}.`));
    return;
  }
  seedField.input.classList.remove("invalid");
  seedMsg.replaceChildren();
  if (v !== state.seed) setStudy(v);
}

function setStudy(seed) {
  state.seed = seed;
  state.study = M.makeStudy(seed);
  state.log = [];
  state.allRun = false;
  state.spec = { ...M.PREREGISTERED };
  syncSpec();
  runOne();
}

function record(result) {
  const key = M.specKey(result.spec);
  if (!state.log.some((e) => M.specKey(e.spec) === key)) state.log.push(result);
}

function runOne() {
  const spec = { ...state.spec };
  const res = M.analyse(state.study, spec);
  record(res);
  state.last = res;
  drawGame();
  gameStatus.textContent = res.error ? res.error : `${pEq(res.p)}. ${res.p < state.alpha ? "Significant" : "Not significant"} at ${alphaText()}. Analyses run on this study: ${state.log.length}.`;
}

function runAll() {
  for (const s of SPECS) record(M.analyse(state.study, s));
  state.allRun = true;
  drawGame();
  const ok = state.log.filter((e) => !e.error);
  const sig = ok.filter((e) => e.p < state.alpha).length;
  gameStatus.textContent = `All ${SPECS.length} analyses run: ${sig} of ${ok.length} have p below ${alphaText()}.`;
}

function writeUp(res) {
  const s = res.spec, c = M.COMPARISONS.find((x) => x.id === s.compare);
  const who = s.who === "women" ? "Women who" : s.who === "men" ? "Men who" : "Students who";
  const test = M.DESIGN.outcomes[s.outcome].toLowerCase();
  const dir = res.estimate > 0 ? "higher" : "lower";
  const size = fmt.num(Math.abs(res.estimate), 1);
  if (s.compare === "trend") return `"Each extra 10 minutes of walking went with ${size} points ${dir} on the ${test} (${pEq(res.p)})."`;
  const [a, b] = c.groups.map((g) => M.DESIGN.groups[g].toLowerCase());
  return `"${who} had a ${b} scored ${size} points ${dir} on the ${test} than those who had ${a === "no walk" ? "no walk" : `a ${a}`} (${pEq(res.p)})."`;
}

function drawResult() {
  const res = state.last;
  if (!res) { resultBox.replaceChildren(); return; }
  const pre = M.sameSpec(res.spec, M.PREREGISTERED);
  const head = el("p", { class: "ph-spec small" }, el("strong", { text: pre ? "Preregistered analysis: " : "This analysis: " }), M.describe(res.spec), ".");
  if (res.error) { resultBox.replaceChildren(head, note("warn", res.error, " Choose different options.")); return; }
  const sig = res.p < state.alpha;
  const dropped = res.dropped.length ? ` ${plural(res.dropped.length, "score was", "scores were")} dropped as outliers.` : "";
  const nums = `Difference ${fmt.signed(res.estimate, 2)} ${unitOf(res.spec)}, standard error ${fmt.num(res.se, 2)}, t = ${fmt.num(res.t, 2)} with ${fmt.int(res.df)} degrees of freedom.${dropped}`;
  const k = state.log.filter((e) => !e.error).length;
  const body = sig
    ? [el("strong", { text: `${pEq(res.p)}: below ${alphaText()}, so it counts as significant.` }), ` Written up, it would read: ${writeUp(res)} `, el("strong", { text: "It is a false positive." }), ` Every score in this study is noise. You have run ${plural(k, "analysis", "analyses")}; turn on a correction below to see whether it survives.`]
    : [el("strong", { text: `${pEq(res.p)}: not significant at ${alphaText()}.` }), pre ? " The walk made no difference, which is the truth here: every score is noise. Try other analyses on the same data and see how long it takes to find something." : " Keep trying other choices, or try them all at once."];
  resultBox.replaceChildren(head, note(sig ? "warn" : "", ...body), el("p", { class: "small muted", text: nums }));
}

function drawDots() {
  const res = state.last;
  if (!res || res.error) { dotChart.update({ title: "The scores in this analysis", subtitle: "", series: [], marks: [], empty: "This analysis could not be run" }); return; }
  const s = res.spec, c = M.COMPARISONS.find((x) => x.id === s.compare);
  const pos = new Map(c.groups.map((g, i) => [g, i]));
  const jitter = (k) => (((k * 2654435761) >>> 0) / 4294967296 - 0.5) * 0.5;
  const val = (k) => M.outcomeOf(state.study, k, s.outcome);
  const label = (k) => `${M.DESIGN.groups[Math.floor(k / M.DESIGN.perGroup)]}, ${state.study.man[k] ? "man" : "woman"}: ${fmt.num(val(k), 1)} points`;
  const kept = res.rows.map((k) => ({ x: pos.get(Math.floor(k / M.DESIGN.perGroup)) + jitter(k), y: val(k), label: label(k) }));
  const gone = res.dropped.map((k) => ({ x: pos.get(Math.floor(k / M.DESIGN.perGroup)) + jitter(k), y: val(k), label: `${label(k)} (dropped)` }));
  const means = [];
  c.groups.forEach((g, i) => {
    const ys = res.rows.filter((k) => Math.floor(k / M.DESIGN.perGroup) === g).map(val);
    const m = ys.reduce((a, b) => a + b, 0) / ys.length;
    means.push([i - 0.32, m], [i + 0.32, m], [NaN, NaN]);
  });
  const series = [{ name: "Scores used", type: "scatter", color: 0, data: kept, r: 3.5 }];
  if (gone.length) series.push({ name: "Dropped as outliers", type: "scatter", color: "#8a94a3", data: gone, r: 3.5 });
  series.push({ name: "Group average", type: "line", color: "#16233b", width: 2.5, hover: false, data: means });
  const ys = [...kept, ...gone].map((p) => p.y);
  const lo = Math.floor(Math.min(...ys) / 10) * 10, hi = Math.ceil(Math.max(...ys) / 10) * 10;
  dotChart.update({
    title: `${M.DESIGN.outcomes[s.outcome]}: the scores in this analysis`,
    subtitle: `Each dot is a student${s.who === "all" ? "" : ` (${s.who} only)`}; the bar is the group average. Spread sideways only so the dots do not hide each other.`,
    label: `Dot plot of ${M.DESIGN.outcomes[s.outcome].toLowerCase()} scores by group`,
    x: { domain: [-0.5, c.groups.length - 0.5], ticks: c.groups.length, format: (v) => { const i = Math.round(v); return Math.abs(v - i) < 1e-9 && c.groups[i] != null ? groupShort[c.groups[i]] : ""; } },
    y: { label: "Score (points)", domain: [lo, hi], format: (v) => fmt.num(v, 0) },
    series, marks: [], legend: true,
  });
}

function drawLog() {
  const ok = state.log.filter((e) => !e.error);
  const failed = state.log.length - ok.length;
  const adj = M.adjust(ok.map((e) => e.p), state.method);
  const adjOf = new Map(ok.map((e, i) => [e, adj[i]]));
  const raw = ok.filter((e) => e.p < state.alpha).length;
  const after = ok.filter((e) => adjOf.get(e) < state.alpha).length;
  const k = ok.length;
  let text = `${plural(k, "analysis", "analyses")} run on study ${fmt.int(state.seed)}${failed ? ` (${fmt.int(failed)} more could not be fitted)` : ""}: ${fmt.int(raw)} with p below ${alphaText()}.`;
  if (state.allRun) text += ` If every analysis had an exact ${fmt.pct(state.alpha, state.alpha < 0.01 ? 1 : 0)} chance of a false positive, ${fmt.num(k * state.alpha, 1)} would be expected on average; they are not independent, because they all use the same students.`;
  if (state.method !== "none") text += ` With the ${methodLabel(state.method)} correction for ${plural(k, "analysis", "analyses")}, ${after === 0 ? "none is" : `${fmt.int(after)} ${after === 1 ? "is" : "are"}`} still significant.`;
  else if (raw) text += " Choose a correction to account for how many you ran. It can only count the analyses in this list, not the ones you would have tried had the data come out differently.";
  logSummary.textContent = text;

  // The table is kept between redraws: existing rows are updated in place, new rows are added in batches of 40 so
  // that running all 240 analyses never holds the page for long.
  if (logRows.length > state.log.length || (logRows.length && logRows[0].e !== state.log[0])) { logJob++; logRows = []; logBody.replaceChildren(); }
  logView = { adjOf, label: `Adjusted p (${methodLabel(state.method)})` };
  logTable.classList.toggle("ph-noadj", state.method === "none");
  logHeadAdj.textContent = logView.label;
  for (const r of logRows) fillRow(r);
  const job = logJob;
  const add = () => {
    if (job !== logJob) return;
    const frag = document.createDocumentFragment();
    const end = Math.min(state.log.length, logRows.length + 40);
    for (let i = logRows.length; i < end; i++) { const r = makeRow(state.log[i], i); logRows.push(r); frag.append(r.tr); }
    logBody.append(frag);
    if (end < state.log.length) nextTask(add);
  };
  add();
}

const logHeadAdj = el("th", { scope: "col", class: "num ph-adj" });
const logBody = el("tbody");
const logTable = el("table", { class: "tbl ph-rt ph-log ph-noadj" },
  el("caption", { class: "sr-only", text: "Analyses run on this study, in the order they were run" }),
  el("thead", {}, el("tr", {}, ["Run", "Analysis", "Difference", "p"].map((h, j) => el("th", { scope: "col", class: j === 1 ? null : "num", text: h })), logHeadAdj, el("th", { scope: "col", text: "Verdict" }))),
  logBody);
logBox.append(el("div", { class: "ph-logscroll", tabindex: "0", role: "region", "aria-label": "Analyses run on this study" }, logTable));
let logRows = [], logJob = 0, logView = { adjOf: new Map(), label: "" };

function makeRow(e, i) {
  const td = (lab, text, num) => el("td", { class: num ? "num" : null, "data-label": lab, text });
  const adj = el("td", { class: "num ph-adj" }), verdict = el("td", { "data-label": "Verdict" });
  const tr = el("tr", {},
    td("Run", String(i + 1), true),
    el("th", { scope: "row", "data-label": "Analysis", text: M.describe(e.spec) }),
    td("Difference", e.error ? "–" : `${fmt.signed(e.estimate, 2)} ${unitOf(e.spec)}`, true),
    td("p", e.error ? "–" : pText(e.p), true),
    adj, verdict);
  const r = { e, tr, adj, verdict };
  fillRow(r);
  return r;
}

function fillRow({ e, tr, adj, verdict }) {
  const a = logView.adjOf.get(e);
  adj.dataset.label = logView.label;
  adj.textContent = e.error ? "–" : pText(a);
  const p = e.error ? NaN : state.method === "none" ? e.p : a;
  verdict.textContent = e.error ? "Could not be fitted" : p < state.alpha ? "Significant" : "Not significant";
  tr.classList.toggle("ph-sig", p < state.alpha);
}

function drawGame() { drawResult(); drawDots(); drawLog(); }

/* ======================================================================= part 2 */

const forkBoxes = M.FORKS.map((f) => ({ f, box: checkbox({ label: f.label, checked: true, onChange: (on) => { on ? state.forks.add(f.id) : state.forks.delete(f.id); drawForks(); } }) }));
const studiesField = numberField({ label: "Studies to simulate", min: M.LIMITS.studiesMin, max: M.LIMITS.studiesMax, step: 1, value: state.studies, hint: `A whole number from ${fmt.int(M.LIMITS.studiesMin)} to ${fmt.int(M.LIMITS.studiesMax)}. 2,000 take a few seconds, 10,000 up to half a minute.` });
const simSeedField = numberField({ label: "Random seed", min: 0, max: SEED_MAX, step: 1, value: state.simSeed, hint: "The same seed gives the same studies." });
const forkMsg = el("div", { class: "ph-msg" });
const simBtn = button("Run the studies", () => { startSim(true); }, { primary: true });
const stopBtn = button("Stop", () => {
  simJob++;
  simProgress.textContent = state.sim ? "Stopped. The results below are from the last finished run." : "Stopped before the first run finished. Press Run the studies to start again.";
  stopBtn.hidden = true; simBtn.disabled = false; drawForks(); simBtn.focus();
}, { small: true });
stopBtn.hidden = true;
const forkControls = el("div", { class: "controls" },
  el("p", { class: "small" }, "Now run the same study thousands of times, always on fresh noise. A researcher who takes the forks ticked below tries every analysis they allow and reports the study as a finding if any one of them reaches p below α."),
  el("div", { class: "field", role: "group", "aria-label": "The researcher's forks" }, el("div", { class: "lab" }, el("span", { text: "The researcher's forks" })), forkBoxes.map((b) => b.box.el)),
  studiesField.el, simSeedField.el, forkMsg, el("div", { class: "row" }, simBtn, stopBtn));

const fK = stat("Analyses tried per study");
const fRate = stat("Studies with a 'finding'");
const fBonf = stat("With Bonferroni over those analyses");
const fIndep = stat("If they were independent tests");
const simProgress = el("p", { class: "small muted ph-progress" });
const forkVerdict = el("div");
const forkStatus = el("p", { class: "sr-only", role: "status" });
const forkBars = el("div", { class: "ph-bars" });
const forkOut = el("div", { class: "out" }, el("div", { class: "stats" }, fK.el, fRate.el, fBonf.el, fIndep.el), simProgress, forkVerdict, forkStatus, forkBars);

let simJob = 0;
// Long work runs in slices of about 12 ms, so the page never stops answering. alive() says whether the job is still wanted.
function runSliced(gen, alive, onStep, done) {
  const step = () => {
    if (!alive()) return;
    const start = performance.now();
    for (;;) {
      const s = gen.next();
      if (s.done) { done(s.value); return; }
      if (performance.now() - start > 12) { onStep?.(s.value); break; }
    }
    nextTask(step);
  };
  nextTask(step);
}

function readForkInputs() {
  const problems = [];
  const n = Number(studiesField.input.value), seed = Number(simSeedField.input.value);
  const badN = studiesField.input.value.trim() === "" || !Number.isInteger(n) || n < M.LIMITS.studiesMin || n > M.LIMITS.studiesMax;
  const badS = simSeedField.input.value.trim() === "" || !Number.isInteger(seed) || seed < 0 || seed > SEED_MAX;
  if (badN) problems.push(`Studies to simulate: give a whole number from ${fmt.int(M.LIMITS.studiesMin)} to ${fmt.int(M.LIMITS.studiesMax)}.`);
  if (badS) problems.push(`Random seed: give a whole number from 0 to ${fmt.int(SEED_MAX)}.`);
  studiesField.input.classList.toggle("invalid", badN);
  simSeedField.input.classList.toggle("invalid", badS);
  forkMsg.replaceChildren(...(problems.length ? [note("bad", problems.join(" "), state.sim ? " The results shown are from the last valid run." : "")] : []));
  if (problems.length) return false;
  state.studies = n; state.simSeed = seed;
  return true;
}
studiesField.input.addEventListener("input", () => readForkInputs());
simSeedField.input.addEventListener("input", () => readForkInputs());

// fromVisitor: the visitor pressed Run, so focus goes back to the button when it is enabled again (it is disabled
// while the run lasts, which drops focus). The run on load leaves focus and scroll alone.
function startSim(fromVisitor = false) {
  if (!readForkInputs()) return;
  const id = ++simJob;
  const t0 = performance.now();
  simBtn.disabled = true;
  stopBtn.hidden = false;
  simProgress.textContent = `Simulating ${fmt.int(state.studies)} studies: 0%.`;
  runSliced(M.simulateStudies({ studies: state.studies, seed: state.simSeed }), () => id === simJob,
    (p) => { simProgress.textContent = `Simulating ${fmt.int(state.studies)} studies: ${Math.floor((100 * p.done) / p.of)}%.`; },
    (sim) => {
      if (id !== simJob) return;
      state.sim = sim;
      simBtn.disabled = false;
      stopBtn.hidden = true;
      const focusBack = fromVisitor && (document.activeElement === stopBtn || document.activeElement === document.body);
      simProgress.textContent = `${fmt.int(sim.studies)} studies of pure noise, seed ${fmt.int(state.simSeed)}, each analysed ${SPECS.length} ways (${fmt.num((performance.now() - t0) / 1000, 1)} seconds).`;
      drawForks(true);
      if (focusBack) simBtn.focus();
    });
}

// Rates of the fixed strategies do not change when a fork is ticked, so they are kept until the simulation or α changes;
// with 10,000 studies recounting all of them on every tick took about 50 ms.
const rateCache = { sim: null, alpha: NaN, map: new Map() };
function rateOf(sim, ix) {
  if (rateCache.sim !== sim || rateCache.alpha !== state.alpha) { rateCache.sim = sim; rateCache.alpha = state.alpha; rateCache.map.clear(); }
  const key = ix.join(",");
  if (!rateCache.map.has(key)) rateCache.map.set(key, M.strategyRate(sim, ix, state.alpha));
  return rateCache.map.get(key);
}

function drawForks(announce = false) {
  const sim = state.sim;
  const on = [...state.forks];
  const idx = M.strategyIndex(SPECS, on);
  fK.set(fmt.int(idx.length), on.length ? `${on.length} of 6 forks taken` : "one preregistered analysis");
  fIndep.set(pct(M.anyFalse(idx.length, state.alpha)), `1 − (1 − ${alphaText()})^${idx.length}`);
  if (!sim) { const running = !stopBtn.hidden; fRate.set("–", running ? "running" : "not run yet"); fBonf.set("–", ""); return; }
  const r = rateOf(sim, idx);
  fRate.set(pct(r.rate), `95% interval ${pct(r.ci[0])} to ${pct(r.ci[1])}`);
  fBonf.set(pct(r.rateBonf), `each analysis tested at α / ${fmt.int(idx.length)}`);
  const aPct = pct(state.alpha, state.alpha < 0.01 ? 1 : 0);
  // Compare a simulated rate with alpha using its 95% interval, so the words follow the numbers.
  const vsAlpha = (rate, ci) => (ci[0] > state.alpha ? (rate / state.alpha >= 1.95 ? `${fmt.num(rate / state.alpha, 1)} times the ${aPct} that α promises` : `more than the ${aPct} that α promises`) : ci[1] < state.alpha ? `less than α` : `close to α = ${alphaText()}`);
  const indep = M.anyFalse(idx.length, state.alpha);
  let text;
  if (idx.length === 1) text = `With one analysis decided in advance, ${pct(r.rate)} of the ${fmt.int(r.studies)} studies found a 'significant' walk effect: ${vsAlpha(r.rate, r.ci)}.`;
  else {
    text = `Taking ${on.length === 1 ? "this fork" : `these ${on.length} forks`}, ${pct(r.rate)} of ${fmt.int(r.studies)} studies of pure noise found a 'significant' walk effect somewhere: ${vsAlpha(r.rate, r.ci)}.`;
    if (r.ci[1] < indep) text += ` Independent tests would do worse (${pct(indep)}), but these ${fmt.int(idx.length)} analyses share students, so they tend to agree.`;
    text += ` A Bonferroni correction over the ${fmt.int(idx.length)} gives ${pct(r.rateBonf)}: ${vsAlpha(r.rateBonf, r.ciBonf)}.`;
    if (r.ciBonf[0] > state.alpha) text += state.forks.has("outliers")
      ? " Bonferroni assumes each analysis keeps its own α, and a t-test run after dropping outliers does not: see the bar for the single preregistered analysis with outliers dropped."
      : " That is more than simulation error would explain: try more studies or another seed.";
    else if (r.ciBonf[1] < state.alpha) text += " Bonferroni allows for the worst case, and these overlapping analyses are far from it.";
  }
  forkVerdict.replaceChildren(note(idx.length > 1 && r.ci[0] > state.alpha ? "warn" : "", text));
  if (announce) forkStatus.textContent = text;

  // One bar pair per strategy: no forks, each fork alone, the visitor's choice, all six.
  const strategies = [{ label: "One preregistered analysis", on: [] }, { label: "The same analysis with outliers dropped", ix: [SPECS.findIndex((x) => M.sameSpec(x, { ...M.PREREGISTERED, outliers: true }))] }, ...M.FORKS.map((f) => ({ label: f.short, on: [f.id] }))];
  const all = M.FORKS.map((f) => f.id);
  const key = (a) => [...a].sort().join(",");
  if (on.length > 1 && key(on) !== key(all)) strategies.push({ label: "Your choice of forks", on, yours: true });
  strategies.push({ label: "All six forks", on: all, yours: key(on) === key(all) });
  if (on.length === 1) strategies.find((s) => s.on && s.on.length === 1 && s.on[0] === on[0]).yours = true;
  if (on.length === 0) strategies[0].yours = true;
  const rows = strategies.map((s) => {
    const ix = s.ix || M.strategyIndex(SPECS, s.on);
    const q = rateOf(sim, ix);
    const bar = (v, color, name) => el("span", { class: "ph-track" }, el("span", { class: "ph-fill", style: { width: `${Math.max(0.4, v * 100)}%`, background: color }, title: `${name}: ${pct(v)}` }));
    return el("li", { class: s.yours ? "ph-yours" : null },
      el("span", { class: "ph-bl" }, el("span", { class: "ph-bname", text: s.label + (s.yours ? " (ticked now)" : "") }), el("span", { class: "ph-bk", text: plural(ix.length, "analysis", "analyses") })),
      el("span", { class: "ph-bpair" },
        el("span", { class: "ph-brow" }, bar(q.rate, palette[1], "No correction"), el("span", { class: "ph-bv", text: pct(q.rate) })),
        el("span", { class: "ph-brow" }, bar(q.rateBonf, palette[0], "Bonferroni"), el("span", { class: "ph-bv", text: pct(q.rateBonf) }))));
  });
  forkBars.replaceChildren(
    el("p", { class: "chart-title", text: "Share of studies of pure noise that produce a 'significant' result" }),
    el("p", { class: "chart-sub", text: `The preregistered analysis, each fork alone, then forks together, on the same ${fmt.int(sim.studies)} simulated studies. The dashed line is α = ${alphaText()}.` }),
    el("div", { class: "chart-legend" }, el("span", {}, el("i", { style: { background: palette[1] } }), "No correction"), el("span", {}, el("i", { style: { background: palette[0] } }), "Bonferroni over the analyses tried")),
    el("ol", { class: "ph-blist", style: { "--alpha": `${state.alpha * 100}%` } }, rows));
}

/* ======================================================================= part 3 */

const kSlider = slider({ label: "Independent hypotheses tested, k", min: 1, max: M.LIMITS.kMax, step: 1, value: state.k, format: (v) => fmt.int(v), onInput: (v) => { state.k = v; shareSlider.value = shareSlider.value; scheduleTests(); } });
// Setting the share slider to its own value redraws its readout, "90% (9 of 10)", for the new k.
const shareSlider = slider({
  label: "Share of them with a real effect", min: 0, max: 90, step: 5, value: 0,
  format: (v) => (v === 0 ? "0% (pure noise)" : `${v}% (${fmt.int(Math.round((v / 100) * state.k))} of ${fmt.int(state.k)})`),
  onInput: (v) => { state.share = v / 100; dSlider.input.disabled = v === 0; scheduleTests(); },
});
const dSlider = slider({ label: "Size of a real effect, d (in standard deviations)", min: 0.1, max: 1.5, step: 0.05, value: state.d, format: (v) => fmt.num(v, 2), onInput: (v) => { state.d = v; scheduleTests(); } });
dSlider.input.disabled = true;
const nField = numberField({ label: "Students per group in each test", min: M.LIMITS.nMin, max: M.LIMITS.nMax, step: 1, value: state.n, hint: `A whole number from ${M.LIMITS.nMin} to ${M.LIMITS.nMax}.` });
const roundsField = numberField({ label: "Rounds to simulate", min: M.LIMITS.roundsMin, max: M.LIMITS.roundsMax, step: 1, value: state.rounds, hint: `A whole number from ${fmt.int(M.LIMITS.roundsMin)} to ${fmt.int(M.LIMITS.roundsMax)}.` });
const testSeedField = numberField({ label: "Random seed", min: 0, max: SEED_MAX, step: 1, value: state.testSeed });
const testMsg = el("div", { class: "ph-msg" });
for (const f of [nField, roundsField, testSeedField]) f.input.addEventListener("input", () => scheduleTests());
const testControls = el("div", { class: "controls" },
  el("p", { class: "small" }, "A different researcher tests k separate hypotheses, each with its own fresh data, once each. With no real effects, every 'significant' result is false. The corrections below change how small a p-value must be."),
  kSlider.el, shareSlider.el, dSlider.el, nField.el, roundsField.el, testSeedField.el, testMsg);

const tNone = stat("At least one false positive, no correction");
const tBonf = stat("With Bonferroni");
const tHolm = stat("With Holm");
const tBh = stat("With Benjamini–Hochberg");
const testProgress = el("p", { class: "small muted ph-progress" });
const testVerdict = el("div");
const testStatus = el("p", { class: "sr-only", role: "status" });
const testTable = el("div");
const fwerBox = el("div"), histBox = el("div");
const testOut = el("div", { class: "out" }, el("div", { class: "stats" }, tNone.el, tBonf.el, tHolm.el, tBh.el), testProgress, testVerdict, testStatus, testTable, fwerBox, histBox);
const fwerChart = chart(fwerBox, { height: 300, series: [] });
const histChart = chart(histBox, { height: 240, series: [] });

let testJob = 0, testTimer = 0;
function scheduleTests(delay = 250) { clearTimeout(testTimer); testTimer = setTimeout(startTests, delay); }

function readTestInputs() {
  const n = Number(nField.input.value), rounds = Number(roundsField.input.value), seed = Number(testSeedField.input.value);
  const problems = M.checkTests({ k: state.k, share: state.share, d: state.d, n: nField.input.value.trim() === "" ? NaN : n, rounds: roundsField.input.value.trim() === "" ? NaN : rounds, alpha: state.alpha });
  const badSeed = testSeedField.input.value.trim() === "" || !Number.isInteger(seed) || seed < 0 || seed > SEED_MAX;
  if (badSeed) problems.push(`Random seed: give a whole number from 0 to ${fmt.int(SEED_MAX)}.`);
  nField.input.classList.toggle("invalid", problems.some((p) => p.startsWith("Students")));
  roundsField.input.classList.toggle("invalid", problems.some((p) => p.startsWith("Rounds")));
  testSeedField.input.classList.toggle("invalid", badSeed);
  testMsg.replaceChildren(...(problems.length ? [note("bad", problems.join(" "), state.tests ? " The results shown are from the last valid settings." : "")] : []));
  if (problems.length) return null;
  return { k: state.k, real: Math.round(state.share * state.k), d: state.d, n, alpha: state.alpha, rounds, seed };
}

function startTests() {
  const params = readTestInputs();
  if (!params) { testJob++; testProgress.textContent = ""; return; }
  const id = ++testJob;
  testProgress.textContent = "Simulating: 0%.";
  runSliced(M.simulateTests(params), () => id === testJob,
    (p) => { testProgress.textContent = `Simulating: ${Math.floor((100 * p.done) / p.of)}%.`; },
    (res) => { if (id !== testJob) return; state.tests = { params, res, theory: M.testsTheory(params) }; testProgress.textContent = ""; drawTests(); });
}

function drawTests() {
  const { params, res, theory } = state.tests;
  const R = res.results, T = theory;
  const k0 = params.k - params.real;
  const ci = (r) => `95% interval ${pct(r.fwerCi[0])} to ${pct(r.fwerCi[1])}`;
  if (k0 === 0) {
    for (const t of [tNone, tBonf, tHolm, tBh]) t.set("–", "every hypothesis is real, so none can be false");
  } else {
    tNone.set(pct(R.none.fwer), `theory ${pct(T.none.fwer)}; ${ci(R.none)}`);
    tBonf.set(pct(R.bonferroni.fwer), `theory ${pct(T.bonferroni.fwer)}, never above α`);
    tHolm.set(pct(R.holm.fwer), params.real === 0 ? `theory ${pct(T.holm.fwer)}, the same as Bonferroni here` : "theory: at most α");
    tBh.set(pct(R.bh.fwer), params.real === 0 ? `theory exactly ${pct(T.bh.fwer, 1)} with no real effects` : "controls the share of false discoveries instead");
  }

  const within = (r, theoryValue) => theoryValue >= r.fwerCi[0] && theoryValue <= r.fwerCi[1];
  const parts = [];
  if (k0 > 0) {
    parts.push(`Testing ${plural(params.k, "hypothesis", "hypotheses")}${params.real ? `, ${fmt.int(params.real)} of them real,` : " that are all false"} at α = ${alphaText()}, ${pct(R.none.fwer)} of ${fmt.int(params.rounds)} rounds produced at least one false positive. Theory for ${plural(k0, "true null", "true nulls")} says 1 − (1 − ${alphaText()})^${k0} = ${pct(T.none.fwer)}; the simulation is ${within(R.none, T.none.fwer) ? "within" : "outside"} its 95% interval of that.`);
    parts.push(` Bonferroni tests each hypothesis at ${alphaText()} / ${params.k} and brings the rate to ${pct(R.bonferroni.fwer)}.`);
  } else parts.push(`All ${plural(params.k, "hypothesis is", "hypotheses are")} real, so there are no false positives to make.`);
  if (params.real) {
    const lost = 1 - R.bonferroni.power / R.none.power;
    parts.push(` The price: Bonferroni finds ${pct(R.bonferroni.power)} of the real effects against ${pct(R.none.power)} with no correction (theory ${pct(T.bonferroni.power)} and ${pct(T.none.power)}${Number.isFinite(lost) && lost > 0 ? `, a loss of ${pct(lost, 0)} of them` : ""}). Benjamini–Hochberg finds ${pct(R.bh.power)} while keeping the share of false discoveries at ${pct(R.bh.fdr)}${R.bh.fdr <= T.bh.fdrAtMost + 2 * R.bh.fdrSe ? `, within simulation error of its bound of ${pct(T.bh.fdrAtMost)}` : `, above its bound of ${pct(T.bh.fdrAtMost)} by more than twice the simulation error: try more rounds`}.`);
  }
  testVerdict.replaceChildren(note("", ...parts));
  testStatus.textContent = parts.join("");

  // The table of all four procedures.
  const cols = ["Correction", "At least one false positive", "Theory", "False positives per round", ...(params.real ? ["Real effects found"] : []), "Discoveries that are false"];
  const theoryFwer = (m) => (k0 === 0 ? "–" : m === "none" || m === "bonferroni" ? pct(T[m].fwer) : m === "holm" ? (params.real ? `at most ${pct(params.alpha, 1)}` : pct(T.holm.fwer)) : params.real ? "not controlled" : pct(T.bh.fwer, 1));
  const rows = M.METHODS.map((m) => {
    const r = R[m.id];
    const cells = [
      [cols[0], m.label],
      [cols[1], k0 ? pct(r.fwer) : "–"],
      [cols[2], theoryFwer(m.id)],
      [cols[3], fmt.num(r.falsePerRound, 2) + (T[m.id].falsePerRound != null ? ` (theory ${fmt.num(T[m.id].falsePerRound, 2)})` : "")],
      ...(params.real ? [["Real effects found", pct(r.power) + (Number.isFinite(T[m.id].power) ? ` (theory ${pct(T[m.id].power)})` : "")]] : []),
      ["Discoveries that are false", pct(r.fdr) + (m.id === "bh" ? ` (bound ${pct(T.bh.fdrAtMost)})` : "")],
    ];
    return el("tr", {}, cells.map(([lab, v], j) => el(j === 0 ? "th" : "td", { scope: j === 0 ? "row" : null, class: j ? "num" : null, "data-label": lab }, v)));
  });
  testTable.replaceChildren(el("div", { class: "ph-rtbox" }, el("table", { class: "tbl ph-rt" },
    el("caption", { text: `${fmt.int(params.rounds)} rounds of ${plural(params.k, "test", "tests")}, ${params.real ? `${fmt.int(params.real)} real (d = ${fmt.num(params.d, 2)}, ${params.n} per group)` : "all on pure noise"}` }),
    el("thead", {}, el("tr", {}, cols.map((c, j) => el("th", { scope: "col", class: j ? "num" : null, text: c })))),
    el("tbody", {}, rows))));

  // Familywise error against k: theory curves and the simulated points at the chosen k.
  const ks = Array.from({ length: M.LIMITS.kMax }, (_, i) => i + 1);
  const k0of = (k) => k - Math.round(state.share * k);
  const series = [
    { name: "No correction, theory", type: "line", color: 1, data: ks.map((k) => [k, M.anyFalse(k0of(k), params.alpha)]) },
    { name: "Bonferroni, theory", type: "line", color: 0, data: ks.map((k) => [k, M.anyFalse(k0of(k), params.alpha / k)]) },
  ];
  if (k0 > 0) series.push({ name: "Simulated at your k", type: "scatter", color: "#16233b", r: 5, data: [
    { x: params.k, y: R.none.fwer, label: "No correction, simulated" },
    { x: params.k, y: R.bonferroni.fwer, label: "Bonferroni, simulated" },
    { x: params.k, y: R.holm.fwer, label: "Holm, simulated" },
    { x: params.k, y: R.bh.fwer, label: "Benjamini–Hochberg, simulated" },
  ] });
  fwerChart.update({
    title: "Chance of at least one false positive, against the number of hypotheses",
    subtitle: params.real ? `With ${pct(state.share, 0)} of hypotheses real, the curves count only the false ones. The dots are this run at k = ${params.k}.` : `Lines are the formulas; the dots are this run at k = ${params.k} (Holm and Benjamini–Hochberg land on the Bonferroni dot or near α).`,
    label: "Line chart of the familywise error rate against the number of hypotheses, with and without a Bonferroni correction",
    x: { label: "Hypotheses tested, k", domain: [1, M.LIMITS.kMax], format: (v) => fmt.int(v) },
    y: { label: "Chance of at least one false positive", domain: [0, 1], format: (v) => fmt.pct(v, 0) },
    series,
    marks: [{ type: "hline", y: params.alpha, text: `α = ${alphaText()}` }],
  });

  // p-values of the hypotheses that are pure noise: flat if the test is right.
  const total = res.nullCount;
  if (total) {
    const width = 0.05;
    histChart.update({
      title: "p-values of the hypotheses that are pure noise",
      subtitle: `${fmt.int(total)} p-values in bins of 0.05. Under no real effect a p-value is equally likely to fall anywhere between 0 and 1, so the bars should be level at the dashed line.`,
      label: "Histogram of p-values from tests of hypotheses with no real effect",
      x: { label: "p-value", domain: [0, 1], format: (v) => fmt.num(v, 1) },
      y: { label: "Share of p-values", format: (v) => fmt.pct(v, 0), zero: true },
      series: [{ name: "Share in each bin", type: "hist", color: 0, data: res.nullHist.map((c, i) => [i * width, (i + 1) * width, c / total]) }],
      marks: [{ type: "hline", y: width, text: "level line, 5% per bin" }],
    });
    histBox.hidden = false;
  } else histBox.hidden = true;
}

/* ---------- assemble ---------- */
const part = (id, title, ...kids) => el("div", { class: "ph-part", id }, el("h2", { class: "ph-h2", text: title }), ...kids);
$("#app").append(
  top,
  part("ph-game", "1. Your study: hunt for a result in pure noise", el("div", { class: "tool-grid" }, gameControls, gameOut)),
  part("ph-forks", "2. Many studies: how often do the forks find something?", el("div", { class: "tool-grid" }, forkControls, forkOut)),
  part("ph-tests", "3. Many hypotheses: what the corrections do", el("div", { class: "tool-grid" }, testControls, testOut)));

syncSpec();
runOne();
drawForks();
startSim();
startTests();
