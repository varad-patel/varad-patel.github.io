// Day 106: Democracy Indices Disagree. Interface.
import { $, el, fmt, mount, slider, select, checkbox, button, stat, note, chart, debounce, palette } from "../kit/kit.js";
import { DATA } from "./data.js";
import { INDICES, PARTS, indexOf, leavesOf, unpack, scaleYear, pairGaps, disagreement, explainGap, sideToExplain } from "./logic.js";

mount();

const world = unpack(DATA);
const YEARS = world.years;
const DEFAULTS = { country: "Singapore", year: 2020 };
const state = { ...DEFAULTS, keys: INDICES.map((i) => i.key), a: null, b: null, auto: true };
const colourOf = (key) => palette[INDICES.findIndex((i) => i.key === key)];
const LIED = ["no elections", "no-party or one-party elections", "multiparty elections for the legislature", "multiparty elections for legislature and executive", "minimally competitive elections", "male or female suffrage", "universal suffrage"];
const native = (key, v) => {
  if (v == null) return "no value";
  if (key === "lied") return `level ${v}: ${LIED[v]}`;
  if (key === "bmr") return v === 1 ? "1: democracy" : "0: not a democracy";
  if (key === "wgi") return fmt.signed(v, 3);
  return fmt.num(v, 3);
};
const pr = (r) => { const lo = Math.round(r.lo), hi = Math.round(r.hi); return lo === hi ? `${lo}` : `${lo} to ${hi}`; };
const pts = (g) => `${fmt.num(g, 1)} ${Math.abs(Number(fmt.num(g, 1))) === 1 ? "point" : "points"}`;
const short = (k) => indexOf(k).short;

/* ---------- a cache of the common scale per year and choice of indices ---------- */
const cache = new Map();
function scaleFor(year, keys) {
  const id = `${year}|${keys.join()}`;
  if (!cache.has(id)) { if (cache.size > 200) cache.clear(); cache.set(id, scaleYear(world, YEARS.indexOf(year), keys)); }
  return cache.get(id);
}

/* ---------- controls ---------- */
const names = world.countries.map((c) => c.name).sort((a, b) => a.localeCompare(b));
const countrySel = select({ label: "Country", value: state.country, options: names, onChange: (v) => { state.country = v; state.auto = true; update(); } });
const yearSlider = slider({ label: "Year", min: YEARS[0], max: YEARS.at(-1), step: 1, value: state.year, format: (y) => yearText(y),
  hint: "The Boix-Miller-Rosato data end in 2020 and the Lexical index in 2024; WGI was published every other year before 2002.", onInput: (v) => { state.year = v; state.auto = true; updateSoon(); } });
function yearText(y) {
  const have = INDICES.filter((i) => world.countries.some((c) => c.v[i.key][YEARS.indexOf(y)] != null)).length;
  return `${y} (${have === 8 ? "all eight indices" : `${have} of 8 indices`})`;
}
const boxes = INDICES.map((i) => ({ key: i.key, box: checkbox({ label: `${i.label} (${i.by})`, checked: true, onChange: () => { state.keys = boxes.filter((b) => b.box.checked).map((b) => b.key); state.auto = true; update(); } }) }));
const aSel = select({ label: "Explain the gap between", options: [], onChange: (v) => { state.a = v; state.auto = false; update(); } });
const bSel = select({ label: "and", options: [], onChange: (v) => { state.b = v; state.auto = false; update(); } });
const largestBtn = button("Largest gap", () => { state.auto = true; update(); }, { small: true });
const swapBtn = button("Swap", () => { const t = state.a; state.a = state.b; state.b = t; state.auto = false; update(); }, { small: true });
const resetBtn = button("Reset", () => {
  Object.assign(state, DEFAULTS, { keys: INDICES.map((i) => i.key), auto: true });
  countrySel.value = state.country; yearSlider.value = state.year; for (const b of boxes) b.box.checked = true;
  update(); countrySel.input.focus();
}, { small: true });
const EXAMPLES = [["Singapore", 2020], ["Mali", 2020], ["Benin", 2020], ["Denmark", 2020], ["Hong Kong", 2025]];
const examples = el("div", { class: "row d106-examples", role: "group", "aria-label": "Examples" }, el("span", { class: "small muted", text: "Examples:" }),
  EXAMPLES.map(([c, y]) => button(`${c}, ${y}`, () => { state.country = c; state.year = y; state.auto = true; countrySel.value = c; yearSlider.value = y; update(); }, { small: true })));

const about = el("p", { class: "small muted d106-source" }, el("strong", { text: "Data. " }),
  `V-Dem v16 (CC BY-SA 4.0); the Lexical Index of Electoral Democracy v6.8 and Boix-Miller-Rosato v4 (both CC0, as reproduced in V-Dem v16); World Bank WGI 2026 update (CC BY 4.0). Retrieved ${fmt.date(DATA.source.retrieved)}. Freedom House, Polity5 and the EIU index are left out because their terms do not allow republishing them here; see "Data and sources".`);
const controls = el("div", { class: "controls" }, countrySel.el, yearSlider.el, examples,
  el("div", { class: "field", role: "group", "aria-labelledby": "d106-pick" }, el("div", { class: "lab", id: "d106-pick" }, el("span", { text: "Indices to compare" })), boxes.map((b) => b.box.el)),
  el("div", { class: "field d106-pair", role: "group", "aria-labelledby": "d106-pair-h" }, el("p", { class: "d106-grouphead", id: "d106-pair-h", text: "The gap to explain" }), aSel.el, bSel.el, el("div", { class: "row" }, largestBtn, swapBtn)),
  el("div", { class: "row" }, resetBtn), about);

/* ---------- outputs ---------- */
const sGap = stat("Largest gap"), sN = stat("Countries on the common scale"), sK = stat("Indices with data");
const status = el("p", { class: "sr-only", role: "status" });
const message = el("div");
const strip = el("div", { class: "d106-strip", id: "d106-ranks" });
const explainBox = el("div", { class: "panel d106-explain", id: "d106-explain" });
const chartBox = el("div");
const rankBox = el("div", { class: "d106-tbl", id: "d106-most" });
const partsBox = el("div", { class: "d106-tbl" });
const partsDetails = el("details", { class: "d106-parts" }, el("summary", { text: "Every V-Dem component and subcomponent for this country and year" }), partsBox);
const out = el("div", { class: "out" }, el("div", { class: "stats", id: "d106-results" }, sGap.el, sN.el, sK.el), status, message, strip, explainBox, chartBox);
const jump = el("nav", { class: "row d106-jump", "aria-label": "Jump to" }, el("span", { class: "small muted", text: "Jump to:" }),
  [["#d106-results", "ranks"], ["#d106-explain", "the gap explained"], ["#d106-most", "most disagreement"]].map(([href, text]) => el("a", { href, class: "small", text })));
$("#app").append(jump, el("div", { class: "tool-grid" }, controls, out), rankBox, partsDetails);
const plot = chart(chartBox, { series: [], height: 330 });

function listTable({ caption, columns, rows }) {
  return el("table", { class: "tbl d106-rt" },
    el("caption", { text: caption }),
    el("thead", {}, el("tr", {}, columns.map((c) => el("th", { scope: "col", class: c.num ? "num" : null, text: c.label })))),
    el("tbody", {}, rows.map((r) => el("tr", {}, columns.map((c, k) => {
      const v = c.get(r);
      return el(k === 0 ? "th" : "td", { scope: k === 0 ? "row" : null, class: c.num ? "num" : null, "data-label": k === 0 ? null : c.label }, v instanceof Node ? v : String(v));
    })))));
}

/* ---------- drawing ---------- */
const updateSoon = debounce(() => update(), 120);
let job = 0;
/** Run the slower drawings in later tasks, so no single task blocks the page for long. */
function later(id, fn) { setTimeout(() => { if (id === job) fn(); }, 0); }
function update() {
  const id = ++job;
  const country = world.countries.find((c) => c.name === state.country);
  if (state.keys.length < 2) {
    message.replaceChildren(note("bad", "Tick at least two indices: a gap needs two."));
    return blank("Tick at least two indices to compare.");
  }
  const scale = scaleFor(state.year, state.keys);
  if (scale.keys.length < 2) {
    message.replaceChildren(note("bad", `${scale.keys.length ? `Only ${short(scale.keys[0])} has` : "None of the ticked indices has"} data for ${state.year}. Tick more indices or choose another year.`));
    return blank(`Fewer than two of the ticked indices have data for ${state.year}.`);
  }
  const inSample = scale.sample.includes(country);
  const missingHere = state.keys.filter((k) => scale.keys.includes(k) && country.v[k][scale.yearIndex] == null);
  const notes = [];
  if (scale.missing.length) notes.push(`No data for ${state.year} from ${scale.missing.map(short).join(" or ")}.`);
  if (!inSample) {
    message.replaceChildren(note("warn", ...notes, ` ${country.name} has no ${state.year} value from ${missingHere.map(short).join(" or ")}, so it is not on the common scale this year. Untick ${missingHere.length === 1 ? "that index" : "those indices"} or choose another year.`));
    sGap.set("–", "not on the common scale"); sN.set(fmt.int(scale.sample.length), "rated by every chosen index"); sK.set(`${scale.keys.length} of ${state.keys.length}`, "");
    strip.replaceChildren(); explainBox.replaceChildren();
    later(id, () => { drawChart(country); later(id, () => { drawRanking(scale); drawParts(country, scale); }); });
    status.textContent = `${country.name} is not on the common scale in ${state.year}.`;
    return;
  }
  message.replaceChildren(...(notes.length ? [note("", ...notes)] : []));
  const { ranks, pairs } = pairGaps(scale, country);
  const top = pairs[0];
  if (state.auto || !scale.keys.includes(state.a) || !scale.keys.includes(state.b)) {
    state.a = top.high; state.b = top.low;
    state.auto = true;
  }
  aSel.input.replaceChildren(...scale.keys.map((k) => el("option", { value: k, text: indexOf(k).label })));
  bSel.input.replaceChildren(...scale.keys.map((k) => el("option", { value: k, text: indexOf(k).label })));
  aSel.value = state.a; bSel.value = state.b;
  sGap.set(top.gap > 0 ? pts(top.gap) : "none", top.gap > 0 ? `${short(top.high)} above ${short(top.low)}` : "every range overlaps");
  sN.set(fmt.int(scale.sample.length), `rated by every chosen index in ${state.year}`);
  sK.set(`${scale.keys.length} of ${state.keys.length}`, scale.missing.length ? `missing: ${scale.missing.map(short).join(", ")}` : "ticked indices");

  // One row per ticked index: the country's rank range on 0 to 100.
  strip.replaceChildren(el("p", { class: "chart-title", text: `Where each index places ${country.name} among ${fmt.int(scale.sample.length)} countries in ${state.year}` }),
    el("p", { class: "chart-sub", text: "Percentile rank: the share of these countries the index places lower. A range means a tie: everyone on the same score shares it." }),
    ...state.keys.map((k) => {
      const has = scale.keys.includes(k);
      const r = has ? ranks[k] : null;
      const role = k === state.a ? " d106-a" : k === state.b ? " d106-b" : "";
      return el("div", { class: `d106-row${role}` },
        el("div", { class: "d106-name" }, el("span", { class: "d106-key", style: { background: colourOf(k) } }), el("span", { text: indexOf(k).short }),
          role ? el("span", { class: "d106-pairtag", text: "(in the gap below)" }) : null,
          el("span", { class: "d106-native", text: has ? native(k, country.v[k][scale.yearIndex]) : `no data for ${state.year}` })),
        el("div", { class: "d106-track", role: "img", "aria-label": has ? `${indexOf(k).label}: percentile ${pr(r)}` : `${indexOf(k).label}: no data` },
          has ? el("span", { class: "d106-range", style: { left: `${r.lo}%`, width: `${Math.max(0.8, r.hi - r.lo)}%`, background: colourOf(k) } }) : null),
        el("div", { class: "d106-val", text: has ? `percentile ${pr(r)}` : "–" }));
    }),
    el("div", { class: "d106-axis", "aria-hidden": "true" }, el("span"), el("span", { class: "d106-ticks" }, el("span", { text: "0" }), el("span", { text: "50" }), el("span", { text: "100" })), el("span")));

  drawExplanation(country, scale, ranks);
  later(id, () => { drawChart(country); later(id, () => { drawRanking(scale); drawParts(country, scale); }); });
  status.textContent = `${country.name}, ${state.year}: ${top.gap > 0 ? `the largest gap is ${pts(top.gap)}, ${short(top.high)} above ${short(top.low)}` : "every pair of indices agrees within its ties"}.`;
}

function blank(text) {
  job++;
  for (const s of [sGap, sN, sK]) s.set("–", "");
  strip.replaceChildren(); explainBox.replaceChildren(); rankBox.replaceChildren(); partsBox.replaceChildren();
  plot.update({ series: [], marks: [], title: "", subtitle: "", empty: "Nothing to compare" });
  status.textContent = text;
}

const FORMULA = {
  edi: "Electoral democracy index = .5 × (elected officials × clean elections × association × suffrage × expression) + .5 × (elected officials / 8 + clean elections / 4 + association / 4 + suffrage / 8 + expression / 4)",
  ldi: "Liberal democracy index = .25 EDI^1.585 + .25 L + .5 EDI^1.585 L, with L = (equality before the law + judicial constraints + legislative constraints) / 3",
  pdi: "Participatory democracy index = .25 EDI^1.585 + .25 P + .5 EDI^1.585 P, with P = (civil society participation + the larger of local and regional government + direct popular vote) / 3",
  ddi: "Deliberative democracy index = .25 EDI^1.585 + .25 D + .5 EDI^1.585 D, with D the deliberative component (built from five expert-coded indicators by Bayesian factor analysis, so it is not opened further)",
  gdi: "Egalitarian democracy index = .25 EDI^1.585 + .25 E + .5 EDI^1.585 E, with E = (equal protection + equal access + equal distribution of resources) / 3",
};
const DEFINITION = {
  lied: "The Lexical index is a cumulative scale from 0 to 6 built from observable facts about elections: no elections, no-party or one-party elections, multiparty elections for the legislature, for legislature and executive, minimally competitive elections, male or female suffrage, universal suffrage. Every country with universal suffrage and competitive elections gets the top level, so it cannot tell such countries apart.",
  bmr: "Boix-Miller-Rosato is a yes-or-no coding: a country is a democracy if its leaders are chosen in free and fair elections and suffrage reaches a minimal level. All democracies share one rank range and all non-democracies the other.",
  wgi: "WGI Voice and Accountability measures perceptions of how far citizens can take part in choosing their government, including electoral integrity, and of accountability through access to information, oversight bodies and the media. The World Bank combines indicators from sources including the EIU, Freedom House, Gallup, Reporters without Borders and V-Dem with an unobserved components model.",
};

function drawExplanation(country, scale, ranks) {
  const a = state.a, b = state.b;
  const g = Math.abs(ranks[a].lo > ranks[b].hi ? ranks[a].lo - ranks[b].hi : ranks[b].lo > ranks[a].hi ? ranks[b].lo - ranks[a].hi : 0);
  if (a === b) { explainBox.replaceChildren(el("h2", { text: "The gap to explain" }), note("warn", "Both boxes name the same index. Choose two different indices, or press \"Largest gap\".")); return; }
  const head = el("h2", { text: `Why ${short(a)} and ${short(b)} differ for ${country.name} in ${state.year}` });
  const base = `${indexOf(a).label} places ${country.name} at percentile ${pr(ranks[a])}; ${indexOf(b).label} at percentile ${pr(ranks[b])}.`;
  const places = Math.round((g * scale.sample.length) / 100);
  const gapWords = `A gap of ${pts(g)}, about ${places} ${places === 1 ? "place" : "places"} among ${fmt.int(scale.sample.length)} countries.`;
  const explain = sideToExplain(a, b);
  if (g < 1e-9) { explainBox.replaceChildren(head, el("p", {}, base, " The two ranges overlap, so on this scale the two indices agree. Choose another pair, or press \"Largest gap\".")); return; }
  if (!explain) {
    explainBox.replaceChildren(head, el("p", {}, base, " ", gapWords),
      note("", "Neither index publishes component scores here, so the tool cannot trace the gap to parts. They differ by definition:"),
      el("ul", { class: "d106-defs" }, [a, b].map((k) => el("li", { text: DEFINITION[k] }))));
    return;
  }
  const other = explain === a ? b : a;
  const r = explainGap(scale, country, other, explain);
  if (r.status === "missing") {
    explainBox.replaceChildren(head, el("p", {}, base, " ", gapWords), note("warn", `V-Dem has no ${PARTS[r.missing].label} (${PARTS[r.missing].tag}) for ${country.name} in ${state.year}, so ${indexOf(explain).label} cannot be opened up.`));
    return;
  }
  const closes = r.remaining > 0.05
    ? `close ${pts(r.closedAll)} of the ${pts(g)}. The other ${pts(r.remaining)} stay because an index built from its parts need not rank where each part ranks: it depends on how the parts combine and how they are spread across the other countries`
    : r.remaining < -0.05 ? `close all ${pts(g)} and overshoot by ${pts(-r.remaining)}` : `close the whole ${pts(g)}`;
  const lead = r.leaves[0];
  const bars = el("div", { class: "d106-bars", role: "list", "aria-label": `Points of the gap closed by each part of ${indexOf(explain).label}` },
    r.leaves.map((l) => {
      const max = Math.max(1, ...r.leaves.map((x) => Math.abs(x.share)));
      const w = (Math.abs(l.share) / max) * 50;
      const words = Math.abs(l.share) < 0.05 ? "makes no difference" : l.share > 0 ? `closes ${pts(l.share)}` : `widens it by ${pts(-l.share)}`;
      return el("div", { class: "d106-bar", role: "listitem" },
        el("span", { class: "d106-barname" }, `${PARTS[l.key].label} `, el("span", { class: "d106-tag", text: PARTS[l.key].tag })),
        el("span", { class: "d106-bartrack", "aria-hidden": "true" }, el("span", { class: `d106-barfill ${l.share >= 0 ? "pos" : "neg"}`, style: { width: `${w}%`, [l.share >= 0 ? "left" : "right"]: "50%" } })),
        el("span", { class: "d106-barval", text: words }));
    }));
  explainBox.replaceChildren(head,
    el("p", {}, base, " ", gapWords, ` Moving each part of ${indexOf(explain).label} to the value it would have at percentile ${fmt.num(r.target, 1)} (the nearest edge of ${short(other)}'s range) and recomputing the index with V-Dem's formula would ${closes}. `,
      lead.share > 0.05 ? `${PARTS[lead.key].label} contributes most: V-Dem scores it ${fmt.num(lead.actual, 3)}, percentile ${pr(lead.rank)} this year, against ${fmt.num(lead.moved, 3)} at the target rank.` : ""),
    bars,
    el("p", { class: "small muted" }, "Shares are Shapley values: each part's average contribution over every order in which the parts could be moved, so they add up to the gap closed. ", el("span", { class: "mono", text: FORMULA[explain] }), "."),
    listTable({
      caption: `The parts of ${indexOf(explain).label} for ${country.name}, ${state.year}`,
      columns: [
        { label: "Part (V-Dem codebook)", get: (l) => `${PARTS[l.key].label} (${PARTS[l.key].tag})` },
        { label: "Value", get: (l) => fmt.num(l.actual, 3), num: true },
        { label: "Percentile", get: (l) => pr(l.rank), num: true },
        { label: `Value at percentile ${fmt.num(r.target, 1)}`, get: (l) => fmt.num(l.moved, 3), num: true },
        { label: "Gap closed (points)", get: (l) => fmt.signed(l.share, 1), num: true },
      ],
      rows: r.leaves,
    }));
}

function drawChart(country) {
  const keys = state.keys;
  const series = keys.map((k) => {
    const coarse = k === "lied" || k === "bmr";
    const data = YEARS.map((y) => {
      const s = scaleFor(y, keys);
      if (!s.keys.includes(k) || !s.sample.includes(country)) return coarse ? [y, null, null] : [y, null];
      const r = s.rank(country, k);
      return coarse ? [y, r.lo, r.hi] : [y, r.mid];
    });
    return { name: indexOf(k).short, type: coarse ? "range" : "line", data, color: INDICES.findIndex((i) => i.key === k), opacity: coarse ? 0.22 : 1 };
  });
  plot.update({
    title: `${country.name}: percentile rank on each index, ${YEARS[0]} to ${YEARS.at(-1)}`,
    subtitle: "Each year's ranks are among the countries rated by every ticked index that has data that year. Shaded bands are the tie ranges of the two coarse indices.",
    label: `Line chart of ${country.name}'s percentile rank on each ticked index by year`,
    x: { label: "Year", format: (v) => String(v) },
    y: { label: "Percentile rank", domain: [0, 100], format: (v) => fmt.int(v) },
    series,
    marks: [{ type: "vline", x: state.year, text: String(state.year) }],
    empty: "No ranks for this country",
  });
}

function drawRanking(scale) {
  const rows = disagreement(scale).slice(0, 10);
  rankBox.replaceChildren(el("h2", { text: `Where the indices disagree most in ${state.year}` }),
    el("p", { class: "small", text: `The largest gap between any two ticked indices, in percentile points, among the ${fmt.int(scale.sample.length)} countries on the common scale.` }),
    listTable({
      caption: `The ten largest gaps in ${state.year}`,
      columns: [
        { label: "Country", get: (r) => r.name },
        { label: "Largest gap", get: (r) => (r.gap > 0 ? pts(r.gap) : "none"), num: true },
        { label: "Ranks higher", get: (r) => (r.gap > 0 ? short(r.high) : "–") },
        { label: "Ranks lower", get: (r) => (r.gap > 0 ? short(r.low) : "–") },
        { label: "Show", get: (r) => button(`Show ${r.name}`, () => { state.country = r.name; state.auto = true; countrySel.value = r.name; update(); countrySel.input.focus(); }, { small: true }) },
      ],
      rows,
    }));
}

function drawParts(country, scale) {
  const y = scale.yearIndex;
  const groups = [["electoral", "Electoral (the electoral democracy index itself)"], ["liberal", "Liberal"], ["partip", "Participatory"], ["delib", "Deliberative"], ["egal", "Egalitarian"]];
  const rows = [];
  for (const [g, label] of groups) for (const [key, p] of Object.entries(PARTS)) {
    if (p.group !== g) continue;
    const v = country.v[key][y];
    const sorted = scale.leafSorted[key];
    let rank = "–";
    if (v != null && sorted.length && scale.sample.includes(country)) {
      const below = sorted.filter((x) => x < v - 1e-9).length, tie = sorted.filter((x) => Math.abs(x - v) <= 1e-9).length;
      rank = pr({ lo: (100 * below) / sorted.length, hi: (100 * (below + tie)) / sorted.length });
    }
    rows.push({ principle: label, name: `${p.component ? "Component: " : ""}${p.label}`, tag: p.tag, v, rank });
  }
  partsBox.replaceChildren(listTable({
    caption: `V-Dem's parts for ${country.name} in ${state.year}, as named in the V-Dem Codebook v16 (0 to 1; percentile among the countries on the common scale)`,
    columns: [
      { label: "Part", get: (r) => r.name },
      { label: "Principle", get: (r) => r.principle },
      { label: "Variable", get: (r) => r.tag },
      { label: "Value", get: (r) => (r.v == null ? "no value" : fmt.num(r.v, 3)), num: true },
      { label: "Percentile", get: (r) => r.rank, num: true },
    ],
    rows,
  }));
}

setTimeout(update, 0);
