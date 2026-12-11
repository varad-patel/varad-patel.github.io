// Day 114: Referendum Wording Lab. Interface.
// Nothing the visitor answers leaves this tab: answers live in memory only and are gone on reload.
import { $, el, fmt, mount, slider, select, segmented, button, stat, note, chart, debounce, randomSeed } from "../kit/kit.js";
import { PAIRS, orderFrom, flipped, muFor, shares, flipRate, withinExpected, tkPreset, simulate, twoProportion, mcnemar, sampleSize, majorityFlip } from "./logic.js";

mount();

const DEFAULTS = { p0: 0.5, s: 0.3, tau: 0.5, pull: 0.6, design: "split", n: 10000, seed: 114 };
const sim = { ...DEFAULTS };
const quiz = { pair: PAIRS[0].id, order: null, step: 0, answers: {}, history: [] };
const pairOf = (id) => PAIRS.find((p) => p.id === id);

/* ======================================================= part 1: the visitor */
const pairSelect = select({ label: "Question", value: quiz.pair, options: PAIRS.map((p) => ({ value: p.id, label: p.title })),
  hint: "Two wordings of the same question. You answer both, in an order chosen at random.", onChange: (v) => { quiz.pair = v; resetQuiz(); syncSim(); recompute(); } });
const beginBtn = button("Begin", () => begin(), { primary: true });
const privacy = note("", el("strong", { text: "Nothing is stored or sent. " }), "Your answers stay in this tab's memory, are used only to show you your own result, and are forgotten when you reload or close the page.");
const quizBox = el("div", { class: "d114-quiz" });
const historyBox = el("div", { class: "d114-history" });
const quizStatus = el("p", { class: "sr-only", role: "status" });

const youGrid = el("div", { class: "tool-grid" },
  el("div", { class: "controls" }, pairSelect.el, el("div", { class: "row" }, beginBtn), privacy),
  el("div", { class: "out" }, quizStatus, quizBox, historyBox));

function resetQuiz() {
  quiz.order = null; quiz.step = 0; quiz.answers = {};
  const p = pairOf(quiz.pair);
  quizBox.replaceChildren(el("div", { class: "panel" },
    el("p", { text: `Press "Begin" to answer two versions of ${p.about}. The order is chosen at random and shown before you start.` })));
  beginBtn.textContent = "Begin";
}

function begin() {
  quiz.order = orderFrom(Math.random());
  quiz.step = 1;
  quiz.answers = {};
  beginBtn.textContent = "Start again";
  showQuestion();
}

function showQuestion() {
  const p = pairOf(quiz.pair);
  const v = quiz.order[quiz.step - 1];
  const version = p[v];
  const name = `d114-q${quiz.step}`;
  const msg = el("div", { class: "d114-msg" });
  const radios = version.options.map((opt, k) => el("label", { class: "d114-opt" }, el("input", { type: "radio", name, value: String(k) }), el("span", { text: opt })));
  const next = button(quiz.step === 1 ? "Next question" : "See my result", () => {
    const picked = quizBox.querySelector(`input[name="${name}"]:checked`);
    if (!picked) { msg.replaceChildren(note("bad", "Choose one of the two answers first.")); quizBox.querySelector("input")?.focus(); return; }
    quiz.answers[v] = Number(picked.value);
    if (quiz.step === 1) { quiz.step = 2; showQuestion(); } else finish();
  }, { primary: true });
  const orderLine = quiz.step === 1
    ? `This time "${p[quiz.order[0]].label}" comes first and "${p[quiz.order[1]].label}" second, chosen at random.`
    : "Now the other version of the same question.";
  const legendId = `d114-legend-${quiz.step}`;
  quizBox.replaceChildren(el("div", { class: "panel d114-card" },
    el("p", { class: "small muted", text: orderLine }),
    el("fieldset", { class: "d114-fs", "aria-labelledby": legendId },
      el("legend", { id: legendId, class: "d114-legend", tabindex: "-1" }, `Question ${quiz.step} of 2 (${version.label})`),
      p.intro ? el("p", { class: "d114-intro", text: p.intro }) : null,
      el("p", { class: "d114-question", text: version.text }),
      el("div", { class: "d114-opts" }, radios)),
    msg, el("div", { class: "row" }, next)));
  quizStatus.textContent = `${orderLine} Question ${quiz.step} of 2: ${version.text}`;
  quizBox.querySelector(".d114-legend").focus();
}

function finish() {
  const p = pairOf(quiz.pair);
  const f = flipped(p, quiz.answers);
  const aText = p.A.options[quiz.answers.A], bText = p.B.options[quiz.answers.B];
  quiz.history.push({ pair: p.title, first: p[quiz.order[0]].label, flipped: f });
  quiz.step = 0;
  const params = { mu: muFor(sim.p0, sim.tau), s: sim.s, tau: sim.tau };
  const elect = `In the simulated electorate below, ${fmt.pct(flipRate(params), 0)} of voters would switch between the two versions if they answered each afresh, and ${fmt.pct(withinExpected(params, sim.pull).flip, 0)} with the pull to repeat their first answer set at ${fmt.pct(sim.pull, 0)}.`;
  const heading = el("h3", { class: "d114-result", tabindex: "-1", text: f ? "You switched between the two wordings." : "You gave the same answer to both wordings." });
  quizBox.replaceChildren(el("div", { class: "panel d114-card" },
    heading,
    el("ul", { class: "d114-answers" },
      el("li", {}, el("strong", { text: `${p.A.label}: ` }), aText),
      el("li", {}, el("strong", { text: `${p.B.label}: ` }), bText)),
    el("p", { class: "small muted", text: `You answered "${p[quiz.order[0]].label}" first; the order was chosen at random.` }),
    el("p", { class: "small", text: f
      ? "The two answers mean different things, so the wording, or the order, changed your answer."
      : `The two answers mean the same, so the wording did not change your answer this time. Answering both in a row makes that likely: most people notice the repeat and keep their first answer.` }),
    el("h3", { text: "What the record shows" }),
    el("p", { class: "small", text: p.record }),
    el("p", { class: "small", text: elect })));
  drawHistory();
  quizStatus.textContent = `${heading.textContent} ${p.A.label}: ${aText}. ${p.B.label}: ${bText}.`;
  heading.focus();
}

function drawHistory() {
  if (!quiz.history.length) { historyBox.replaceChildren(); return; }
  const n = quiz.history.length, k = quiz.history.filter((h) => h.flipped).length;
  historyBox.replaceChildren(
    el("h3", { text: `Your answers this visit (${n})` }),
    el("ol", { class: "d114-list small" }, quiz.history.map((h) => el("li", { text: `${h.pair}: ${h.flipped ? "switched" : "same answer"} ("${h.first}" first).` }))),
    el("p", { class: "small", text: `You switched on ${k} of ${n} ${n === 1 ? "pair" : "pairs"}.` }),
    button("Forget my answers", () => { quiz.history = []; drawHistory(); resetQuiz(); beginBtn.focus(); quizStatus.textContent = "Your answers have been forgotten."; }, { small: true }));
}

/* ==================================================== part 2: the electorate */
const pct0 = (x) => fmt.pct(x, 0);
const p0Slider = slider({ label: "Support with a neutral wording", min: 0.05, max: 0.95, step: 0.01, value: sim.p0, format: (v) => pct0(v),
  hint: "The share who would choose the first option if both wordings were neutral.", onInput: (v) => { sim.p0 = v; later(); } });
const sSlider = slider({ label: "Framing sensitivity", min: 0, max: 3, step: 0.05, value: sim.s, format: (v) => `${fmt.num(v, 2)} SD`,
  hint: "How far the first version pushes towards the first option compared with the second version, in standard deviations of voters' attitudes.", onInput: (v) => { sim.s = v; later(); } });
const tauSlider = slider({ label: "Noise in answering", min: 0, max: 1.5, step: 0.05, value: sim.tau, format: (v) => `${fmt.num(v, 2)} SD`,
  hint: "How much a voter's answer wobbles from one asking to the next, beyond their attitude.", onInput: (v) => { sim.tau = v; later(); } });
const designSeg = segmented({ label: "Survey design", value: sim.design, options: [{ value: "split", label: "Split ballot" }, { value: "within", label: "Both versions" }],
  hint: "Split ballot: each voter sees one version, chosen by a coin. Both versions: each voter answers both, in random order.", onChange: (v) => { sim.design = v; syncSim(); recompute(); } });
const pullSlider = slider({ label: "Pull to repeat the first answer", min: 0, max: 1, step: 0.05, value: sim.pull, format: (v) => pct0(v),
  hint: "Only with both versions: the share of second answers that simply copy the first.", onInput: (v) => { sim.pull = v; later(); } });
const sizeSelect = select({ label: "Voters", value: String(sim.n), options: [{ value: "1000", label: "1,000" }, { value: "10000", label: "10,000" }, { value: "100000", label: "100,000" }], onChange: (v) => { sim.n = Number(v); recompute(); } });
const seedLine = el("p", { class: "small muted" });
const simButtons = el("div", { class: "row d114-presets", role: "group", "aria-label": "Electorate presets" },
  button("New electorate", () => { sim.seed = randomSeed(); recompute(); }, { small: true }),
  button("Match Tversky and Kahneman", () => matchTK(), { small: true }),
  button("Reset", () => { Object.assign(sim, DEFAULTS); setSliders(); syncSim(); recompute(); }, { small: true }));
const simNote = el("div");

const sA = stat("Version A");
const sB = stat("Version B");
const sGap = stat("Gap between versions");
const sFlip = stat("Voters who switch");
const simStatus = el("p", { class: "sr-only", role: "status" });
const verdict = el("div");
const chartBox = el("div");
const progress = el("p", { class: "small muted d114-progress" });

const electGrid = el("div", { class: "tool-grid" },
  el("div", { class: "controls" }, p0Slider.el, sSlider.el, tauSlider.el, designSeg.el, pullSlider.el, sizeSelect.el,
    el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Electorate" })), simButtons, seedLine), simNote),
  el("div", { class: "out" }, note("warn", el("strong", { text: "Simulated. " }), "These voters are made up; the numbers show how framing works in the model, not how any real electorate would vote."),
    el("div", { class: "stats" }, sA.el, sB.el, sGap.el, sFlip.el), simStatus, progress, verdict, chartBox));

$("#app").append(
  el("section", { class: "d114-part", "aria-labelledby": "d114-h-you" }, el("h2", { id: "d114-h-you", text: "Answer it yourself" }), youGrid),
  el("section", { class: "d114-part", "aria-labelledby": "d114-h-sim" }, el("h2", { id: "d114-h-sim", text: "A simulated electorate" }), electGrid));

const curve = chart(chartBox, { height: 300, series: [] });

function setSliders() {
  p0Slider.value = sim.p0; sSlider.value = sim.s; tauSlider.value = sim.tau; pullSlider.value = sim.pull;
  designSeg.value = sim.design; sizeSelect.value = String(sim.n);
}
/**
 * What the simulated electorate calls the first option and the two versions. Only the disease problem has measured
 * shares, so only it names an option and its wordings. For the two referendum questions the electorate is generic:
 * which way and how far a wording pushes is set by the sliders, and naming "remain" or "independence" here would
 * present that setting as a finding about a real question, which no study on this page measured.
 */
const EVIDENCE = {
  eu: "The Electoral Commission's research on the EU wordings found no evidence that they changed participants' voting preferences.",
  scot: "The Electoral Commission's research on the Scottish question was qualitative and did not measure how many people any wording would move.",
};
function simWords(p) {
  if (p.published) return { opt: p.option1, A: `version A ("${p.A.label}")`, B: `version B ("${p.B.label}")` };
  return { opt: "the first option", A: "version A", B: "version B" };
}
function syncSim() {
  const within = sim.design === "within";
  pullSlider.input.disabled = !within;
  const p = pairOf(quiz.pair);
  const w = simWords(p);
  sA.el.querySelector(".l").textContent = `Choosing ${w.opt}, ${w.A}`;
  sB.el.querySelector(".l").textContent = `Choosing ${w.opt}, ${w.B}`;
  simNote.replaceChildren(el("p", { class: "small muted", text: p.published
    ? `Version A is the lives-saved wording, which in Tversky and Kahneman's experiment pushed towards ${p.option1}; the first option means ${p.option1} in both.`
    : `For ${p.about} the electorate is generic: version A and version B stand for two wordings of one question, and the first option for the same answer in both. Which way and how far the wording pushes is what you set; it is not an estimate of what either real wording did. ${EVIDENCE[p.id] || ""}` }));
}
function matchTK() {
  const m = tkPreset(sim.tau);
  sim.p0 = m.p0; sim.s = m.s; sim.design = "split";
  quiz.pair = "disease"; pairSelect.value = "disease"; resetQuiz();
  setSliders(); syncSim(); recompute();
  const sh = shares({ mu: muFor(sim.p0, sim.tau), s: sim.s, tau: sim.tau });
  simNote.append(el("p", { class: "small", text: `Set to the slider values nearest to Tversky and Kahneman's 72% and 22% at a noise of ${fmt.num(sim.tau, 2)} SD: neutral support ${pct0(sim.p0)} and sensitivity ${fmt.num(sim.s, 2)} SD, which give ${fmt.pct(sh.pA, 1)} and ${fmt.pct(sh.pB, 1)} in the model, with a split ballot as in their study. The question above is now the disease problem.` }));
}

let job = 0;
function recompute() {
  const mine = ++job;
  const params = { mu: muFor(sim.p0, sim.tau), s: sim.s, tau: sim.tau };
  const g = simulate({ n: sim.n, ...params, pull: sim.pull, design: sim.design, seed: sim.seed });
  seedLine.textContent = `Seed ${sim.seed}: the same settings and seed always give the same electorate.`;
  progress.textContent = sim.n >= 100000 ? "Working: drawing the voters." : "";
  const step = () => {
    if (mine !== job) return;
    const t0 = performance.now();
    for (;;) {
      const s = g.next();
      if (s.done) { progress.textContent = ""; draw(params, s.value); return; }
      if (performance.now() - t0 > 12) break;
    }
    setTimeout(step, 0);
  };
  setTimeout(step, 0);
}
const later = debounce(() => recompute(), 120);

function draw(params, c) {
  const p = pairOf(quiz.pair);
  const opt = simWords(p).opt;
  const within = sim.design === "within";
  const ex = within ? withinExpected(params, sim.pull) : { ...shares(params), flip: null };
  const shA = c.yesA / c.nA, shB = c.yesB / c.nB;
  const test = within ? mcnemar(c.both.yn, c.both.ny, c.n) : twoProportion(c.yesA, c.nA, c.yesB, c.nB);
  sA.set(fmt.pct(shA, 1), `${fmt.int(c.nA)} voters; model ${fmt.pct(ex.pA, 1)}`);
  sB.set(fmt.pct(shB, 1), `${fmt.int(c.nB)} voters; model ${fmt.pct(ex.pB, 1)}`);
  const noSwitch = within && c.both.yn + c.both.ny === 0; // no discordant pairs: the paired interval has no width to report
  sGap.set(`${fmt.signed(100 * (shA - shB), 1)} points`, noSwitch ? "no voter switched, so there is no interval" : `95% interval ${fmt.signed(100 * test.lo, 1)} to ${fmt.signed(100 * test.hi, 1)}`);
  if (within) sFlip.set(fmt.pct(c.flips / c.n, 1), `model ${fmt.pct(ex.flip, 1)}; ${fmt.pct(flipRate(params), 1)} if nobody copied`);
  else sFlip.set("–", `not seen in a split ballot; ${fmt.pct(flipRate(params), 1)} would switch if asked both afresh`);

  const maj = majorityFlip(shA, shB);
  const lines = [];
  const pStr = test.p < 0.001 ? "below 0.001" : fmt.num(test.p, 3);
  lines.push(`${within ? "McNemar's test on the voters who switched" : "A two-proportion z-test"}: z = ${fmt.num(test.z, 2)}, p ${test.p < 0.001 ? pStr : `= ${pStr}`}. ${noSwitch ? "No voter gave different answers to the two versions, so the survey could not tell the two wordings apart." : test.lo > 0 || test.hi < 0 ? "The 95% interval for the gap excludes zero, so the survey would detect the wording effect." : "The 95% interval for the gap includes zero, so the survey could not tell the two wordings apart."}`);
  lines.push(maj === "differs" ? `The wording decides the result: ${opt} has a majority under version ${shA > 0.5 ? "A" : "B"} and not under version ${shA > 0.5 ? "B" : "A"}.` : maj === "tie" ? "One version gives an exact tie, so the wording decides whether there is a majority at all." : `Both versions give the same majority (${shA > 0.5 ? `for ${opt}` : `against ${opt}`}), so the wording ${c.yesA * c.nB === c.yesB * c.nA ? "changes neither the margin nor" : "moves the margin but not"} the result.`);
  if (!within) {
    const need = sampleSize(ex.pA, ex.pB);
    lines.push(Number.isFinite(need) ? `To detect the model's gap of ${fmt.signed(100 * (ex.pA - ex.pB), 1)} points with 80% power at the 5% level, a split ballot needs ${fmt.int(need)} respondents per version.` : "With no framing there is no gap to detect.");
  } else {
    lines.push(`Because ${pct0(sim.pull)} of second answers copy the first, the gap the survey sees is ${fmt.pct(1 - sim.pull, 0)} of the gap a split ballot would show.`);
  }
  verdict.replaceChildren(el("ul", { class: "d114-verdict small" }, lines.map((t) => el("li", { text: t }))));
  simStatus.textContent = `${fmt.pct(shA, 1)} choose ${opt} under version A and ${fmt.pct(shB, 1)} under version B. ${lines[1]}`;

  const grid = Array.from({ length: 61 }, (_, i) => i * 0.05);
  // The chart needs only the shares, so the within-person shares are worked out here without the switching rate.
  const at = (s) => {
    const sh = shares({ ...params, s });
    if (!within) return sh;
    const m = (sim.pull * (sh.pA - sh.pB)) / 2;
    return { pA: sh.pA - m, pB: sh.pB + m };
  };
  const pts = grid.map((s) => [s, at(s)]);
  curve.update({
    title: `Share choosing ${opt} as framing sensitivity grows`,
    subtitle: within ? "Lines: what a both-versions survey would measure in the model. Dots: this simulated electorate." : "Lines: the model's shares under each version. Dots: this simulated electorate.",
    label: `Line chart of the share choosing ${opt} under each version as framing sensitivity rises from 0 to 3; at the current setting version A gets ${fmt.pct(shA, 1)} and version B ${fmt.pct(shB, 1)}`,
    x: { label: "Framing sensitivity (SD)", domain: [0, 3], format: (v) => fmt.num(v, 1) },
    y: { label: `Choosing ${opt} (%)`, domain: [0, 1], format: (v) => `${fmt.num(100 * v, 0)}%` },
    series: [
      { name: "Version A (model)", type: "line", data: pts.map(([s, v]) => [s, v.pA]), color: 0 },
      { name: "Version B (model)", type: "line", data: pts.map(([s, v]) => [s, v.pB]), color: 1 },
      { name: "Simulated", type: "scatter", data: [{ x: sim.s, y: shA, label: "Simulated, version A" }, { x: sim.s, y: shB, label: "Simulated, version B" }], color: "#16233b", r: 5 },
    ],
    marks: [{ type: "hline", y: 0.5, text: "half" }, { type: "vline", x: sim.s, text: "current" }],
  });
}

resetQuiz();
syncSim();
recompute();
