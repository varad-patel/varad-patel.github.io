// Day 100: Roll-Call Ideology Map. Interface.
import { $, el, fmt, mount, select, checkbox, textField, button, stat, note, chart, debounce } from "../kit/kit.js";
import { ROLLCALLS } from "../data/rollcalls.js";
import {
  MIN_VOTES, decode, periods, selectPeriod, partySizes, scaleSteps, svdClassify, observations, irtSteps, starts,
  finishIrt, irtClassify, pearson, spearman, disagreements, dimensionVotes, partySummary, findMember, longDate, ranks, sameMaximum,
} from "./logic.js";

mount();

/* ---------- parties and colours ---------- */
// Each party's usual colour where the fixed palette has one; independents and parties with fewer than three members
// in the period share the neutral grey.
const PARTY_COLOUR = { Labour: 7, Conservative: 0, "Liberal Democrat": 1, "Reform UK": 2, "Scottish National Party": 3, "Green Party": 5, "Plaid Cymru": 4, "Democratic Unionist Party": 6, Democrat: 0, Republican: 7 };
const OTHER = "Independents and smaller parties";
function groupsOf(rows) {
  const sizes = partySizes(rows);
  const used = new Set();
  const groups = [];
  for (const { party, n } of sizes) {
    if (party === "Independent" || n < 3) continue;
    let c = PARTY_COLOUR[party];
    if (c == null || used.has(c)) c = [0, 1, 2, 3, 4, 5, 6, 7].find((k) => !used.has(k));
    if (c == null) continue;
    used.add(c);
    groups.push({ name: party, color: c, n });
  }
  const named = new Set(groups.map((g) => g.name));
  const rest = rows.filter((r) => !named.has(r.party)).length;
  if (rest) groups.push({ name: OTHER, color: "#8a94a3", n: rest });
  return { groups, groupOf: (r) => (named.has(r.party) ? r.party : OTHER) };
}

/* ---------- state ---------- */
const chambers = ROLLCALLS.chambers;
const decoded = new Map();
const dec = (i) => { if (!decoded.has(i)) decoded.set(i, decode(chambers[i], ROLLCALLS.alphabet)); return decoded.get(i); };
const state = { c: 0, period: "all", selected: null, flip: [false, false] };
let sel = null, fit = null, irt = null, job = 0;

/* ---------- controls ---------- */
const chamberSelect = select({
  label: "Legislature", value: "0",
  options: chambers.map((c, i) => ({ value: String(i), label: c.name })),
  onChange: (v) => { state.c = Number(v); state.period = "all"; state.selected = null; search.value = ""; run(); },
});
const periodSelect = select({ label: "Period", value: "all", options: [{ value: "all", label: "Whole term" }], onChange: (v) => { state.period = v; run(); } });
const chamberHint = el("div", { class: "hint" }), periodHint = el("div", { class: "hint" });
chamberSelect.el.append(chamberHint);
periodSelect.el.append(periodHint);
const names = el("datalist", { id: "d100-names" });
const search = textField({ label: "Find a legislator", placeholder: "a name, or a constituency or district", hint: "Then press Enter, or pick from the list. For example Leeds, or NY-3." });
search.input.setAttribute("list", "d100-names");
const searchMsg = el("div", { class: "d100-msg", "aria-live": "polite" });
const matchBox = el("div", { class: "row d100-matches" });
const clearBtn = button("Clear the selection", () => { state.selected = null; search.value = ""; searchMsg.textContent = ""; matchBox.replaceChildren(); render(); search.input.focus(); }, { small: true });
const flips = [0, 1].map((d) => checkbox({ label: `Reverse dimension ${d + 1}`, onChange: (on) => { state.flip[d] = on; render(); } }));

function doSearch(commit) {
  if (!sel) return;
  const q = search.value;
  matchBox.replaceChildren();
  if (!q.trim()) { searchMsg.textContent = ""; return; }
  const { matches, error } = findMember(sel.rows, q);
  if (error) { searchMsg.textContent = error; return; }
  if (matches.length === 1 || (commit && matches.length)) { pick(matches[0].id, false); searchMsg.textContent = matches.length > 1 ? `${matches.length} members match; showing the first. Pick another below.` : ""; if (matches.length === 1) return; }
  else searchMsg.textContent = `${matches.length} legislators match. Pick one:`;
  matchBox.replaceChildren(...matches.slice(0, 8).map((r) => button(`${r.name} (${r.party}, ${r.from})`, () => { pick(r.id, false); matchBox.replaceChildren(); searchMsg.textContent = ""; cardBox.querySelector("h3")?.focus(); }, { small: true })),
    ...(matches.length > 8 ? [el("span", { class: "small muted", text: `and ${matches.length - 8} more: type more of the name.` })] : []));
}
// A pick writes the chosen name into the box; a search still waiting from the typing before it must not undo the pick.
let lastPicked = "";
search.input.addEventListener("input", debounce(() => { if (search.value !== lastPicked) doSearch(false); }, 250));
search.input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doSearch(true); } });

const controls = el("div", { class: "controls" },
  chamberSelect.el, periodSelect.el, search.el, names, searchMsg, matchBox, el("div", { class: "row" }, clearBtn),
  el("div", { class: "field", role: "group", "aria-label": "Orientation" }, el("div", { class: "lab" }, el("span", { text: "Orientation" })), flips.map((f) => f.el),
    el("div", { class: "hint", text: "Which end of an axis is positive is a convention: each starts with the largest party's median member on the positive side." })));

/* ---------- outputs ---------- */
const sN = stat("Legislators placed"), sM = stat("Votes used"), sShare = stat("Dimension 1 accounts for"), sFit = stat("Votes predicted correctly");
const status = el("p", { class: "sr-only", role: "status" });
const progress = el("p", { class: "small muted d100-progress", "aria-hidden": "true" });
const mapBox = el("div", { id: "d100-map" });
const cardBox = el("div", { class: "d100-card" });
const cmpStats = { r: stat("Correlation with dimension 1"), rho: stat("Rank correlation"), fit: stat("Model predicts correctly"), starts: stat("Starting points") };
const cmpText = el("p", { class: "small" });
const cmpBox = el("div", { id: "d100-compare" });
const gapBox = el("div", { class: "d100-rt-box" });
const dimBox = el("div", { id: "d100-dims" });
const partyBox = el("div", { class: "d100-rt-box" });
const allBox = el("div", { class: "d100-rt-box" });
const allDetails = el("details", { class: "d100-all" }, el("summary", { text: "Every legislator placed, as a table" }), allBox);
allDetails.addEventListener("toggle", () => { if (allDetails.open) drawAll(); });

const jump = el("nav", { class: "row d100-jump", "aria-label": "Jump to the results" },
  el("span", { class: "small muted", text: "Jump to:" }),
  [["#d100-map", "the map"], ["#d100-compare", "the second fit"], ["#d100-dims", "what the axes separate"], ["#d100-parties", "the parties"]].map(([href, text]) => el("a", { href, class: "small", text })));

const out = el("div", { class: "out" },
  el("div", { class: "stats" }, sN.el, sM.el, sShare.el, sFit.el), status, progress, mapBox, cardBox);
$("#app").append(jump, el("div", { class: "tool-grid" }, controls, out),
  el("div", { class: "d100-part" }, el("h2", { text: "A second, independent fit" }),
    el("p", { class: "small muted", text: "The same votes, fitted by a probabilistic spatial model that uses only the votes each member cast (see How it works). It places members on one dimension. Where it agrees with the map's dimension 1, the ordering does not come from either method's own assumptions (how missed votes are treated, a straight line or a curve); where it disagrees, the table below names the members." }),
    el("div", { class: "stats" }, Object.values(cmpStats).map((s) => s.el)), cmpText, cmpBox, gapBox),
  el("div", { class: "d100-part", id: "d100-dims-part" }, el("h2", { text: "What the axes separate" }),
    el("p", { class: "small muted", text: "A dimension is whatever pattern best accounts for the votes; a name such as left and right is an interpretation. These are the votes whose yes and no sides line up best with each dimension, and how each party voted on them." }), dimBox),
  el("div", { class: "d100-part", id: "d100-parties" }, el("h2", { text: "The parties on the map" }), partyBox, allDetails));

// The charts are made when first drawn, in a task after the module has run: making one measures the page, and doing that
// while the module loaded added to the longest task of loading.
let mapC = null, cmpC = null;
const map = { update: (spec) => (mapC ||= chart(mapBox, { series: [], height: 440, table: false })).update(spec) };
const cmp = { update: (spec) => (cmpC ||= chart(cmpBox, { series: [], height: 340, table: false })).update(spec) };

/* ---------- running the fits in slices ---------- */
function slices(gen, id, onStep, done) {
  const tick = () => {
    if (id !== job) return;
    const t0 = performance.now();
    let s;
    while (performance.now() - t0 < 12) { s = gen.next(); if (s.done) break; onStep?.(s.value); }
    if (s && s.done) done(s.value); else setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}

function fillPeriods() {
  const ps = periods(dec(state.c));
  periodSelect.input.replaceChildren(...ps.map((p) => el("option", { value: p.value, text: p.label })));
  periodSelect.value = state.period;
}

function run() {
  const id = ++job;
  progress.textContent = "Reading the votes…";
  // Unpacking the votes is a task of its own, so loading never holds the page for long.
  setTimeout(() => { if (id === job) { dec(state.c); setTimeout(() => { if (id === job) start(id); }, 0); } }, 0);
}

function start(id) {
  const d = dec(state.c);
  fillPeriods();
  const p = periods(d).find((x) => x.value === state.period) || periods(d)[0];
  fit = null; irt = null;
  sel = selectPeriod(d, p.from, p.to, MIN_VOTES);
  setTimeout(() => { if (id === job) begin(id, p); }, 0);
}

function begin(id, p) {
  chamberHint.textContent = `${ch().term}. ${ch().words.yes} and ${ch().words.no} as the source records them.`;
  periodHint.textContent = p.detail;
  fit = null; irt = null;
  names.replaceChildren(...[...sel.rows].sort((a, b) => a.name.localeCompare(b.name)).map((r) => el("option", { value: r.name })));
  if (state.selected != null && !sel.rows.some((r) => r.id === state.selected)) {
    searchMsg.textContent = "The legislator you picked did not cast enough votes in this period to be placed.";
    state.selected = null;
  }
  progress.textContent = "Decomposing the votes…";
  status.textContent = "";
  for (const st of Object.values(cmpStats)) st.set("–", "");
  cmpText.textContent = "";
  gapBox.replaceChildren();
  if (!fit && !mapC) map.update({ series: [], marks: [], title: `${ch().name}: members placed by their votes`, empty: "Decomposing the votes…" });
  cmp.update({ series: [], marks: [], title: "Dimension 1 against the second model", subtitle: "", x: { label: "Dimension 1 of the decomposition" }, y: { label: "Position in the second model" }, empty: "Fitting the second model…" });
  // Each step after the decomposition is a task of its own, so none holds the page for long.
  slices(scaleSteps(sel), id, null, (res) => {
    fit = res;
    render();
    // Each of these is a task of its own: together they would hold the page for longer than a moment.
    const after = [
      () => { fit.c2 = svdClassify(fit, 2); },
      () => { fit.c1 = svdClassify(fit, 1); renderFit(); },
      () => { fit.dim0 = dimensionVotes(sel, fit, 0, 5); },
      () => { fit.dims = [fit.dim0, dimensionVotes(sel, fit, 1, 5)]; renderDims(); progress.textContent = "Fitting the second model…"; },
      () => fitModel(id),
    ];
    const next = () => { if (id !== job) return; const f = after.shift(); if (f) { f(); if (after.length) setTimeout(next, 0); } };
    setTimeout(next, 0);
  });
}

function fitModel(id) {
  const O = observations(fit.M);
  const list = starts(fit, [7]);
  const results = [];
  const next = () => {
    if (id !== job) return;
    const s = list[results.length];
    let shown = 0;
    slices(irtSteps(O, s.x), id, (st) => { if (st.round !== shown) { shown = st.round; progress.textContent = `Fitting the second model from the ${results.length === 0 ? "first" : "second"} of ${list.length} starting points: round ${st.round}…`; } }, (res) => {
      results.push({ ...res, label: s.label });
      if (results.length < list.length) return next();
      const best = results.reduce((a, b) => (b.f > a.f ? b : a));
      const done = { ...finishIrt(O, sel.rows, best), runs: results };
      setTimeout(() => {
        if (id !== job) return;
        done.cls = irtClassify(fit.M, done);
        irt = done;
        progress.textContent = "";
        renderCompare();
        renderCard();
      }, 0);
    });
  };
  next();
}

/* ---------- drawing ---------- */
const pt = (v) => fmt.signed(v, 2);
const flipOf = (d) => (state.flip[d] ? -1 : 1);
const coordsOf = (i) => [fit.coords[i][0] * flipOf(0), fit.coords[i][1] * flipOf(1)];
const ch = () => chambers[state.c];
const idx = (id) => sel.rows.findIndex((r) => r.id === id);

function pick(id, focusChart) {
  state.selected = id;
  const r = sel.rows[idx(id)];
  if (r) { search.value = r.name; lastPicked = r.name; }
  render();
  if (focusChart) mapBox.querySelector("svg")?.focus();
}

function render() {
  if (!fit) return;
  const C = ch();
  const all = sel.rows.length + sel.tooFew;
  sN.set(fmt.int(sel.rows.length), sel.tooFew ? `of ${fmt.int(all)} who voted; ${fmt.int(sel.tooFew)} cast fewer than ${MIN_VOTES} votes` : `everyone who cast ${MIN_VOTES} votes or more`);
  sM.set(fmt.int(sel.cols.length), `${C.words.vote}s with a real contest; ${fmt.int(C.counts.lopsided)} near-unanimous ones are left out of the term's ${fmt.int(C.counts.all)}`);
  sShare.set(fmt.pct(fit.share[0], 1), `of the variation in the votes; dimension 2, ${fmt.pct(fit.share[1], 1)}`);
  renderFit();

  const { groups, groupOf } = groupsOf(sel.rows);
  const series = groups.map((g) => ({
    name: `${g.name} (${g.n})`, type: "scatter", color: g.color, r: 3.6,
    data: sel.rows.map((r, i) => (groupOf(r) === g.name ? { x: coordsOf(i)[0], y: coordsOf(i)[1], label: `${r.name} (${r.party}), ${r.from}`, id: r.id } : null)).filter(Boolean),
  }));
  const i = state.selected != null ? idx(state.selected) : -1;
  map.update({
    title: `${C.name}: members placed by their votes`,
    subtitle: `${longDate(sel.from)} to ${longDate(sel.to)}. Members who vote alike sit close together. Click a dot, or use the arrow keys and Enter, to select a member.`,
    label: `Scatter plot of ${fmt.int(sel.rows.length)} legislators on two dimensions estimated from their votes`,
    hover: "point",
    x: { label: `Dimension 1 (${fmt.pct(fit.share[0], 0)} of the variation)`, format: (v) => fmt.num(v, 1), domain: [-1.1, 1.1] },
    y: { label: `Dimension 2 (${fmt.pct(fit.share[1], 0)})`, format: (v) => fmt.num(v, 1) },
    series,
    marks: i >= 0 ? [{ type: "point", x: coordsOf(i)[0], y: coordsOf(i)[1], text: sel.rows[i].name }] : [],
    onClick: ({ point }) => { if (point?.id != null) pick(point.id, true); },
  });
  status.textContent = `${fmt.int(sel.rows.length)} legislators placed from ${fmt.int(sel.cols.length)} votes. Dimension 1 accounts for ${fmt.pct(fit.share[0], 1)} of the variation and dimension 2 for ${fmt.pct(fit.share[1], 1)}.${i >= 0 ? ` Selected: ${sel.rows[i].name}.` : ""}`;
  renderCard();
  renderDims();
  renderParties();
  if (irt) renderCompare();
  if (allDetails.open) drawAll();
}

function renderFit() {
  if (!fit.c2 || !fit.c1) { sFit.set("…", "working"); return; }
  sFit.set(fmt.pct(fit.c2.correct, 1), `with both dimensions (APRE ${fmt.num(fit.c2.apre, 2)}); dimension 1 alone, ${fmt.pct(fit.c1.correct, 1)}`);
}

function renderCard() {
  const i = state.selected != null ? idx(state.selected) : -1;
  if (i < 0) { cardBox.replaceChildren(el("p", { class: "small muted", text: "No legislator selected. Find one by name or place, or click a dot." })); return; }
  const r = sel.rows[i], C = ch();
  const [x, y] = coordsOf(i);
  const n = sel.rows.length;
  const rk = ranks(sel.rows.map((_, k) => coordsOf(k)[0]))[i];
  const parts = [`${r.party}${r.parties.length > 1 ? ` (in this period also ${r.parties.filter((p) => p !== r.party).join(", ")})` : ""}, ${C.words.place.toLowerCase()} ${r.from}.`,
    `Cast ${fmt.int(r.cast)} of the ${fmt.int(r.sat)} votes held while a member in this period (${fmt.pct(r.cast / r.sat, 0)}); ${fmt.int(r.yes)} ${C.words.yes}, ${fmt.int(r.cast - r.yes)} ${C.words.no}.`,
    `Dimension 1: ${pt(x)}, dimension 2: ${pt(y)}. Number ${fmt.int(rk)} of ${fmt.int(n)} counting from the negative end of dimension 1.`];
  if (irt) {
    const xr = irt.x[i] * flipOf(0), lo = xr - 1.96 * irt.se[i], hi = xr + 1.96 * irt.se[i];
    const rk2 = ranks(irt.x.map((v) => v * flipOf(0)))[i];
    parts.push(`Second model: ${pt(xr)} (95% interval ${pt(lo)} to ${pt(hi)}, given the votes' fitted parameters), number ${fmt.int(rk2)} of ${fmt.int(n)}.`);
  } else parts.push("Second model: still fitting.");
  cardBox.replaceChildren(el("div", { class: "panel" },
    el("h3", { tabindex: "-1", text: r.name }),
    ...parts.map((t) => el("p", { class: "small", text: t }))));
}

function renderCompare() {
  const n = sel.rows.length;
  const d1 = fit.coords.map((p) => p[0] * flipOf(0)), m1 = irt.x.map((v) => v * flipOf(0));
  const r = pearson(d1, m1), rho = spearman(d1, m1);
  const c = irt.cls;
  cmpStats.r.set(fmt.num(r, 3), "Pearson, between the two methods' scores");
  cmpStats.rho.set(fmt.num(rho, 3), "Spearman: how alike the two orderings are");
  cmpStats.fit.set(fmt.pct(c.correct, 1), `of the votes cast (APRE ${fmt.num(c.apre, 2)}), with one dimension`);
  const fs = irt.runs.map((x) => x.f);
  const same = sameMaximum(fs);
  cmpStats.starts.set(fmt.int(irt.runs.length), same ? "reach the same maximum" : "reach different maxima: the higher is used");
  cmpText.textContent = `The model was fitted ${irt.runs.map((x) => `${x.label} (log posterior ${fmt.num(x.f, 2)}, ${fmt.int(x.rounds)} rounds${x.converged ? "" : ", stopped at the limit"})`).join(" and ")}. ${same ? "Both reach the same maximum, to within 0.01, so neither start left the fit in a lesser optimum." : "They did not reach the same maximum; the higher one is shown."}`;
  const { groups, groupOf } = groupsOf(sel.rows);
  const i = state.selected != null ? idx(state.selected) : -1;
  cmp.update({
    title: "Dimension 1 against the second model",
    subtitle: "Each dot is a member. Points on a rising line mean the two methods order the members alike.",
    label: `Scatter plot comparing ${fmt.int(n)} members' dimension 1 scores with the probabilistic model's positions`,
    hover: "point",
    x: { label: "Dimension 1 of the decomposition", format: (v) => fmt.num(v, 1) },
    y: { label: "Position in the second model", format: (v) => fmt.num(v, 1) },
    series: groups.map((g) => ({ name: g.name, type: "scatter", color: g.color, r: 3.2, data: sel.rows.map((row, k) => (groupOf(row) === g.name ? { x: d1[k], y: m1[k], label: `${row.name} (${row.party})`, id: row.id } : null)).filter(Boolean) })),
    marks: i >= 0 ? [{ type: "point", x: d1[i], y: m1[i], text: sel.rows[i].name }] : [],
    onClick: ({ point }) => { if (point?.id != null) { pick(point.id, false); cmpBox.querySelector("svg")?.focus(); } },
  });
  const gaps = disagreements(sel.rows, d1, m1, 5);
  gapBox.replaceChildren(el("table", { class: "tbl d100-rt" },
    el("caption", { text: "Where the two orderings differ most (rank 1 is the negative end)" }),
    el("thead", {}, el("tr", {}, ["Member", "Party", "Rank on dimension 1", "Rank in the model"].map((t, k) => el("th", { scope: "col", class: k >= 2 ? "num" : null, text: t })))),
    el("tbody", {}, gaps.map((g) => el("tr", {},
      el("th", { scope: "row", text: g.name }), el("td", { "data-label": "Party", text: g.party }),
      el("td", { class: "num", "data-label": "Rank on dimension 1", text: fmt.int(g.rankA) }), el("td", { class: "num", "data-label": "Rank in the model", text: fmt.int(g.rankB) }))))));
}

function renderDims() {
  const C = ch();
  if (!fit.dims) { dimBox.replaceChildren(el("p", { class: "small muted", text: "Working…" })); return; }
  dimBox.replaceChildren(...[0, 1].map((d) => {
    const rows = fit.dims[d];
    const sign = flipOf(d);
    return el("div", { class: "d100-rt-box" }, el("table", { class: "tbl d100-rt" },
      el("caption", { text: `Dimension ${d + 1}: the five votes that line up best with it` }),
      el("thead", {}, el("tr", {}, ["Vote", "Correlation", "Result", "How the parties voted"].map((t, k) => el("th", { scope: "col", class: k === 1 || k === 2 ? "num" : null, text: t })))),
      el("tbody", {}, rows.map((v) => {
        const [date, title] = C.votes[sel.cols[v.k]];
        return el("tr", {},
          el("th", { scope: "row" }, el("span", { class: "d100-date", text: longDate(date) }), " ", title),
          el("td", { class: "num", "data-label": "Correlation", text: fmt.signed(v.r * sign, 2) }),
          el("td", { class: "num", "data-label": "Result", text: `${fmt.int(v.yes)} to ${fmt.int(v.no)}` }),
          el("td", { "data-label": "How the parties voted", text: v.parties.slice(0, 6).map((p) => `${p.party} ${p.yes}–${p.no}`).join("; ") + (v.parties.length > 6 ? "; others" : "") }));
      }))),
      el("p", { class: "small muted", text: `A positive correlation means members further towards the positive end of dimension ${d + 1} were more likely to vote ${C.words.yes}. Party figures are ${C.words.yes}–${C.words.no}.` }));
  }));
}

function renderParties() {
  const rows = partySummary(sel.rows, sel.rows.map((_, i) => coordsOf(i)), 0);
  const rows2 = new Map(partySummary(sel.rows, sel.rows.map((_, i) => coordsOf(i)), 1).map((r) => [r.party, r]));
  partyBox.replaceChildren(el("table", { class: "tbl d100-rt" },
    el("caption", { text: "Each party's members on the two dimensions" }),
    el("thead", {}, el("tr", {}, ["Party", "Members", "Median, dimension 1", "Middle half, dimension 1", "Median, dimension 2"].map((t, k) => el("th", { scope: "col", class: k ? "num" : null, text: t })))),
    el("tbody", {}, rows.map((p) => el("tr", {},
      el("th", { scope: "row", text: p.party }),
      el("td", { class: "num", "data-label": "Members", text: fmt.int(p.n) }),
      el("td", { class: "num", "data-label": "Median, dimension 1", text: pt(p.median) }),
      el("td", { class: "num", "data-label": "Middle half, dimension 1", text: p.n >= 4 ? `${pt(p.q1)} to ${pt(p.q3)}` : "too few members" }),
      el("td", { class: "num", "data-label": "Median, dimension 2", text: pt(rows2.get(p.party).median) }))))));
}

// The table of every member is filled a slice of rows at a time, so opening it never holds the page for long.
let allToken = 0;
function drawAll() {
  const C = ch(), token = ++allToken;
  const order = sel.rows.map((r, i) => i).sort((a, b) => coordsOf(a)[0] - coordsOf(b)[0]);
  const body = el("tbody");
  allBox.replaceChildren(el("table", { class: "tbl d100-rt" },
    el("caption", { text: `${fmt.int(sel.rows.length)} legislators, from the negative to the positive end of dimension 1` }),
    el("thead", {}, el("tr", {}, ["Member", "Party", C.words.place, "Votes cast", "Dimension 1", "Dimension 2", "Second model"].map((t, k) => el("th", { scope: "col", class: k >= 3 ? "num" : null, text: t })))),
    body));
  const row = (i) => {
    const r = sel.rows[i], [x, y] = coordsOf(i);
    return el("tr", {},
      el("th", { scope: "row", text: r.name }), el("td", { "data-label": "Party", text: r.party }), el("td", { "data-label": C.words.place, text: r.from }),
      el("td", { class: "num", "data-label": "Votes cast", text: fmt.int(r.cast) }),
      el("td", { class: "num", "data-label": "Dimension 1", text: pt(x) }), el("td", { class: "num", "data-label": "Dimension 2", text: pt(y) }),
      el("td", { class: "num", "data-label": "Second model", text: irt ? pt(irt.x[i] * flipOf(0)) : "fitting" }));
  };
  const fill = (k) => {
    if (token !== allToken) return;
    body.append(...order.slice(k, k + 150).map(row));
    if (k + 150 < order.length) setTimeout(() => fill(k + 150), 0);
  };
  fill(0);
}

run();
