// Day 98: Voting Power Calculator. Interface.
import { $, el, fmt, mount, textArea, button, stat, note, chart, segmented, debounce, nextFrame } from "../kit/kit.js";
import { DATA } from "./data.js";
import { LIMITS, parsePlayers, quotaFrom, plan, createDP, createSplit, indices } from "./logic.js";

mount();

/* ---------- presets ---------- */
const lines = (rows) => ["name,weight", ...rows.map(([n, w]) => `${/[,"]/.test(n) ? `"${n.replace(/"/g, '""')}"` : n},${w}`)].join("\n");
const majority = (W) => Math.floor(W / 2) + 1;
const PRESETS = [
  {
    id: "eec", label: "EEC Council of Ministers, 1958", quota: 12, unit: "votes",
    text: lines([["France", 4], ["Germany", 4], ["Italy", 4], ["Belgium", 2], ["Netherlands", 2], ["Luxembourg", 1]]),
    about: "The six founding states of the European Economic Community with the weights and the threshold of 12 of 17 votes of the Council of Ministers in 1958, as given by Petróczy, Rogers and Kóczy (2018, Example 1), whose Table 1 lists the power indices the tool should reproduce.",
    check: { shapley: [23.33, 23.33, 23.33, 15.0, 15.0, 0], banzhaf: [23.8, 23.8, 23.8, 14.29, 14.29, 0] },
  },
  {
    id: "eu", label: "EU Council, qualified majority, 2026", quota: 65, unit: "percent", minMembers: 15, blocking: 4,
    text: lines(DATA.eu.states),
    about: "The 27 member states weighted by population. A qualified majority needs at least 55% of the members, at least 15 of them, representing at least 65% of the population; a blocking minority needs at least four members, failing which the majority is deemed reached (Article 16(4) of the Treaty on European Union). This is the rule when the Council acts on a proposal from the Commission or the High Representative; otherwise 72% of the members are needed, which this preset does not model. Populations: the Council's figures for 1 January to 31 December 2026.",
    source: [DATA.eu.url, "Council document 14513/25, Annex III"],
  },
  {
    id: "unsc", label: "UN Security Council, substantive decisions", quota: 39, unit: "votes",
    text: lines([["China", 7], ["France", 7], ["Russian Federation", 7], ["United Kingdom", 7], ["United States", 7], ...Array.from({ length: 10 }, (_, k) => [`Elected member ${k + 1}`, 1])]),
    about: "Fifteen members; a substantive decision needs nine votes including those of all five permanent members (Charter of the United Nations, Articles 23 and 27). As a weighted game: 7 votes for each permanent member, 1 for each elected member, quota 39, so that five permanent and four elected members pass and four permanent members cannot pass anything. The Charter's text names the Republic of China and the Union of Soviet Socialist Republics. In practice a permanent member that abstains does not block a decision; the game knows only yes and no, so it counts an abstention as a no.",
  },
  {
    id: "ec", label: "US Electoral College, 2024 and 2028", quota: 270, unit: "votes",
    text: lines(DATA.electors.states),
    about: "Each state's electoral votes, its House seats from the 2020 census plus two, and three for the District of Columbia: 538 in all, 270 to win. Maine and Nebraska split their votes by district, which this game ignores.",
    source: [DATA.electors.url, "US Census Bureau, 2020 apportionment"],
  },
  ...DATA.parliaments.map((p) => ({
    id: p.id, label: `${p.label}, seats`, quota: majority(p.seats), unit: "votes", text: lines(p.parties),
    about: `Seats won at the election, ${fmt.int(p.seats)} in all, and a simple majority of ${fmt.int(majority(p.seats))}. Every party is treated as voting as one bloc. Seats from ParlGov (CC0), checked against the official result.`,
    source: [DATA.parlgov.url, "ParlGov 2024"],
  })),
  { id: "abc", label: "Two large parties and a small one: 49, 49 and 2", quota: 51, unit: "votes", text: lines([["Large A", 49], ["Large B", 49], ["Small C", 2]]), about: "Made up. Any two of the three make a majority of 51, so the party with 2 seats has exactly as much power as each party with 49." },
];

/* ---------- state ---------- */
const state = { preset: "eec", job: 0, result: null };

/* ---------- controls ---------- */
const aboutBox = el("div", { class: "d98-about" });
const listBox = textArea({
  label: "Voters (CSV)", rows: 9, mono: true,
  hint: "One voter per line: a name and a whole-number weight (seats, votes or population). Up to 52 voters.",
  onInput: debounce(() => { state.preset = null; showAbout(); recompute(); }, 350),
});
listBox.input.wrap = "off";
listBox.input.maxLength = LIMITS.text + 1;
listBox.input.setAttribute("aria-describedby", "d98-list-msg");
const listMsg = el("div", { id: "d98-list-msg", class: "d98-msgs", "aria-live": "polite" });

const numberBox = (id, value, min, max, step, msgId) => el("input", { type: "number", id, value, min, max, step, inputmode: step === "any" ? "decimal" : "numeric", "aria-describedby": msgId });
const quotaInput = numberBox("d98-quota", 12, 0, null, "any", "d98-quota-msg");
const quotaMsg = el("div", { id: "d98-quota-msg", class: "d98-msg", "aria-live": "polite" });
const unitSeg = segmented({ label: "Quota in", value: "votes", options: [{ value: "votes", label: "votes (weight)" }, { value: "percent", label: "% of the total weight" }], onChange: () => { state.preset = null; showAbout(); recompute(); } });
const membersInput = numberBox("d98-members", 0, 0, LIMITS.players, 1, "d98-members-msg");
const membersMsg = el("div", { id: "d98-members-msg", class: "d98-msg", "aria-live": "polite" });
const blockInput = numberBox("d98-block", 0, 0, LIMITS.players, 1, "d98-block-msg");
const blockMsg = el("div", { id: "d98-block-msg", class: "d98-msg", "aria-live": "polite" });
for (const box of [quotaInput, membersInput, blockInput]) box.addEventListener("input", debounce(() => { state.preset = null; showAbout(); recompute(); }, 300));
const majorityBtn = button("Set a simple majority", () => {
  const parsed = parsePlayers(listBox.value);
  if (parsed.errors) return;
  unitSeg.value = "votes";
  quotaInput.value = String(majority(parsed.total));
  state.preset = null;
  showAbout();
  recompute();
  quotaInput.focus();
}, { small: true });

const field = (id, label, input, msg, hint) => el("div", { class: "field" }, el("div", { class: "lab" }, el("label", { for: id, text: label })), input, msg, hint ? el("div", { class: "hint", text: hint }) : null);
const controls = el("div", { class: "controls" },
  el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Examples" })),
    el("div", { class: "d98-examples", role: "group", "aria-label": "Examples" }, PRESETS.map((p) => button(p.label, () => loadPreset(p), { small: true })))),
  aboutBox, listBox.el, listMsg,
  field("d98-quota", "Quota: a coalition wins with at least", quotaInput, quotaMsg),
  unitSeg.el, el("div", { class: "row" }, majorityBtn),
  el("details", { class: "d98-rules", open: false },
    el("summary", { text: "Rules on the number of members" }),
    el("div", { class: "d98-rules-body" },
      field("d98-members", "Also needs at least this many members", membersInput, membersMsg, "0 for no such rule. The EU Council needs 15."),
      field("d98-block", "A blocking minority needs at least this many members", blockInput, blockMsg, "0 for no such rule. In the EU Council a coalition that leaves fewer than four members against it wins if it also has the members it needs."))));

/* ---------- results ---------- */
const sVoters = stat("Voters");
const sQuota = stat("Quota");
const sWin = stat("Coalitions that win");
const sSpecial = stat("Veto and powerless");
const status = el("p", { class: "sr-only", role: "status" });
const progress = el("p", { class: "small muted d98-progress", "aria-live": "polite" });
const notes = el("div", { class: "d98-stack" });
const tableBox = el("div", { class: "d98-table-box", id: "d98-table" });
const chartBox = el("div");
const out = el("div", { class: "out" }, el("div", { class: "stats" }, sVoters.el, sQuota.el, sWin.el, sSpecial.el), status, progress, notes, chartBox);
const tablePanel = el("section", { class: "d98-part", id: "d98-power", "aria-labelledby": "d98-h-power" },
  el("h2", { id: "d98-h-power", text: "Power by voter" }), tableBox);

$("#app").append(el("div", { class: "tool-grid wide-controls" }, controls, out), tablePanel);
const plot = chart(chartBox, { series: [], height: 320 });

/* ---------- loading ---------- */
function loadPreset(p) {
  state.preset = p.id;
  listBox.value = p.text;
  quotaInput.value = String(p.quota);
  unitSeg.value = p.unit;
  membersInput.value = String(p.minMembers || 0);
  blockInput.value = String(p.blocking || 0);
  $("details.d98-rules").open = Boolean(p.minMembers || p.blocking);
  showAbout();
  recompute();
}
function showAbout() {
  const p = PRESETS.find((x) => x.id === state.preset);
  aboutBox.replaceChildren(...(p ? [el("p", { text: p.about }), p.source ? el("p", { class: "small muted" }, "Source: ", el("a", { href: p.source[0], text: p.source[1] }), `. Retrieved ${fmt.date(DATA.retrieved)}.`) : null].filter(Boolean) : []));
  aboutBox.hidden = !p;
}

/* ---------- inputs ---------- */
function readWhole(input, msg, label, max) {
  const raw = input.value.trim();
  const v = Number(raw);
  const ok = raw !== "" && Number.isInteger(v) && v >= 0 && v <= max;
  msg.textContent = ok ? "" : `${label} must be a whole number from 0 to ${max}.`;
  input.classList.toggle("invalid", !ok);
  if (ok) input.removeAttribute("aria-invalid"); else input.setAttribute("aria-invalid", "true");
  return ok ? v : null;
}

function recompute() {
  const job = ++state.job;
  const parsed = parsePlayers(listBox.value);
  if (listBox.value.length > LIMITS.text) parsed.errors = [`The list holds at most ${fmt.int(LIMITS.text)} characters and this text is longer, so it was cut off.`];
  if (parsed.errors) { showErrors(parsed.errors); return; }
  listBox.input.classList.remove("invalid");
  listBox.input.removeAttribute("aria-invalid");
  listMsg.replaceChildren();
  const n = parsed.players.length, W = parsed.total;
  const raw = quotaInput.value.trim();
  const qr = quotaFrom(raw === "" ? NaN : Number(raw), unitSeg.value, W);
  quotaMsg.textContent = qr.error || "";
  quotaInput.classList.toggle("invalid", Boolean(qr.error));
  if (qr.error) quotaInput.setAttribute("aria-invalid", "true"); else quotaInput.removeAttribute("aria-invalid");
  const minMembers = readWhole(membersInput, membersMsg, "The number of members", n);
  const blocking = readWhole(blockInput, blockMsg, "The blocking minority", n);
  if (qr.error || minMembers == null || blocking == null) {
    ++state.job;
    status.textContent = "Fix the quota or the rules on members; see the messages beside them.";
    notes.replaceChildren(note("warn", "The results below are for the last quota and rules that could be read."));
    return;
  }
  const game = { n, w: parsed.players.map((p) => p.weight), q: qr.q, minMembers, blocking, names: parsed.players.map((p) => p.name), W };
  const p = plan(game);
  if (p.error) {
    ++state.job;
    notes.replaceChildren(note("bad", p.error), note("warn", state.result ? "The results below are for the last game that could be computed." : "Nothing could be computed."));
    status.textContent = p.error;
    return;
  }
  const engine = p.engine === "dp" ? createDP(game) : createSplit(game);
  // Slices of about 25 ms, so a 27-member double majority never blocks the page.
  const slice = () => {
    if (job !== state.job) return;
    const t0 = performance.now();
    let finished = false;
    while (!finished && performance.now() - t0 < 25) finished = engine.step();
    if (!finished) { progress.textContent = `Counting coalitions: ${fmt.pct(engine.progress, 0)} done…`; setTimeout(slice, 0); return; }
    progress.textContent = "";
    const r = engine.result();
    // Drawing gets a task of its own.
    setTimeout(() => { if (job === state.job) draw(game, p.engine, indices(game, r.swingsBySize, r.winning)); }, 0);
  };
  slice();
}

function showErrors(errors) {
  ++state.job;
  listBox.input.classList.add("invalid");
  listBox.input.setAttribute("aria-invalid", "true");
  listMsg.replaceChildren(note("bad", el("strong", { text: errors.length === 1 ? "One thing to fix. " : `${errors.length} things to fix${errors.length > 5 ? "; the first five" : ""}. ` }),
    el("ul", {}, errors.slice(0, 5).map((t) => el("li", { text: t }))),
    state.result ? el("p", { class: "small", text: "The results show the last list that could be read." }) : null));
  status.textContent = "The list of voters needs fixing; see the message under it.";
}

/* ---------- drawing ---------- */
// Counts up to a million in full; beyond, as 1.12 × 10¹⁵.
const SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
const count = (x) => {
  if (x < 1e6) return fmt.int(x);
  let e = Math.floor(Math.log10(x));
  if (Number((x / 10 ** e).toFixed(2)) >= 10) e += 1;
  return `${fmt.num(x / 10 ** e, 2)} × 10${String(e).replace(/\d/g, (d) => SUP[d])}`;
};
const listNames = (names) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const pct = (x, d = 2) => fmt.pct(x, d);

function draw(game, engine, r) {
  state.result = r;
  const { n, names, W, q } = game;
  sVoters.set(fmt.int(n), `total weight ${fmt.int(W)}`);
  sQuota.set(fmt.int(q), `${pct(q / W, 2)} of the weight${game.minMembers ? `, and ${game.minMembers} members` : ""}`);
  sWin.set(pct(r.winning / 2 ** n, 2), `${count(r.winning)} of the ${count(2 ** n)} possible coalitions (Coleman's power to act)`);
  sSpecial.set(`${r.vetoes.length} and ${r.dummies.length}`, r.vetoes.length || r.dummies.length ? [r.vetoes.length ? `veto: ${listNames(r.vetoes.slice(0, 5).map((i) => names[i]))}${r.vetoes.length > 5 ? " and others" : ""}` : "", r.dummies.length ? `powerless: ${listNames(r.dummies.slice(0, 5).map((i) => names[i]))}${r.dummies.length > 5 ? " and others" : ""}` : ""].filter(Boolean).join("; ") : "no voter has a veto, every voter can matter");

  const msgs = [];
  if (r.totalSwings === 0) msgs.push(note("warn", "No voter is ever decisive: no coalition can win, or every coalition does. The indices are not defined."));
  if (!game.minMembers && !game.blocking && q * 2 <= W) msgs.push(note("warn", `The quota is at most half the total weight, so two coalitions with no member in common could both win. Most bodies use more than half.`));
  const preset = PRESETS.find((x) => x.id === state.preset);
  if (preset?.check) {
    const okS = preset.check.shapley.every((v, i) => Math.abs(r.shapley[i] * 100 - v) < 0.01);
    const okB = preset.check.banzhaf.every((v, i) => Math.abs(r.banzhaf[i] * 100 - v) < 0.011);
    msgs.push(okS && okB
      ? note("good", "Matches the published values (Petróczy, Rogers and Kóczy 2018, Table 1): Shapley-Shubik 23.33%, 15.00% and 0; Banzhaf 23.80%, 14.29% and 0. The exact values are 14/60, 9/60, 0 and 10/42, 6/42, 0; the table prints 10/42 as 23.80.")
      : note("bad", "These indices no longer match the published values for the 1958 Council."));
  }
  msgs.push(el("p", { class: "small muted", text: engine === "dp" ? "Computed exactly by generating functions over weight and coalition size." : "Computed exactly by splitting the other voters into two halves and pairing every subset of one half with the matching subsets of the other." }));
  notes.replaceChildren(...msgs);

  drawTable(game, r);
  setTimeout(() => { if (state.result === r) drawChart(game, r); }, 0);
  const top = r.banzhaf.map((b, i) => [b, i]).sort((a, b) => b[0] - a[0])[0];
  // Every voter with the top number of swings shares the most power.
  const tied = names.filter((_, i) => r.swings[i] === r.swings[top[1]]);
  const most = tied.length === 1
    ? `Most power: ${names[top[1]]}, Banzhaf ${pct(r.banzhaf[top[1]], 1)}, Shapley-Shubik ${pct(r.shapley[top[1]], 1)}, with ${pct(r.share[top[1]], 1)} of the weight.`
    : tied.length === n ? `Every voter has the same Banzhaf power, ${pct(r.banzhaf[top[1]], 1)}.`
      : `Most Banzhaf power: ${tied.length <= 5 ? listNames(tied) : `${tied.slice(0, 5).join(", ")} and ${tied.length - 5} others`}, tied at ${pct(r.banzhaf[top[1]], 1)} each.`;
  status.textContent = r.totalSwings ? `${n} voters, quota ${fmt.int(q)}. ${most}` : "No voter is ever decisive.";
}

function drawTable(game, r) {
  const { names, w } = game;
  const head = el("tr", {}, ["Voter", "Weight", "Share of weight", "Banzhaf", "Shapley-Shubik", "Swings"].map((t, k) => el("th", { scope: "col", class: k ? "num" : null, text: t })));
  const body = names.map((name, i) => el("tr", {},
    el("th", { scope: "row" }, name, r.vetoes.includes(i) ? el("span", { class: "d98-tag", text: " veto" }) : null, r.dummies.includes(i) ? el("span", { class: "d98-tag", text: " powerless" }) : null),
    el("td", { class: "num", "data-label": "Weight", text: fmt.int(w[i]) }),
    el("td", { class: "num", "data-label": "Share of weight", text: pct(r.share[i], 2) }),
    el("td", { class: "num", "data-label": "Banzhaf", text: r.totalSwings ? pct(r.banzhaf[i], 2) : "–" }),
    el("td", { class: "num", "data-label": "Shapley-Shubik", text: r.totalSwings ? pct(r.shapley[i], 2) : "–" }),
    el("td", { class: "num", "data-label": "Swings", text: fmt.int(r.swings[i]) })));
  const table = el("table", { class: "tbl d98-rt" },
    el("caption", { text: "Banzhaf: the voter's share of all swings. Shapley-Shubik: the share of voting orders in which the voter's vote turns a losing coalition into a winning one. Swings: coalitions of the others that lose without the voter and win with it." }),
    el("thead", {}, head), el("tbody", {}, body));
  tableBox.replaceChildren(table);
  fitTable();
}
function fitTable() {
  const t = tableBox.querySelector("table");
  if (!t) return;
  t.classList.remove("d98-stacked");
  if (t.scrollWidth > tableBox.clientWidth + 1) t.classList.add("d98-stacked");
}
if (typeof ResizeObserver !== "undefined") new ResizeObserver(nextFrame(fitTable)).observe(tableBox);

function drawChart(game, r) {
  const { names } = game;
  if (!r.totalSwings) { plot.update({ series: [], marks: [], empty: "No voter is ever decisive" }); return; }
  const top = Math.max(...r.share, ...r.banzhaf, ...r.shapley) * 1.05;
  plot.update({
    title: "Power against weight",
    subtitle: "Each voter appears twice, once per index. On the dashed line power equals the share of the weight; above it a voter has more power than weight.",
    label: "Scatter plot of each voter's Banzhaf and Shapley-Shubik index against its share of the weight",
    hover: "point",
    x: { label: "Share of the weight", domain: [0, top], format: (v) => fmt.pct(v, 0) },
    y: { label: "Power index", domain: [0, top], format: (v) => fmt.pct(v, 0) },
    series: [
      { name: "Equal to weight", type: "line", data: [[0, 0], [top, top]], color: "#8a94a3", dash: true, hover: false, width: 1.5 },
      { name: "Banzhaf", type: "scatter", color: 0, r: 4.5, data: names.map((nm, i) => ({ x: r.share[i], y: r.banzhaf[i], label: `${nm}: Banzhaf ${pct(r.banzhaf[i], 2)}, weight ${pct(r.share[i], 2)}` })) },
      { name: "Shapley-Shubik", type: "scatter", color: 1, r: 4.5, data: names.map((nm, i) => ({ x: r.share[i], y: r.shapley[i], label: `${nm}: Shapley-Shubik ${pct(r.shapley[i], 2)}, weight ${pct(r.share[i], 2)}` })) },
    ],
  });
}

loadPreset(PRESETS[0]);
