// Day 94: Apportionment Paradoxes. Interface.
import { $, el, fmt, mount, select, textArea, button, stat, note, chart, debounce, nextFrame } from "../kit/kit.js";
import { DATA } from "./data.js";
import {
  LIMITS, METHODS, GROWTH_STEPS, parseStates, quotas, quotaCheck, apportion, feasibility, alabamaScan,
  populationSearchStep, populationPairs, newStatesCheck,
} from "./logic.js";

mount();

/* ---------- presets ---------- */
const byPop = (rows, col) => [...rows].sort((a, b) => b[col] - a[col]);
const indiaRows = (filter, col, laterCol) => byPop(DATA.india.units.filter(filter), col)
  .map((u) => [u[0], u[col], laterCol ? u[laterCol] : null, u[3]]);
const toCSV = (rows, withLater) => [withLater ? "name,population,later,current" : "name,population,current",
  ...rows.map((r) => [r[0], r[1], ...(withLater ? [r[2]] : []), r[3]].join(","))].join("\n");
const census = (y) => `Census of India ${y === 1971 ? "1971, as recast to the 2011 boundaries in" : "2011,"} Table A-02`;
const PRESETS = [
  {
    id: "in1971", label: "Lok Sabha: 28 states, 1971 census (the frozen base)", seats: 530, minimum: 1,
    text: toCSV(indiaRows((u) => u[4] === "state", 1, 2), true), india: true,
    about: `The 28 states of the 2011 census and the 530 seats they hold in the House of the People. Article 81(3) and Article 82 of the Constitution, as amended in 2001, base the states' shares of seats on the 1971 census until the figures of the first census taken after 2026 are published. Population: ${census(1971)}; later: the 2011 census, for comparing the two; current: the seats each state holds under the 2008 schedule of the Representation of the People Act, 1950.`,
  },
  {
    id: "in2011", label: "Lok Sabha: 28 states, 2011 census", seats: 530, minimum: 1,
    text: toCSV(indiaRows((u) => u[4] === "state", 2), false), india: true,
    about: `The same 28 states and 530 seats, shared by the 2011 census (${census(2011)}). This is arithmetic, not a forecast: under the Constitution as it stands, the states' shares stay on the 1971 census until the figures of the first census taken after 2026 are published. A Bill of 2026 that would have let Parliament choose the census was not passed (see "The Indian figures" below).`,
  },
  {
    id: "inall", label: "Lok Sabha: all 35 states and union territories, 2011 census", seats: 543, minimum: 1,
    text: toCSV(indiaRows(() => true, 2), false), india: true,
    about: `All 543 elected seats shared among the 28 states and 7 union territories of 2011 by population alone, with at least one seat each. A simplification: the Constitution sets the union territories' seats by law (Article 81(1)(b)) and exempts states of up to six million people from strict proportionality (the proviso to Article 81(2)). ${census(2011)}.`,
  },
  {
    id: "us", label: "US House: 50 states, 2020 census", seats: 435, minimum: 1,
    text: toCSV(byPop(DATA.usa.states, 1).map((s) => [s[0], s[1], null, s[2]]), false),
    about: "The apportionment population of each state in the 2020 census (residents plus federal employees overseas and their dependants) and the 435 seats the Census Bureau apportioned by the method of equal proportions (Huntington-Hill), as Title 2 of the US Code requires, with at least one seat each (Article I, section 2 of the Constitution). US Census Bureau, public domain.",
  },
  {
    id: "abc", label: "Three states: 6, 6 and 2", seats: 10, minimum: 0,
    text: "name,population\nA,6\nB,6\nC,2",
    about: "A made-up example. With 10 seats Hamilton's method gives C two seats; with 11 it gives C one. The Alabama panel below shows it; press \"Set it to 11\" there to see C lose its seat.",
  },
];

/* ---------- state ---------- */
const state = { preset: "in1971", job: 0, problem: null };

/* ---------- controls ---------- */
const aboutBox = el("div", { class: "d94-about" });
const listBox = textArea({
  label: "States (CSV)", rows: 10, mono: true,
  hint: "One state per line: name, population. Optional columns: later (a second population, to compare two censuses) and current (the seats each holds now). Populations are whole numbers.",
  onInput: debounce(() => { state.preset = null; showAbout(); recompute(); }, 350),
});
listBox.input.wrap = "off";
listBox.input.maxLength = LIMITS.text + 1;
listBox.input.setAttribute("aria-describedby", "d94-list-msg");
const listMsg = el("div", { id: "d94-list-msg", class: "d94-msgs", "aria-live": "polite" });

const seatsInput = el("input", { type: "number", id: "d94-seats", min: 1, max: LIMITS.seats, step: 1, value: 530, inputmode: "numeric", "aria-describedby": "d94-seats-msg" });
const seatsMsg = el("div", { id: "d94-seats-msg", class: "d94-msg", "aria-live": "polite" });
seatsInput.addEventListener("input", debounce(() => recompute(), 300));
const minSel = select({
  label: "Seats every state gets at least", value: "1",
  options: Array.from({ length: LIMITS.minimum + 1 }, (_, k) => ({ value: String(k), label: k === 0 ? "None" : String(k) })),
  hint: "Adams, Dean and Huntington-Hill give every state one seat anyway.",
  onChange: () => recompute(),
});
const format = el("details", { class: "d94-format" }, el("summary", { text: "The CSV format" }),
  el("div", { class: "small" },
    el("p", { text: "The first line may name the columns: name, population, later, current. Without it the columns are read in that order. Names may be up to 60 characters, populations whole numbers from 1 to 10 billion, and up to 100 states. A name containing a comma goes in double quotes; thousands separators inside quotes are allowed." }),
    el("pre", { class: "d94-pre", text: "name,population,later,current\nNorth,5200000,5600000,8\nSouth,3100000,3300000,5\n\"East, upper\",900000,1000000,2" })));

const controls = el("div", { class: "controls" },
  el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Examples" })),
    el("div", { class: "d94-examples", role: "group", "aria-label": "Examples" }, PRESETS.map((p) => button(p.label, () => loadPreset(p), { small: true })))),
  aboutBox,
  listBox.el, listMsg,
  el("div", { class: "field" }, el("div", { class: "lab" }, el("label", { for: "d94-seats", text: "Seats in the house" })), seatsInput, seatsMsg,
    el("div", { class: "hint", text: `A whole number from 1 to ${fmt.int(LIMITS.seats)}.` })),
  minSel.el, format);

/* ---------- results ---------- */
const sStates = stat("States");
const sPeople = stat("People");
const sPerSeat = stat("People per seat");
const sOutside = stat("Methods that break quota");
const status = el("p", { class: "sr-only", role: "status" });
const notes = el("div", { class: "d94-stack" });
const tableBox = el("div", { class: "d94-table-box", id: "d94-seats-table" });
const quotaBox = el("div", { class: "d94-stack", id: "d94-quota" });
const chartBox = el("div");
const out = el("div", { class: "out" }, el("div", { class: "stats" }, sStates.el, sPeople.el, sPerSeat.el, sOutside.el), status, notes, quotaBox, chartBox);
const tablePanel = el("section", { class: "d94-part", id: "d94-seats-part", "aria-labelledby": "d94-h-seats" },
  el("h2", { id: "d94-h-seats", text: "Seats by method" }), tableBox);

/* ---------- paradoxes ---------- */
const parts = {
  alabama: el("div", { class: "d94-stack" }),
  population: el("div", { class: "d94-stack" }),
  newstates: el("div", { class: "d94-stack" }),
};
const progress = el("p", { class: "small muted d94-progress", "aria-live": "polite" });
const paradoxPanel = el("section", { class: "d94-part", id: "d94-paradoxes", "aria-labelledby": "d94-h-par" },
  el("h2", { id: "d94-h-par", text: "The paradoxes, searched in your numbers" }),
  el("p", { class: "small", text: "Hamilton's method is searched; the five divisor methods cannot show any of these paradoxes, for the reasons given under each." }),
  progress,
  el("div", { class: "d94-par-grid" },
    el("div", { class: "panel" }, el("h3", { text: "Alabama paradox: more seats, fewer for one state" }), parts.alabama),
    el("div", { class: "panel" }, el("h3", { text: "Population paradox: grow faster, lose a seat" }), parts.population),
    el("div", { class: "panel" }, el("h3", { text: "New-states paradox: a newcomer moves others' seats" }), parts.newstates)));

const jump = el("nav", { class: "row d94-jump", "aria-label": "Jump to a part of the tool" },
  el("span", { class: "small muted", text: "Jump to:" }),
  [["#d94-seats-part", "seats by method"], ["#d94-quota", "quota rule"], ["#d94-paradoxes", "paradoxes"]].map(([href, text]) => el("a", { href, class: "small", text })));

$("#app").append(jump, el("div", { class: "tool-grid wide-controls" }, controls, out), tablePanel, paradoxPanel);
const plot = chart(chartBox, { series: [], height: 320 });

/* ---------- loading ---------- */
function loadPreset(p) {
  state.preset = p.id;
  listBox.value = p.text;
  seatsInput.value = String(p.seats);
  minSel.value = String(p.minimum);
  showAbout();
  recompute();
}
function showAbout() {
  const p = PRESETS.find((x) => x.id === state.preset);
  aboutBox.replaceChildren(...(p ? [el("p", { text: p.about }), p.india ? el("p", { class: "small muted" }, "Sources: ",
    el("a", { href: DATA.india.url, text: "Census of India 2011, Table A-02" }), "; ",
    el("a", { href: DATA.india.seatsUrl, text: "Representation of the People Act, 1950, First Schedule" }), `. Retrieved ${fmt.date(DATA.retrieved)}.`)
    : p.id === "us" ? el("p", { class: "small muted" }, "Source: ", el("a", { href: DATA.usa.url, text: "US Census Bureau, 2020 apportionment results" }), `. Retrieved ${fmt.date(DATA.retrieved)}.`) : null].filter(Boolean) : []));
  aboutBox.hidden = !p;
}

/* ---------- reading the inputs ---------- */
function readSeats() {
  const raw = seatsInput.value.trim();
  const v = Number(raw);
  const ok = raw !== "" && Number.isInteger(v) && v >= 1 && v <= LIMITS.seats;
  seatsMsg.textContent = ok ? "" : `Enter a whole number of seats from 1 to ${fmt.int(LIMITS.seats)}.`;
  seatsInput.classList.toggle("invalid", !ok);
  if (ok) seatsInput.removeAttribute("aria-invalid"); else seatsInput.setAttribute("aria-invalid", "true");
  return ok ? v : null;
}

function recompute() {
  const job = ++state.job;
  const text = listBox.value;
  const h = readSeats();
  const m = Number(minSel.value);
  if (text.length > LIMITS.text) {
    showErrors([`The list holds at most ${fmt.int(LIMITS.text)} characters and this text is longer, so it was cut off. Shorten the names or list fewer states.`]);
    return;
  }
  const parsed = parseStates(text);
  if (parsed.errors) { showErrors(parsed.errors); return; }
  listBox.input.classList.remove("invalid");
  listBox.input.removeAttribute("aria-invalid");
  listMsg.replaceChildren(...parsed.warnings.map((w) => note("warn", w)));
  if (h == null) {
    ++state.job;
    status.textContent = "Enter the number of seats.";
    notes.replaceChildren(note("warn", "The results below are for the last number of seats that could be read."));
    return;
  }
  const states = parsed.states;
  const pops = states.map((s) => s.pop);
  const problem = { states, pops, h, m, qs: quotas(pops, h), results: [] };
  state.problem = problem;
  // One method per task, so a 10,000-seat house never blocks the page.
  let k = 0;
  const step = () => {
    if (job !== state.job) return;
    const method = METHODS[k];
    const why = feasibility(method.key, pops.length, h, m);
    if (why) problem.results.push({ method, error: why });
    else {
      const r = apportion(method.key, pops, h, m);
      problem.results.push({ method, seats: r.seats, tie: r.tie, outside: quotaCheck(r.seats, problem.qs, m) });
    }
    if (++k < METHODS.length) { setTimeout(step, 0); return; }
    // Drawing and searching each get tasks of their own, so no single task blocks the page for long.
    setTimeout(() => { if (job !== state.job) return; draw(problem); setTimeout(() => { if (job === state.job) { drawChart(problem); setTimeout(() => searchParadoxes(problem, job), 0); } }, 0); }, 0);
  };
  step();
}

function showErrors(errors) {
  ++state.job;
  listBox.input.classList.add("invalid");
  listBox.input.setAttribute("aria-invalid", "true");
  const shown = errors.slice(0, 5);
  listMsg.replaceChildren(note("bad", el("strong", { text: errors.length === 1 ? "One thing to fix. " : `${errors.length} things to fix${errors.length > 5 ? "; the first five" : ""}. ` }),
    el("ul", {}, shown.map((t) => el("li", { text: t }))),
    state.problem ? el("p", { class: "small", text: "The results show the last list that could be read." }) : null));
  status.textContent = "The list of states needs fixing; see the message under it.";
}

/* ---------- drawing ---------- */
const nameOf = (p, i) => p.states[i].name;
const listNames = (names) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const seatsWord = (n) => `${fmt.int(n)} ${n === 1 ? "seat" : "seats"}`;

// At most six names, then "and N more".
const someNames = (names, k = 6) => (names.length <= k ? listNames(names) : `${names.slice(0, k).join(", ")} and ${fmt.int(names.length - k)} more`);

function draw(p) {
  const total = p.pops.reduce((s, v) => s + v, 0);
  sStates.set(fmt.int(p.states.length), p.m ? `at least ${seatsWord(p.m)} each` : "no minimum");
  sPeople.set(fmt.compact(total), fmt.int(total));
  sPerSeat.set(fmt.compact(total / p.h), `${fmt.int(p.h)} seats`);
  const computed = p.results.filter((r) => r.seats);
  const broke = computed.filter((r) => r.outside.some((o) => !o.byMinimum));
  if (!computed.length) sOutside.set("–", "no method can share these seats; see the messages");
  else sOutside.set(`${broke.length} of ${computed.length}`, broke.length ? broke.map((r) => r.method.short).join(", ")
    : computed.length < p.results.length ? "every method that could share the seats keeps to quota" : "every method keeps to quota here");

  const msgs = [];
  for (const r of p.results) {
    if (r.error) msgs.push(note("warn", `${r.method.short}: ${r.error}`));
    else if (r.tie) msgs.push(note("warn", `${r.method.short}: ${someNames(r.tie.states.map((i) => nameOf(p, i)))} tie for the last ${r.tie.seats === 1 ? "seat" : `${fmt.int(r.tie.seats)} seats`}. The tool gives ${r.tie.seats === 1 ? "it" : "them"} in the order the states are listed; the law would need a tie rule.`));
  }
  const current = p.states.every((s) => s.current != null);
  if (current) {
    const cur = p.states.reduce((s, x) => s + x.current, 0);
    if (cur !== p.h) msgs.push(note("", `The current seats add up to ${fmt.int(cur)}, not ${fmt.int(p.h)}, so the comparison with them is between houses of different sizes.`));
    const hh = p.results.find((r) => r.method.key === "hh");
    if (state.preset === "us" && hh?.seats && hh.seats.every((a, i) => a === p.states[i].current)) msgs.push(note("good", "Huntington-Hill gives every state exactly the seats the Census Bureau apportioned in 2020."));
  }
  notes.replaceChildren(...msgs);

  drawTable(p, current);
  drawQuota(p);
  status.textContent = !computed.length
    ? `No method can share ${fmt.int(p.h)} seats among ${p.states.length} states with these rules; see the messages.`
    : `${fmt.int(p.h)} seats shared among ${p.states.length} states. ${broke.length ? `${listNames(broke.map((r) => r.method.short))} ${broke.length === 1 ? "breaks" : "break"} the quota rule.` : computed.length < p.results.length ? "Every method that could share them keeps to quota." : "Every method keeps to quota."}`;
}

function drawTable(p, current) {
  const cols = p.results;
  const head = el("tr", {}, el("th", { scope: "col", text: "State" }), el("th", { scope: "col", class: "num", text: "Population" }), el("th", { scope: "col", class: "num", text: "Quota" }),
    cols.map((r) => el("th", { scope: "col", class: "num", text: r.method.short })), current ? el("th", { scope: "col", class: "num", text: "Seats now" }) : null);
  const outsideOf = cols.map((r) => new Map((r.outside || []).map((o) => [o.i, o])));
  const body = p.states.map((s, i) => el("tr", {},
    el("th", { scope: "row", text: s.name }),
    el("td", { class: "num", "data-label": "Population", text: fmt.int(s.pop) }),
    el("td", { class: "num", "data-label": "Quota", text: fmt.num(p.qs[i].value, 2) }),
    cols.map((r, k) => {
      if (!r.seats) return el("td", { class: "num", "data-label": r.method.short, text: "–" });
      const o = outsideOf[k].get(i);
      return el("td", { class: `num${o ? " d94-out" : ""}`, "data-label": r.method.short }, fmt.int(r.seats[i]), o ? el("span", { class: "d94-tag", text: o.byMinimum ? " minimum" : ` ${o.side} quota` }) : null);
    }),
    current ? el("td", { class: "num", "data-label": "Seats now", text: fmt.int(s.current) }) : null));
  const foot = [
    el("tr", { class: "d94-sum" }, el("th", { scope: "row", text: "States outside quota" }), el("td", { class: "num", "data-label": "Population", text: "" }), el("td", { class: "num", "data-label": "Quota", text: "" }),
      cols.map((r) => el("td", { class: "num", "data-label": r.method.short, text: r.outside ? fmt.int(r.outside.filter((o) => !o.byMinimum).length) : "–" })), current ? el("td", { class: "num", "data-label": "Seats now", text: "" }) : null),
  ];
  if (current) {
    foot.push(el("tr", { class: "d94-sum" }, el("th", { scope: "row", text: "Seats that differ from seats now" }), el("td", { class: "num", "data-label": "Population", text: "" }), el("td", { class: "num", "data-label": "Quota", text: "" }),
      cols.map((r) => el("td", { class: "num", "data-label": r.method.short, text: r.seats ? fmt.int(r.seats.reduce((s, a, i) => s + Math.max(0, a - p.states[i].current), 0)) : "–" })),
      el("td", { class: "num", "data-label": "Seats now", text: "" })));
  }
  const table = el("table", { class: "tbl d94-rt" },
    el("caption", { text: `Seats for each state under each method, with ${fmt.int(p.h)} seats. The quota is the state's exact share, seats × population ÷ total population.${current ? " \"Seats that differ\" counts the seats a method gives to states above what they hold now." : ""}` }),
    el("thead", {}, head), el("tbody", {}, body, foot));
  tableBox.replaceChildren(table);
  fitTable();
}
// The table turns into a list whenever it is wider than its box, however wide the screen.
function fitTable() {
  const t = tableBox.querySelector("table");
  if (!t) return;
  t.classList.remove("d94-stacked");
  if (t.scrollWidth > tableBox.clientWidth + 1) t.classList.add("d94-stacked");
}
if (typeof ResizeObserver !== "undefined") new ResizeObserver(nextFrame(fitTable)).observe(tableBox);

function drawQuota(p) {
  const items = p.results.map((r) => {
    if (!r.seats) return el("li", { text: `${r.method.short}: not computed (${r.error})` });
    const real = r.outside.filter((o) => !o.byMinimum);
    const forced = r.outside.filter((o) => o.byMinimum);
    const text = real.length
      ? `${r.method.short}: ${real.slice(0, 6).map((o) => `${nameOf(p, o.i)} gets ${fmt.int(o.seats)}, ${o.side} its ${o.side === "above" ? "upper" : "lower"} quota of ${fmt.int(o.bound)}`).join("; ")}${real.length > 6 ? `; and ${real.length - 6} more` : ""}.`
      : `${r.method.short}: every state gets its quota rounded down or up.`;
    return el("li", { text: text + (forced.length ? ` ${forced.length === 1 ? "One state gets" : `${forced.length} states get`} the minimum of ${seatsWord(p.m)}, more than ${forced.length === 1 ? "its quota" : "their quotas"} rounded up; that is the minimum's doing, not the method's.` : "") });
  });
  quotaBox.replaceChildren(el("h3", { text: "The quota rule" }),
    el("p", { class: "small", text: "A state keeps to quota if its seats are its quota rounded down or rounded up. Without a minimum, Hamilton's method always keeps every state to quota; no divisor method always does (Balinski and Young)." }),
    el("ul", { class: "d94-list small" }, items));
}

function drawChart(p) {
  const series = p.results.filter((r) => r.seats).map((r, k) => ({
    name: r.method.short, type: "scatter", color: k, r: 3.5,
    data: p.states.map((s, i) => ({ x: s.pop, y: r.seats[i] - p.qs[i].value, label: `${s.name}, ${r.method.short}: ${seatsWord(r.seats[i])}, quota ${fmt.num(p.qs[i].value, 2)}` })),
  }));
  plot.update({
    title: "Seats minus quota, by state and method",
    subtitle: "Above zero a state gets more than its exact share. A method that favours large states puts their dots high on the right. Where methods agree their dots coincide; the table below lists every value.",
    label: "Scatter plot of each state's seats minus its quota against its population, one colour per method",
    hover: "point",
    x: { label: "Population (log scale)", type: "log", format: (v) => fmt.compact(v) },
    y: { label: "Seats minus quota", format: (v) => fmt.signed(v, 1) },
    series,
    marks: series.length ? [{ type: "hline", y: 0 }] : [],
    empty: "No method can share these seats",
  });
}

/* ---------- paradox searches, in slices ---------- */
function searchParadoxes(p, job) {
  const live = () => job === state.job;
  const n = p.pops.length;
  const ham = p.results[0];
  for (const box of Object.values(parts)) box.replaceChildren(el("p", { class: "small muted", text: "Searching…" }));
  if (!ham.seats) {
    for (const box of Object.values(parts)) box.replaceChildren(el("p", { class: "small", text: `Hamilton's method cannot share these seats: ${ham.error}` }));
    progress.textContent = "";
    return;
  }
  // 1. Alabama: every house size from the smallest possible to twice this one.
  const lo = Math.max(1, n * p.m, n > 0 ? 1 : 0), hi = Math.min(LIMITS.seats, Math.max(2 * p.h, p.h + 50));
  const hits = [];
  let at = lo, carry = null;
  const alabama = () => {
    if (!live()) return;
    const t0 = performance.now();
    while (at < hi && performance.now() - t0 < 25) {
      const to = Math.min(hi, at + 20);
      const r = alabamaScan(p.pops, p.m, at, to, carry);
      hits.push(...r.hits);
      carry = r.last;
      at = to;
    }
    progress.textContent = `Searching house sizes ${fmt.int(lo)} to ${fmt.int(hi)} for the Alabama paradox: ${fmt.int(at - lo)} of ${fmt.int(hi - lo)} done…`;
    if (at < hi) { setTimeout(alabama, 0); return; }
    showAlabama(p, hits, lo, hi);
    setTimeout(census, 0);
  };
  // 2a. Two censuses, if every state has a later population: one method per task.
  const later = p.states.every((x) => x.later != null) ? p.states.map((x) => x.later) : null;
  const censusLines = [];
  let mi = 0;
  const census = () => {
    if (!live()) return;
    if (later && mi < p.results.length) {
      const r = p.results[mi++];
      if (r.seats) censusLines.push({ method: r.method, pairs: populationPairs(p.pops, later, r.seats, apportion(r.method.key, later, p.h, p.m).seats) });
      progress.textContent = "Comparing the two censuses…";
      setTimeout(census, 0);
      return;
    }
    setTimeout(population, 0);
  };
  // 2b. Population: one state grows by 0.5%, 1%, ... 30% until an example turns up, one growing state per step. The
  // search stops at the first strict example, in the order of growth, growing state, losing state and gaining state;
  // without one, it finishes the growth step and shows its first example.
  let s = 0, k = 0, done = false;
  const found = [];
  const population = () => {
    if (!live()) return;
    const t0 = performance.now();
    while (!done && performance.now() - t0 < 25) {
      found.push(...populationSearchStep(p.pops, p.h, p.m, GROWTH_STEPS[s], ham.seats, [k]));
      if (found.some((f) => f.strict)) done = true;
      else if (++k >= n) { k = 0; if (found.length || ++s >= GROWTH_STEPS.length) done = true; }
    }
    progress.textContent = `Searching for the population paradox: growth of ${fmt.pct(GROWTH_STEPS[Math.min(s, GROWTH_STEPS.length - 1)], 1)} tried…`;
    if (!done) { setTimeout(population, 0); return; }
    showPopulation(p, found, later ? censusLines : null);
    setTimeout(newStates, 0);
  };
  // 3. New states: take each state out with its seats.
  const newStates = () => {
    if (!live()) return;
    showNewStates(p, newStatesCheck("hamilton", p.pops, p.h, p.m, ham.seats));
    progress.textContent = "Search finished.";
  };
  alabama();
}

function showAlabama(p, hits, lo, hi) {
  const box = parts.alabama;
  const nearest = [...hits].sort((a, b) => Math.abs(a.h + 0.5 - p.h) - Math.abs(b.h + 0.5 - p.h) || a.h - b.h);
  const kids = [];
  if (!hits.length) kids.push(el("p", { text: `Hamilton's method: no state loses a seat when the house grows, at any size from ${fmt.int(lo)} to ${fmt.int(hi)} seats.` }));
  else {
    const x = nearest[0];
    const who = listNames(x.losers.map((i) => `${nameOf(p, i)} goes from ${fmt.int(x.before[i])} to ${fmt.int(x.after[i])}`));
    kids.push(el("p", {}, el("strong", { text: `Found at ${fmt.int(hits.length)} house ${hits.length === 1 ? "size" : "sizes"} between ${fmt.int(lo)} and ${fmt.int(hi)}. ` }),
      `Nearest to your ${fmt.int(p.h)} seats: from ${fmt.int(x.h)} to ${fmt.int(x.h + 1)} seats, ${who} under Hamilton's method.`));
    kids.push(el("div", { class: "row" }, button(`Set the house to ${fmt.int(x.h)} seats`, () => { seatsInput.value = String(x.h); recompute(); seatsInput.focus(); }, { small: true }),
      button(`Set it to ${fmt.int(x.h + 1)}`, () => { seatsInput.value = String(x.h + 1); recompute(); seatsInput.focus(); }, { small: true })));
    if (hits.length > 1) kids.push(el("details", { class: "d94-more" }, el("summary", { text: `The ${Math.min(12, hits.length)} nearest` }),
      el("ul", { class: "d94-list small" }, nearest.slice(0, 12).map((y) => el("li", { text: `${fmt.int(y.h)} to ${fmt.int(y.h + 1)} seats: ${listNames(y.losers.map((i) => `${nameOf(p, i)} ${fmt.int(y.before[i])} to ${fmt.int(y.after[i])}`))}` })))));
  }
  kids.push(el("p", { class: "small muted", text: "The divisor methods give seats one at a time in a fixed order of priority, so a larger house can only add seats: they never show it." }));
  box.replaceChildren(...kids);
}

function showPopulation(p, found, censusLines) {
  const box = parts.population;
  const kids = [];
  // Two censuses, if the list has them.
  if (censusLines) {
    const lines = censusLines.map(({ method, pairs }) => (pairs.length
      ? `${method.short}: ${pairs.slice(0, 3).map((x) => `${nameOf(p, x.i)} grew ${fmt.pct(x.gi - 1, 1)} and loses a seat while ${nameOf(p, x.j)} grew ${fmt.pct(x.gj - 1, 1)} and gains one`).join("; ")}${pairs.length > 3 ? `; and ${pairs.length - 3} more` : ""}.`
      : `${method.short}: none.`));
    kids.push(el("p", {}, el("strong", { text: "Between the population and later columns, " }), `with ${fmt.int(p.h)} seats, a state that grew faster losing a seat to one that grew more slowly:`),
      el("ul", { class: "d94-list small" }, lines.map((t) => el("li", { text: t }))));
  }
  const ex = found.find((f) => f.strict) || found[0];
  if (!ex) kids.push(el("p", { text: `Hamilton's method, searched: letting any one state grow by 0.5% to 30% never moved a seat between two other states here. That does not prove no example exists.` }));
  else {
    const pct = (i) => (ex.pops[i] - p.pops[i]) / p.pops[i];
    kids.push(el("p", {}, el("strong", { text: "Found, with Hamilton's method. " }),
      `Let ${nameOf(p, ex.k)} grow by ${fmt.pct(ex.t, 1)}${ex.strict ? ` and ${nameOf(p, ex.i)} by ${fmt.int(ex.add)} ${ex.add === 1 ? "person" : "people"} (${fmt.sig(pct(ex.i) * 100, 2)}%)` : ""}, everyone else unchanged. ${nameOf(p, ex.i)} goes from ${fmt.int(ex.before[ex.i])} to ${fmt.int(ex.after[ex.i])} seats and ${nameOf(p, ex.j)} from ${fmt.int(ex.before[ex.j])} to ${fmt.int(ex.after[ex.j])}: ${ex.strict ? `${nameOf(p, ex.i)} grew and ${nameOf(p, ex.j)} did not, yet the seat moved from ${nameOf(p, ex.i)} to ${nameOf(p, ex.j)}.` : `neither of them changed, yet a seat moved between them.`}`));
  }
  kids.push(el("p", { class: "small muted", text: "Divisor methods are exactly the methods that never do this (Balinski and Young's Theorem 4.3), so for them there is nothing to find." }));
  box.replaceChildren(...kids);
}

function showNewStates(p, list) {
  const box = parts.newstates;
  const ham = p.results[0];
  const kids = [];
  if (!list.length) kids.push(el("p", { text: "Hamilton's method: taking out any one state with its seats leaves every other state's seats as they were. Here no newcomer would move anyone else's seats." }));
  else {
    const x = list[0];
    const moves = listNames(x.moves.map((m) => `${nameOf(p, m.i)} ${fmt.int(m.without)} without it, ${fmt.int(m.with)} with it`));
    kids.push(el("p", {}, el("strong", { text: `Found for ${fmt.int(list.length)} of ${fmt.int(p.states.length)} states, with Hamilton's method. ` }),
      `Take out ${nameOf(p, x.k)} with its ${seatsWord(ham.seats[x.k])} and share the other ${fmt.int(p.h - ham.seats[x.k])} among the rest: ${moves}. So adding ${nameOf(p, x.k)} with exactly its own seats moves seats between states that did not change.`));
    if (list.length > 1) kids.push(el("p", { class: "small", text: `The same happens with ${listNames(list.slice(1, 7).map((y) => nameOf(p, y.k)))}${list.length > 7 ? ` and ${list.length - 7} more` : ""}.` }));
  }
  kids.push(el("p", { class: "small muted", text: "Every divisor method is uniform: any part of its answer is its answer for that part alone, so a newcomer with its own seats never moves anyone else's." }));
  box.replaceChildren(...kids);
}

loadPreset(PRESETS[0]);
