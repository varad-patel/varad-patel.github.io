// Day 105: Seats versus Votes. Interface.
import { $, el, fmt, mount, select, segmented, slider, textArea, button, stat, note, chart, debounce } from "../kit/kit.js";
import { SEATS } from "./data.js";
import { PUBLISHED, unitsOf, indices, rows, allocate, withSeats, parseElection } from "./logic.js";

mount();

const CUSTOM = "custom";
const EXAMPLES = [
  { label: "Example: a landslide", text: "Party,Votes,Seats\nGreen Party,4200000,310\nRed Party,3600000,150\nBlue Party,2100000,30\nYellow Party,900000,10" },
  { label: "Example: proportional", text: "Party,Votes,Seats\nNorth,3100,31\nSouth,2900,29\nEast,2500,25\nWest,1500,15" },
];
const ELECTIONS = SEATS.elections;
const label = (e) => `${e.country}, ${e.year}`;
const pct = (x, d = 1) => fmt.pct(x, d);
const pts = (x) => `${fmt.signed(x, 1)} points`;

const state = { id: "united-kingdom-2024", pool: "separate", others: 0, method: "", threshold: 0, custom: EXAMPLES[0].text, showAll: false };

/* ---------- controls ---------- */
const pick = select({
  label: "Election",
  value: state.id,
  options: [...ELECTIONS.map((e) => ({ value: e.id, label: `${label(e)} (${e.chamber})` })), { value: CUSTOM, label: "Your own election (type the numbers)" }],
  onChange: (v) => { state.id = v; state.showAll = false; update(); },
});
const poolSeg = segmented({
  label: "Independent candidates",
  value: state.pool,
  options: [{ value: "separate", label: "Each a party of one" }, { value: "pooled", label: "One group" }],
  hint: "Gallagher counts each independent as a party of its own. Lumping them together understates fragmentation.",
  onChange: (v) => { state.pool = v; update(); },
});
const othersSlider = slider({
  label: "Lump small parties into Others", min: 0, max: 5, step: 0.1, value: 0,
  format: (v) => (v === 0 ? "none lumped" : `below ${fmt.num(v, 1)}%`),
  hint: "Sources that print only an \"Others\" line do this. Watch the effective number of parties fall.",
  onInput: (v) => { state.others = v / 100; update(); },
});
const methodSel = select({
  label: "Compare with seats in proportion to votes",
  value: "",
  options: [{ value: "", label: "No comparison" }, { value: "sainte-lague", label: "Sainte-Laguë (divisors 1, 3, 5, ...)" }, { value: "dhondt", label: "D'Hondt (divisors 1, 2, 3, ...)" }, { value: "hare", label: "Largest remainder (Hare quota)" }],
  hint: "Shares the same number of seats among registered parties by their national votes, in one nationwide district.",
  onChange: (v) => { state.method = v; thresholdSlider.input.disabled = !v; update(); },
});
const thresholdSlider = slider({
  label: "Threshold for the comparison", min: 0, max: 10, step: 0.5, value: 0,
  format: (v) => (v === 0 ? "none" : `${fmt.num(v, 1)}% of all votes`),
  onInput: (v) => { state.threshold = v / 100; update(); },
});
thresholdSlider.input.disabled = true;

const customArea = textArea({
  label: "Your election: one party per line, as party, votes, seats",
  value: state.custom, rows: 7, mono: true,
  hint: "Commas, tabs or semicolons. A header line is allowed. Up to 300 parties.",
  onInput: debounce((v) => { state.custom = v; update(); }, 250),
});
const customMsg = el("div", { class: "d105-msg", role: "status" });
const customBox = el("div", { class: "d105-custom", hidden: true },
  customArea.el,
  el("div", { class: "row d105-examples" }, EXAMPLES.map((x) => button(x.label, () => { customArea.value = x.text; state.custom = x.text; update(); customArea.input.focus(); }, { small: true }))),
  customMsg);

const controls = el("div", { class: "controls" }, pick.el, customBox, poolSeg.el, othersSlider.el, methodSel.el, thresholdSlider.el,
  button("Reset", () => {
    Object.assign(state, { id: "united-kingdom-2024", pool: "separate", others: 0, method: "", threshold: 0, custom: EXAMPLES[0].text, showAll: false });
    pick.value = state.id; poolSeg.value = "separate"; othersSlider.value = 0; methodSel.value = ""; thresholdSlider.value = 0; thresholdSlider.input.disabled = true; customArea.value = state.custom;
    update(); pick.input.focus();
  }, { small: true }));

/* ---------- outputs ---------- */
const sLsq = stat("Gallagher index (LSq)");
const sLh = stat("Loosemore-Hanby index");
const sEnep = stat("Effective parties, votes");
const sEnpp = stat("Effective parties, seats");
const status = el("p", { class: "sr-only", role: "status" });
const message = el("div");
const verdict = el("p", { class: "d105-verdict" });
const scatterBox = el("div");
const compareBox = el("div");
const tableBox = el("div", { class: "d105-rt-box" });
const historyBox = el("div");
const sourceBox = el("p", { class: "small muted d105-source" });
const out = el("div", { class: "out" },
  el("div", { class: "stats" }, sLsq.el, sLh.el, sEnep.el, sEnpp.el), status, message, verdict, scatterBox, compareBox,
  el("h2", { class: "d105-h", id: "d105-parties", text: "Party by party" }), tableBox,
  el("h2", { class: "d105-h", id: "d105-time", text: "Over time" }), historyBox, sourceBox);
// On a narrow screen the tool is long: links to its parts sit above it.
$("#app").append(el("nav", { class: "row d105-jump", "aria-label": "Parts of the tool" }, el("span", { class: "small muted", text: "Jump to:" }), el("a", { href: "#d105-parties", text: "Party by party" }), el("a", { href: "#d105-time", text: "Over time" })));
$("#app").append(el("div", { class: "tool-grid" }, controls, out));

const scatter = chart(scatterBox, { series: [], height: 380 });
const history = chart(historyBox, { series: [], height: 260 });

/* ---------- rendering ---------- */
function currentUnits() {
  if (state.id === CUSTOM) {
    const p = parseElection(state.custom);
    return p.error ? { error: p.error } : { units: p.units, election: null };
  }
  const e = ELECTIONS.find((x) => x.id === state.id);
  return { units: unitsOf(e, { poolIndependents: state.pool === "pooled", othersBelow: state.others }), election: e };
}

function comparison(units, election) {
  if (!state.method) return null;
  // Only registered parties can win list seats: the Speaker, independents and lumped groups are left out.
  const base = election ? unitsOf(election) : units;
  const parties = base.filter((u) => u.kind === "party");
  const V = base.reduce((s, u) => s + u.votes, 0);
  const S = units.reduce((s, u) => s + u.seats, 0);
  const a = allocate(parties, S, { method: state.method, threshold: state.threshold, totalVotes: V });
  if (a.error) return { error: a.error };
  // Map the allocation onto the displayed units (a lumped "Others" gets the seats of its members).
  const shown = units.map((u) => {
    if (u.kind === "others") {
      const members = base.filter((b) => b.kind === "party" && b.votes / V < state.others);
      return { ...u, seats: members.reduce((s, b) => s + (a.seats.get(b.name) || 0), 0) };
    }
    return { ...u, seats: a.seats.get(u.name) || 0 };
  });
  return { ...a, shown, ix: indices(withSeats(base, a.seats)) };
}

function update() {
  const custom = state.id === CUSTOM;
  customBox.hidden = !custom;
  poolSeg.el.hidden = custom;
  const cur = currentUnits();
  if (cur.error) {
    customMsg.replaceChildren(note("bad", cur.error));
    for (const s of [sLsq, sLh, sEnep, sEnpp]) s.set("–", "");
    status.textContent = cur.error;
    verdict.textContent = "";
    message.replaceChildren();
    scatter.update({ series: [], marks: [], empty: "Fix the typed numbers to see the chart" });
    compareBox.replaceChildren(); tableBox.replaceChildren();
    history.update({ series: [], marks: [], empty: "No history for a typed election" });
    sourceBox.textContent = "";
    return;
  }
  customMsg.replaceChildren(custom ? note("good", `Read ${cur.units.length} parties.`) : "");
  const { units, election } = cur;
  const ix = indices(units);
  if (ix.error) { message.replaceChildren(note("warn", ix.error)); return; }
  const pub = election && PUBLISHED[election.id];
  const showPub = pub && state.pool === "separate" && !(state.others > 0);
  sLsq.set(fmt.num(ix.lsq, 2), showPub ? `Gallagher's published value: ${fmt.num(pub.lsq, 2)}` : "0 is perfectly proportional");
  sLh.set(fmt.num(ix.lh, 1), "points of seats on the wrong side");
  sEnep.set(fmt.num(ix.enep, 2), showPub ? `published: ${fmt.num(pub.enep, 2)}` : `${fmt.int(ix.parties)} parties and candidates`);
  sEnpp.set(fmt.num(ix.enpp, 2), showPub ? `published: ${fmt.num(pub.enpp, 2)}` : `${fmt.int(ix.S)} seats`);

  const R = rows(units);
  const named = R.filter((r) => r.n === 1);
  const gain = [...named].sort((a, b) => b.gap - a.gap)[0];
  const loss = [...named].sort((a, b) => a.gap - b.gap)[0];
  const title = election ? `${label(election)}, ${election.chamber}` : "Your election";
  verdict.replaceChildren(
    `${title}. ${gain.name} won ${pct(gain.v)} of the votes and ${pct(gain.s)} of the seats (${pts(gain.gap)}).`,
    loss.gap < -0.05 ? ` ${loss.name} lost most: ${pct(loss.v)} of the votes, ${pct(loss.s)} of the seats (${pts(loss.gap)}).` : "");
  if (election) verdict.append(el("span", { class: "muted", text: ` ${election.system}.` }));
  status.textContent = `${title}: Gallagher index ${fmt.num(ix.lsq, 2)}, Loosemore-Hanby ${fmt.num(ix.lh, 1)}, effective parties ${fmt.num(ix.enep, 2)} by votes and ${fmt.num(ix.enpp, 2)} by seats.`;

  const cmp = comparison(units, election);
  message.replaceChildren(...(cmp?.error ? [note("warn", cmp.error)] : []));
  const cmpOk = cmp && !cmp.error;

  // Scatter: one dot per unit with seats or at least 0.5% of the votes; aggregates are left out (they are many parties).
  const shown = R.filter((r) => r.n === 1 && (r.seats > 0 || r.v >= 0.005));
  const top = Math.max(5, ...shown.map((r) => Math.max(r.v, r.s) * 100));
  const hi = Math.ceil(top / 10) * 10;
  const series = [
    { name: "Seats equal to votes", type: "line", data: [[0, 0], [hi, hi]], color: "#16233b", width: 1, dash: true, hover: false },
    { name: "Actual result", type: "scatter", data: shown.map((r) => ({ x: r.v * 100, y: r.s * 100, label: r.name })), color: 0, r: 5 },
  ];
  if (cmpOk) {
    const S = ix.S;
    const pr = cmp.shown.filter((u) => u.n === 1 && (u.seats > 0 || u.votes / ix.V >= 0.005));
    series.push({ name: "In proportion to votes", type: "scatter", data: pr.map((u) => ({ x: (u.votes / ix.V) * 100, y: (u.seats / S) * 100, label: `${u.name} (proportional)` })), color: 1, r: 4 });
  }
  const marks = [...shown].sort((a, b) => Math.max(b.v, b.s) - Math.max(a.v, a.s)).slice(0, 5)
    .map((r) => ({ type: "text", x: r.v * 100, y: r.s * 100, text: short(r.name), dx: 8, dy: 4 }));
  scatter.update({
    title: "Vote share against seat share",
    subtitle: `Each dot is a party${state.pool === "separate" && !custom ? " or a winning independent" : ""} with a seat or at least 0.5% of the votes. Above the dashed line a party has more seats than votes.`,
    label: `Scatter plot of seat share against vote share, ${title}`,
    hover: "point",
    x: { label: "Share of the votes (%)", domain: [0, hi], format: (v) => fmt.num(v, 0) },
    y: { label: "Share of the seats (%)", domain: [0, hi], format: (v) => fmt.num(v, 0) },
    series, marks, legend: true,
  });

  compareBox.replaceChildren(...(cmpOk ? [el("div", { class: "panel" },
    el("p", {}, `Shared in proportion to national votes by ${methodName(state.method)}${state.threshold ? ` with a ${fmt.num(state.threshold * 100, 1)}% threshold` : ""}, the same ${fmt.int(ix.S)} seats would give a Gallagher index of `,
      el("strong", { text: fmt.num(cmp.ix.lsq, 2) }), ` instead of ${fmt.num(ix.lsq, 2)}, and ${fmt.num(cmp.ix.enpp, 2)} effective parties in the chamber instead of ${fmt.num(ix.enpp, 2)}.`),
    el("p", { class: "small muted", text: `This is arithmetic on the votes as cast. Voters facing a different system would have voted differently${election?.country === "United Kingdom" || election?.country === "India" ? ", so it is not a forecast of what proportional representation would have produced" : ""}. The Speaker and independent candidates are left out of the shares, as in Gallagher's illustration for the UK in 2024.${cmp.tie ? " The last seat was a tie, broken by votes and then by name." : ""}` }))] : []));

  drawTable(R, cmpOk ? cmp : null, ix);
  drawHistory(election);
  sourceBox.replaceChildren(...sourceLine(election));
}

const short = (n) => (n.length > 26 ? `${n.slice(0, 24)}…` : n);
const methodName = (m) => ({ "sainte-lague": "Sainte-Laguë", dhondt: "D'Hondt", hare: "largest remainder" })[m];

let tableToken = 0, lastTable = null;
function drawTable(R, cmp, ix) {
  lastTable = [R, cmp, ix];
  const token = ++tableToken;
  const LIMIT = 10, CHUNK = 60;
  const list = state.showAll ? R : R.slice(0, LIMIT);
  const prSeats = cmp ? new Map(cmp.shown.map((u) => [u.name, u.seats])) : null;
  const head = ["Party or candidate", "Votes", "Vote share", "Seats", "Seat share", "Seats minus votes", "Seat share per vote share", ...(cmp ? ["Seats in proportion"] : [])];
  const row = (r) => el("tr", {},
    el("th", { scope: "row", text: r.name }),
    el("td", { class: "num", "data-label": head[1], text: fmt.int(r.votes) }),
    el("td", { class: "num", "data-label": head[2], text: pct(r.v, 2) }),
    el("td", { class: "num", "data-label": head[3], text: fmt.int(r.seats) }),
    el("td", { class: "num", "data-label": head[4], text: pct(r.s, 2) }),
    el("td", { class: "num", "data-label": head[5], text: fmt.signed(r.gap, 2) }),
    el("td", { class: "num", "data-label": head[6], text: r.ratio == null ? (r.n > 1 ? "0 for each" : "no votes") : fmt.num(r.ratio, 2) }),
    cmp ? el("td", { class: "num", "data-label": head[7], text: r.n > 1 || r.kind === "speaker" || r.kind === "independent" || r.kind === "pooled" ? "not shared" : fmt.int(prSeats.get(r.name) ?? 0) }) : null);
  const tbody = el("tbody", {}, list.slice(0, CHUNK).map(row));
  const table = el("table", { class: "tbl d105-rt" },
    el("caption", { text: `${R.length > LIMIT && !state.showAll ? `The ${LIMIT} largest of ${fmt.int(R.length)} rows` : `All ${fmt.int(R.length)} rows`}, by votes` }),
    el("thead", {}, el("tr", {}, head.map((h, i) => el("th", { scope: "col", class: i ? "num" : null, text: h })))),
    tbody);
  // A long list is added a slice at a time so the page never stalls.
  const rest = (from) => { if (token !== tableToken || from >= list.length) return; tbody.append(...list.slice(from, from + CHUNK).map(row)); setTimeout(() => rest(from + CHUNK), 0); };
  setTimeout(() => rest(CHUNK), 0);
  const more = R.length > LIMIT
    ? button(state.showAll ? `Show the ${LIMIT} largest only` : `Show all ${fmt.int(R.length)} rows`, () => { state.showAll = !state.showAll; drawTable(...lastTable); $(".d105-more")?.focus(); }, { small: true })
    : null;
  if (more) more.classList.add("d105-more");
  tableBox.replaceChildren(table, ...(more ? [more] : []), el("p", { class: "small muted", text: `Totals: ${fmt.int(ix.V)} valid votes, ${fmt.int(ix.S)} seats. A ratio above 1 means a party's share of seats is larger than its share of votes.` }));
}

function drawHistory(election) {
  if (!election) { history.update({ title: "", subtitle: "", series: [], marks: [], empty: "No history for a typed election" }); return; }
  const same = ELECTIONS.filter((e) => e.country === election.country);
  const opts = { poolIndependents: state.pool === "pooled", othersBelow: state.others };
  const pts2 = same.map((e) => [e.year, indices(unitsOf(e, opts)).lsq]);
  const series = [{ name: "Gallagher index", type: "line", data: pts2, color: 0 }, { name: "Elections", type: "scatter", data: pts2.map(([x, y]) => ({ x, y, label: String(x) })), color: 0, r: 4, legend: false }];
  const pub = same.filter((e) => PUBLISHED[e.id]).map((e) => ({ x: e.year, y: PUBLISHED[e.id].lsq, label: `${e.year}, Gallagher's figure` }));
  if (pub.length) series.push({ name: "Gallagher's published figure", type: "scatter", data: pub, color: 1, r: 3 });
  history.update({
    title: `Disproportionality in ${election.country}, every election here`,
    subtitle: same.length > 1 ? "Gallagher index by election year, computed with the current settings." : "Only one election from this country is bundled.",
    label: `Line chart of the Gallagher index by year for ${election.country}`,
    hover: "point",
    x: { label: "Election year", format: (v) => String(Math.round(v)), domain: same.length > 1 ? undefined : [election.year - 1, election.year + 1] },
    y: { label: "Gallagher index", zero: true, format: (v) => fmt.num(v, 0) },
    series, marks: [{ type: "point", x: election.year, y: indices(unitsOf(election, opts)).lsq, text: String(election.year) }],
    legend: pub.length ? true : false,
  });
}

function sourceLine(election) {
  if (!election) return ["The numbers are the ones you typed."];
  const s = SEATS.sources[election.source];
  return ["Source: ", el("a", { href: s.url, text: s.name }), `, retrieved ${fmt.date(s.retrieved)}. `, el("a", { href: s.licenceUrl, text: s.licence }), s.notice ? `. ${s.notice}` : "."];
}

update();
