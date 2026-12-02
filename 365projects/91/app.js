// Day 91: Strategic Voting and Spoiler Effect. Interface.
import { $, el, svgEl, fmt, mount, select, slider, textArea, button, stat, note, debounce, nextFrame } from "../kit/kit.js";
import { LETTERS, LIMITS, RULES, parseProfile, formatProfile, analyse, manipulationSearch, lineProfile } from "./logic.js";

mount();

/* ---------- examples ---------- */
const EXAMPLES = [
  {
    label: "Splitting the vote", n: 3,
    about: "A made-up profile. A stands alone on one side; B and C share the other, and C's voters all rank B second. Under plurality B and C split the votes of the majority that prefers either of them to A.",
    text: "45: A > B > C\n40: B > C > A\n15: C > B > A",
  },
  {
    label: "The centre squeeze", n: 3,
    about: "A made-up profile (day 89's). B, in the centre, beats both rivals head to head but has the fewest first preferences, so the runoffs eliminate B; A, who cannot win, decides between B and C by standing.",
    text: "35: A > B > C\n33: C > B > A\n32: B > C > A",
  },
  {
    label: "Burying under Borda", n: 4,
    about: "From Pacuit's entry on voting methods in the Stanford Encyclopedia of Philosophy (section 4.1). Five single voters. The third, who ranks A first and C second, can make A the Borda winner by moving C down.",
    text: "1: C > D > B > A\n1: B > A > C > D\n1: A > C > B > D\n1: A > C > D > B\n1: D > C > A > B",
  },
  {
    label: "A majority cycle", n: 3,
    about: "A made-up profile in which majorities go round in a circle: A beats B 6 to 3, B beats C 7 to 2 and C beats A 5 to 4. With no Condorcet winner, even Schulze has a spoiler.",
    text: "4: A > B > C\n3: B > C > A\n2: C > A > B",
  },
];
const LINE_DEFAULT = [20, 46, 74, 90];

/* ---------- state ---------- */
const state = { n: 3, about: EXAMPLES[0].about, last: null, focus: "plurality", job: 0, results: {} };

/* ---------- controls ---------- */
const exampleRow = el("div", { class: "row d91-examples", role: "group", "aria-label": "Example profiles" },
  EXAMPLES.map((ex) => button(ex.label, () => loadExample(ex), { small: true })));
const aboutLine = el("p", { class: "small muted d91-about" });
const nSel = select({
  label: "Candidates", value: "3", options: [3, 4].map((v) => ({ value: String(v), label: `${v}: ${LETTERS.slice(0, v).split("").join(", ")}` })),
  hint: "Changing the number keeps every voter: a dropped candidate is struck off each ballot, a new one goes at the bottom.",
  onChange: (v) => resize(Number(v)),
});
const profileBox = textArea({
  label: "Sincere ballots", rows: 6, mono: true,
  hint: `One line per group of voters with the same ranking: how many, a colon, then the candidates from first to last. Example: 12: B > A > C. Up to ${LIMITS.voters.toLocaleString("en-GB")} voters and ${LIMITS.lines} lines.`,
  onInput: debounce(() => { state.about = ""; update(); }, 300),
});
profileBox.input.setAttribute("aria-describedby", "d91-profile-msg");
profileBox.input.maxLength = LIMITS.text + 1;
const profileMsg = el("div", { id: "d91-profile-msg", class: "d91-msg", "aria-live": "polite" });

const lineSliders = LETTERS.split("").map((L, c) => slider({
  label: `${L} stands at`, min: 0, max: 100, step: 2, value: LINE_DEFAULT[c],
  onInput: () => lineChanged(),
}));
const lineMsg = el("div", { class: "d91-msg", "aria-live": "polite" });
const lineSvg = svgEl("svg", { viewBox: "0 0 320 74", class: "d91-line", role: "img" });
const lineBtn = button("Make ballots from the line", () => applyLine(true), { small: true, primary: true });
const linePanel = el("div", { class: "panel d91-gen" },
  el("h2", { text: "Or place the candidates on a line" }),
  el("p", { class: "small muted", text: "100 voters stand evenly spread from 0 to 100, and each ranks the candidates from nearest to furthest. Moving a slider replaces the ballots above." }),
  lineSvg, lineSliders.map((s) => s.el), lineMsg, el("div", { class: "row" }, lineBtn));

const controls = el("div", { class: "controls" },
  el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Examples" })), exampleRow),
  aboutLine, nSel.el, profileBox.el, profileMsg, linePanel);

/* ---------- outputs ---------- */
const sVoters = stat("Voters");
const sCondorcet = stat("Condorcet winner");
const sSpoil = stat("Rules with a spoiler");
const sGame = stat("Rules one group can game");
const status = el("p", { class: "sr-only", role: "status" });
const searchStatus = el("p", { class: "sr-only", role: "status" });
const summary = el("p", { class: "d91-summary" });
const progress = el("p", { class: "small muted d91-progress" });
const tableBox = el("div", { class: "d91-rt-box" });
const focusSel = select({ label: "Look closer at", value: "plurality", options: RULES.map((r) => ({ value: r.key, label: r.label })), onChange: (v) => { state.focus = v; drawDetail(); } });
const detailBox = el("div", { class: "d91-detail", id: "d91-detail" });
const h2hBox = el("div", { class: "d91-details" });
const out = el("div", { class: "out", id: "d91-results" },
  el("div", { class: "stats" }, sVoters.el, sCondorcet.el, sSpoil.el, sGame.el), status, searchStatus, summary, tableBox, progress,
  el("div", { class: "d91-focus" }, focusSel.el), detailBox, h2hBox);

const jump = el("nav", { class: "row d91-jump", "aria-label": "Jump to a part of the tool" },
  el("span", { class: "small muted", text: "Jump to:" }),
  [["#d91-results", "the results"], ["#d91-detail", "one rule in detail"]].map(([href, text]) => el("a", { href, class: "small", text })));

$("#app").append(jump, el("div", { class: "tool-grid wide-controls" }, controls, out));

/* ---------- words ---------- */
const name = (c) => LETTERS[c];
const list = (cs) => (cs.length === 1 ? name(cs[0]) : `${cs.slice(0, -1).map(name).join(", ")} and ${name(cs.at(-1))}`);
const result = (w) => (w.length === 1 ? name(w[0]) : `a tie between ${list(w)}`);
const resultShort = (w) => (w.length === 1 ? name(w[0]) : `Tie: ${list(w)}`);
const ranking = (r) => r.map(name).join(" > ");
const voters = (k) => `${fmt.int(k)} ${k === 1 ? "voter" : "voters"}`;
const wouldElect = (rule, w) => `${rule.inSentence} would ${w.length === 1 ? "elect" : "end in"} ${result(w)}`;
// "C would win instead of A", or "the result would be a tie between A and D instead of A".
const insteadOf = (w, old) => `${w.length === 1 ? `${name(w[0])} would win` : `the result would be ${result(w)}`} instead of ${result(old)}`;
// "the 55 voters who rank" or "the 1 voter who ranks".
const whoRank = (k) => `${voters(k)} who ${k === 1 ? "ranks" : "rank"}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// "40 B > C > A and 15 C > B > A"; long lists are cut.
function groups(types, idx) {
  if (!idx.length) return "";
  const parts = idx.slice(0, 5).map((g) => `${fmt.int(types[g].count)} ${ranking(types[g].ranking)}`);
  const more = idx.length > 5 ? `${parts.join(", ")} and ${idx.length - 5} more ${idx.length - 5 === 1 ? "group" : "groups"}` : null;
  return more || (parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
}
// "the 55 voters who prefer B to A (40 B > C > A and 15 C > B > A)"
function effectText(types, e, newer, older) {
  const side = (count, idx, a, b) => (count ? `${count === 1 ? "the 1 voter who prefers" : `the ${fmt.int(count)} voters who prefer`} ${result(a)} to ${result(b)} (${groups(types, idx)})` : "no voter");
  return {
    gain: side(e.gainCount, e.gain, newer, older),
    lose: side(e.loseCount, e.lose, older, newer),
    rest: e.neitherCount ? ` ${cap(voters(e.neitherCount))} rank neither result wholly above the other.` : "",
  };
}

/* ---------- loading ---------- */
function loadExample(ex) {
  state.n = ex.n;
  nSel.value = String(ex.n);
  profileBox.value = ex.text;
  state.about = ex.about;
  update();
}

function resize(to) {
  const from = state.n;
  const parsed = parseProfile(profileBox.value, from);
  state.n = to;
  if (parsed.types) {
    const merged = new Map();
    for (const t of parsed.types) {
      const r = t.ranking.filter((c) => c < to);
      for (let c = from; c < to; c++) r.push(c);
      const k = r.join("");
      merged.set(k, { ranking: r, count: (merged.get(k)?.count || 0) + t.count });
    }
    profileBox.value = formatProfile([...merged.values()]);
  }
  state.about = "";
  drawLine();
  update();
}

function positions() { return lineSliders.slice(0, state.n).map((s) => s.value); }
function drawLine() {
  const pos = positions();
  const x = (v) => 14 + (v / 100) * 292;
  // A label goes up a step for every earlier candidate standing close by, so letters never overlap.
  const level = pos.map((p, c) => pos.filter((q, d) => d < c && Math.abs(q - p) < 7).length);
  const top = 30 - 11 * Math.max(0, ...level);
  lineSvg.setAttribute("viewBox", `0 ${top} 320 ${74 - top}`);
  lineSliders.forEach((sl, c) => { sl.el.hidden = c >= state.n; });
  lineSvg.setAttribute("aria-label", `Candidates on a line from 0 to 100: ${pos.map((p, c) => `${name(c)} at ${p}`).join(", ")}.`);
  lineSvg.replaceChildren(
    svgEl("line", { x1: x(0), x2: x(100), y1: 56, y2: 56, stroke: "#8a94a3", "stroke-width": 1.5 }),
    ...[0, 50, 100].map((v) => svgEl("text", { x: x(v), y: 70, "text-anchor": "middle", "font-size": 10, fill: "#4a5568", text: String(v) })),
    ...pos.map((p, c) => svgEl("g", {},
      svgEl("circle", { cx: x(p), cy: 56, r: 5, fill: "#16233b" }),
      svgEl("text", { x: x(p), y: 43 - 11 * level[c], "text-anchor": "middle", "font-size": 13, "font-weight": 700, fill: "#16233b", text: name(c) }))));
}
const lineChanged = debounce(() => applyLine(false), 120);
function applyLine(fromButton) {
  drawLine();
  const g = lineProfile(positions(), 100);
  if (g.error) { lineMsg.replaceChildren(note("bad", g.error)); return; }
  lineMsg.replaceChildren();
  profileBox.value = formatProfile(g.types);
  state.about = `Voters on a line: ${positions().map((p, c) => `${name(c)} at ${p}`).join(", ")}; 100 voters spread evenly from 0 to 100.`;
  update();
  if (fromButton) lineBtn.focus();
}

/* ---------- counting ---------- */
function update() {
  aboutLine.textContent = state.about;
  aboutLine.hidden = !state.about;
  const parsed = parseProfile(profileBox.value, state.n);
  profileBox.input.classList.toggle("invalid", Boolean(parsed.errors));
  if (parsed.errors) profileBox.input.setAttribute("aria-invalid", "true"); else profileBox.input.removeAttribute("aria-invalid");
  const problems = parsed.errors || [];
  const shown = problems.slice(0, 4);
  profileMsg.replaceChildren(...(problems.length
    ? [note("bad", el("strong", { text: problems.length === 1 ? "One thing to fix. " : `${problems.length} things to fix${problems.length > 4 ? "; the first four" : ""}. ` }), el("ul", {}, shown.map((p) => el("li", { text: p }))))]
    : (parsed.notes || []).map((t) => note("", t))));
  if (parsed.errors) {
    state.job++;
    progress.textContent = "";
    summary.textContent = "Fix the ballots to see the results. What is shown below is from the last profile that could be read.";
    status.textContent = "The ballots need fixing; see the messages under the box.";
    return;
  }
  const a = analyse(parsed.types, state.n);
  state.last = { types: parsed.types, n: state.n, a };
  state.results = {};
  drawSummary();
  drawDetail();
  drawH2H();
  startSearch();
}

/* ---------- the summary ---------- */
function drawSummary() {
  const { types, a } = state.last;
  sVoters.set(fmt.int(a.total), `${types.length} ${types.length === 1 ? "group" : "groups"} of identical ballots`);
  sCondorcet.set(a.condorcet === null ? "None" : name(a.condorcet), a.condorcet === null ? "no candidate beats every other head to head" : "beats every other candidate head to head");
  const spoiled = RULES.filter((r) => a.rules[r.key].spoilers.length);
  sSpoil.set(`${spoiled.length} of 6`, spoiled.length ? spoiled.map((r) => r.label).join(", ") : "no losing candidate changes any result");
  const parts = spoiled.map((r) => {
    const s = a.rules[r.key];
    return `under ${r.inSentence}, ${s.spoilers.map((x) => `${name(x)} (without ${name(x)}, ${insteadOf(s.without[x].winners, s.winners)})`).join(" and ")}`;
  });
  summary.textContent = spoiled.length
    ? `${spoiled.length === 1 ? "One rule has" : `${spoiled.length} rules have`} a spoiler, a losing candidate whose candidacy changes the winner: ${parts.join("; ")}.`
    : "No rule has a spoiler here: under each of the six, striking any losing candidate off every ballot leaves the result as it is.";
  status.textContent = summary.textContent;
  drawTable();
}

function cellGroup(r) {
  const res = state.results[r.key];
  if (!res) return "Searching…";
  const best = res.groups.filter(Boolean).sort((x, y) => x.m - y.m)[0];
  if (!best) return "No";
  const t = state.last.types[best.group];
  const who = `${ranking(t.ranking)} ${t.count === 1 ? "voter" : "voters"}`;
  return best.m === t.count ? `Yes: ${t.count === 1 ? "the 1" : `all ${fmt.int(t.count)}`} ${who}` : `Yes: ${fmt.int(best.m)} of the ${fmt.int(t.count)} ${who}`;
}
function cellCoalition(r) {
  const res = state.results[r.key];
  if (!res) return "Searching…";
  const f = res.coalitions.found;
  return f.length ? `Yes: ${f.map((x) => `the ${whoRank(x.size)} ${name(x.target)} above ${result(x.before)} can elect ${result(x.after)}`).join("; ")}` : "No";
}
function drawTable() {
  const { a } = state.last;
  tableBox.replaceChildren(el("table", { class: "tbl d91-rt" },
    el("caption", { text: "Each rule at a glance" }),
    el("thead", {}, el("tr", {}, ["Rule", "Winner", "Spoilers", "Can one group gain alone?", "Can a coalition gain?"].map((h) => el("th", { scope: "col", text: h })))),
    el("tbody", {}, RULES.map((r) => {
      const s = a.rules[r.key];
      return el("tr", {},
        el("th", { scope: "row", text: r.label }),
        el("td", { "data-label": "Winner", class: "d91-win", text: resultShort(s.winners) }),
        el("td", { "data-label": "Spoilers", text: s.spoilers.length ? s.spoilers.map((x) => `${name(x)} (without ${name(x)}: ${resultShort(s.without[x].winners)})`).join("; ") : "None" }),
        el("td", { "data-label": "One group alone", text: cellGroup(r) }),
        el("td", { "data-label": "A coalition", text: cellCoalition(r) }));
    }))));
}

/* ---------- one rule in detail ---------- */
function drawDetail() {
  if (!state.last) return;
  const { types, a } = state.last;
  const rule = RULES.find((r) => r.key === state.focus);
  const s = a.rules[rule.key];
  const spoilItems = s.without.map((w) => {
    const x = w.candidate;
    if (s.winners.includes(x)) return el("li", { text: `${name(x)} ${s.winners.length === 1 ? "wins" : "is among the tied winners"}, so ${name(x)} cannot be a spoiler. Without ${name(x)}, ${wouldElect(rule, w.winners)}.` });
    if (!w.spoiler) return el("li", { text: `${name(x)} is not a spoiler: without ${name(x)}, ${wouldElect(rule, w.winners)} all the same.` });
    const e = effectText(types, w.effect, w.winners, s.winners);
    return el("li", {}, el("strong", { text: `${name(x)} is a spoiler. ` }),
      `${name(x)} does not win, but without ${name(x)} on the ballot ${wouldElect(rule, w.winners)} instead of ${result(s.winners)}. ${name(x)}'s candidacy costs ${e.gain}, and helps ${e.lose}.${e.rest}`);
  });
  const res = state.results[rule.key];
  let lies;
  if (!res) lies = [el("p", { class: "small muted", text: "Searching…" })];
  else {
    const found = res.groups.filter(Boolean);
    const groupItems = found.map((m) => {
      const t = types[m.group];
      const e = effectText(types, m.effect, m.after, m.before);
      const who = m.m === t.count ? (t.count === 1 ? `The 1 voter who ranks ${ranking(t.ranking)}` : `All ${fmt.int(t.count)} voters who rank ${ranking(t.ranking)}`) : `${fmt.int(m.m)} of the ${fmt.int(t.count)} voters who rank ${ranking(t.ranking)}`;
      return el("li", {}, `${who} could vote ${ranking(m.ballot)} instead, with everyone else voting sincerely. ${cap(wouldElect(rule, m.after))}, which ${t.count === 1 ? "that voter prefers" : "every voter in that group prefers"} to ${result(m.before)}. `,
        el("span", { class: "muted", text: `Gains: ${e.gain}. Loses: ${e.lose}.${e.rest}` }));
    });
    const coalItems = res.coalitions.found.map((f) => {
      const e = effectText(types, f.effect, f.after, f.before);
      return el("li", {}, `The ${whoRank(f.size)} ${name(f.target)} above ${result(f.before)} (${groups(types, f.members)}) could ${f.size === 1 ? "" : "all "}vote ${ranking(f.ballot)}. ${cap(wouldElect(rule, f.after))}, which ${f.size === 1 ? "that voter prefers" : "every one of them prefers"} to ${result(f.before)}. `,
        el("span", { class: "muted", text: `Gains: ${e.gain}. Loses: ${e.lose}.${e.rest}` }));
    });
    const tried = res.coalitions.tried;
    lies = [
      el("h3", { text: "One group acting alone" }),
      found.length ? el("ul", { class: "d91-list" }, groupItems)
        : el("p", { class: "small", text: `No group can get a result it prefers on its own. For each group every other ranking was tried, cast by anything from 1 voter to the whole group.` }),
      el("h3", { text: "A coalition voting together" }),
      coalItems.length ? el("ul", { class: "d91-list" }, coalItems)
        : el("p", { class: "small", text: tried.length ? `No coalition casting one ranking together does better. Tried, with every ranking: ${tried.map((y) => `everyone who ranks ${name(y)} above ${result(s.winners)}`).join("; ")}.` : `Every voter ranks ${result(s.winners)} above every other candidate, so no one has a reason to vote differently.` }),
    ];
  }
  detailBox.replaceChildren(el("div", { class: "panel" },
    el("h2", { text: `${rule.label}: ${s.winners.length === 1 ? `${name(s.winners[0])} wins` : `${list(s.winners)} tie`}` }),
    el("h3", { text: "Spoilers" }),
    el("ul", { class: "d91-list" }, spoilItems),
    ...lies));
}

/* ---------- head to head ---------- */
function drawH2H() {
  const { a, n } = state.last;
  const d = a.pairwise, C = Array.from({ length: n }, (_, c) => c);
  const h2h = el("table", { class: "tbl d91-matrix d91-fit" },
    el("caption", { text: "Voters ranking the row's candidate above the column's" }),
    el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Row over column" }), C.map((c) => el("th", { scope: "col", class: "num", text: name(c) })))),
    el("tbody", {}, C.map((x) => el("tr", {}, el("th", { scope: "row", text: name(x) }),
      C.map((y) => el("td", { class: `num${x === y ? " d91-self" : ""}`, "data-label": `over ${name(y)}`, text: x === y ? "–" : `${fmt.int(d[x][y])}${d[x][y] > d[y][x] ? " wins" : d[x][y] === d[y][x] ? " tie" : ""}` }))))));
  h2hBox.replaceChildren(el("details", { class: "d91-more" }, el("summary", { text: "Head-to-head contests" }), el("div", { class: "d91-more-body" }, h2h)));
  fitTables();
}
function fitTables() {
  for (const t of document.querySelectorAll("#app table.d91-fit")) {
    if (t.offsetParent === null) continue;
    t.classList.remove("d91-stacked");
    if (t.scrollWidth > t.parentElement.clientWidth + 1) t.classList.add("d91-stacked");
  }
}
if (typeof ResizeObserver !== "undefined") new ResizeObserver(nextFrame(fitTables)).observe(document.querySelector("#app"));
document.querySelector("#app").addEventListener("toggle", () => fitTables(), true);

/* ---------- the search, in slices ---------- */
function startSearch() {
  const id = ++state.job;
  const { types, n } = state.last;
  const queue = RULES.map((r) => ({ rule: r, it: manipulationSearch(r.key, types, n) }));
  let i = 0;
  sGame.set("…", "searching");
  const slice = () => {
    if (id !== state.job) return;
    const t0 = performance.now();
    while (i < queue.length && performance.now() - t0 < 25) {
      const step = queue[i].it.next();
      if (step.done) {
        state.results[queue[i].rule.key] = step.value;
        drawTable();
        if (queue[i].rule.key === state.focus) drawDetail();
        i++;
      }
    }
    if (i < queue.length) {
      progress.textContent = `Searching for insincere ballots: ${queue[i].rule.label} (${i + 1} of ${queue.length})…`;
      setTimeout(slice, 0);
      return;
    }
    progress.textContent = "";
    const gamed = RULES.filter((r) => state.results[r.key].groups.some(Boolean));
    sGame.set(`${gamed.length} of 6`, gamed.length ? gamed.map((r) => r.label).join(", ") : "no group gains by voting insincerely alone");
    searchStatus.textContent = gamed.length
      ? `Search finished. One group acting alone can get a result it prefers under ${gamed.map((r) => r.inSentence).join(", ")}.`
      : "Search finished. Under none of the six rules can one group get a result it prefers by voting insincerely on its own.";
  };
  progress.textContent = "Searching for insincere ballots…";
  setTimeout(slice, 0);
}

drawLine();
loadExample(EXAMPLES[0]);
