// Day 111: Candidate Wealth and Winning. Interface.
import { $, el, fmt, mount, select, checkbox, button, stat, note, chart } from "../kit/kit.js";
import { AFF } from "./data.js";
import { decode, electionRows, byDecile, byCharges, winRate, fitModel, direction, CONTROLS } from "./logic.js";

mount();

const ELECTIONS = decode(AFF);
const ALL = "all";
const state = { election: ALL, weighted: true, controls: new Set(["party", "sitting", "seat", "compet"]) };

/* ---------- formatting ---------- */
const rupees = (x) => {
  if (!(x > 0)) return "Rs 0";
  if (x >= 1e7) return `Rs ${fmt.sig(x / 1e7, 3)} crore`;
  if (x >= 1e5) return `Rs ${fmt.sig(x / 1e5, 3)} lakh`;
  return `Rs ${fmt.sig(x, 3)}`;
};
const pct = (x, d = 1) => fmt.pct(x, d);
const pp = (x, d = 2) => `${fmt.signed(100 * x, d)} points`;
const interval = (lo, hi, d = 2) => `${fmt.signed(100 * lo, d)} to ${fmt.signed(100 * hi, d)}`;
const plural = (n, one, many) => `${fmt.int(n)} ${n === 1 ? one : many}`;

/* ---------- controls ---------- */
const electionSelect = select({
  label: "Election",
  value: ALL,
  options: [{ value: ALL, label: `All ${ELECTIONS.length} elections together` }, ...ELECTIONS.map((e) => ({ value: String(e.idx), label: e.label }))],
  hint: "State assembly elections from 2008 to 2017 whose candidate records are complete enough to use.",
  onChange: (v) => { state.election = v; refresh(); },
});
const weightBox = checkbox({ label: "Weight the records to the official counts", checked: true, onChange: (on) => { state.weighted = on; refresh(); } });
const weightHint = el("div", { class: "hint", text: "The records hold about 83% of winners and runners-up but only about 60% of other candidates. Weighting counts each record once for every candidate in the official results of its election and finishing group." });

const boxes = new Map(CONTROLS.map((c) => [c.key, checkbox({ label: c.label, checked: state.controls.has(c.key), onChange: (on) => { on ? state.controls.add(c.key) : state.controls.delete(c.key); syncBoxes(); refresh(); } })]));
const ctlHint = el("div", { class: "hint", id: "d111-ctl-hint" });
const controlGroup = el("div", { class: "field", role: "group", "aria-labelledby": "d111-hold", "aria-describedby": "d111-ctl-hint" },
  el("div", { class: "lab" }, el("span", { id: "d111-hold", text: "Hold fixed in the regression" })),
  ...CONTROLS.map((c) => el("div", { class: "d111-ctl" }, boxes.get(c.key).el, el("div", { class: "hint", text: c.detail }))), ctlHint);
const presets = el("div", { class: "row d111-presets", role: "group", "aria-label": "Preset comparisons" },
  button("Raw link", () => setControls([]), { small: true }),
  button("All four controls", () => setControls(["party", "sitting", "seat", "compet"]), { small: true }),
  button("Same race, same party", () => setControls(["party", "sitting", "race"]), { small: true }));

const controls = el("div", { class: "controls" }, electionSelect.el, el("div", { class: "field" }, weightBox.el, weightHint), controlGroup,
  el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Presets" })), presets),
  note("", el("strong", { text: "Declared criminal charges are not convictions. " }), "They are cases pending against the candidate, as the candidate declared them in the affidavit filed with the nomination."));

/* ---------- outputs ---------- */
const coverage = el("div", { class: "d111-cover" });
const sN = stat("Candidate records");
const sAll = stat("Won their race");
const sTop = stat("Richest tenth won");
const sBottom = stat("Poorest tenth won");
const status = el("p", { class: "sr-only", role: "status" });
const wealthBox = el("div");
const wealthTable = el("div", { class: "d111-tbl" });
const chargeBox = el("div");
const chargeTable = el("div", { class: "d111-tbl" });
const modelBox = el("div", { class: "d111-model", "aria-live": "polite" });
const progress = el("p", { class: "small muted d111-progress" });

const jump = el("nav", { class: "row d111-jump small", "aria-label": "Jump to a result" },
  el("a", { href: "#d111-h-wealth", text: "Wealth" }), el("a", { href: "#d111-h-charge", text: "Criminal charges" }), el("a", { href: "#d111-h-model", text: "Holding confounders fixed" }));
const out = el("div", { class: "out" },
  jump, coverage,
  el("div", { class: "stats" }, sN.el, sAll.el, sTop.el, sBottom.el), status,
  el("section", { class: "d111-block", "aria-labelledby": "d111-h-wealth" }, el("h2", { id: "d111-h-wealth", text: "Winning by declared wealth" }), wealthBox, wealthTable),
  el("section", { class: "d111-block", "aria-labelledby": "d111-h-charge" }, el("h2", { id: "d111-h-charge", text: "Winning by declared pending criminal charges" }), chargeBox, chargeTable),
  el("section", { class: "d111-block", "aria-labelledby": "d111-h-model" }, el("h2", { id: "d111-h-model", text: "Holding the confounders fixed" }), progress, modelBox));

$("#app").append(el("div", { class: "tool-grid" }, controls, out));

const wealthChart = chart(wealthBox, { height: 300, series: [], table: false });
const chargeChart = chart(chargeBox, { height: 260, series: [], table: false });

/* ---------- state helpers ---------- */
function selected() {
  return state.election === ALL ? ELECTIONS : [ELECTIONS[Number(state.election)]];
}
function syncBoxes() {
  const sel = selected();
  const race = state.controls.has("race");
  const prevOK = sel.some((e) => e.prevSame);
  for (const [key, box] of boxes) {
    let disabled = false;
    if ((key === "seat" || key === "compet") && race) disabled = true;
    if (key === "sitting" && !prevOK) disabled = true;
    box.input.disabled = disabled;
    box.el.classList.toggle("d111-off", disabled);
    box.checked = state.controls.has(key);
  }
  const notes = [];
  if (race) notes.push("Comparing within each race holds seat type and competitiveness fixed already, so those two are greyed out.");
  if (!prevOK) notes.push("Sitting party is not available here: the previous election falls in another delimitation period, so its constituencies cannot be matched.");
  else if (state.election === ALL) notes.push("Sitting party is known for elections whose previous election used the same constituencies; elsewhere it has no effect.");
  ctlHint.textContent = notes.join(" ");
}
function activeControls() {
  const sel = selected();
  const prevOK = sel.some((e) => e.prevSame);
  return [...state.controls].filter((k) => !(state.controls.has("race") && (k === "seat" || k === "compet")) && !(k === "sitting" && !prevOK));
}
function setControls(keys) {
  state.controls = new Set(keys);
  syncBoxes();
  refresh();
}

/* ---------- rows, cached ---------- */
const cache = new Map();
function rowsOf(e, weighted) {
  const key = `${e.idx}:${weighted}`;
  if (!cache.has(key)) cache.set(key, electionRows(e, { weighted }));
  return cache.get(key);
}

/* ---------- a job runner that never blocks for long ---------- */
let job = 0;
function runSliced(gen, onDone, onTick) {
  const mine = ++job;
  const step = () => {
    if (mine !== job) return;
    const t0 = performance.now();
    for (;;) {
      const s = gen.next();
      if (s.done) { onDone(s.value); return; }
      if (performance.now() - t0 > 12) break;
    }
    onTick?.();
    setTimeout(step, 0);
  };
  setTimeout(step, 0);
}

function* gather(sel, weighted) {
  const rows = [];
  for (const e of sel) { rows.push(...rowsOf(e, weighted)); yield; }
  return rows;
}

/* ---------- rendering ---------- */
function refresh() {
  const sel = selected();
  const weighted = state.weighted;
  const controlsNow = activeControls();
  progress.textContent = "Working: gathering the records.";
  modelBox.setAttribute("aria-busy", "true");
  let started = performance.now();
  runSliced(gather(sel, weighted), (rows) => {
    drawDescriptive(sel, rows, weighted);
    progress.textContent = "Working: fitting the regression.";
    started = performance.now();
    // With every election, races in one state share statewide swings, so the errors are clustered by state; one
    // election has a single state, so its errors can only be clustered by race.
    runSliced(fitModel(rows, controlsNow, { cluster: sel.length > 1 ? "state" : "race" }), (m) => {
      progress.textContent = "";
      modelBox.removeAttribute("aria-busy");
      drawModel(m, controlsNow, sel);
    }, () => { if (performance.now() - started > 400) progress.textContent = "Working: fitting the regression (this takes a moment with every election and two sets of fixed effects)."; });
  });
}

function drawDescriptive(sel, rows, weighted) {
  const recs = rows.length;
  const allCands = sel.reduce((s, e) => s + e.groupsAll.reduce((a, b) => a + b, 0), 0);
  const winners = sel.reduce((s, e) => s + e.groupsRec[0], 0);
  const seats = sel.reduce((s, e) => s + e.groupsAll[0], 0);
  const unopposed = sel.reduce((s, e) => s + e.unopposed, 0);
  const one = sel.length === 1 ? sel[0] : null;
  coverage.replaceChildren(note(recs / allCands < 0.7 ? "warn" : "",
    `${one ? one.label : `${sel.length} state elections, 2008 to 2017`}: records for ${fmt.int(recs)} of the ${fmt.int(allCands)} candidates in the official results (${pct(recs / allCands, 0)}), including ${fmt.int(winners)} of the ${fmt.int(seats)} winners. `,
    weighted ? "Rates are weighted back to the official counts." : "Rates are unweighted, so winners count for more than their share.",
    unopposed ? ` ${plural(unopposed, "seat was", "seats were")} won unopposed and ${unopposed === 1 ? "is" : "are"} left out.` : ""));

  const total = winRate(rows);
  const dec = byDecile(rows);
  const chg = byCharges(rows);
  sN.set(fmt.int(recs), `in ${plural(sel.reduce((s, e) => s + e.races.length, 0), "contested race", "contested races")}`);
  sAll.set(pct(total.rate), weighted ? "of candidates, weighted" : "of records, unweighted");
  sTop.set(pct(dec[9].rate), `95% interval ${pct(dec[9].lo)} to ${pct(dec[9].hi)}`);
  sBottom.set(pct(dec[0].rate), `95% interval ${pct(dec[0].lo)} to ${pct(dec[0].hi)}`);

  const ok = dec.filter((d) => d.n > 0);
  wealthChart.update({
    title: "Share who won, by tenth of declared assets",
    subtitle: `Each tenth is ranked within its own election${weighted ? ", by weighted rank" : ""}. The band is the 95% interval.`,
    label: `Line chart of the share of candidates who won in each tenth of declared assets, from ${pct(dec[0].rate)} in the poorest tenth to ${pct(dec[9].rate)} in the richest`,
    x: { label: "Tenth of declared assets (1 = poorest)", domain: [1, 10], ticks: 9, format: (v) => fmt.int(v) },
    y: { label: "Won (%)", zero: true, format: (v) => `${fmt.num(100 * v, 0)}%` },
    series: [
      { name: "95% interval", type: "range", data: ok.map((d) => [d.decile, d.lo, d.hi]), color: 0 },
      { name: "Share who won", type: "line", data: ok.map((d) => [d.decile, d.rate]), color: 0 },
      { name: "Tenths", type: "scatter", data: ok.map((d) => ({ x: d.decile, y: d.rate, label: `Tenth ${d.decile}` })), color: 0, r: 4, legend: false, hover: false },
    ],
    marks: [{ type: "hline", y: total.rate, text: `All: ${pct(total.rate)}` }],
    legend: false,
  });
  wealthTable.replaceChildren(stackTable(
    `Share who won by tenth of declared assets${one ? `, ${one.label}` : ""}`,
    ["Tenth", "Declared assets from", "Records", "Won", "95% interval"],
    dec.map((d, i) => [
      d.decile === 1 ? "1 (poorest)" : d.decile === 10 ? "10 (richest)" : String(d.decile),
      i === 0 ? "Rs 0" : d.n ? rupees(d.minAssets) : "–",
      fmt.int(d.n), d.n ? pct(d.rate) : "–", d.n ? `${pct(d.lo)} to ${pct(d.hi)}` : "–",
    ]),
    "Declared assets are the totals in the affidavits (1 lakh = 100,000 rupees; 1 crore = 100 lakh). A tenth's lower edge is the smallest declared total in it."));

  const okc = chg.filter((c) => c.n > 0);
  chargeChart.update({
    title: "Share who won, by declared pending criminal charges",
    subtitle: "Charges pending in court as declared by the candidate, not convictions.",
    label: `Bar chart of the share who won: ${chg.map((c) => `${c.label} ${c.n ? pct(c.rate) : "no records"}`).join("; ")}`,
    x: { type: "band", categories: chg.map((c) => c.label), label: "Pending charges declared" },
    y: { label: "Won (%)", zero: true, format: (v) => `${fmt.num(100 * v, 0)}%` },
    series: [{ name: "Share who won", type: "bars", data: okc.map((c) => [c.label, c.rate]), color: 1 }],
    marks: [{ type: "hline", y: total.rate, text: `All: ${pct(total.rate)}` }],
  });
  chargeTable.replaceChildren(stackTable(
    `Share who won by declared pending criminal charges${one ? `, ${one.label}` : ""}`,
    ["Pending charges declared", "Records", "Won", "95% interval"],
    chg.map((c) => [c.label, fmt.int(c.n), c.n ? pct(c.rate) : "–", c.n ? `${pct(c.lo)} to ${pct(c.hi)}` : "–"]),
    "The count is of charges pending against the candidate as listed in the affidavit; none of them is a conviction."));

  status.textContent = `${one ? one.label : "All elections"}: ${pct(total.rate)} of candidates won. Richest tenth ${pct(dec[9].rate)}, poorest tenth ${pct(dec[0].rate)}. Candidates declaring no pending charge ${pct(chg[0].rate)}; five or more pending ${chg[3].n ? pct(chg[3].rate) : "no records"}.`;
}

/** A table, behind a disclosure, that turns into labelled lines when its box is narrow. */
function stackTable(caption, head, body, foot) {
  const open = details.get(caption.split(",")[0]);
  const box = el("details", { class: "d111-more", open: open || null },
    el("summary", { text: `Table: ${caption.charAt(0).toLowerCase()}${caption.slice(1)}` }),
    el("div", { class: "d111-tblbox" },
    el("table", { class: "tbl d111-rt" },
      el("caption", { text: caption }),
      el("thead", {}, el("tr", {}, head.map((h, i) => el("th", { scope: "col", class: i ? "num" : null, text: h })))),
      el("tbody", {}, body.map((row) => el("tr", {}, row.map((v, i) => (i === 0 ? el("th", { scope: "row", text: v }) : el("td", { class: "num", "data-label": head[i], text: v }))))))),
    foot ? el("p", { class: "small muted", text: foot }) : null));
  box.addEventListener("toggle", () => details.set(caption.split(",")[0], box.open));
  return box;
}
const details = new Map(); // which tables the visitor has opened, kept open across redraws

const PART = { party: "Party", sitting: "Sitting party", seat: "Seat type", compet: "Competitiveness", race: "Same race only" };
const order = (list) => [...list].sort((a, b) => CONTROLS.findIndex((c) => c.key === a.part) - CONTROLS.findIndex((c) => c.key === b.part));

function drawModel(m, ctl, sel) {
  if (m.error) {
    modelBox.replaceChildren(note("warn", m.error));
    status.textContent += ` Regression: ${m.error}`;
    return;
  }
  const verdict = (c, what) => {
    const d = direction(c);
    if (d === "positive") return `${what}: higher, and the 95% interval (${interval(c.lo, c.hi)}) lies above zero.`;
    if (d === "negative") return `${what}: lower, and the 95% interval (${interval(c.lo, c.hi)}) lies below zero.`;
    return `${what}: no clear difference; the 95% interval (${interval(c.lo, c.hi)}) includes zero.`;
  };
  const held = ctl.length ? ctl.map((k) => PART[k].toLowerCase()).join(", ") : "nothing beyond each election's own baseline";
  const tiles = el("div", { class: "stats" },
    stat("Each tenth up in declared wealth", pp(m.wealth.b), `chance of winning; 95% interval ${interval(m.wealth.lo, m.wealth.hi)}`).el,
    stat("Declaring any pending charge", pp(m.charge.b), `chance of winning; 95% interval ${interval(m.charge.lo, m.charge.hi)}`).el);
  const rows = [
    ["Raw link (each election's own baseline only)", pp(m.base.wealth), pp(m.base.charge)],
    ...order(m.decomposition).map((d) => [`Accounted for by ${PART[d.part].toLowerCase()}`, pp(-d.wealth), pp(-d.charge)]),
    [ctl.length ? "With these held fixed" : "Model as fitted", pp(m.wealth.b), pp(m.charge.b)],
  ];
  const table = el("div", { class: "d111-tblbox" },
    el("table", { class: "tbl d111-rt d111-decomp" },
      el("caption", { text: "How each group of controls moves the two links (percentage points of the chance of winning)" }),
      el("thead", {}, el("tr", {}, ["Step", "Per tenth of wealth", "Any pending charge"].map((h, i) => el("th", { scope: "col", class: i ? "num" : null, text: h })))),
      el("tbody", {}, rows.map((r) => el("tr", {}, el("th", { scope: "row", text: r[0] }), el("td", { class: "num", "data-label": "Per tenth of wealth", text: r[1] }), el("td", { class: "num", "data-label": "Any pending charge", text: r[2] }))))));
  const biggest = [...m.decomposition].sort((a, b) => Math.abs(b.wealth) - Math.abs(a.wealth))[0];
  const explain = biggest && Math.abs(biggest.wealth) > 0.0005
    ? `${PART[biggest.part]} accounts for ${fmt.num(100 * biggest.wealth, 2)} of the ${fmt.num(100 * (m.base.wealth - m.wealth.b), 2)}-point change in the wealth link.`
    : "None of the controls moves the wealth link by as much as 0.05 points.";
  modelBox.replaceChildren(...[
    el("p", { class: "small", text: `Linear probability model of winning on the candidate's tenth of declared wealth and on declaring any pending charge, holding fixed ${held}. ${fmt.int(m.n)} records in the ${fmt.int(m.races)} races with at least one record; ` +
      (m.cluster === "state"
        ? `95% intervals allow for every race in a state being related, through statewide swings and party fortunes (standard errors clustered by state, ${fmt.int(m.clusters)} states).`
        : "95% intervals allow for candidates in the same race being related (standard errors clustered by race); with one election they cannot allow for a swing that moved the whole state.") }),
    tiles,
    el("ul", { class: "d111-verdicts small" }, el("li", { text: verdict(m.wealth, "Richer candidates' chance of winning, comparing like with like") }), el("li", { text: verdict(m.charge, "Candidates declaring a pending charge") })),
    table,
    el("p", { class: "small", text: ctl.length ? explain : "Tick controls to see how much of each link they account for." }),
    m.dropped.length ? el("p", { class: "small muted", text: `Left out because the other controls already fix ${m.dropped.length === 1 ? "it" : "them"}: ${m.dropped.join(", ")}.` }) : null,
    el("p", { class: "small muted", text: "A link that survives the controls is still not proof that money or charges win votes: see the limits below." })].filter(Boolean));
  status.textContent += ` Regression: each tenth of wealth ${pp(m.wealth.b)}, any pending charge ${pp(m.charge.b)}, holding fixed ${held}.`;
}

syncBoxes();
refresh();
