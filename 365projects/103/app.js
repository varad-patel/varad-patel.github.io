// Day 103: Speech Topic Explorer. Interface.
import { $, el, fmt, mount, select, textField, button, stat, note, bars, chart, palette } from "../kit/kit.js";
import { SPEECHES } from "./data.js";
import { readQuery, prepare, termRates, termZ, topicsOf, singleWords, suggest, distinctive, longDate } from "./logic.js";

mount();

const P = prepare(SPEECHES);
const D = SPEECHES;
const G = P.groups.length;
const PARTY_COLOUR = { Labour: 7, Conservative: 0, "Liberal Democrat": 1, "Reform UK": 2, "Scottish National Party": 3, "Green Party": 5, "Plaid Cymru": 4, "Democratic Unionist Party": 6 };
const colourOf = (g) => (PARTY_COLOUR[P.groups[g]] != null ? palette[PARTY_COLOUR[P.groups[g]]] : "#8a94a3");
const EXAMPLES = D.examples;
const fmtRate = (x) => fmt.num(x, x >= 10 ? 1 : 2);
const state = { term: null, topic: 0, a: 0, b: "rest" };

/* ---------- controls ---------- */
const search = textField({ label: "Search a word or phrase", placeholder: "for example housing, or cost of living", hint: `One word, or a phrase of up to three words. ${fmt.int(D.words)} words and ${fmt.int(D.phrases)} phrases were said often enough to be counted.` });
const msg = el("div", { class: "d103-msg", "aria-live": "polite" });
const suggestBox = el("div", { class: "row d103-chips" });
search.input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); find(search.value, true); } });
const goBtn = button("Search", () => find(search.value, true), { primary: true, small: true });
const examples = el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Examples" })),
  el("div", { class: "row d103-chips", role: "group", "aria-label": "Example searches" }, EXAMPLES.map((t) => button(t, () => { search.value = t; find(t, true); }, { small: true, title: `Search ${t}` }))));
const controls = el("div", { class: "controls" }, search.el, el("div", { class: "row" }, goBtn), msg, suggestBox, examples,
  el("p", { class: "small muted", text: `House of Commons chamber, ${longDate(D.from)} to ${longDate(D.to)}: ${fmt.int(D.counts.speeches)} speeches on ${D.days} sitting days.` }),
  el("p", { class: "small muted", text: `"${D.groups.at(-1).name}" (Others in the charts) pools ${D.groups.at(-1).parties.map(([p, w]) => `${p} (${fmt.int(w)} words)`).join(", ")}.` }));

/* ---------- outputs ---------- */
const status = el("p", { class: "sr-only", role: "status" });
const sUses = stat("Said"), sRate = stat("Per 10,000 words"), sMost = stat("Most often, relative to its words"), sLeast = stat("Least often");
const barBox = el("div", { class: "d103-bars" });
const termTable = el("div", { class: "d103-rt-box" });
const diffBox = el("div", { class: "d103-diff", id: "d103-diff" });
const exBox = el("div", { class: "d103-ex" });
const out = el("div", { class: "out" }, el("div", { class: "stats" }, sUses.el, sRate.el, sMost.el, sLeast.el), status,
  el("p", { class: "chart-title", id: "d103-bars-title" }), barBox, termTable);
const termBars = bars(barBox, { items: [], format: fmtRate });
barBox.querySelector(".hbars").setAttribute("aria-labelledby", "d103-bars-title");

const topicSelect = select({ label: "Topic", value: "0", options: [], onChange: (v) => { state.topic = Number(v); drawTopic(); } });
const topicChartBox = el("div");
const topicWords = el("div", { class: "row d103-chips" });
const kBox = el("div", { class: "d103-rt-box" });
const topicTable = el("div", { class: "d103-rt-box" });
const aSelect = select({ label: "Distinctive words of", value: "0", options: P.groups.map((g, i) => ({ value: String(i), label: g })), onChange: (v) => { state.a = Number(v); drawDistinct(); } });
const bSelect = select({ label: "Compared with", value: "rest", options: [{ value: "rest", label: "all other MPs" }, ...P.groups.map((g, i) => ({ value: String(i), label: g }))], onChange: (v) => { state.b = v; drawDistinct(); } });
const distMsg = el("div");
const distBox = el("div", { class: "d103-pair" });

const jump = el("nav", { class: "row d103-jump", "aria-label": "Jump to the results" },
  el("span", { class: "small muted", text: "Jump to:" }),
  [["#d103-diff", "how they differ"], ["#d103-topics", "topics"], ["#d103-distinct", "distinctive words"]].map(([href, text]) => el("a", { href, class: "small", text })));

$("#app").append(jump, el("div", { class: "tool-grid" }, controls, out),
  el("div", { class: "d103-part" }, el("h2", { text: "How differently they talk about it" }), diffBox, exBox),
  el("div", { class: "d103-part", id: "d103-topics" }, el("h2", { text: "Topics" }),
    el("p", { class: "small muted", text: `A topic model (non-negative matrix factorisation, see How it works) found ${D.topics.k} topics in ${fmt.int(D.topics.documents)} documents, each everything one MP said in one debate. A topic is a list of words that tend to appear together; its name is left to the reader. Each party's share is the share of its words spent on the topic.` }),
    el("div", { class: "d103-topic-grid" }, topicSelect.el, topicWords), topicChartBox, topicTable, kBox),
  el("div", { class: "d103-part", id: "d103-distinct" }, el("h2", { text: "Distinctive words" }),
    el("p", { class: "small muted", text: "The words one party uses more than the comparison, ranked by the log-odds z-score with an informative Dirichlet prior (Monroe, Colaresi and Quinn 2008): a word scores high when the difference is large and is backed by many uses. Forms of address (hon, friend, minister and the like) are left out. Select a word to search it." }),
    el("div", { class: "row d103-selects" }, aSelect.el, bSelect.el), distMsg, distBox));

// The topic chart is made when it is first drawn, in a task of its own after the module has run: making it measures the
// page, and doing that while the module loads held the page for a fifth of a second.
let topicChart = null;

/* ---------- search ---------- */
function find(q, commit) {
  suggestBox.replaceChildren();
  const r = readQuery(q);
  if (r.error) { msg.replaceChildren(note("warn", r.error)); return; }
  const k = P.index.get(r.term);
  if (k == null) {
    const s = suggest(P, r.term);
    msg.replaceChildren(note("warn", `"${r.term}" is not counted: it was said fewer than ${D.settings.MIN_WORD} times as a word (${D.settings.MIN_PHRASE} as a phrase) in the year, or is not a phrase that stands on its own.${s.length ? " Similar terms that are counted:" : ""}`));
    // A suggestion removes the suggestions, the pressed one included: focus goes back to the search box.
    suggestBox.replaceChildren(...s.map((t) => button(t, () => { search.value = t; find(t, true); search.input.focus(); }, { small: true, title: `Search ${t}` })));
    return;
  }
  msg.replaceChildren();
  state.term = k;
  drawTerm();
  if (commit) {
    const tops = topicsOf(P, k);
    if (tops.length) { state.topic = tops[0].topic; topicSelect.value = String(state.topic); drawTopic(); }
  }
}

function drawTerm() {
  const k = state.term, term = P.terms[k];
  const rates = termRates(P, k), z = termZ(P, k);
  const total = rates.reduce((s, r) => s + r.count, 0), words = P.totals.reduce((s, x) => s + x, 0);
  const ctx = P.contexts.get(k), sp = P.speakers.get(k);
  sUses.set(`${fmt.int(total)} times`, sp ? `by ${fmt.int(sp.reduce((s, x) => s + x, 0))} MPs (an MP who changed party counts once in each)` : `number ${fmt.int(k + 1)} of the ${fmt.int(P.terms.length)} terms counted, by uses`);
  sRate.set(fmtRate((total / words) * 10000), "across all MPs");
  const ranked = rates.filter((r) => r.words > 0).sort((a, b) => b.rate - a.rate);
  const hi = ranked[0], lo = ranked.at(-1);
  const by = (r) => { const n = sp ? sp[r.g] : null; return `${fmt.int(r.count)} ${r.count === 1 ? "use" : "uses"}${n != null ? ` by ${fmt.int(n)} ${n === 1 ? "MP" : "MPs"}` : ""}`; };
  sMost.set(hi.name, `${fmtRate(hi.rate)} per 10,000 words (${by(hi)}), ${Number.isFinite(hi.ratio) ? `${fmt.num(hi.ratio, 1)} times the other MPs' rate` : "and no one else used it"}`);
  sLeast.set(lo.name, `${fmtRate(lo.rate)} per 10,000 words (${by(lo)})`);
  document.getElementById("d103-bars-title").textContent = `"${term}" per 10,000 words spoken, by party`;
  termBars.update(rates.map((r) => ({ label: short(r.g), value: r.rate, color: colourOf(r.g), title: `${r.count} uses in ${fmt.int(r.words)} words` })));
  termTable.replaceChildren(el("table", { class: "tbl d103-rt" },
    el("caption", { text: `"${term}", House of Commons chamber, ${D.year}` }),
    el("thead", {}, el("tr", {}, ["Party", "Uses", "Words spoken", "Per 10,000 words", "95% interval", "Against the other MPs", "Log-odds z", "MPs who used it"].map((t, i) => el("th", { scope: "col", class: i ? "num" : null, text: t })))),
    el("tbody", {}, rates.map((r) => el("tr", {},
      el("th", { scope: "row", text: r.name }),
      el("td", { class: "num", "data-label": "Uses", text: fmt.int(r.count) }),
      el("td", { class: "num", "data-label": "Words spoken", text: fmt.int(r.words) }),
      el("td", { class: "num", "data-label": "Per 10,000 words", text: fmtRate(r.rate) }),
      el("td", { class: "num", "data-label": "95% interval", text: `${fmtRate(r.lo)} to ${fmtRate(r.hi)}` }),
      el("td", { class: "num", "data-label": "Against the other MPs", text: Number.isFinite(r.ratio) ? `${fmt.num(r.ratio, 2)} times` : "only this group" }),
      el("td", { class: "num", "data-label": "Log-odds z", text: fmt.signed(z[r.g], 1) }),
      el("td", { class: "num", "data-label": "MPs who used it", text: sp ? fmt.int(sp[r.g]) : "not recorded" }))))),
  el("p", { class: "small muted", text: `The interval treats every word as an independent draw, which it is not: one MP's speech repeats its own words, so a party's rate can rest on a few speakers. The last column shows how many (recorded for the ${fmt.int(D.settings.SPEAKER_TERMS)} most used terms and the examples).` }));
  status.textContent = `"${term}": said ${fmt.int(total)} times. Most often by ${hi.name} (${fmtRate(hi.rate)} per 10,000 words), least often by ${lo.name} (${fmtRate(lo.rate)}).`;
  drawDifferences(k, term, ctx);
}

function drawDifferences(k, term, ctx) {
  if (!ctx) {
    diffBox.replaceChildren(note("", `The words around a term were collected for the ${fmt.int(D.settings.CONTEXT_TERMS)} most used terms and the examples only. "${term}" is not one of them, so only its counts are shown.`));
  } else {
    const items = ctx.words.filter(([, ws]) => ws.length);
    diffBox.replaceChildren(
      el("p", { class: "small", text: `Words within five words of "${term}" that one party's MPs used noticeably more often there than the other parties' MPs did (up to ${D.settings.CONTEXT_WORDS} per party with a log-odds z above 1.96, for parties with at least 30 uses). Select a word to search it.` }),
      items.length ? el("ul", { class: "d103-ctx" }, items.map(([g, ws]) => el("li", {},
        el("strong", { text: `${P.groups[g]} (${fmt.int(ctx.uses[g])} uses): ` }),
        el("span", { class: "d103-ctx-words" }, ws.map((w) => button(P.terms[w], () => { search.value = P.terms[w]; find(P.terms[w], true); search.input.focus(); }, { small: true, title: `Search ${P.terms[w]}` }))))))
        : note("", `No party's context words for "${term}" stand out from the others' by that test.`));
  }
  const ex = P.excerpts.get(k) || [];
  exBox.replaceChildren(...(ex.length ? [
    el("h3", { text: `"${term}" in context: one use per party, chosen at random` }),
    el("ul", { class: "d103-kwic" }, ex.map((e) => el("li", {},
      el("span", { class: "d103-q" }, `${e.moreBefore ? "… " : ""}${e.before} `, el("mark", { text: e.match }), ` ${e.after}${e.moreAfter ? " …" : ""}`),
      el("span", { class: "d103-who", text: ` ${e.name} (${e.party}), ${longDate(e.date)}` })))),
    el("p", { class: "small muted", text: "From Hansard, as printed. One excerpt cannot show how a party usually uses a word: the counts and context words above are the measure." }),
  ] : [el("p", { class: "small muted", text: `Excerpts are kept for the ${fmt.int(D.settings.EXCERPT_TERMS)} most used terms and the examples only.` })]));
}

/* ---------- topics ---------- */
const topicLabel = (t) => D.topics.words[t].slice(0, 4).join(", ");
topicSelect.input.replaceChildren(...D.topics.words.map((_, t) => el("option", { value: String(t), text: `${t + 1}: ${topicLabel(t)}` })));

function drawTopic() {
  const t = state.topic;
  topicWords.replaceChildren(el("span", { class: "small muted", text: "Top words:" }), ...D.topics.words[t].map((w) => button(w, () => { search.value = w; find(w, false); }, { small: true, title: `Search ${w}` })));
  if (!topicChart) topicChart = chart(topicChartBox, { series: [], height: 300 });
  topicChart.update({
    title: `Topic ${t + 1} (${topicLabel(t)}): share of each party's words`,
    subtitle: "Documents are weighted by their length; independents and parties with few words are pooled.",
    label: `Bar chart of the share of each party's words on topic ${t + 1}`,
    x: { type: "band", categories: P.groups.map((_, g) => short(g)), label: "" },
    y: { label: "Share of the party's words", format: (v) => fmt.pct(v, 0), zero: true },
    series: [{ name: `Topic ${t + 1}`, type: "bars", color: 0, data: P.groups.map((_, g) => ({ x: short(g), y: D.topics.share[g][t], color: colourOf(g) })) }],
    legend: false,
  });
}
const SHORT = { "Liberal Democrat": "Lib Dem", "Scottish National Party": "SNP", "Democratic Unionist Party": "DUP", "Plaid Cymru": "Plaid", "Independents and other parties": "Others" };
const short = (g) => SHORT[P.groups[g]] || P.groups[g].replace(" Party", "");

function drawTopicTable() {
  const overall = D.topics.words.map((_, t) => { let s = 0, w = 0; P.groups.forEach((_, g) => { s += D.topics.share[g][t] * D.topics.groupWords[g]; w += D.topics.groupWords[g]; }); return s / w; });
  topicTable.replaceChildren(el("table", { class: "tbl d103-rt" },
    el("caption", { text: `The ${D.topics.k} topics, with the parties that spend the largest and smallest share of their words on each` }),
    el("thead", {}, el("tr", {}, ["Topic", "Top words", "All MPs", "Largest share", "Smallest share"].map((x, i) => el("th", { scope: "col", class: i >= 2 ? "num" : null, text: x })))),
    el("tbody", {}, D.topics.words.map((ws, t) => {
      const sh = P.groups.map((_, g) => [g, D.topics.share[g][t]]).sort((a, b) => b[1] - a[1]);
      return el("tr", {},
        el("th", { scope: "row", text: String(t + 1) }),
        el("td", { "data-label": "Top words", text: ws.slice(0, 8).join(", ") }),
        el("td", { class: "num", "data-label": "All MPs", text: fmt.pct(overall[t], 1) }),
        el("td", { class: "num", "data-label": "Largest share", text: `${P.groups[sh[0][0]]}, ${fmt.pct(sh[0][1], 1)}` }),
        el("td", { class: "num", "data-label": "Smallest share", text: `${P.groups[sh.at(-1)[0]]}, ${fmt.pct(sh.at(-1)[1], 1)}` }));
    }))));
  kBox.replaceChildren(el("table", { class: "tbl d103-rt" },
    el("caption", { text: "Choosing the number of topics: the model was fitted three times from different random starts at each size" }),
    el("thead", {}, el("tr", {}, ["Topics", "Stability", "Coherence", "Squared error"].map((x, i) => el("th", { scope: "col", class: i ? "num" : null, text: x })))),
    el("tbody", {}, D.topics.table.map(([k, st, co, er]) => el("tr", { class: k === D.topics.k ? "d103-here" : null },
      el("th", { scope: "row", text: `${k}${k === D.topics.k ? " (used)" : ""}` }),
      el("td", { class: "num", "data-label": "Stability", text: fmt.num(st, 3) }),
      el("td", { class: "num", "data-label": "Coherence", text: fmt.num(co, 3) }),
      el("td", { class: "num", "data-label": "Squared error", text: fmt.num(er, 0) }))))),
  el("p", { class: "small muted", text: "Stability: how alike the ten top words of matching topics are across the three fits (Jaccard similarity, 1 for identical). Coherence: how often a topic's top words appear in the same documents (normalised pointwise mutual information, from −1 to 1). The size with the highest stability is used." }));
}

/* ---------- distinctive words ---------- */
const SW = singleWords(P);
function drawDistinct() {
  const a = state.a;
  let counts, totals, g, other;
  if (state.b === "rest") { counts = SW.counts; totals = P.totals; g = a; other = "all other MPs"; }
  else {
    const b = Number(state.b);
    if (b === a) { distMsg.replaceChildren(note("warn", "Choose two different parties to compare.")); distBox.replaceChildren(); return; }
    counts = [SW.counts[a], SW.counts[b]]; totals = [P.totals[a], P.totals[b]]; g = 0; other = P.groups[b];
  }
  distMsg.replaceChildren();
  const res = distinctive(counts, totals, g, { alpha0: D.settings.distinctPrior, k: 15 });
  const restTotal = totals.reduce((s, x) => s + x, 0) - totals[g];
  const headA = `${short(a)} per 10,000 words`, headB = `${state.b === "rest" ? "Other MPs" : short(Number(state.b))} per 10,000 words`;
  const tbl = (caption, list, who) => el("div", { class: "d103-rt-box" }, el("table", { class: "tbl d103-rt d103-small" },
    el("caption", { text: caption }),
    el("thead", {}, el("tr", {}, ["Word", "z", headA, headB].map((x, i) => el("th", { scope: "col", class: i ? "num" : null, text: x })))),
    el("tbody", {}, list.map((x) => el("tr", {},
      el("th", { scope: "row" }, button(P.terms[SW.idx[x.w]], () => { search.value = P.terms[SW.idx[x.w]]; find(P.terms[SW.idx[x.w]], true); search.input.focus(); }, { small: true, title: `Search ${P.terms[SW.idx[x.w]]}` })),
      el("td", { class: "num", "data-label": "z", text: fmt.signed(x.z, 1) }),
      el("td", { class: "num", "data-label": headA, text: fmtRate((x.y / totals[g]) * 10000) }),
      el("td", { class: "num", "data-label": headB, text: fmtRate((x.rest / restTotal) * 10000) })))),
    el("caption", { text: who })));
  distBox.replaceChildren(
    tbl(`Used more by ${P.groups[a]}`, res.top, ""),
    tbl(`Used more by ${other}`, res.bottom, ""));
  distBox.querySelectorAll("caption:empty").forEach((c) => c.remove());
}

/* ---------- start ---------- */
// Each part is drawn in a task of its own, so loading never holds the page for long.
search.value = EXAMPLES[0];
const steps = [() => find(EXAMPLES[0], false), () => { const tops = topicsOf(P, P.index.get(EXAMPLES[0])); if (tops.length) { state.topic = tops[0].topic; topicSelect.value = String(state.topic); } drawTopic(); }, drawTopicTable, drawDistinct];
const next = () => { const f = steps.shift(); if (f) { f(); setTimeout(next, 0); } };
setTimeout(next, 0);
