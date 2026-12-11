// Day 115: The Political Compass Rebuilt. Interface.
import { $, el, fmt, mount, checkbox, segmented, button, stat, note, chart } from "../kit/kit.js";
import * as M from "./logic.js";

mount();

const { CES, ITEMS, P } = M;
const answers = new Array(P).fill(null);
const state = { groups: new Set(CES.groups.map((g) => g.id)), rotate: "none", model: null, full: null, sampleNote: "" };

/* ---------- helpers ---------- */
const sgn = (v, d = 2) => (Math.round(v * 10 ** d) === 0 ? fmt.num(0, d) : `${v < 0 ? "−" : ""}${fmt.num(Math.abs(v), d)}`);
const pct = (x, d = 0) => fmt.pct(x, d);
// A share of respondents below a score, kept off 0% and 100%, which would claim more than a sample can show.
const below = (x) => (x >= 0.995 ? "more than 99%" : x < 0.005 ? "less than 1%" : pct(x));
const nextTask = (() => {
  const ch = new MessageChannel(), queue = [];
  ch.port1.onmessage = () => queue.shift()?.();
  return (fn) => { queue.push(fn); ch.port2.postMessage(0); };
})();
const SHOWN = 2000;
const answeredCount = () => answers.filter((v) => v !== null).length;

/* ======================================================================= top */
const top = el("div", { class: "pc-top" },
  el("p", { class: "pc-privacy" }, el("strong", { text: "Your answers stay in this browser tab. " }), "They are not stored or sent anywhere, and reloading the page clears them."),
  el("nav", { class: "row pc-jump small", "aria-label": "Parts of the tool" },
    el("a", { href: "#pc-survey" }, "1. The questions"), el("a", { href: "#pc-place" }, "2. Where you sit"), el("a", { href: "#pc-axes" }, "3. What the axes are made of")));

/* ======================================================================= part 1: the survey */
const progress = el("p", { class: "pc-progress", "aria-live": "polite" });
const radios = []; // radios[j] = list of inputs, last one "No answer"
function questionEl(j) {
  const it = ITEMS[j];
  const name = `pc-${it.code}`;
  const opts = it.options.map((label, k) => ({ value: String(it.values[k]), label })).concat([{ value: "", label: "No answer" }]);
  const inputs = [];
  const binary = j !== M.ABORTION;
  const list = el("div", { class: binary ? "seg pc-seg" : "pc-opts" }, opts.map((o) => {
    const input = el("input", { type: "radio", name, value: o.value, checked: o.value === "" });
    inputs.push(input);
    return el("label", {}, input, el("span", { text: o.label }));
  }));
  list.addEventListener("change", (e) => {
    const v = e.target.value;
    answers[j] = v === "" ? null : Number(v);
    state.sampleNote = "";
    answersChanged();
  });
  radios[j] = inputs;
  // A labelled radio group rather than a fieldset: WebKit keeps a legend's width from a wider window after a resize.
  return el("div", { class: "pc-q", role: "radiogroup", "aria-labelledby": `${name}-q` },
    el("p", { id: `${name}-q`, class: "pc-qtext", text: binary ? it.text : CES.groups.find((g) => g.id === it.group).stem }), list);
}
const surveyGroups = CES.groups.map((g) => el("section", { class: "pc-group", "aria-labelledby": `pc-g-${g.id}` },
  el("h3", { id: `pc-g-${g.id}`, text: g.name === g.label ? g.name : `${g.name} (the codebook names this grid “${g.label}”)` }),
  g.id === "abortion" ? null : el("p", { class: "small pc-stem", text: g.stem }),
  g.items.map((code) => questionEl(ITEMS.findIndex((it) => it.code === code)))));

function setAnswers(vals) {
  vals.forEach((v, j) => {
    answers[j] = v;
    for (const input of radios[j]) input.checked = input.value === (v === null ? "" : String(v));
  });
  answersChanged();
}
const randomBtn = button("Fill in a random respondent's answers", () => {
  const i = Math.floor(Math.random() * M.SAMPLE.n);
  setAnswers(M.sampleAnswers(i));
  const pid = CES.parties.find((g) => g.code === M.SAMPLE.pid[i])?.label ?? "not stated";
  state.sampleNote = `These are the answers of respondent ${fmt.int(i + 1)} of the ${fmt.int(M.SAMPLE.n)} in the sample (party identification: ${pid}). Change any answer to make them yours.`;
  answersChanged();
  randomBtn.focus();
}, { small: true });
const clearBtn = button("Clear my answers", () => { state.sampleNote = ""; setAnswers(new Array(P).fill(null)); clearBtn.focus(); }, { small: true });
const sampleMsg = el("p", { class: "small pc-sample", "aria-live": "polite" });
const surveyPart = el("div", { class: "pc-surveywrap" },
  el("p", { class: "pc-story" }, `These are ${P} policy questions from the 2025 Cooperative Election Study, a survey of ${fmt.int(CES.n.cases)} adults in the United States, with the wording and answer options of its questionnaire. Answer as many as you like; any you leave blank are skipped, not guessed.`),
  el("div", { class: "row pc-actions" }, randomBtn, clearBtn), sampleMsg,
  el("div", { class: "pc-survey" }, surveyGroups),
  el("div", { class: "row pc-actions" }, progress, el("a", { href: "#pc-place", class: "small" }, "See where you sit")));

/* ======================================================================= part 2: where you sit */
const groupChecks = CES.groups.map((g) => {
  const c = checkbox({ label: `${g.name} (${g.items.length})`, checked: true, onChange: (on) => { if (on) state.groups.add(g.id); else state.groups.delete(g.id); modelChanged(); } });
  return c;
});
const groupBox = el("div", { class: "pc-checks", role: "group", "aria-labelledby": "pc-checks-l" }, el("p", { id: "pc-checks-l", class: "pc-checkslab", text: "Questions used to find the axes" }), groupChecks.map((c) => c.el));
const allBtn = button("Use all questions", () => { for (const c of groupChecks) c.checked = true; state.groups = new Set(CES.groups.map((g) => g.id)); modelChanged(); allBtn.focus(); }, { small: true });
const rotateSeg = segmented({
  label: "Axes", value: "none",
  options: [{ value: "none", label: "Principal components" }, { value: "varimax", label: "Varimax rotation" }],
  hint: "Rotation turns the first two axes inside the same plane to make each question load mainly on one of them.",
  onChange: (v) => { state.rotate = v; modelChanged(); },
});
const modelMsg = el("div", { class: "pc-msg", "aria-live": "polite" });
const placeControls = el("div", { class: "controls" },
  el("p", { class: "small pc-story" }, "The axes are fitted to the answers of the survey's respondents. Choose which questions they are built from, and whether to rotate them; your position is recomputed on the new axes."),
  groupBox, el("div", { class: "row" }, allBtn), rotateSeg.el, modelMsg);

const tX = stat("Your score on axis 1");
const tY = stat("Your score on axis 2");
const tUsed = stat("Answers used");
const tExpl = stat("Variation the two axes explain");
const placeVerdict = el("div", { "aria-live": "polite" });
const scatterBox = el("div");
const scatter = chart(scatterBox, { height: 420, series: [], table: false, empty: "Choose at least three questions" });
const movedBox = el("div", { class: "pc-moved" });
const mediansText = el("p", { class: "small pc-dim" });
const placeOut = el("div", { class: "out" },
  el("div", { class: "stats" }, tX.el, tY.el, tUsed.el, tExpl.el), placeVerdict, el("div", {}, scatterBox, mediansText), movedBox);

/* ======================================================================= part 3: the axes */
const axesText = el("div", { class: "pc-axestext" });
const loadBox = el("div", { class: "pc-rtbox" });
const screeBox = el("div");
const scree = chart(screeBox, { series: [] });
const ideoBox = el("div", { class: "pc-rtbox" });
const axesPart = el("div", { class: "pc-axes" }, axesText, screeBox, loadBox, ideoBox);

/* ---------- the model ---------- */
function refit() {
  const items = M.itemsOf([...state.groups]);
  state.model = M.fit(items, { rotate: state.rotate });
  if (!state.full) state.full = M.fit(M.ITEMS.map((_, j) => j));
}

let modelQueued = false;
function modelChanged() {
  if (modelQueued) return;
  modelQueued = true;
  // Fit in one task and draw in the next two, so that no single task holds up the page.
  nextTask(() => { modelQueued = false; refit(); nextTask(() => { drawPlace(); nextTask(drawAxes); }); });
}
let answersQueued = false;
function answersChanged() {
  progress.textContent = `${answeredCount()} of ${P} answered.`;
  sampleMsg.textContent = state.sampleNote;
  if (answersQueued) return;
  answersQueued = true;
  nextTask(() => { answersQueued = false; if (state.model) drawPlace(); });
}

/* ---------- drawing: part 2 ---------- */
function drawPlace() {
  const m = state.model;
  if (m.error) {
    modelMsg.replaceChildren(note("bad", m.error));
    mediansText.textContent = "";
    for (const t of [tX, tY, tUsed, tExpl]) t.set("–", "");
    placeVerdict.replaceChildren();
    movedBox.replaceChildren();
    scatter.update({ series: [], marks: [], table: false, empty: "Choose at least three questions", x: { label: "Axis 1" }, y: { label: "Axis 2" } });
    return;
  }
  const nItems = m.items.length;
  modelMsg.replaceChildren(nItems < P ? note("", `Axes built from ${nItems} of the ${P} questions${state.rotate === "varimax" ? ", rotated" : ""}.`) : state.rotate === "varimax" ? note("", "Axes built from all 28 questions, rotated.") : "");
  tExpl.set(pct(m.explained[0] + m.explained[1]), `axis 1 ${pct(m.explained[0], 1)}, axis 2 ${pct(m.explained[1], 1)} of the variation in ${nItems} questions`);
  const you = M.project(m, answers);
  const parties = M.partyMedians(m);
  const S = M.SAMPLE;
  const lim = 3.2;
  const cloud = [];
  // 2,000 of the 3,000 are drawn, which keeps each redraw short; every statistic uses all 3,000.
  for (let i = 0; i < Math.min(S.n, SHOWN); i++) cloud.push([Math.max(-lim, Math.min(lim, m.x[i])), Math.max(-lim, Math.min(lim, m.y[i]))]);
  // Labels sit to the left, above and to the right of the three medians (ordered along axis 1), so they do not collide.
  const order = parties.slice().sort((a, b) => a.x - b.x);
  const place = [{ anchor: "end", dx: -8, dy: 4 }, { anchor: "middle", dx: 0, dy: -10 }, { anchor: "start", dx: 8, dy: 4 }];
  const marks = [...parties.map((g) => ({ type: "point", x: g.x, y: g.y, r: 4.5 })),
    ...order.map((g, k) => ({ type: "text", x: g.x, y: g.y, text: g.label, ...place[Math.min(k, 2)] }))];
  mediansText.textContent = `Weighted medians in the sample: ${parties.map((g) => `${g.label} ${sgn(g.x)} on axis 1 and ${sgn(g.y)} on axis 2`).join("; ")}.`;
  const series = [{ name: `Respondents (${fmt.int(Math.min(S.n, SHOWN))} drawn at random)`, type: "scatter", color: "#8a94a3", r: 2, opacity: 0.45, hover: false, data: cloud }];
  if (!you.error) series.push({ name: "You", type: "scatter", color: 1, r: 7, data: [{ x: Math.max(-lim, Math.min(lim, you.x)), y: Math.max(-lim, Math.min(lim, you.y)), label: "You" }] });
  scatter.update({
    title: "Where you sit among the survey's respondents",
    subtitle: `Each grey dot is one respondent. The dark points are the weighted medians of the respondents who give each party identification (codebook labels). Scores are standardised: 0 is the survey average and 1 is one standard deviation; dots beyond ${fmt.num(lim, 1)} are drawn at the edge.`,
    label: "Scatter plot of respondents' scores on axis 1 and axis 2, with party medians and your position",
    x: { label: "Axis 1 score", domain: [-lim, lim], format: (v) => sgn(v, 0) },
    y: { label: "Axis 2 score", domain: [-lim, lim], format: (v) => sgn(v, 0) },
    series, marks, legend: true, table: false, empty: "",
  });
  if (you.error) {
    tX.set("–", ""); tY.set("–", "");
    tUsed.set(`${you.used ?? answeredCount()} of ${nItems}`, "questions used for these axes");
    placeVerdict.replaceChildren(note("", you.error, " Or press “Fill in a random respondent's answers” to see how the page works."));
    movedBox.replaceChildren();
    return;
  }
  const bx = M.shareBelow(m.x, S.w, you.x), by = M.shareBelow(m.y, S.w, you.y);
  tX.set(sgn(you.x), `higher than ${below(bx)} of respondents`);
  tY.set(sgn(you.y), `higher than ${below(by)} of respondents`);
  tUsed.set(`${you.used} of ${nItems}`, you.used < nItems ? `${nItems - you.used} skipped; placed from the rest` : "every question used for these axes");
  const ends1 = M.axisEnds(m, 0, 2);
  // Each listed question's higher answer goes with the stated end: "Support", or on abortion a higher code.
  const endText = (rows) => rows.map((r) => (r.j === M.ABORTION ? "an answer on abortion that allows it in more cases" : `supporting “${M.shortName(r.j)}”`)).join(" and ");
  placeVerdict.replaceChildren(note("",
    el("strong", { text: `Axis 1: ${sgn(you.x)}, higher than ${below(bx)} of the survey's respondents. Axis 2: ${sgn(you.y)}, higher than ${below(by)}.` }),
    ` Higher axis 1 scores go with ${endText(ends1.pos)}; lower ones with ${endText(ends1.neg)}. `,
    `Across respondents, axis 2 scores correlate ${sgn(m.cor.axis2Support)} with the share of “Support” answers and ${sgn(m.cor.axis2Ideology)} with self-placed ideology. `,
    `Shares are weighted, from the ${fmt.int(S.n)} sampled respondents.`));
  const top = you.contrib.slice().sort((a, b) => Math.abs(b.x) - Math.abs(a.x)).slice(0, 4);
  const answerText = (j) => {
    const it = ITEMS[j], k = it.values.indexOf(answers[j]);
    return j === M.ABORTION ? `answer ${answers[j]}: “${it.options[k]}”` : it.options[k].toLowerCase();
  };
  movedBox.replaceChildren(
    el("h3", { text: "The answers that moved you furthest along axis 1" }),
    el("ol", { class: "small" }, top.map((c) => el("li", {},
      el("span", { text: `${M.shortName(c.j)}: you said ${answerText(c.j)}. ` }),
      el("span", { class: "pc-dim", text: `${c.x < 0 ? "Lowered" : "Raised"} your score by ${fmt.num(Math.abs(c.x), 2)}.` })))),
    el("p", { class: "small pc-dim", text: "Each answer's share of your score: how far it is from the survey's average answer, times the weight the axes give it. The parts add up to your score." }));
}

/* ---------- drawing: part 3 ---------- */
function drawAxes() {
  const m = state.model;
  if (m.error) { axesText.replaceChildren(note("bad", m.error)); loadBox.replaceChildren(); ideoBox.replaceChildren(); scree.update({ series: [], marks: [], empty: "Choose at least three questions" }); return; }
  const e1 = M.axisEnds(m, 0), e2 = M.axisEnds(m, 1);
  const list = (rows) => el("ul", { class: "small" }, rows.map((r) => el("li", { text: `${M.shortName(r.j)} (${sgn(r.l)})` })));
  const full = m.items.length === P && state.rotate === "none";
  const same = full ? null : { a1: M.agreement(m, state.full, 0), a2: M.agreement(m, state.full, 1) };
  // With all 28 questions and no rotation the data script's full-survey value is shown beside the sample's.
  const fullCor = (key) => (full ? ` (${sgn(CES.pca.cor[key])} among all ${fmt.int(CES.n.complete)})` : "");
  const quant = (v) => (Math.abs(v) >= 0.7 ? "strongly" : Math.abs(v) >= 0.4 ? "moderately" : Math.abs(v) >= 0.2 ? "weakly" : "hardly");
  axesText.replaceChildren(
    el("div", { class: "pc-pair" },
      el("div", {}, el("h3", { text: "Axis 1" }),
        el("p", { class: "small", text: `Explains ${pct(m.explained[0], 1)} of the variation in the chosen questions. Across the ${fmt.int(M.SAMPLE.n)} sampled respondents its scores correlate ${sgn(m.cor.axis1Ideology)}${fullCor("axis1Ideology")} with where they place themselves from “Very liberal” (1) to “Very conservative” (5), which is how its direction is chosen.` }),
        el("p", { class: "small", text: "Largest positive loadings:" }), list(e1.pos), el("p", { class: "small", text: "Largest negative loadings:" }), list(e1.neg)),
      el("div", {}, el("h3", { text: "Axis 2" }),
        el("p", { class: "small", text: `Explains ${pct(m.explained[1], 1)}. ${e2.positive} of its ${e2.total} loadings are positive, and across the sampled respondents its scores correlate ${sgn(m.cor.axis2Support)}${fullCor("axis2Support")} with the share of proposals a respondent supports (${quant(m.cor.axis2Support)} related), and ${sgn(m.cor.axis2Ideology)} with self-placed ideology.` }),
        el("p", { class: "small", text: "Largest positive loadings:" }), list(e2.pos), el("p", { class: "small", text: e2.neg.length ? "Largest negative loadings:" : "No negative loadings." }), e2.neg.length ? list(e2.neg) : null)),
    ...(same ? [note("", `Compared with the principal components of all ${P} questions, respondents' scores on this axis 1 correlate ${sgn(same.a1)} with the full axis 1, and on this axis 2 ${sgn(same.a2)} with the full axis 2 (weighted, across the sample).`)] : []));

  // Loadings table, sorted by axis 1.
  const rows = m.items.map((j, r) => ({ j, l1: m.loadings[r][0], l2: m.loadings[r][1] })).sort((a, b) => b.l1 - a.l1);
  const support = (j) => (j === M.ABORTION ? `mean answer ${fmt.num(ITEMS[j].mean, 2)} of 4` : pct(ITEMS[j].mean));
  loadBox.replaceChildren(el("table", { class: "tbl pc-rt" },
    el("caption", { text: `Loadings: the correlation of each question with each axis${state.rotate === "varimax" ? " after rotation" : ""}, in the whole survey (${fmt.int(CES.n.complete)} respondents)` }),
    el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Question (shortened)" }), el("th", { scope: "col", class: "num", text: "Axis 1" }), el("th", { scope: "col", class: "num", text: "Axis 2" }), el("th", { scope: "col", class: "num", text: "Support" }))),
    el("tbody", {}, rows.map((r) => el("tr", {},
      el("th", { scope: "row", text: M.shortName(r.j) }),
      el("td", { class: "num", "data-label": "Axis 1", text: sgn(r.l1) }),
      el("td", { class: "num", "data-label": "Axis 2", text: sgn(r.l2) }),
      el("td", { class: "num", "data-label": "Support", text: support(r.j) }))))));

  // Scree plot.
  const k = m.items.length;
  const series = [{ name: "Eigenvalue of each component", type: "line", color: 0, data: m.eigen.map((v, i) => [i + 1, v]) },
    { name: "Eigenvalue (points)", type: "scatter", color: 0, r: 3.5, legend: false, hover: false, data: m.eigen.map((v, i) => [i + 1, v]) }];
  if (k === P) series.push({ name: "Parallel analysis: 95th percentile with the answers shuffled", type: "line", color: 2, dash: true, data: CES.parallel.map((v, i) => [i + 1, v]) });
  const mp = M.mpEdge(k);
  scree.update({
    title: "How much each component explains",
    subtitle: `The eigenvalues of the correlation matrix of the ${k} chosen questions; they add up to ${k}. Components above the noise lines stand out from what unrelated answers would give.`,
    label: "Line chart of eigenvalues by component number, with reference lines at an eigenvalue of 1 and at the Marchenko-Pastur edge",
    x: { label: "Component", domain: [1, k], format: (v) => fmt.int(v) },
    y: { label: "Eigenvalue", type: "log", domain: [Math.min(0.2, ...m.eigen) * 0.9, Math.max(...m.eigen) * 1.1], format: (v) => fmt.num(v, v < 1 ? 1 : 0) },
    series, legend: true,
    marks: [{ type: "hline", y: 1, text: "Eigenvalue of 1" }, { type: "hline", y: mp, text: `Marchenko–Pastur edge ${fmt.num(mp, 2)}`, dy: 14 }],
  });

  // Mean scores by self-placed ideology.
  const ideo = M.ideologyMeans(m);
  ideoBox.replaceChildren(el("table", { class: "tbl pc-rt" },
    el("caption", { text: "Mean scores by self-placed ideology (codebook labels; weighted, sample of respondents)" }),
    el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Ideology (ideo5)" }), el("th", { scope: "col", class: "num", text: "Respondents" }), el("th", { scope: "col", class: "num", text: "Axis 1" }), el("th", { scope: "col", class: "num", text: "Axis 2" }))),
    el("tbody", {}, ideo.map((g) => el("tr", {},
      el("th", { scope: "row", text: g.label }),
      el("td", { class: "num", "data-label": "Respondents", text: fmt.int(g.n) }),
      el("td", { class: "num", "data-label": "Axis 1", text: sgn(g.x) }),
      el("td", { class: "num", "data-label": "Axis 2", text: sgn(g.y) }))))));
}

/* ---------- assemble ---------- */
const part = (id, title, ...kids) => el("div", { class: "pc-part", id }, el("h2", { class: "pc-h2", text: title }), ...kids);
$("#app").append(
  top,
  part("pc-survey", "1. The questions", surveyPart),
  part("pc-place", "2. Where you sit", el("div", { class: "tool-grid" }, placeControls, placeOut)),
  part("pc-axes", "3. What the axes are made of", axesPart));

answersChanged();
modelChanged();
