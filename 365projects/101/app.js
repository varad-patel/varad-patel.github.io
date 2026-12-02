// Day 101: Parliament Voting Network. Interface.
import { $, el, svgEl, fmt, clamp, debounce, nextFrame, mount, select, slider, textField, button, stat, note, chart, palette } from "../kit/kit.js";
import { ROLLCALLS } from "../data/rollcalls.js";
import {
  MIN_SHARED, MIN_VOTES, THRESHOLDS, decode, periods, selectPeriod, agreementSteps, neighbours, cohesionSteps, graph, components,
  betweennessSteps, crossParty, topBridges, spearman, overlap, layoutSteps, findMember, longDate, sameScore, sharing, competitionRanks,
} from "./logic.js";

mount();

/* ---------- parties and colours (as on day 100) ---------- */
const PARTY_COLOUR = { Labour: 7, Conservative: 0, "Liberal Democrat": 1, "Reform UK": 2, "Scottish National Party": 3, "Green Party": 5, "Plaid Cymru": 4, "Democratic Unionist Party": 6, Democrat: 0, Republican: 7 };
const GREY = "#8a94a3", INK = "#16233b";
const OTHER = "Independents and smaller parties";
function colours(rows) {
  const sizes = new Map();
  for (const r of rows) sizes.set(r.party, (sizes.get(r.party) || 0) + 1);
  const used = new Set(), map = new Map();
  for (const [party, n] of [...sizes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    if (party === "Independent" || n < 3) continue;
    let c = PARTY_COLOUR[party];
    if (c == null || used.has(c)) c = [0, 1, 2, 3, 4, 5, 6, 7].find((k) => !used.has(k));
    if (c == null) continue;
    used.add(c);
    map.set(party, { name: party, color: palette[c], n });
  }
  const rest = rows.filter((r) => !map.has(r.party)).length;
  const legend = [...map.values()];
  if (rest) legend.push({ name: OTHER, color: GREY, n: rest });
  return { legend, of: (r) => (map.get(r.party) || { color: GREY }).color };
}

/* ---------- state ---------- */
const chambers = ROLLCALLS.chambers;
const decoded = new Map();
const dec = (i) => { if (!decoded.has(i)) decoded.set(i, decode(chambers[i], ROLLCALLS.alphabet)); return decoded.get(i); };
const state = { c: 0, period: "all", t: 0.6, selected: null, focus: 0 };
let sel = null, ag = null, coh = null, pos = null, nets = new Map(), job = 0, pal = null;
const ch = () => chambers[state.c];

/* ---------- controls ---------- */
const chamberSelect = select({ label: "Legislature", value: "0", options: chambers.map((c, i) => ({ value: String(i), label: c.name })), onChange: (v) => { state.c = Number(v); state.period = "all"; state.selected = null; search.value = ""; run(); } });
const periodSelect = select({ label: "Period", value: "all", options: [{ value: "all", label: "Whole term" }], onChange: (v) => { state.period = v; run(); } });
const chamberHint = el("div", { class: "hint" }), periodHint = el("div", { class: "hint" });
chamberSelect.el.append(chamberHint);
periodSelect.el.append(periodHint);
const names = el("datalist", { id: "d101-names" });
const search = textField({ label: "Find a legislator", placeholder: "a name, or a constituency or district", hint: "Then press Enter, or pick from the list. For example Leeds, or TX-28." });
search.input.setAttribute("list", "d101-names");
const searchMsg = el("div", { class: "d101-msg", "aria-live": "polite" });
const matchBox = el("div", { class: "row d101-matches" });
const tSlider = slider({
  label: "Threshold for a link", min: 0.5, max: 0.95, step: 0.05, value: state.t,
  format: (v) => `${fmt.int(v * 100)}% agreement`,
  hint: `Two members are linked when they took the same side on at least this share of the votes both cast. Pairs who share fewer than ${MIN_SHARED} votes are never linked.`,
  onInput: (v) => { state.t = Math.round(v * 100) / 100; showThreshold(); },
});

function doSearch(commit) {
  if (!sel) return;
  const q = search.value;
  matchBox.replaceChildren();
  if (!q.trim()) { searchMsg.textContent = ""; return; }
  const { matches, error } = findMember(sel.rows, q);
  if (error) { searchMsg.textContent = error; return; }
  if (matches.length === 1 || commit) {
    pick(matches[0].i);
    searchMsg.textContent = matches.length > 1 ? `${matches.length} members match; showing the first. Pick another below.` : "";
    if (matches.length === 1) return;
  } else searchMsg.textContent = `${matches.length} legislators match. Pick one:`;
  matchBox.replaceChildren(...matches.slice(0, 8).map((r) => button(`${r.name} (${r.party}, ${r.from})`, () => { pick(r.i); matchBox.replaceChildren(); searchMsg.textContent = ""; memberBox.querySelector("h3")?.focus(); }, { small: true })),
    ...(matches.length > 8 ? [el("span", { class: "small muted", text: `and ${matches.length - 8} more: type more of the name.` })] : []));
}
// A pick writes the chosen name into the box; a search still waiting from the typing before it must not undo the pick.
let lastPicked = "";
search.input.addEventListener("input", debounce(() => { if (search.value !== lastPicked) doSearch(false); }, 250));
search.input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doSearch(true); } });

const controls = el("div", { class: "controls" }, chamberSelect.el, periodSelect.el, search.el, names, searchMsg, matchBox, tSlider.el,
  el("p", { class: "small muted", text: `Agreement is the share of the votes two members both cast on which they took the same side. Members with fewer than ${MIN_VOTES} votes in the period are left out.` }));

/* ---------- outputs ---------- */
const progress = el("p", { class: "small muted d101-progress", "aria-hidden": "true" });
const status = el("p", { class: "sr-only", role: "status" });
const memberBox = el("div", { class: "d101-member", id: "d101-member" });
const sLinks = stat("Links at this threshold"), sGroups = stat("Separate groups"), sTop = stat("Top bridge");
const netBox = el("div", { class: "d101-net" });
const netNote = el("p", { class: "small muted" });
const info = el("p", { class: "small d101-info" });
const legendBox = el("div", { class: "chart-legend d101-legend" });
const bridgeBox = el("div", { class: "d101-rt-box", id: "d101-bridges" });
const cohBox = el("div", { class: "d101-rt-box", id: "d101-parties" });
const sensBox = el("div", { class: "d101-rt-box" });
const sensChartBox = el("div");
const sensText = el("p", { class: "small" });
const allBox = el("div", { class: "d101-rt-box" });
const allDetails = el("details", { class: "d101-all" }, el("summary", { text: "Every member's links, as a table (the same information as the drawing)" }), allBox);
allDetails.addEventListener("toggle", () => { if (allDetails.open) drawAll(); });

const jump = el("nav", { class: "row d101-jump", "aria-label": "Jump to the results" },
  el("span", { class: "small muted", text: "Jump to:" }),
  [["#d101-member", "the member"], ["#d101-network", "the network"], ["#d101-parties", "party cohesion"], ["#d101-sens", "thresholds compared"]].map(([href, text]) => el("a", { href, class: "small", text })));

$("#app").append(jump,
  el("div", { class: "tool-grid" }, controls, el("div", { class: "out" }, progress, status, memberBox)),
  el("div", { class: "d101-part", id: "d101-network" }, el("h2", { text: "The network" }),
    el("div", { class: "stats" }, sLinks.el, sGroups.el, sTop.el),
    el("p", { class: "small muted", text: "Members who vote alike sit close together (see How it works). Click a member, or Tab to the drawing, move with the arrow keys and press Enter to select one." }),
    netBox, legendBox, info, netNote, bridgeBox, allDetails),
  el("div", { class: "d101-part" }, el("h2", { text: "Party cohesion" }), cohBox),
  el("div", { class: "d101-part", id: "d101-sens" }, el("h2", { text: "How much the bridges depend on the threshold" }),
    el("p", { class: "small muted", text: "Betweenness is computed afresh at every threshold. A member who is a bridge at one threshold and not at the next is a bridge of that threshold, not of the votes." }),
    sensText, sensChartBox, sensBox));

// Made when first drawn, in a task after the module has run (making a chart measures the page).
let sensC = null;
const sensChart = { update: (spec) => (sensC ||= chart(sensChartBox, { series: [], height: 300 })).update(spec) };

/* ---------- slices ---------- */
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
  periodSelect.input.replaceChildren(...periods(dec(state.c)).map((p) => el("option", { value: p.value, text: p.label })));
  periodSelect.value = state.period;
}

function run() {
  const id = ++job;
  memberBox.replaceChildren(el("p", { class: "small muted", text: "Reading the votes…" }));
  // Unpacking the votes is a task of its own, so loading never holds the page for long.
  setTimeout(() => { if (id === job) { dec(state.c); setTimeout(() => { if (id === job) start(id); }, 0); } }, 0);
}

function start(id) {
  const d = dec(state.c);
  fillPeriods();
  const p = periods(d).find((x) => x.value === state.period) || periods(d)[0];
  sel = selectPeriod(d, p.from, p.to, MIN_VOTES);
  sel.rows.forEach((r, i) => { r.i = i; });
  chamberHint.textContent = `${ch().term}. ${ch().words.yes} and ${ch().words.no} as the source records them.`;
  periodHint.textContent = p.detail;
  ag = null; coh = null; pos = null; nets = new Map(); pal = colours(sel.rows);
  names.replaceChildren(...[...sel.rows].sort((a, b) => a.name.localeCompare(b.name)).map((r) => el("option", { value: r.name })));
  if (state.selected != null) {
    const keep = sel.rows.find((r) => r.id === state.selected);
    if (!keep) { searchMsg.textContent = "The legislator you picked cast too few votes in this period to be included."; state.selected = null; }
  }
  memberBox.replaceChildren(el("p", { class: "small muted", text: "Working out who agrees with whom…" }));
  for (const s of [sLinks, sGroups, sTop]) s.set("–", "");
  netBox.replaceChildren(); bridgeBox.replaceChildren(); cohBox.replaceChildren(); sensBox.replaceChildren(); sensText.textContent = ""; info.textContent = ""; netNote.textContent = "";
  sensChart.update({ series: [], marks: [], title: "Betweenness of this threshold's top five bridges, at every threshold", x: { label: "Threshold (agreement)" }, y: { label: "Betweenness" }, empty: "Comparing thresholds…" });
  progress.textContent = "Comparing every pair of members…";
  slices(agreementSteps(sel), id, (st) => { progress.textContent = `Comparing every pair of members: ${fmt.int((100 * st.done) / st.of)}%…`; }, (res) => {
    ag = res;
    progress.textContent = "Measuring party cohesion…";
    slices(cohesionSteps(sel, ag), id, null, (c) => {
      coh = c;
      drawCohesion();
      progress.textContent = "Placing members for the drawing…";
      slices(layoutSteps(ag), id, null, (xy) => { pos = xy; nextNet(id); });
    });
  });
}

/** Betweenness at the chosen threshold first, then at the others for the comparison. */
function nextNet(id) {
  if (id !== job) return;
  const todo = [state.t, ...THRESHOLDS].find((t) => !nets.has(t));
  if (todo == null) { progress.textContent = ""; drawSensitivity(); return; }
  progress.textContent = nets.size ? `Comparing thresholds: ${nets.size} of ${THRESHOLDS.length} done…` : `Finding the bridges at ${fmt.int(todo * 100)}%…`;
  const g = graph(ag, todo);
  slices(betweennessSteps(g), id, null, (bc) => {
    nets.set(todo, { t: todo, g, bc, comp: components(g), cross: crossParty(g, sel.rows), top: topBridges(bc, sel.rows, 10), cr: competitionRanks(bc) });
    if (todo === state.t) showThreshold();
    nextNet(id);
  });
}

function showThreshold() {
  const net = nets.get(state.t);
  if (!net || !pos) {
    for (const s of [sLinks, sGroups, sTop]) s.set("…", "working");
    return;
  }
  if (state.selected == null || !sel.rows.some((r) => r.id === state.selected)) {
    const first = net.top[0];
    state.selected = first ? sel.rows[first.i].id : sel.rows[0].id;
    state.focus = sel.rows.findIndex((r) => r.id === state.selected);
  }
  const C = ch();
  sLinks.set(fmt.int(net.g.edges), `pairs of ${C.words.member}s agreeing on ${fmt.int(state.t * 100)}% or more`);
  const big = Math.max(...net.comp.sizes);
  sGroups.set(fmt.int(net.comp.count), net.comp.count === 1 ? "every member is connected" : `the largest holds ${fmt.int(big)} of ${fmt.int(sel.rows.length)}`);
  const top = net.top[0];
  // Several members can share the highest score (members in the same position in a party's cluster): name none of them.
  const tiedTop = top ? sharing(net.bc, top.b) : 0;
  if (!top) sTop.set("none", "no member lies on a path between others");
  else if (tiedTop > 1) sTop.set(`${fmt.int(tiedTop)} members tied`, `each with betweenness ${fmt.sig(top.b, 3)}; the table below lists them`);
  else sTop.set(top.name, `${top.party}; betweenness ${fmt.sig(top.b, 3)}`);
  drawMember();
  drawBridges();
  const r = sel.rows[idxOf(state.selected)];
  status.textContent = `At ${fmt.int(state.t * 100)}% agreement: ${fmt.int(net.g.edges)} links, ${fmt.int(net.comp.count)} ${net.comp.count === 1 ? "group" : "groups"}. Top bridge: ${!top ? "none" : tiedTop > 1 ? `${fmt.int(tiedTop)} members tied` : top.name}. Selected: ${r ? r.name : "nobody"}.`;
  // The drawing and the comparison of thresholds are tasks of their own, so moving the slider never holds the page for long.
  const token = ++showToken;
  setTimeout(() => {
    if (token !== showToken) return;
    drawNet();
    setTimeout(() => { if (token === showToken) { drawSensitivity(); if (allDetails.open) drawAll(); } }, 0);
  }, 0);
}
let showToken = 0;

const idxOf = (id) => sel.rows.findIndex((r) => r.id === id);

function pick(i) {
  state.selected = sel.rows[i].id;
  state.focus = i;
  search.value = sel.rows[i].name;
  lastPicked = sel.rows[i].name;
  showThreshold();
}

/* ---------- the selected member ---------- */
/** "rank 4 of 644", or "rank 4 of 644, tied with 6 others" when members share the score. */
const rankText = (net, i) => `rank ${fmt.int(net.cr.rank[i])} of ${fmt.int(sel.rows.length)}${net.cr.tied[i] ? `, tied with ${fmt.int(net.cr.tied[i])} ${net.cr.tied[i] === 1 ? "other" : "others"}` : ""}`;
const pc = (x) => fmt.pct(x, 1);
function drawMember() {
  const i = idxOf(state.selected);
  if (i < 0) { memberBox.replaceChildren(el("p", { class: "small muted", text: "No legislator selected." })); return; }
  const r = sel.rows[i], C = ch(), net = nets.get(state.t);
  const nb = neighbours(ag, sel.rows, i, 10);
  const loyal = coh.loyalty[i], lv = coh.loyaltyVotes[i];
  const deg = net.g.degree[i], cross = net.cross[i];
  const facts = [
    `${r.party}, ${C.words.place.toLowerCase()} ${r.from}. Cast ${fmt.int(r.cast)} of the ${fmt.int(r.sat)} votes held while a member in this period.`,
    Number.isFinite(loyal) ? `Voted with the majority of their own party on ${pc(loyal)} of the ${fmt.int(lv)} votes where that party had a majority.` : "Their party had no majority side to vote with (a party of one, or ties).",
    `Compared with ${fmt.int(nb.compared)} other members on at least ${MIN_SHARED} shared votes. At ${fmt.int(state.t * 100)}% agreement they have ${fmt.int(deg)} ${deg === 1 ? "link" : "links"}, ${fmt.int(cross)} to members of other parties, and a betweenness of ${fmt.sig(net.bc[i], 3)} (${rankText(net, i)}).`,
  ];
  const tbl = (caption, list) => el("div", { class: "d101-rt-box" }, el("table", { class: "tbl d101-rt d101-small" },
    el("caption", { text: caption }),
    el("thead", {}, el("tr", {}, ["Member", "Party", "Agrees", "Votes shared"].map((t, k) => el("th", { scope: "col", class: k >= 2 ? "num" : null, text: t })))),
    el("tbody", {}, list.map((x) => el("tr", {},
      el("th", { scope: "row" }, button(x.name, () => { pick(x.j); memberBox.querySelector("h3")?.focus(); }, { small: true, title: `Select ${x.name}` })),
      el("td", { "data-label": "Party", text: x.party }),
      el("td", { class: "num", "data-label": "Agrees", text: pc(x.a) }),
      el("td", { class: "num", "data-label": "Votes shared", text: fmt.int(x.shared) }))))));
  memberBox.replaceChildren(el("div", { class: "panel" },
    el("h3", { tabindex: "-1", text: r.name }), ...facts.map((t) => el("p", { class: "small", text: t }))),
  el("div", { class: "d101-pair" }, tbl(`Votes with most often`, nb.most), tbl(`Votes with least often`, nb.least)),
  el("p", { class: "small muted", text: "Agreement counts only votes both members cast; ties are ordered by the number of shared votes. Select a name to move to that member." }));
}

/* ---------- party cohesion ---------- */
function drawCohesion() {
  cohBox.replaceChildren(el("table", { class: "tbl d101-rt" },
    el("caption", { text: `Cohesion of each party, ${longDate(sel.from)} to ${longDate(sel.to)}` }),
    el("thead", {}, el("tr", {}, ["Party", "Members", "Rice index", "Votes with no split", "Mean agreement of two members"].map((t, k) => el("th", { scope: "col", class: k ? "num" : null, text: t })))),
    el("tbody", {}, coh.parties.map((p) => el("tr", {},
      el("th", { scope: "row", text: p.party }),
      el("td", { class: "num", "data-label": "Members", text: fmt.int(p.members) }),
      el("td", { class: "num", "data-label": "Rice index", text: Number.isFinite(p.rice) ? fmt.num(p.rice, 3) : "one member" }),
      el("td", { class: "num", "data-label": "Votes with no split", text: Number.isFinite(p.unanimous) ? `${pc(p.unanimous)} of ${fmt.int(p.votes)}` : "one member" }),
      el("td", { class: "num", "data-label": "Mean agreement of two members", text: Number.isFinite(p.agreement) ? pc(p.agreement) : "one member" }))))),
  el("p", { class: "small muted", text: "The Rice index averages |yes − no| / (yes + no) over the votes on which two or more of the party's members voted: 1 when they all vote the same way, 0 when they split evenly. A party's members are counted under the party they voted under on each vote; \"Independent\" is how the record lists members without a party, not a party." }));
}

/* ---------- the drawing ---------- */
let drawW = 0;
function drawNet() {
  const net = nets.get(state.t);
  if (!net || !pos) return;
  const W = Math.max(280, netBox.clientWidth || 600);
  drawW = W;
  const H = Math.round(clamp(W * 0.7, 300, 520));
  const pad = 16;
  const xs = pos.map((p) => p[0]), ys = pos.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const P = pos.map(([x, y]) => [pad + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * pad), pad + ((y - y0) / (y1 - y0 || 1)) * (H - 2 * pad)]);
  const n = sel.rows.length, sIdx = idxOf(state.selected);
  const { g } = net;
  let crossPath = "", crossCount = 0, ownPath = "";
  for (let i = 0; i < n; i++) for (let e = g.start[i]; e < g.start[i + 1]; e++) {
    const k = g.adj[e];
    if (k <= i) continue;
    if (sel.rows[i].party !== sel.rows[k].party) crossCount++;
  }
  const drawCross = crossCount <= 4000;
  for (let i = 0; i < n; i++) for (let e = g.start[i]; e < g.start[i + 1]; e++) {
    const k = g.adj[e];
    if (k <= i) continue;
    const own = i === sIdx || k === sIdx;
    if (!own && !(drawCross && sel.rows[i].party !== sel.rows[k].party)) continue;
    const seg = `M${P[i][0].toFixed(1)},${P[i][1].toFixed(1)}L${P[k][0].toFixed(1)},${P[k][1].toFixed(1)}`;
    if (own) ownPath += seg; else crossPath += seg;
  }
  const r = n > 300 ? 4 : 5.5;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "group", "aria-label": `Network of ${n} members at ${fmt.int(state.t * 100)}% agreement: ${fmt.int(g.edges)} links. Arrow keys move between members; Enter selects one.` });
  svg.append(svgEl("g", { "aria-hidden": "true" },
    crossPath ? svgEl("path", { d: crossPath, fill: "none", stroke: "#9aa7b4", "stroke-width": 0.6, opacity: 0.55 }) : null,
    ownPath ? svgEl("path", { d: ownPath, fill: "none", stroke: INK, "stroke-width": 0.8, opacity: g.degree[sIdx] > 100 ? 0.18 : 0.45 }) : null));
  const nodes = svgEl("g", { class: "d101-nodes", tabindex: "-1" });
  const label = (i) => `${sel.rows[i].name} (${sel.rows[i].party}): ${g.degree[i]} ${g.degree[i] === 1 ? "link" : "links"}, ${net.cross[i]} to other parties; betweenness ${fmt.sig(net.bc[i], 3)}, ${rankText(net, i)}.`;
  for (let i = 0; i < n; i++) {
    const on = i === sIdx;
    nodes.append(svgEl("circle", { class: "d101-node", "data-i": i, tabindex: i === state.focus ? "0" : "-1", role: "button", "aria-label": `${label(i)}${on ? " Selected." : " Press Enter to select."}`, "aria-pressed": on ? "true" : "false",
      cx: P[i][0], cy: P[i][1], r: on ? r + 3 : r, fill: pal.of(sel.rows[i]), stroke: on ? INK : "#ffffff", "stroke-width": on ? 2.5 : 0.8 }));
  }
  // The selected member is drawn last, so it is never hidden under its neighbours.
  if (sIdx >= 0) nodes.append(nodes.querySelector(`[data-i="${sIdx}"]`));
  const hadFocus = netBox.contains(document.activeElement);
  svg.append(nodes);
  netBox.replaceChildren(svg);
  const focusTo = (i) => { state.focus = i; nodes.querySelectorAll(".d101-node").forEach((q) => q.setAttribute("tabindex", Number(q.dataset.i) === i ? "0" : "-1")); nodes.querySelector(`[data-i="${i}"]`)?.focus(); info.textContent = label(i); };
  nodes.addEventListener("click", (e) => { const q = e.target.closest(".d101-node"); if (q) { const i = Number(q.dataset.i); pick(i); netBox.querySelector(`[data-i="${i}"]`)?.focus(); } });
  nodes.addEventListener("focusin", (e) => { const q = e.target.closest(".d101-node"); if (q) info.textContent = label(Number(q.dataset.i)); });
  nodes.addEventListener("keydown", (e) => {
    const q = e.target.closest(".d101-node");
    if (!q) return;
    const i = Number(q.dataset.i);
    const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (dir) {
      e.preventDefault();
      // The nearest member in that direction, within 60 degrees either side of it.
      let best = -1, bd = Infinity;
      for (let k = 0; k < n; k++) {
        if (k === i) continue;
        const dx = P[k][0] - P[i][0], dy = P[k][1] - P[i][1];
        const along = dx * dir[0] + dy * dir[1], side = Math.abs(dx * dir[1] - dy * dir[0]);
        if (along <= 0 || side > along * 1.8) continue;
        const d = Math.hypot(dx, dy) + side;
        if (d < bd) { bd = d; best = k; }
      }
      if (best >= 0) focusTo(best);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const order = net.top.length ? net.top.map((x) => x.i) : [0];
      focusTo(e.key === "Home" ? order[0] : sIdx >= 0 ? sIdx : 0);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(i);
      netBox.querySelector(`[data-i="${i}"]`)?.focus();
    }
  });
  if (hadFocus) nodes.querySelector(`[data-i="${state.focus}"]`)?.focus();
  info.textContent = sIdx >= 0 ? label(sIdx) : "";
  legendBox.replaceChildren(...pal.legend.map((p) => el("span", {}, el("i", { class: "dot", style: { background: p.color } }), `${p.name} (${p.n})`)),
    el("span", {}, el("i", { class: "d101-line" }), "A link to a member of another party"),
    el("span", {}, el("i", { class: "d101-line d101-own" }), "The selected member's links"));
  netNote.textContent = `${drawCross ? `Lines show the ${fmt.int(crossCount)} links between members of different parties and the selected member's links.` : `There are ${fmt.int(crossCount)} links between parties at this threshold, too many to draw: only the selected member's links are shown.`} The ${fmt.int(g.edges - crossCount)} links inside parties are counted in the table but not drawn: they would cover each party's cluster. Home moves to the top bridge, End to the selected member.`;
}

function drawBridges() {
  const net = nets.get(state.t);
  const last = net.top.at(-1);
  const shareLast = last ? sharing(net.bc, last.b) : 0, shownLast = last ? net.top.filter((x) => sameScore(x.b, last.b)).length : 0;
  // replaceChildren would print an empty note as the word null: only real nodes are passed.
  bridgeBox.replaceChildren(...[net.top.length ? el("table", { class: "tbl d101-rt" },
    el("caption", { text: `The ten members with the highest betweenness at ${fmt.int(state.t * 100)}% agreement` }),
    el("thead", {}, el("tr", {}, ["Member", "Party", "Rank", "Betweenness", "Links", "Links to other parties"].map((t, k) => el("th", { scope: "col", class: k >= 2 ? "num" : null, text: t })))),
    el("tbody", {}, net.top.map((x) => el("tr", {},
      el("th", { scope: "row" }, button(x.name, () => { pick(x.i); memberBox.querySelector("h3")?.focus(); }, { small: true, title: `Select ${x.name}` })),
      el("td", { "data-label": "Party", text: x.party }),
      el("td", { class: "num", "data-label": "Rank", text: `${net.cr.tied[x.i] ? "=" : ""}${fmt.int(net.cr.rank[x.i])}` }),
      el("td", { class: "num", "data-label": "Betweenness", text: fmt.sig(x.b, 3) }),
      el("td", { class: "num", "data-label": "Links", text: fmt.int(net.g.degree[x.i]) }),
      el("td", { class: "num", "data-label": "Links to other parties", text: fmt.int(net.cross[x.i]) })))))
    : note("", `At ${fmt.int(state.t * 100)}% no member lies on a shortest path between two others: every group is a clique or the members are unlinked.`),
  shareLast > shownLast ? el("p", { class: "small muted", text: `"=" marks a shared rank. ${fmt.int(shareLast)} members share the betweenness of the last one listed (${fmt.sig(last.b, 3)}); ${fmt.int(shownLast)} of them are shown, in alphabetical order, and the rest are in the table of every member.` })
    : net.top.some((x) => net.cr.tied[x.i]) ? el("p", { class: "small muted", text: `"=" marks a rank shared by members with the same betweenness, listed in alphabetical order.` }) : null].filter(Boolean));
}

// Filled a slice of rows at a time, so opening it never holds the page for long.
let allToken = 0;
function drawAll() {
  const net = nets.get(state.t), token = ++allToken;
  if (!net) { allBox.replaceChildren(el("p", { class: "small muted", text: "Still working." })); return; }
  const order = sel.rows.map((_, i) => i).sort((a, b) => net.cr.rank[a] - net.cr.rank[b] || sel.rows[a].name.localeCompare(sel.rows[b].name));
  const body = el("tbody");
  allBox.replaceChildren(el("table", { class: "tbl d101-rt" },
    el("caption", { text: `${fmt.int(sel.rows.length)} members at ${fmt.int(state.t * 100)}% agreement, by betweenness ("=" marks a shared rank)` }),
    el("thead", {}, el("tr", {}, ["Member", "Party", ch().words.place, "Links", "Links to other parties", "Betweenness", "Rank"].map((t, k) => el("th", { scope: "col", class: k >= 3 ? "num" : null, text: t })))),
    body));
  const row = (i) => el("tr", {},
      el("th", { scope: "row" }, button(sel.rows[i].name, () => { pick(i); memberBox.querySelector("h3")?.focus(); }, { small: true, title: `Select ${sel.rows[i].name}` })),
      el("td", { "data-label": "Party", text: sel.rows[i].party }),
      el("td", { "data-label": ch().words.place, text: sel.rows[i].from }),
      el("td", { class: "num", "data-label": "Links", text: fmt.int(net.g.degree[i]) }),
      el("td", { class: "num", "data-label": "Links to other parties", text: fmt.int(net.cross[i]) }),
      el("td", { class: "num", "data-label": "Betweenness", text: fmt.sig(net.bc[i], 3) }),
      el("td", { class: "num", "data-label": "Rank", text: `${net.cr.tied[i] ? "=" : ""}${fmt.int(net.cr.rank[i])}` }));
  const fill = (k) => {
    if (token !== allToken) return;
    body.append(...order.slice(k, k + 80).map(row));
    if (k + 80 < order.length) setTimeout(() => fill(k + 80), 0);
  };
  fill(0);
}

/* ---------- thresholds compared ---------- */
/** The top three by betweenness, saying so when the first or the third place is shared with members not named. */
function leaders(nt) {
  const t3 = nt.top.slice(0, 3);
  if (!t3.length) return "none";
  const first = sharing(nt.bc, t3[0].b);
  if (first > 3) return `${fmt.int(first)} members tied, among them ${t3.map((x) => x.name).join("; ")}`;
  const lastB = t3.at(-1).b, extra = sharing(nt.bc, lastB) - t3.filter((x) => sameScore(x.b, lastB)).length;
  return t3.map((x) => x.name).join("; ") + (extra > 0 ? ` (and ${fmt.int(extra)} more with the same score as ${t3.at(-1).name})` : "");
}
function drawSensitivity() {
  if (!THRESHOLDS.every((t) => nets.has(t)) || !nets.has(state.t)) return;
  const here = nets.get(state.t);
  const five = here.top.slice(0, 5);
  sensChart.update({
    title: "Betweenness of this threshold's top five bridges, at every threshold",
    subtitle: five.length ? `The five members with the highest betweenness at ${fmt.int(state.t * 100)}%, followed across thresholds.` : "No member has any betweenness at this threshold.",
    label: "Line chart of betweenness against the agreement threshold for the five leading bridges",
    x: { label: "Threshold (agreement)", format: (v) => `${fmt.int(v * 100)}%`, domain: [THRESHOLDS[0], THRESHOLDS.at(-1)] },
    y: { label: "Betweenness", format: (v) => fmt.num(v, 2), zero: true },
    series: five.map((x, k) => ({ name: x.name, type: "line", color: k, data: THRESHOLDS.map((t) => [t, nets.get(t).bc[x.i]]) })),
    marks: [{ type: "vline", x: state.t, text: "This threshold" }],
    empty: "No member has any betweenness at this threshold.",
  });
  const rows = THRESHOLDS.map((t) => {
    const nt = nets.get(t);
    return { t, edges: nt.g.edges, groups: nt.comp.count, largest: Math.max(...nt.comp.sizes), top: leaders(nt), same: overlap(here.top, nt.top), rho: spearman(here.bc, nt.bc) };
  });
  sensBox.replaceChildren(el("table", { class: "tbl d101-rt" },
    el("caption", { text: "The network at each threshold" }),
    el("thead", {}, el("tr", {}, ["Threshold", "Links", "Groups", "Largest group", "Top three bridges", `Shared with the top ten at ${fmt.int(state.t * 100)}%`, "Rank correlation of betweenness"].map((t, k) => el("th", { scope: "col", class: k && k !== 4 ? "num" : null, text: t })))),
    el("tbody", {}, rows.map((r) => el("tr", { class: r.t === state.t ? "d101-here" : null },
      el("th", { scope: "row", text: `${fmt.int(r.t * 100)}%${r.t === state.t ? " (chosen)" : ""}` }),
      el("td", { class: "num", "data-label": "Links", text: fmt.int(r.edges) }),
      el("td", { class: "num", "data-label": "Groups", text: fmt.int(r.groups) }),
      el("td", { class: "num", "data-label": "Largest group", text: fmt.int(r.largest) }),
      el("td", { "data-label": "Top three bridges", text: r.top }),
      el("td", { class: "num", "data-label": `Shared with the top ten at ${fmt.int(state.t * 100)}%`, text: `${r.same} of ${here.top.length}` }),
      el("td", { class: "num", "data-label": "Rank correlation of betweenness", text: Number.isFinite(r.rho) ? fmt.num(r.rho, 2) : "not defined" }))))));
  const stable = rows.filter((r) => Math.abs(r.t - state.t) < 0.051 && r.t !== state.t);
  sensText.textContent = here.top.length
    ? `Of the ten leading bridges at ${fmt.int(state.t * 100)}%, ${stable.map((r) => `${r.same} ${r.same === 1 ? "remains" : "remain"} in the top ten at ${fmt.int(r.t * 100)}%`).join(" and ")}.`
    : `No member bridges anything at ${fmt.int(state.t * 100)}%.`;
}

if (typeof ResizeObserver !== "undefined") new ResizeObserver(nextFrame(() => { if (netBox.clientWidth !== drawW) drawNet(); })).observe(netBox);
run();
