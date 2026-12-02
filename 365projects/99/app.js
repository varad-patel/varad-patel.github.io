// Day 99: Coalition Builder. Interface.
import { $, el, fmt, mount, textArea, button, stat, note, chart, segmented, select, debounce, nextFrame } from "../kit/kit.js";
import { DATA } from "./data.js";
import { LIMITS, parseParties, checkQuota, createSearch, gamson, posts } from "./logic.js";

mount();

/* ---------- presets ---------- */
const DIMS = {
  1: { label: "Left-right (one dimension)", cols: [3], axes: ["Left-right (0 left, 10 right)"] },
  2: { label: "Economy and society (two dimensions)", cols: [4, 5], axes: ["Economy (0 state, 10 market)", "Society (0 liberty, 10 authority)"] },
};
const quoteName = (n) => (/[,"]/.test(n) ? `"${n.replace(/"/g, '""')}"` : n);
const presetText = (p, d) => [d === 1 ? "name,seats,x" : "name,seats,x,y", ...p.parties.map((r) => [quoteName(r[0]), r[1], ...DIMS[d].cols.map((c) => r[c])].join(","))].join("\n");
const PRESETS = [
  ...DATA.parliaments.map((p) => ({ id: p.id, label: p.label, parl: p })),
  { id: "toy", label: "Made up: four parties on a line", text: "name,seats,x\nA,45,2\nB,30,5\nC,15,6\nD,10,9",
    about: "A made-up house of 100 seats with 51 to win. A and B are the only neighbours on the line that hold a majority between them; B, C and D together are the other minimal connected majority." },
];

/* ---------- state ---------- */
const state = { preset: "se2006", dims: 1, job: 0, run: null, selected: null, sort: "seats" };

/* ---------- controls ---------- */
const aboutBox = el("div", { class: "d99-about" });
const dimSeg = segmented({ label: "Positions", value: "1", options: [{ value: "1", label: DIMS[1].label }, { value: "2", label: DIMS[2].label }],
  onChange: (v) => { state.dims = Number(v); const p = PRESETS.find((x) => x.id === state.preset); if (p?.parl) { listBox.value = presetText(p.parl, state.dims); recompute(true); } } });
const dimHint = el("div", { class: "hint" });
const listBox = textArea({
  label: "Parties (CSV)", rows: 8, mono: true,
  hint: "One party per line: name, seats, position x and, for two dimensions, position y. Positions can be on any scale; the presets use ParlGov's 0 to 10.",
  onInput: debounce(() => { state.preset = null; showAbout(); recompute(true); }, 350),
});
listBox.input.wrap = "off";
listBox.input.maxLength = LIMITS.text + 1;
listBox.input.setAttribute("aria-describedby", "d99-list-msg");
const listMsg = el("div", { id: "d99-list-msg", class: "d99-msgs", "aria-live": "polite" });
const quotaInput = el("input", { type: "number", id: "d99-quota", min: 1, step: 1, value: 175, inputmode: "numeric", "aria-describedby": "d99-quota-msg" });
const quotaMsg = el("div", { id: "d99-quota-msg", class: "d99-msg", "aria-live": "polite" });
quotaInput.addEventListener("input", debounce(() => recompute(true), 300));
const postsInput = el("input", { type: "number", id: "d99-posts", min: 1, max: LIMITS.posts, step: 1, value: 20, inputmode: "numeric", "aria-describedby": "d99-posts-msg" });
const postsMsg = el("div", { id: "d99-posts-msg", class: "d99-msg", "aria-live": "polite" });
postsInput.addEventListener("input", debounce(() => { if (state.run) drawSelected(state.run); }, 250));
const majorityBtn = button("Set a simple majority", () => {
  const parsed = parseParties(listBox.value);
  if (parsed.errors) return;
  quotaInput.value = String(Math.floor(parsed.total / 2) + 1);
  recompute(true);
  quotaInput.focus();
}, { small: true });
const field = (id, label, input, msg, hint) => el("div", { class: "field" }, el("div", { class: "lab" }, el("label", { for: id, text: label })), input, msg, hint ? el("div", { class: "hint", text: hint }) : null);

const controls = el("div", { class: "controls" },
  el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Examples" })),
    el("div", { class: "d99-examples", role: "group", "aria-label": "Examples" }, PRESETS.map((p) => button(p.label, () => loadPreset(p), { small: true })))),
  aboutBox, el("div", { class: "d99-dims" }, dimSeg.el, dimHint), listBox.el, listMsg,
  field("d99-quota", "Seats needed to win", quotaInput, quotaMsg), el("div", { class: "row" }, majorityBtn),
  field("d99-posts", "Cabinet posts to share", postsInput, postsMsg, "For Gamson's law below: posts in proportion to seats, 1 to 100."));

/* ---------- results ---------- */
const sParties = stat("Parties");
const sMajority = stat("Majority");
const sWinning = stat("Winning coalitions");
const sMW = stat("Minimal winning");
const status = el("p", { class: "sr-only", role: "status" });
const progress = el("p", { class: "small muted d99-progress", "aria-live": "polite" });
const theoryBox = el("div", { class: "d99-stack", id: "d99-theories" });
const chartBox = el("div");
const selectedBox = el("div", { class: "d99-stack", id: "d99-selected", tabindex: "-1" });
const out = el("div", { class: "out" }, el("div", { class: "stats" }, sParties.el, sMajority.el, sWinning.el, sMW.el), status, progress, theoryBox, chartBox, selectedBox);

const sortSel = select({ label: "Order coalitions by", value: "seats", options: [
  { value: "seats", label: "Seats (fewest first)" }, { value: "size", label: "Number of parties" },
  { value: "range", label: "Policy range (smallest first)" }, { value: "dispersion", label: "Policy dispersion (smallest first)" },
], onChange: (v) => { state.sort = v; if (state.run) drawTable(state.run); } });
const tableBox = el("div", { class: "d99-table-box" });
const tablePanel = el("section", { class: "d99-part", id: "d99-list", "aria-labelledby": "d99-h-list" },
  el("h2", { id: "d99-h-list", text: "Every minimal winning or minimal connected coalition" }), el("div", { class: "d99-sort" }, sortSel.el), tableBox);
const jump = el("nav", { class: "row d99-jump", "aria-label": "Jump to a part of the tool" },
  el("span", { class: "small muted", text: "Jump to:" }),
  [["#d99-theories", "what the theories predict"], ["#d99-selected", "the chosen coalition"], ["#d99-list", "every coalition"]].map(([href, text]) => el("a", { href, class: "small", text })));

$("#app").append(jump, el("div", { class: "tool-grid wide-controls" }, controls, out), tablePanel);
const plot = chart(chartBox, { series: [], height: 320 });

/* ---------- loading ---------- */
function loadPreset(p) {
  state.preset = p.id;
  listBox.value = p.parl ? presetText(p.parl, state.dims) : p.text;
  quotaInput.value = String(p.parl ? Math.floor(p.parl.seats / 2) + 1 : 51);
  showAbout();
  recompute(true);
}
function showAbout() {
  const p = PRESETS.find((x) => x.id === state.preset);
  dimSeg.el.hidden = !p?.parl;
  dimHint.textContent = p?.parl ? "" : "Your list sets the dimensions: one position per party, or two.";
  if (!p) { aboutBox.hidden = true; aboutBox.replaceChildren(); return; }
  aboutBox.hidden = false;
  if (!p.parl) { aboutBox.replaceChildren(el("p", { text: p.about })); return; }
  const g = p.parl.government;
  aboutBox.replaceChildren(
    el("p", { text: `${p.parl.label}: seats won at the election of ${fmt.date(p.parl.date)}, ${fmt.int(p.parl.seats)} in all. Positions are ParlGov's averages of expert surveys from 1983 to 2006 on 0 to 10 scales, the same for every election; none is imputed here. The government that formed after the election, of ${listNames([...g.parties].sort((a, b) => a - b).map((i) => short(p.parl.parties[i][0])))} (ParlGov's start date: ${fmt.date(g.start)}), is marked in the list.` }),
    el("p", { class: "small muted" }, "Source: ", el("a", { href: DATA.parlgov.url, text: "ParlGov 2024" }), " (Döring and Manow), ", el("a", { href: DATA.parlgov.licenceUrl, text: "CC0 1.0" }), `; seats checked against the official results. Retrieved ${fmt.date(DATA.retrieved)}.`));
}
const short = (name) => name.replace(/ \(.*\)$/, "");
const listNames = (names) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/* ---------- computing ---------- */
function recompute(resetSelection) {
  const job = ++state.job;
  const parsed = parseParties(listBox.value);
  if (listBox.value.length > LIMITS.text) parsed.errors = [`The list holds at most ${fmt.int(LIMITS.text)} characters and this text is longer, so it was cut off.`];
  if (parsed.errors) { showErrors(parsed.errors); return; }
  listBox.input.classList.remove("invalid");
  listBox.input.removeAttribute("aria-invalid");
  listMsg.replaceChildren();
  const raw = quotaInput.value.trim();
  const q = raw === "" ? NaN : Number(raw);
  const err = checkQuota(q, parsed.total);
  quotaMsg.textContent = err;
  quotaInput.classList.toggle("invalid", Boolean(err));
  if (err) {
    ++state.job;
    quotaInput.setAttribute("aria-invalid", "true");
    status.textContent = err;
    progress.textContent = "The results below are for the last majority that could be read.";
    return;
  }
  quotaInput.removeAttribute("aria-invalid");
  const parties = parsed.parties, dims = parsed.dims;
  const search = createSearch(parties, q, dims);
  const slice = () => {
    if (job !== state.job) return;
    const t0 = performance.now();
    let done = false;
    while (!done && performance.now() - t0 < 20) done = search.step(200);
    if (!done) { progress.textContent = `Examining coalitions: ${fmt.pct(search.progress, 0)}…`; setTimeout(slice, 0); return; }
    // Classifying, drawing and listing each get a task of their own.
    setTimeout(() => { if (job !== state.job) return; const res = search.result(); setTimeout(() => { if (job === state.job) finish(res); }, 0); }, 0);
  };
  const finish = (res) => {
    progress.textContent = "";
    const preset = PRESETS.find((x) => x.id === state.preset);
    const govMask = preset?.parl && parties.length === preset.parl.parties.length ? preset.parl.government.parties.reduce((m, i) => m | (1 << i), 0) : null;
    const run = { parties, dims, q, total: parsed.total, res, govMask, preset };
    state.run = run;
    const keep = !resetSelection && state.selected != null && res.coalitions.some((c) => c.mask === state.selected);
    if (!keep) state.selected = govMask && res.coalitions.some((c) => c.mask === govMask) ? govMask : (res.picks.minimum[0]?.mask ?? res.coalitions[0]?.mask ?? null);
    draw(run);
    setTimeout(() => { if (job === state.job) drawTable(run); }, 0);
  };
  slice();
}

function showErrors(errors) {
  ++state.job;
  listBox.input.classList.add("invalid");
  listBox.input.setAttribute("aria-invalid", "true");
  listMsg.replaceChildren(note("bad", el("strong", { text: errors.length === 1 ? "One thing to fix. " : `${errors.length} things to fix${errors.length > 5 ? "; the first five" : ""}. ` }),
    el("ul", {}, errors.slice(0, 5).map((t) => el("li", { text: t }))),
    state.run ? el("p", { class: "small", text: "The results show the last list that could be read." }) : null));
  status.textContent = "The list of parties needs fixing; see the message under it.";
}

/* ---------- drawing ---------- */
const nameOf = (run, c) => c.members.map((i) => short(run.parties[i].name)).join(" + ");
const THEORIES = [
  { key: "minimum", label: "Minimum winning (Riker's size principle)", what: "the minimal winning coalitions with the fewest seats" },
  { key: "fewest", label: "Fewest parties (Leiserson's bargaining proposition)", what: "the minimal winning coalitions with the fewest parties" },
  { key: "mcw", label: "Minimal connected winning (Axelrod)", what: "majorities of neighbours on the first dimension that need both ends" },
  { key: "range", label: "Smallest policy range", what: "the minimal winning coalitions whose two most distant members are closest" },
  { key: "dispersion", label: "Least policy dispersion", what: "the minimal winning coalitions whose members sit closest to their seat-weighted centre" },
];
const pickedBy = (run, key) => (key === "mcw" ? run.res.coalitions.filter((c) => c.mcw) : run.res.picks[key]);

function draw(run) {
  const { parties, q, total, res } = run;
  sParties.set(fmt.int(parties.length), `${fmt.int(total)} seats, ${run.dims === 2 ? "two dimensions" : "one dimension"}`);
  sMajority.set(fmt.int(q), `${fmt.pct(q / total, 1)} of the seats`);
  sWinning.set(fmt.int(res.winning), `of ${fmt.int(res.all)} possible coalitions`);
  sMW.set(fmt.int(res.minimalWinning), "winning, and every member needed");

  const items = THEORIES.map((t) => {
    const list = pickedBy(run, t.key);
    const shown = list.slice(0, 4).map((c) => `${nameOf(run, c)} (${fmt.int(c.seats)})`);
    return el("li", {}, el("strong", { text: `${t.label}: ` }), list.length ? `${shown.join("; ")}${list.length > 4 ? `; and ${list.length - 4} more` : ""}.` : "none.", el("span", { class: "muted", text: ` ${t.what[0].toUpperCase()}${t.what.slice(1)}.` }));
  });
  const kids = [el("h3", { text: "What each theory predicts" }), el("ul", { class: "d99-list small" }, items)];
  if (q * 2 <= total) kids.unshift(note("warn", `The majority, ${fmt.int(q)} of ${fmt.int(total)} seats, is at most half, so two coalitions with no party in common could both win. Parliaments use more than half.`));
  if (run.govMask != null) {
    const g = res.coalitions.find((c) => c.mask === run.govMask);
    const govNames = listNames([...run.preset.parl.government.parties].sort((a, b) => a - b).map((i) => short(parties[i].name)));
    if (g) {
      const by = THEORIES.filter((t) => (t.key === "mcw" ? g.mcw : g.tags[t.key])).map((t) => t.label.replace(/ \(.*\)$/, "").toLowerCase());
      kids.push(note(by.length ? "good" : "", `The government that formed, ${govNames} with ${fmt.int(g.seats)} seats, is ${g.minimal ? "minimal winning" : "winning but not minimal"}${g.mcw ? " and minimal connected" : ""}. ${by.length ? `It is picked by ${listNames(by)}.` : "None of the five rules above picks it."}`));
    } else {
      kids.push(note("", `The government that formed, ${govNames}, is neither minimal winning nor minimal connected winning with this majority, so it is not in the list.`));
    }
  }
  theoryBox.replaceChildren(...kids);
  drawSelected(run);
  status.textContent = `${fmt.int(res.minimalWinning)} minimal winning ${res.minimalWinning === 1 ? "coalition" : "coalitions"} out of ${fmt.int(res.winning)} winning ${res.winning === 1 ? "one" : "ones"}.`;
}

function drawSelected(run) {
  const c = run.res.coalitions.find((x) => x.mask === state.selected);
  drawChart(run, c);
  if (!c) { selectedBox.replaceChildren(el("p", { class: "small", text: "No coalition wins with this majority." })); return; }
  const raw = postsInput.value.trim();
  const k = Number(raw);
  const okK = raw !== "" && Number.isInteger(k) && k >= 1 && k <= LIMITS.posts;
  postsMsg.textContent = okK ? "" : "Enter a whole number of posts from 1 to 100.";
  postsInput.classList.toggle("invalid", !okK);
  const g = gamson(run.parties, c);
  const p = okK ? posts(run.parties, c, k) : null;
  const rows = g.map((x, j) => el("tr", {},
    el("th", { scope: "row", text: short(run.parties[x.i].name) }),
    el("td", { class: "num", "data-label": "Seats", text: fmt.int(run.parties[x.i].seats) }),
    el("td", { class: "num", "data-label": "Gamson share", text: fmt.pct(x.share, 1) }),
    el("td", { class: "num", "data-label": `Posts of ${okK ? k : "–"}`, text: p ? `${fmt.int(p[j].posts)} (${fmt.num(p[j].exact, 2)})` : "–" })));
  const dims = run.dims === 2 ? "distance in two dimensions" : "positions on the line";
  selectedBox.replaceChildren(
    el("h3", { text: `Chosen: ${nameOf(run, c)}` }),
    el("p", { class: "small", text: `${fmt.int(c.seats)} seats, ${c.surplus ? `${fmt.int(c.surplus)} more than needed` : "exactly the majority"}; ${c.minimal ? "minimal winning" : "not minimal winning (a member could leave and it would still win)"}${c.connected ? ", connected" : ", not connected"} on the first dimension. Range ${fmt.num(c.range, 2)} and dispersion ${fmt.num(c.dispersion, 2)} (${dims}).` }),
    el("div", { class: "tbl-wrap" }, el("table", { class: "tbl d99-gt" },
      el("caption", { text: `Gamson's law: each party's share of the payoff is its share of the coalition's ${fmt.int(c.seats)} seats. Posts: ${okK ? `${k} shared by largest remainder; exact share in brackets` : "enter a number of posts"}.` }),
      el("thead", {}, el("tr", {}, ["Party", "Seats", "Gamson share", `Posts of ${okK ? k : "–"}`].map((t, i) => el("th", { scope: "col", class: i ? "num" : null, text: t })))),
      el("tbody", {}, rows))));
}

function drawChart(run, c) {
  const { parties, dims } = run;
  const maxSeats = Math.max(...parties.map((p) => p.seats));
  const radius = (s) => 4 + 9 * Math.sqrt(s / maxSeats);
  const pt = (p) => ({ x: p.pos[0], y: dims === 2 ? p.pos[1] : p.seats, r: radius(p.seats), label: `${short(p.name)}: ${fmt.int(p.seats)} seats at ${p.pos.map((v) => fmt.num(v, 2)).join(", ")}` });
  const inC = (i) => c && c.members.includes(i);
  const series = [
    { name: "In the chosen coalition", type: "scatter", color: 0, data: parties.map((p, i) => (inC(i) ? pt(p) : null)).filter(Boolean) },
    { name: "Not in it", type: "scatter", color: "#8a94a3", data: parties.map((p, i) => (inC(i) ? null : pt(p))).filter(Boolean) },
  ];
  const marks = parties.map((p) => ({ type: "text", x: p.pos[0], y: dims === 2 ? p.pos[1] : p.seats, text: short(p.name).slice(0, 14), dx: 10, dy: 4 }));
  if (c && dims === 2) marks.unshift({ type: "point", x: c.centre[0], y: c.centre[1], text: "centre" });
  if (c && dims === 1) marks.unshift({ type: "vline", x: c.centre[0], text: "centre" });
  const xs = parties.map((p) => p.pos[0]);
  const pad = (lo, hi) => { const d = hi - lo || 1; return [lo - d * 0.08, hi + d * 0.12]; };
  plot.update({
    title: dims === 2 ? "Parties on two dimensions" : "Parties on the line",
    subtitle: `${c ? `Blue: ${nameOf(run, c)}. ` : ""}Larger dots have more seats. Choose a coalition in the list below to see it here.`,
    label: dims === 2 ? "Scatter plot of the parties' positions on two dimensions, the chosen coalition in blue" : "Scatter plot of the parties' positions on the line against their seats, the chosen coalition in blue",
    hover: "point",
    x: { label: dims === 2 ? (run.preset?.parl ? DIMS[2].axes[0] : "Position x") : (run.preset?.parl ? DIMS[1].axes[0] : "Position"), domain: pad(Math.min(...xs), Math.max(...xs)), format: (v) => fmt.num(v, 1) },
    y: dims === 2
      ? { label: run.preset?.parl ? DIMS[2].axes[1] : "Position y", domain: pad(Math.min(...parties.map((p) => p.pos[1])), Math.max(...parties.map((p) => p.pos[1]))), format: (v) => fmt.num(v, 1) }
      : { label: "Seats", zero: true, format: (v) => fmt.int(v) },
    series, marks,
  });
}

function drawTable(run) {
  const list = [...run.res.coalitions];
  const key = { seats: (c) => c.seats, size: (c) => c.size, range: (c) => c.range, dispersion: (c) => c.dispersion }[state.sort];
  list.sort((a, b) => key(a) - key(b) || a.seats - b.seats || a.mask - b.mask);
  const LIMIT = 60;
  const tagWords = (c) => [c.mask === run.govMask ? "formed the government" : "", c.tags.minimum ? "minimum seats" : "", c.tags.fewest ? "fewest parties" : "", c.mcw ? "minimal connected" : "", c.tags.range ? "smallest range" : "", c.tags.dispersion ? "least dispersed" : "", c.minimal ? "" : "not minimal winning"].filter(Boolean).join("; ");
  const rows = list.slice(0, LIMIT).map((c) => el("tr", { class: c.mask === state.selected ? "d99-sel" : null },
    el("th", { scope: "row", text: nameOf(run, c) }),
    el("td", { class: "num", "data-label": "Seats", text: fmt.int(c.seats) }),
    el("td", { class: "num", "data-label": "Parties", text: fmt.int(c.size) }),
    el("td", { class: "num", "data-label": "Range", text: fmt.num(c.range, 2) }),
    el("td", { class: "num", "data-label": "Dispersion", text: fmt.num(c.dispersion, 2) }),
    el("td", { class: "d99-tags", "data-label": "Picked by", text: tagWords(c) || "–" }),
    el("td", { "data-label": "" }, c.mask === state.selected
      ? el("span", { class: "small muted", text: "Chosen" })
      : button(`Show ${nameOf(run, c)}`, () => { state.selected = c.mask; drawSelected(run); drawTable(run); selectedBox.focus(); }, { small: true }))));
  const table = el("table", { class: "tbl d99-rt" },
    el("caption", { text: `${fmt.int(list.length)} ${list.length === 1 ? "coalition" : "coalitions"}${list.length > LIMIT ? `; the first ${LIMIT} in this order` : ""}. Range: the distance between the two members furthest apart. Dispersion: the seat-weighted mean squared distance of the members from their centre.` }),
    el("thead", {}, el("tr", {}, ["Coalition", "Seats", "Parties", "Range", "Dispersion", "Picked by", "Map"].map((t, i) => el("th", { scope: "col", class: i && i < 5 ? "num" : null, text: t })))),
    el("tbody", {}, rows));
  tableBox.replaceChildren(table);
  fitTable();
}
function fitTable() {
  const t = tableBox.querySelector("table");
  if (!t) return;
  t.classList.remove("d99-stacked");
  if (t.scrollWidth > tableBox.clientWidth + 1) t.classList.add("d99-stacked");
}
if (typeof ResizeObserver !== "undefined") new ResizeObserver(nextFrame(fitTable)).observe(tableBox);

loadPreset(PRESETS.find((p) => p.id === "se2006"));
