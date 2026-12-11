// Day 117: Replication Crisis Simulator. Interface.
import { $, el, fmt, mount, slider, numberField, select, segmented, button, stat, note, chart, randomSeed, palette } from "../kit/kit.js";
import * as M from "./logic.js";

mount();

const SEED_MAX = 4294967295;
const state = { alpha: 0.05, field: null, sweep: null, meta: null };

/* ---------- helpers ---------- */
const pct = (x, d = 1) => fmt.pct(x, d);
const pctSmart = (x) => (x > 0 && x < 0.001 ? "below 0.1%" : fmt.pct(x, x < 0.1 ? 1 : 0));
const pText = (p) => (p < 0.0001 ? "p < 0.0001" : `p = ${fmt.num(p, p < 0.001 ? 4 : 3)}`);
const alphaText = () => String(state.alpha);
const odds = (v) => (v <= 50 ? `1 to ${fmt.num((100 - v) / v, (100 - v) % v === 0 ? 0 : 1)}` : `${fmt.num(v / (100 - v), v % (100 - v) === 0 ? 0 : 1)} to 1`);

// The next slice is queued with a message rather than setTimeout, which browsers delay by at least 4 ms once
// timers nest; the page still draws and answers input between slices.
const nextTask = (() => {
  const ch = new MessageChannel(), queue = [];
  ch.port1.onmessage = () => queue.shift()?.();
  return (fn) => { queue.push(fn); ch.port2.postMessage(0); };
})();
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

/** A whole-number box with limits: returns the value, or NaN and a message. */
function readInt(field, min, max, name) {
  const raw = field.input.value.trim(), v = Number(raw);
  const ok = raw !== "" && Number.isInteger(v) && v >= min && v <= max;
  field.input.classList.toggle("invalid", !ok);
  return ok ? { v } : { v: NaN, msg: `${name}: give a whole number from ${fmt.int(min)} to ${fmt.int(max)}.` };
}

/* ---------- top ---------- */
const alphaSel = select({
  label: "Significance level, α", value: "0.05",
  options: M.ALPHAS.map((a) => ({ value: String(a), label: `${a}${a === 0.05 ? " (the usual convention)" : ""}` })),
  hint: "A study's result counts as a finding when p is below α. Used in both parts.",
  onChange: (v) => { state.alpha = Number(v); scheduleField(0); drawMetaNow(); },
});
const top = el("div", { class: "rc-top" }, el("div", { class: "rc-alpha" }, alphaSel.el),
  el("nav", { class: "row rc-jump small", "aria-label": "Parts of the tool" }, el("a", { href: "#rc-field" }, "1. A field of research"), el("a", { href: "#rc-meta" }, "2. A meta-analysis")));

/* ======================================================================= part 1 */

const L = M.LIMITS;
const piS = slider({ label: "Share of tested hypotheses that are true", min: 1, max: 90, step: 1, value: 10, format: (v) => `${v}% (odds ${odds(v)})`, onInput: () => scheduleField() });
const dS = slider({ label: "Size of a real effect, d", min: L.dMin, max: L.dMax, step: 0.05, value: 0.4, format: (v) => `${fmt.num(v, 2)} SD`, hint: "In standard deviations of the outcome. 0.2 is often called small, 0.5 medium, 0.8 large.", onInput: () => scheduleField() });
const nF = numberField({ label: "People per group in each study", min: L.nMin, max: L.nMax, step: 1, value: 20, hint: `A whole number from ${L.nMin} to ${fmt.int(L.nMax)}. Each study compares two groups of this size.` });
const nPresets = el("div", { class: "row rc-presets" }, [10, 20, 50, 100, 200].map((n) => button(String(n), () => { nF.value = n; scheduleField(0); }, { small: true, title: `${n} per group` })));
const uS = slider({ label: "Bias: non-significant results reported as findings", min: 0, max: 80, step: 5, value: 10, format: (v) => `${v}%`, hint: "Flexible analysis, selective reporting or worse turn this share of failed studies into findings.", onInput: () => scheduleField() });
const qS = slider({ label: "Other results that get published", min: 0, max: 100, step: 5, value: 0, format: (v) => (v === 0 ? "0% (only findings)" : v === 100 ? "100% (everything)" : `${v}%`), hint: "Findings are always published. This is the share of the rest that also appear.", onInput: () => scheduleField() });
const repS = slider({ label: "Size of each replication", min: L.repMin, max: L.repMax, step: 0.5, value: 2.5, format: (v) => `${fmt.num(v, 1)} times the original`, onInput: () => scheduleField() });
const studiesF = numberField({ label: "Studies in the field", min: L.studiesMin, max: L.studiesMax, step: 1, value: 20000, hint: `A whole number from ${fmt.int(L.studiesMin)} to ${fmt.int(L.studiesMax)}.` });
const seedF = numberField({ label: "Random seed", min: 0, max: SEED_MAX, step: 1, value: 117, hint: "The same seed and settings give the same field." });
const fieldMsg = el("div", { class: "rc-msg" });
for (const f of [nF, studiesF, seedF]) f.input.addEventListener("input", () => scheduleField());
const resetBtn = button("Reset part 1", () => {
  piS.value = 10; dS.value = 0.4; nF.value = 20; uS.value = 10; qS.value = 0; repS.value = 2.5; studiesF.value = 20000; seedF.value = 117;
  scheduleField(0); resetBtn.focus();
}, { small: true });
const fieldControls = el("div", { class: "controls" },
  el("p", { class: "small rc-story" }, "Thousands of teams test hypotheses with two-group experiments. Some hypotheses are true, most are not. A study whose p-value is below α is a finding; bias turns some failures into findings too. Journals publish the findings, and every finding is then replicated once, honestly."),
  piS.el, dS.el, el("div", { class: "field" }, nF.el, nPresets), uS.el, qS.el, repS.el, studiesF.el, seedF.el, fieldMsg, el("div", { class: "row" }, resetBtn));

const tPower = stat("Power of each study");
const tFalse = stat("Published findings that are false");
const tRep = stat("Findings that replicate");
const tExag = stat("Published size of real effects");
const fieldProgress = el("p", { class: "small muted rc-progress" });
const fieldVerdict = el("div");
const fieldStatus = el("p", { class: "sr-only", role: "status" });
const histBox = el("div"), tableBox = el("div", { class: "rc-rtbox" }), sweepBox = el("div");
const fieldOut = el("div", { class: "out" }, el("div", { class: "stats" }, tPower.el, tFalse.el, tRep.el, tExag.el), fieldProgress, fieldVerdict, fieldStatus, histBox, tableBox, sweepBox);
const histChart = chart(histBox, { height: 280, series: [] });
const sweepChart = chart(sweepBox, { height: 300, series: [] });

let fieldJob = 0, fieldTimer = 0, announceTimer = 0;
function scheduleField(delay = 200) { clearTimeout(fieldTimer); fieldTimer = setTimeout(startField, delay); }

function readField() {
  const n = readInt(nF, L.nMin, L.nMax, "People per group");
  const st = readInt(studiesF, L.studiesMin, L.studiesMax, "Studies in the field");
  const sd = readInt(seedF, 0, SEED_MAX, "Random seed");
  const msgs = [n, st, sd].filter((x) => x.msg).map((x) => x.msg);
  fieldMsg.replaceChildren(...(msgs.length ? [note("bad", msgs.join(" "), state.field ? " The results shown are for the last valid settings." : "")] : []));
  if (msgs.length) return null;
  const p = { pi: piS.value / 100, d: dS.value, n: n.v, alpha: state.alpha, u: uS.value / 100, q: qS.value / 100, rep: repS.value, studies: st.v, seed: sd.v };
  return M.checkField(p).length ? null : p;
}

function startField() {
  const p = readField();
  if (!p) { fieldJob++; fieldProgress.textContent = ""; return; }
  const id = ++fieldJob;
  const theory = M.fieldTheory(p);
  fieldProgress.textContent = `Simulating ${fmt.int(p.studies)} studies.`;
  runSliced(M.simulateField(p), () => id === fieldJob,
    (s) => { fieldProgress.textContent = `Simulating ${fmt.int(p.studies)} studies: ${Math.floor((100 * s.done) / s.of)}%.`; },
    (sim) => {
      state.field = { p, theory, sim };
      fieldProgress.textContent = "";
      drawField();
      runSliced(M.sweepTheory(p), () => id === fieldJob, null, (rows) => { state.sweep = { p, rows }; drawSweep(); });
    });
}

function drawField() {
  const { p, theory: T, sim: S } = state.field;
  const k = S.counts;
  tPower.set(pct(T.power, 0), `chance a study of a real effect is significant (simulated ${pct(S.power, 0)})`);
  tFalse.set(pct(S.falseShare, 0), `${fmt.int(k.findings - k.findingsTrue)} of ${fmt.int(k.findings)}; exact ${pct(T.falseShare, 1)}`);
  tRep.set(pct(S.repRate, 0), `with ${fmt.int(S.nRep)} per group; exact ${pct(T.repRate, 1)}`);
  const fewReal = k.findingsTrue < 100;
  tExag.set(Number.isFinite(S.exaggeration) ? `${fmt.num(S.exaggeration, 2)} ×` : "–", Number.isFinite(T.exaggeration) ? `the true effect, on average; exact ${fmt.num(T.exaggeration, 2)} ×${fewReal ? `; only ${fmt.int(k.findingsTrue)} real findings, so the simulated figure is rough` : ""}` : "");

  const inCi = T.falseShare >= S.falseCi[0] && T.falseShare <= S.falseCi[1];
  const most = T.falseShare > 0.5 ? "Most published findings in this field are false" : T.falseShare > 0.2 ? "A large minority of published findings are false" : "Most published findings are true";
  const chance = (x) => (x > 0.995 ? "more than a 99%" : x < 0.005 ? "less than a 1%" : `a ${pct(x, 0)}`);
  const parts = [
    el("strong", { text: `${most}: ${pct(S.falseShare, 1)} of the ${fmt.int(k.findings)} findings are false` }),
    ` (exact value ${pct(T.falseShare, 1)}; the simulation's 95% interval ${inCi ? "contains" : "does not contain"} it). `,
    `${p.pi < 0.5 ? "Only " : ""}${pct(p.pi, 0)} of the hypotheses tested are true, each study of a real effect has ${chance(T.power)} chance of reaching p < ${alphaText()}, and ${p.u === 0 ? "no failures are" : `${pct(p.u, 0)} of failures are`} reported as findings anyway. `,
  ];
  if (Number.isFinite(S.exaggeration)) parts.push(`When the effect is real, its published estimate is on average ${fmt.num(S.exaggeration, 2)} times the true size, ignoring sign${fewReal ? ` (from only ${fmt.int(k.findingsTrue)} real findings, so this is rough; exact ${fmt.num(T.exaggeration, 2)})` : ""}${S.typeS > 0.005 ? `, and ${pct(S.typeS, 1)} point the wrong way` : ""}. `);
  parts.push(`Replications with ${fmt.int(S.nRep)} per group confirm ${pct(S.repRate, 0)} of the findings, ${pct(S.repTrue, 0)} of those that are real.`);
  fieldVerdict.replaceChildren(note(T.falseShare > 0.5 ? "warn" : "", ...parts));
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => { fieldStatus.textContent = `${pct(S.falseShare, 1)} of published findings are false. ${pct(S.repRate, 0)} replicate.`; }, 700);

  // Every study run against what was published, on the same scale.
  const B = S.bins, total = p.studies;
  const toSeries = (h) => h.map((c, i) => [B.lo + i * B.width, B.lo + (i + 1) * B.width, c / total]);
  histChart.update({
    title: "Every study run, and the ones that were published",
    subtitle: `Estimated effects (Cohen's d) of all ${fmt.int(total)} studies, and of the ${fmt.int(k.published)} published. Bars show the share of all studies run in each bin; biased reports appear at the just-significant values they reported.`,
    label: "Histogram of the estimated effects of all studies and of published studies",
    x: { label: "Estimated effect, d", domain: [B.lo, B.hi], format: (v) => fmt.num(v, 1) },
    y: { label: "Share of all studies run", format: (v) => fmt.pct(v, 1), zero: true },
    series: [
      { name: "All studies run", type: "hist", color: "#8a94a3", opacity: 0.55, data: toSeries(S.histAll) },
      { name: "Published", type: "hist", color: 0, data: toSeries(S.histPub) },
    ],
    marks: [{ type: "vline", x: 0, text: "no effect" }, { type: "vline", x: p.d, text: `true effect ${fmt.num(p.d, 2)}` }],
  });

  // Simulation against exact values.
  const rows = [
    ["Power: real effects found significant", pct(S.power, 1), pct(T.power, 1)],
    ["Findings that are false (1 − PPV)", `${pct(S.falseShare, 1)} (${pct(S.falseCi[0], 1)} to ${pct(S.falseCi[1], 1)})`, pct(T.falseShare, 1)],
    ["Real findings pointing the wrong way (type S)", pct(S.typeS, 1), pct(T.typeS, 1)],
    ["Size of published estimate ÷ true effect, real findings (type M)", Number.isFinite(S.exaggeration) ? fmt.num(S.exaggeration, 2) : "–", fmt.num(T.exaggeration, 2)],
    ["Findings that replicate", `${pct(S.repRate, 1)} (${pct(S.repCi[0], 1)} to ${pct(S.repCi[1], 1)})`, pct(T.repRate, 1)],
    ["Real findings that replicate", pct(S.repTrue, 1), pct(T.repTrue, 1)],
    ["Published results that are findings", pct(S.pubSig, 1), pct(T.pubSig, 1)],
  ];
  const cols = ["Quantity", "Simulated (95% interval)", "Exact"];
  tableBox.replaceChildren(el("table", { class: "tbl rc-rt" },
    el("caption", { text: `${fmt.int(p.studies)} simulated studies against the exact values` }),
    el("thead", {}, el("tr", {}, cols.map((c, j) => el("th", { scope: "col", class: j ? "num" : null, text: c })))),
    el("tbody", {}, rows.map((r) => el("tr", {}, r.map((v, j) => el(j ? "td" : "th", { scope: j ? null : "row", class: j ? "num" : null, "data-label": cols[j] }, v)))))));
  drawSweep();
}

function drawSweep() {
  const f = state.field, sw = state.sweep;
  if (!f) return;
  const fresh = sw && Object.keys(f.p).every((key) => key === "n" || key === "studies" || key === "seed" || sw.p[key] === f.p[key]);
  const S = f.sim;
  const series = fresh ? [
    { name: "Power", type: "line", color: 0, data: sw.rows.map((r) => [r.n, r.power]) },
    { name: "Findings that are true", type: "line", color: 1, data: sw.rows.map((r) => [r.n, r.ppv]) },
    { name: "Findings that replicate", type: "line", color: 2, data: sw.rows.map((r) => [r.n, r.repRate]) },
    { name: "Simulated at your group size", type: "scatter", color: "#16233b", r: 5, data: [
      { x: f.p.n, y: S.power, label: "Power, simulated" },
      { x: f.p.n, y: 1 - S.falseShare, label: "Findings that are true, simulated" },
      { x: f.p.n, y: S.repRate, label: "Findings that replicate, simulated" },
    ] },
  ] : [];
  sweepChart.update({
    title: "What larger studies would change",
    subtitle: `Exact values for group sizes from 5 to 1,000 with the other settings as they are; the dots are the simulation at ${fmt.int(f.p.n)} per group.`,
    label: "Line chart of power, the share of findings that are true and the share that replicate, against group size",
    x: { label: "People per group (log scale)", type: "log", domain: [5, 1000], format: (v) => fmt.int(v) },
    y: { label: "Share", domain: [0, 1], format: (v) => fmt.pct(v, 0) },
    series, empty: "Computing",
    marks: fresh ? [{ type: "vline", x: f.p.n }] : [],
    legend: true,
  });
}

/* ======================================================================= part 2 */

const d0S = slider({ label: "True effect, d", min: L.d0Min, max: L.d0Max, step: 0.05, value: 0, format: (v) => (v === 0 ? "0 (no effect)" : fmt.num(v, 2)), onInput: () => queueMeta() });
const kF = numberField({ label: "Studies run", min: L.metaKMin, max: L.metaKMax, step: 1, value: 300, hint: `A whole number from ${L.metaKMin} to ${fmt.int(L.metaKMax)}.` });
const nMinF = numberField({ label: "Smallest group", min: L.metaNMin, max: L.metaNMax, step: 1, value: 10 });
const nMaxF = numberField({ label: "Largest group", min: L.metaNMin, max: L.metaNMax, step: 1, value: 300, hint: `People per group, from ${L.metaNMin} to ${fmt.int(L.metaNMax)}. Sizes are spread evenly on a log scale between the two.` });
const ruleSeg = segmented({ label: "Journals publish", value: "pos", options: M.RULES.map((r) => ({ value: r.id, label: r.label })), onChange: () => queueMeta() });
const q2S = slider({ label: "Other studies published anyway", min: 0, max: 100, step: 5, value: 10, format: (v) => `${v}%`, onInput: () => queueMeta() });
const metaSeedF = numberField({ label: "Random seed", min: 0, max: SEED_MAX, step: 1, value: 117 });
const metaMsg = el("div", { class: "rc-msg" });
let metaTimer = 0, metaAnnounce = 0, metaQueued = false;
// Several changes in one moment (a drag, a key held down) give one redraw.
function queueMeta() { if (metaQueued) return; metaQueued = true; nextTask(() => { metaQueued = false; drawMetaNow(); }); }
for (const f of [kF, nMinF, nMaxF, metaSeedF]) f.input.addEventListener("input", () => { clearTimeout(metaTimer); metaTimer = setTimeout(drawMetaNow, 200); });
const newMetaBtn = button("New set of studies", () => { metaSeedF.value = randomSeed(); drawMetaNow(); }, { small: true });
const metaControls = el("div", { class: "controls" },
  el("p", { class: "small rc-story" }, "Now many teams study the same question with samples of different sizes. A meta-analysis pools whatever was published. Choose the truth and the journals' rule, and compare the pooled estimate with the truth."),
  d0S.el, kF.el, el("div", { class: "grid2 rc-pair" }, nMinF.el, nMaxF.el), ruleSeg.el, q2S.el, metaSeedF.el, metaMsg, el("div", { class: "row" }, newMetaBtn));

const mPub = stat("Studies published");
const mPooled = stat("Pooled estimate, published studies");
const mAll = stat("Pooled estimate, every study run");
const mEgger = stat("Egger's regression slope");
const metaVerdict = el("div");
const metaStatus = el("p", { class: "sr-only", role: "status" });
const funnelBox = el("div");
const metaOut = el("div", { class: "out" }, el("div", { class: "stats" }, mPub.el, mPooled.el, mAll.el, mEgger.el), metaVerdict, metaStatus, funnelBox);
const funnel = chart(funnelBox, { height: 360, series: [], hover: "point" });

function readMeta() {
  const K = readInt(kF, L.metaKMin, L.metaKMax, "Studies run");
  const a = readInt(nMinF, L.metaNMin, L.metaNMax, "Smallest group");
  const b = readInt(nMaxF, L.metaNMin, L.metaNMax, "Largest group");
  const s = readInt(metaSeedF, 0, SEED_MAX, "Random seed");
  const msgs = [K, a, b, s].filter((x) => x.msg).map((x) => x.msg);
  if (!a.msg && !b.msg && !(a.v < b.v)) { msgs.push("The largest group must be bigger than the smallest."); nMaxF.input.classList.add("invalid"); }
  metaMsg.replaceChildren(...(msgs.length ? [note("bad", msgs.join(" "), state.meta ? " The results shown are for the last valid settings." : "")] : []));
  if (msgs.length) return null;
  const p = { d0: d0S.value, K: K.v, nMin: a.v, nMax: b.v, alpha: state.alpha, rule: ruleSeg.value, q: q2S.value / 100, seed: s.v };
  return M.checkMeta(p).length ? null : p;
}

const ciText = (r, dp = 2) => `95% interval ${fmt.num(r.lo, dp)} to ${fmt.num(r.hi, dp)}`;
function drawMetaNow() {
  const p = readMeta();
  if (!p) return;
  const res = M.simulateMeta(p);
  state.meta = { p, res };
  const { pub, all, egger: E } = res;
  mPub.set(`${fmt.int(res.published)} of ${fmt.int(p.K)}`, `${pct(res.published / p.K, 0)} of the studies run`);
  mPooled.set(pub ? fmt.num(pub.est, 2) : "–", pub ? `${ciText(pub)}; ${pText(pub.p)}` : "nothing was published");
  mAll.set(fmt.num(all.est, 2), `${ciText(all)}; true effect ${fmt.num(p.d0, 2)}`);
  if (E.error) mEgger.set("–", E.error);
  else mEgger.set(fmt.num(E.slope, 2), `the effect at zero standard error; ${ciText({ lo: E.slopeLo, hi: E.slopeHi })}`);

  // Verdict, from the numbers.
  const parts = [];
  if (!pub) parts.push("No study was published, so there is nothing to pool.");
  else {
    const covers = pub.lo <= p.d0 && p.d0 <= pub.hi;
    const sigPub = pub.p < 0.05;
    parts.push(el("strong", { text: `Pooling the ${fmt.int(pub.k)} published studies gives ${fmt.num(pub.est, 2)} (${ciText(pub)}), ${covers ? "an interval that contains" : "an interval that misses"} the true effect of ${fmt.num(p.d0, 2)}.` }));
    if (!covers && p.d0 === 0 && sigPub) parts.push(" A reader of the published record would conclude, confidently, that an effect exists when there is none.");
    else if (!covers && pub.est > p.d0) parts.push(` The published record overstates the effect by ${fmt.num(pub.est - p.d0, 2)}.`);
    else if (!covers) parts.push(` The published record understates the effect by ${fmt.num(p.d0 - pub.est, 2)}.`);
    if (pub.k < all.k) parts.push(` All ${fmt.int(all.k)} studies together give ${fmt.num(all.est, 2)} (${ciText(all)}).`);
    if (E.error) parts.push(` ${E.error}`);
    else {
      const asym = E.pInt < 0.1;
      parts.push(` Egger's test ${asym ? "finds" : "does not find"} the funnel lopsided (intercept ${fmt.num(E.intercept, 2)}, ${pText(E.pInt)}${asym ? "" : "; a test that finds nothing is not evidence that there is no bias"}).`);
      const slopeCovers = E.slopeLo <= p.d0 && p.d0 <= E.slopeHi;
      parts.push(` Its slope, the effect a study with no sampling error would show, is ${fmt.num(E.slope, 2)} (${ciText({ lo: E.slopeLo, hi: E.slopeHi })}), ${slopeCovers ? "which contains" : "which misses"} the truth.`);
    }
  }
  metaVerdict.replaceChildren(note(pub && !(pub.lo <= p.d0 && p.d0 <= pub.hi) ? "warn" : "", ...parts));
  clearTimeout(metaAnnounce);
  metaAnnounce = setTimeout(() => { metaStatus.textContent = pub ? `Published studies pool to ${fmt.num(pub.est, 2)}; the truth is ${fmt.num(p.d0, 2)}.` : "No study was published."; }, 700);

  // Funnel: every study, published or not, against its size; the dashed curves mark p = alpha.
  const show = res.studies;
  const lab = (s) => `${s.n} per group, d = ${fmt.num(s.est, 2)}, ${pText(s.p)}, ${s.published ? "published" : "not published"}`;
  const edge = [];
  for (let i = 0; i <= 24; i++) { const n = Math.round(p.nMin * (p.nMax / p.nMin) ** (i / 24)); edge.push([M.tCritical(p.alpha, 2 * n - 2) * Math.sqrt(2 / n), n]); }
  const edgeData = [...edge, [NaN, NaN], ...edge.map(([x, n]) => [-x, n])];
  const ests = show.map((s) => s.est);
  const span = Math.max(Math.abs(Math.min(...ests, -edge[0][0])), Math.abs(Math.max(...ests, edge[0][0]))) * 1.05;
  funnel.update({
    title: "Funnel plot: every study run, and the ones that were published",
    subtitle: `Each dot is a study. Large studies sit near the top and close to the truth; small ones scatter. Outside the dashed curves p < ${alphaText()}.`,
    label: "Scatter plot of each study's estimated effect against its group size, published and unpublished",
    x: { label: "Estimated effect, d", domain: [-span, span], format: (v) => fmt.num(v, 1) },
    y: { label: "People per group (log scale)", type: "log", domain: [p.nMin / 1.15, p.nMax * 1.15], format: (v) => fmt.int(v) },
    series: [
      { name: "Not published", type: "scatter", color: "#8a94a3", r: 2.6, opacity: 0.7, data: show.filter((s) => !s.published).map((s) => ({ x: s.est, y: s.n, label: lab(s) })) },
      { name: "Published", type: "scatter", color: 0, r: 3.2, data: show.filter((s) => s.published).map((s) => ({ x: s.est, y: s.n, label: lab(s) })) },
      { name: `Edge of significance at ${alphaText()}`, type: "line", color: "#16233b", dash: true, width: 1.5, hover: false, data: edgeData },
    ],
    marks: [
      { type: "vline", x: p.d0, text: `truth ${fmt.num(p.d0, 2)}` },
      ...(pub ? [{ type: "vline", x: pub.est, text: `published pool ${fmt.num(pub.est, 2)}` }] : []),
    ],
    legend: true,
  });
}

/* ---------- assemble ---------- */
const part = (id, title, ...kids) => el("div", { class: "rc-part", id }, el("h2", { class: "rc-h2", text: title }), ...kids);
$("#app").append(
  top,
  part("rc-field", "1. A field of research: how many published findings are true?", el("div", { class: "tool-grid" }, fieldControls, fieldOut)),
  part("rc-meta", "2. A meta-analysis: what the published record says about one effect", el("div", { class: "tool-grid" }, metaControls, metaOut)));

drawMetaNow();
startField();
