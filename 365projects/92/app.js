// Day 92: Arrow's Theorem Explorer. Interface.
import { $, el, fmt, mount, select, textArea, button, stat, note, debounce } from "../kit/kit.js";
import { pairwise } from "../89/logic.js";
import {
  LETTERS, LIMITS, RULES, CRITERIA, HOLDS, SEARCH, parseProfile, toGroups, formatGroups, evaluate, rankingText, checkProfile, searchSmall, searchSize,
} from "./logic.js";

mount();

/* ---------- examples ---------- */
const EXAMPLES = [
  {
    label: "Condorcet's paradox", n: 3, rule: "majority",
    about: "Three voters, each ranking differently (the Stanford Encyclopedia's Voting Methods, section 3.1). A majority prefers A to B, B to C and C to A, so pairwise majority cannot produce a ranking.",
    text: "1: A > B > C\n1: B > C > A\n1: C > A > B",
  },
  {
    label: "Moving an irrelevant candidate", n: 4, rule: "borda",
    about: "Scenario 1 of the encyclopedia's Borda example (section 4.2), with its candidate X written as D. Moving D, whom everyone ranks last, up some ballots reverses the Borda ranking of A, B and C.",
    text: "3: A > B > C > D\n2: B > C > A > D\n2: C > A > B > D",
  },
  {
    label: "Raising the winner", n: 3, rule: "irv",
    about: "Scenario 1 of the encyclopedia's monotonicity example (section 3.2), which it counts by plurality with runoff; with three candidates instant runoff counts it the same way. A wins; if the last two voters move A up to first, C wins instead.",
    text: "6: A > B > C\n5: C > A > B\n4: B > C > A\n2: B > A > C",
  },
  {
    label: "Staying at home", n: 3, rule: "irv",
    about: "The encyclopedia's no-show example (section 3.3), again counted there by plurality with runoff, which with three candidates is instant runoff. C wins; two of the A > B > C voters would get B, whom they prefer to C, by not voting.",
    text: "4: A > B > C\n3: B > C > A\n1: C > A > B\n3: C > B > A",
  },
  {
    label: "Two districts", n: 3, rule: "copeland",
    about: "The two districts from the encyclopedia's sketch of Zwicker's argument (section 3.3), merged. District 1 (2 A > B > C, 2 B > C > A, 2 C > A > B) ties all three, district 2 (1 A > B > C, 2 B > A > C) elects B, yet together they elect A.",
    text: "3: A > B > C\n2: B > C > A\n2: C > A > B\n2: B > A > C",
  },
  {
    label: "Condorcet's 81 voters", n: 3, rule: "borda",
    about: "Condorcet's own example (section 3.1.1). A beats both rivals head to head, but B has the most Borda points.",
    text: "30: A > B > C\n1: A > C > B\n29: B > A > C\n10: B > C > A\n10: C > A > B\n1: C > B > A",
  },
];

/* ---------- state ---------- */
const state = { n: 3, rule: "irv", about: EXAMPLES[2].about, profile: null, check: null, job: 0, small: {}, smallJob: 0 };

/* ---------- controls ---------- */
const exampleRow = el("div", { class: "row d92-examples", role: "group", "aria-label": "Example profiles" },
  EXAMPLES.map((ex) => button(ex.label, () => loadExample(ex), { small: true })));
const aboutLine = el("p", { class: "small muted d92-about" });
const ruleSel = select({
  label: "Rule", value: state.rule, options: RULES.map((r) => ({ value: r.key, label: r.label })),
  hint: "Pairwise majority and the dictatorship are there for comparison: each passes all of Arrow's conditions but one.",
  onChange: (v) => { state.rule = v; update(); },
});
const nSel = select({
  label: "Candidates", value: "3", options: [3, 4].map((v) => ({ value: String(v), label: `${v}: ${LETTERS.slice(0, v).split("").join(", ")}` })),
  hint: "Changing the number keeps every voter: a dropped candidate is struck off each ballot, a new one goes at the bottom.",
  onChange: (v) => resize(Number(v)),
});
const profileBox = textArea({
  label: "Ballots", rows: 6, mono: true,
  hint: `One line per group of identical ballots: how many voters, a colon, then the candidates from first to last. Example: 3: B > A > C. Up to ${LIMITS.voters} voters and ${LIMITS.lines} lines. Voter 1 is the first voter of the first line.`,
  onInput: debounce(() => { state.about = ""; update(); }, 300),
});
profileBox.input.setAttribute("aria-describedby", "d92-profile-msg");
profileBox.input.maxLength = LIMITS.text + 1;
const profileMsg = el("div", { id: "d92-profile-msg", class: "d92-msg", "aria-live": "polite" });
const controls = el("div", { class: "controls" },
  el("div", { class: "field" }, el("div", { class: "lab" }, el("span", { text: "Examples" })), exampleRow),
  aboutLine, ruleSel.el, nSel.el, profileBox.el, profileMsg);

/* ---------- outputs ---------- */
const sVoters = stat("Voters");
const sRanking = stat("Social ranking");
const sWinner = stat("Winner");
const sBroken = stat("Criteria broken here");
const status = el("p", { class: "sr-only", role: "status" });
const summary = el("p", { class: "d92-summary" });
const progress = el("p", { class: "small muted d92-progress" });
const critBox = el("div", { class: "d92-rt-box" });
const witnessBox = el("div", { class: "d92-witnesses", id: "d92-witnesses" });
const out = el("div", { class: "out", id: "d92-results" },
  el("div", { class: "stats" }, sVoters.el, sRanking.el, sWinner.el, sBroken.el), status, summary, critBox, progress, witnessBox);

const arrowBox = el("div", { class: "d92-rt-box" });
const arrowProgress = el("p", { class: "small muted d92-progress" });
const arrowPart = el("section", { class: "d92-part", id: "d92-arrow", "aria-labelledby": "d92-h-arrow" },
  el("h2", { id: "d92-h-arrow", text: "Every rule against Arrow's conditions" }),
  el("p", { class: "small", text: `For each rule, the search over every three-candidate profile of up to ${SEARCH.voters} voters, or a stated reason where a rule always passes. No rule passes all four: that is Arrow's theorem. (With a single voter every rule here except plurality copies that voter, so non-dictatorship is judged with two or more.)` }),
  arrowProgress, arrowBox);

const jump = el("nav", { class: "row d92-jump", "aria-label": "Jump to a part of the tool" },
  el("span", { class: "small muted", text: "Jump to:" }),
  [["#d92-results", "the criteria"], ["#d92-witnesses", "the violations"], ["#d92-arrow", "every rule"]].map(([href, text]) => el("a", { href, class: "small", text })));

$("#app").append(jump, el("div", { class: "tool-grid wide-controls" }, controls, out), arrowPart);

/* ---------- words ---------- */
const name = (c) => LETTERS[c];
const list = (cs) => (cs.length === 1 ? name(cs[0]) : `${cs.slice(0, -1).map(name).join(", ")} and ${name(cs.at(-1))}`);
const result = (w) => (w.length === 0 ? "no winner (every candidate is beaten)" : w.length === 1 ? name(w[0]) : `a tie between ${list(w)}`);
const ranking = (r) => r.map(name).join(" > ");
const voters = (k) => `${fmt.int(k)} ${k === 1 ? "voter" : "voters"}`;
const ruleOf = (k) => RULES.find((r) => r.key === k);
const relWords = (rel, x, y) => (rel[x][y] === 1 ? `${name(x)} above ${name(y)}` : rel[x][y] === -1 ? `${name(y)} above ${name(x)}` : `${name(x)} level with ${name(y)}`);
const socialText = (res) => rankingText(res.rel) ?? "no ranking (a cycle or untidy ties)";
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const groupsOf = (p) => (Array.isArray(p[0]) ? toGroups(p) : p);
function headToHead(g, n, only = null) {
  const d = pairwise(g, n), parts = [];
  for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) {
    if (only !== null && x !== only && y !== only) continue;
    parts.push(d[x][y] > d[y][x] ? `${name(x)} beats ${name(y)} ${d[x][y]}-${d[y][x]}` : d[x][y] < d[y][x] ? `${name(y)} beats ${name(x)} ${d[y][x]}-${d[x][y]}` : `${name(x)} and ${name(y)} tie ${d[x][y]}-${d[y][x]}`);
  }
  return parts.join(", ");
}

/* ---------- loading ---------- */
function loadExample(ex) {
  state.n = ex.n; nSel.value = String(ex.n);
  state.rule = ex.rule; ruleSel.value = ex.rule;
  profileBox.value = ex.text;
  state.about = ex.about;
  update();
}
function resize(to) {
  const from = state.n;
  const parsed = parseProfile(profileBox.value, from);
  state.n = to;
  if (parsed.groups) {
    const merged = new Map();
    for (const g of parsed.groups) {
      const r = g.ranking.filter((c) => c < to);
      for (let c = from; c < to; c++) r.push(c);
      const k = r.join("");
      merged.set(k, { ranking: r, count: (merged.get(k)?.count || 0) + g.count });
    }
    profileBox.value = formatGroups([...merged.values()]);
  }
  state.about = "";
  update();
}
function loadProfile(groups, n, what) {
  state.n = n; nSel.value = String(n);
  profileBox.value = formatGroups(groupsOf(groups));
  state.about = `Loaded ${what}.`;
  update();
  profileBox.input.focus();
}

/* ---------- the visitor's profile ---------- */
function update() {
  aboutLine.textContent = state.about;
  aboutLine.hidden = !state.about;
  const parsed = parseProfile(profileBox.value, state.n);
  profileBox.input.classList.toggle("invalid", Boolean(parsed.errors));
  if (parsed.errors) profileBox.input.setAttribute("aria-invalid", "true"); else profileBox.input.removeAttribute("aria-invalid");
  const problems = parsed.errors || [];
  profileMsg.replaceChildren(...(problems.length
    ? [note("bad", el("strong", { text: problems.length === 1 ? "One thing to fix. " : `${problems.length} things to fix${problems.length > 4 ? "; the first four" : ""}. ` }), el("ul", {}, problems.slice(0, 4).map((p) => el("li", { text: p }))))]
    : (parsed.notes || []).map((t) => note("", t))));
  if (parsed.errors) {
    state.job++;
    progress.textContent = "";
    summary.textContent = "Fix the ballots to check the rule. What is shown below is from the last profile that could be read.";
    status.textContent = "The ballots need fixing; see the messages under the box.";
    return;
  }
  const n = state.n, g = parsed.groups;
  const res = evaluate(state.rule, g, n);
  state.profile = { voters: parsed.voters, groups: g, n, res };
  state.check = null;
  sVoters.set(fmt.int(parsed.total), `${g.length} ${g.length === 1 ? "group" : "groups"} of identical ballots`);
  const rt = rankingText(res.rel);
  sRanking.set(rt ?? "None", rt ? `under ${ruleOf(state.rule).inSentence}` : "the relation cycles or its ties do not chain");
  sWinner.set(res.winners.length ? (res.winners.length === 1 ? name(res.winners[0]) : `Tie: ${list(res.winners)}`) : "None", res.winners.length ? "" : "every candidate is beaten by another");
  sBroken.set("…", "checking");
  summary.textContent = `${cap(ruleOf(state.rule).inSentence)} ranks ${rt ?? "the candidates in no consistent order"} and ${res.winners.length === 1 ? "elects" : "gives"} ${result(res.winners)}. Head to head: ${headToHead(g, n)}.`;
  drawCriteria();
  witnessBox.replaceChildren();
  startCheck();
}
function startCheck() {
  const id = ++state.job;
  const { voters: v, n } = state.profile;
  const it = checkProfile(state.rule, v, n);
  const slice = () => {
    if (id !== state.job) return;
    const t0 = performance.now();
    let step;
    do step = it.next(); while (!step.done && performance.now() - t0 < 25);
    if (!step.done) { progress.textContent = "Checking the criteria on this profile…"; setTimeout(slice, 0); return; }
    progress.textContent = "";
    state.check = step.value;
    const broken = CRITERIA.filter((c) => state.check[c.key].broken);
    sBroken.set(`${broken.length} of ${CRITERIA.length}`, broken.length ? broken.map((c) => c.label).join(", ") : "none at this profile");
    status.textContent = `${summary.textContent} At this profile it breaks ${broken.length ? broken.map((c) => c.label.toLowerCase()).join(", ") : "none of the nine criteria"}.`;
    drawCriteria();
    drawWitnesses();
  };
  progress.textContent = "Checking the criteria on this profile…";
  setTimeout(slice, 0);
}

/* ---------- the criteria table ---------- */
const SMALL_NOTE = {
  "irv.monotonicity": "Instant runoff does break it with more voters: the smallest three-candidate case has 17, as in the example \"Raising the winner\".",
  "copeland.participation": "With three candidates a rule that elects every Condorcet winner can satisfy participation. Moulin (1988) proved that with four or more candidates and at least 25 voters every such rule that always names one winner breaks it; this page's Copeland can name tied winners, so his theorem does not settle it.",
  "schulze.participation": "With three candidates a rule that elects every Condorcet winner can satisfy participation. Moulin (1988) proved that with four or more candidates and at least 25 voters every such rule that always names one winner breaks it; this page's Schulze can name tied winners, so his theorem does not settle it.",
};
function hereCell(c) {
  if (!state.check) return "Checking…";
  const w = state.check[c.key];
  if (w.broken) return "Broken here (below)";
  if (c.key === "condorcetWinner" && w.none) return "Does not apply: no Condorcet winner";
  if (c.key === "condorcetLoser" && w.none) return "Does not apply: no Condorcet loser";
  if (c.key === "monotonicity" && !w.applies) return "Holds for every change tried (the rule ties, so only lowering a loser is tried)";
  if (c.key === "consistency" && w.tooMany) return `Not checked: ${fmt.int(w.tooMany)} ways to split these voters is too many`;
  if (c.key === "consistency" && w.tooFew) return "Does not apply: one voter cannot be split";
  if (c.key === "dictator") return `Holds for ${voters(state.profile.voters.length)}: each is overruled here or at a profile built from this one`;
  if (["ordering", "pareto", "condorcetWinner", "condorcetLoser"].includes(c.key)) return "Holds at this profile";
  return "Holds for every change tried";
}
function smallCell(c, rule = state.rule) {
  const holds = HOLDS[rule]?.[c.key];
  if (c.key === "dictator") return rule === "dictator" ? "Broken by definition" : `${rule === "plurality" ? "Always holds" : "Holds"}. ${holds}`;
  if (holds) return `Always holds. ${holds}`;
  const s = state.small[rule];
  if (!s) return "Searching…";
  const w = s[c.key];
  if (w) return "Broken in the search (below)";
  const extra = SMALL_NOTE[`${rule}.${c.key}`];
  return `Not broken in the search.${extra ? ` ${extra}` : ""}`;
}
function drawCriteria() {
  critBox.replaceChildren(el("table", { class: "tbl d92-rt" },
    el("caption", { text: `${ruleOf(state.rule).label}: the nine criteria` }),
    el("thead", {}, el("tr", {}, ["Criterion", "At this profile", "Over all small profiles"].map((h) => el("th", { scope: "col", text: h })))),
    el("tbody", {}, CRITERIA.map((c) => el("tr", {},
      el("th", { scope: "row" }, c.label, c.arrow ? el("span", { class: "d92-tag", text: " (Arrow)" }) : null),
      el("td", { "data-label": "At this profile", class: state.check?.[c.key].broken ? "d92-bad" : null, text: hereCell(c) }),
      el("td", { "data-label": "Over all small profiles", class: state.small[state.rule]?.[c.key] || (c.key === "dictator" && state.rule === "dictator") ? "d92-bad" : null, text: smallCell(c) }))))));
}

/* ---------- the violations, as profiles ---------- */
function profileBlock(title, groups, n, rule, res, loadWhat) {
  const g = groupsOf(groups);
  const total = g.reduce((s, x) => s + x.count, 0);
  return el("div", { class: "d92-prof" },
    el("p", { class: "d92-prof-title", text: `${title}: ${voters(total)}` }),
    el("pre", { class: "mono d92-ballots", text: formatGroups(g) }),
    el("p", { class: "small", text: `${cap(ruleOf(rule).inSentence)}: ${res.winners.length === 1 ? "elects" : "gives"} ${result(res.winners)}; ranking ${socialText(res)}.` }),
    button(`Put ${title.toLowerCase()} in the box`, () => loadProfile(g, n, loadWhat), { small: true }));
}
function explain(c, w, rule, n) {
  const R = ruleOf(rule);
  if (c === "ordering") {
    const [x, y, z] = w.triple;
    return `${relWords(w.result.rel, x, y)}, ${relWords(w.result.rel, y, z)}, yet ${name(z)} above ${name(x)}. A ranking that puts ${name(x)} at least as high as ${name(y)}, and ${name(y)} at least as high as ${name(z)}, must put ${name(x)} at least as high as ${name(z)}. Head to head: ${headToHead(groupsOf(w.profile), n)}.`;
  }
  if (c === "pareto") { const [x, y] = w.pair; return `Every voter ranks ${name(x)} above ${name(y)}, but ${R.inSentence} puts ${relWords(w.result.rel, x, y)}.`; }
  if (c === "condorcetWinner") return `${name(w.candidate)} beats every other candidate head to head (${headToHead(groupsOf(w.profile), n, w.candidate)}), but ${R.inSentence} ${w.result.winners.includes(w.candidate) ? `does not elect ${name(w.candidate)} alone: it gives ${result(w.result.winners)}` : `elects ${result(w.result.winners)}`}.`;
  if (c === "condorcetLoser") return `${name(w.candidate)} loses to every other candidate head to head (${headToHead(groupsOf(w.profile), n, w.candidate)}), yet ${R.inSentence} ${w.result.winners.length === 1 ? `elects ${name(w.candidate)}` : `counts ${name(w.candidate)} among the winners (${result(w.result.winners)})`}.`;
  if (c === "iia") {
    const [x, y] = w.pair;
    return `Profile 2 is profile 1 except that ${w.m === 1 ? "one voter who ranked" : `${w.m} voters who ranked`} ${ranking(w.from)} now ${w.m === 1 ? "ranks" : "rank"} ${ranking(w.to)}. Every voter orders ${name(x)} and ${name(y)} exactly as before, yet the social ranking goes from ${relWords(w.results[0].rel, x, y)} to ${relWords(w.results[1].rel, x, y)}.`;
  }
  if (c === "monotonicity") {
    const moved = `${w.m === 1 ? "one voter moves" : `${w.m} voters move`} ${name(w.candidate)} up ${w.k === 1 ? "one place" : `${w.k} places`} (${ranking(w.from)} becomes ${ranking(w.to)}), with no other change`;
    return `In profile 1 ${name(w.candidate)} wins alone. Profile 2 is the same except that ${moved}, and ${name(w.candidate)} no longer wins: ${R.inSentence} gives ${result(w.results[1].winners)}.`;
  }
  if (c === "participation") {
    const who = `${w.k === 1 ? "one voter" : `${w.k} voters`} ranking ${ranking(w.ranking)}`;
    return `Profile 2 is profile 1 with ${who} added. Without them the result is ${result(w.results[0].winners)}; with them it is ${result(w.results[1].winners)}, which they rank below it. They would have done better to stay at home.`;
  }
  if (c === "consistency") return `Electorate 1 gives ${result(w.results[0].winners)} and electorate 2 gives ${result(w.results[1].winners)}: both have ${list(w.both)} among their winners. Together they should elect exactly ${w.both.length === 1 ? name(w.both[0]) : list(w.both)}, but ${R.inSentence} gives ${result(w.results[2].winners)}.`;
  return "";
}
function witnessCard(c, w, rule, n, where) {
  const head = el("h3", { text: `${c.label}${where === "here" ? ", at this profile" : ", in the search"}` });
  if (c.key === "dictator") {
    const lines = w.per.map((p) => {
      const g = `the ${p.voter === 0 ? "first voter (voter 1)" : `first voter casting ${ranking(p.group.ranking)} (voter ${p.voter + 1})`}`;
      if (!p.pair) return el("li", {}, el("strong", { text: "Never overruled: " }), `${g}. ${w.single ? "With a single voter, the rule copies them at every one of the possible profiles, so that voter is a dictator." : "The rule copies voter 1's ranking at every profile, so voter 1 is a dictator."}`);
      const [x, y] = p.pair;
      if (p.at === "here") return el("li", { text: `${cap(g)} ranks ${name(x)} above ${name(y)}; society does not.` });
      return el("li", {}, `${cap(g)} agrees with society on every pair here, but is overruled at a profile built from this one: voter ${p.other + 1} casts ${ranking(p.profile[p.other])} and voter ${p.voter + 1} casts ${ranking(p.profile[p.voter])}. Voter ${p.voter + 1} ranks ${name(x)} above ${name(y)}; ${ruleOf(rule).inSentence} puts ${relWords(p.result.rel, x, y)}.`);
    });
    return el("div", { class: "panel d92-card" }, head, el("ul", { class: "d92-list" }, lines));
  }
  const blocks = w.kind === "one"
    ? [profileBlock("The profile", w.profile, n, rule, w.result, `the ${c.label.toLowerCase()} example`)]
    : w.kind === "two"
      ? [profileBlock("Profile 1", w.profiles[0], n, rule, w.results[0], `profile 1 of the ${c.label.toLowerCase()} example`), profileBlock("Profile 2", w.profiles[1], n, rule, w.results[1], `profile 2 of the ${c.label.toLowerCase()} example`)]
      : [profileBlock("Electorate 1", w.profiles[0], n, rule, w.results[0], "electorate 1"), profileBlock("Electorate 2", w.profiles[1], n, rule, w.results[1], "electorate 2"), profileBlock("Both together", w.profiles[2], n, rule, w.results[2], "both electorates together")];
  return el("div", { class: "panel d92-card" }, head, el("p", { class: "small", text: explain(c.key, w, rule, n) }), el("div", { class: "d92-profs" }, blocks));
}
function drawWitnesses() {
  if (!state.check) return;
  const { n } = state.profile;
  const here = CRITERIA.filter((c) => state.check[c.key].broken).map((c) => witnessCard(c, state.check[c.key], state.rule, n, "here"));
  const s = state.small[state.rule];
  const small = s ? CRITERIA.filter((c) => !state.check[c.key].broken && s[c.key]).map((c) => witnessCard(c, s[c.key], state.rule, 3, "small")) : [];
  witnessBox.replaceChildren(
    el("h2", { class: "d92-h", text: `Violations under ${ruleOf(state.rule).inSentence}` }),
    here.length ? el("div", { class: "d92-cards" }, here) : el("p", { class: "small", text: "No criterion is broken at this profile by any of the changes tried." }),
    ...(small.length ? [el("p", { class: "small", text: "Criteria this profile does not break, but the search over small profiles does:" }), el("div", { class: "d92-cards" }, small)] : []),
    ...(s ? [] : [el("p", { class: "small muted", text: "The search over small profiles is still running." })]));
}

/* ---------- Arrow's conditions for every rule ---------- */
const ARROW = CRITERIA.filter((c) => c.arrow);
function drawArrow() {
  arrowBox.replaceChildren(el("table", { class: "tbl d92-rt d92-arrow" },
    el("caption", { text: "Which of Arrow's conditions each rule breaks" }),
    el("thead", {}, el("tr", {}, el("th", { scope: "col", text: "Rule" }), ARROW.map((c) => el("th", { scope: "col", text: c.label })))),
    el("tbody", {}, RULES.map((r) => el("tr", {},
      el("th", { scope: "row", text: r.label }),
      ARROW.map((c) => {
        let text, bad = false;
        if (c.key === "dictator") { bad = r.key === "dictator"; text = bad ? "Breaks (by definition)" : r.key === "plurality" ? "Holds" : "Holds with two or more voters"; }
        else if (HOLDS[r.key]?.[c.key]) text = "Holds";
        else if (!state.small[r.key]) text = "Searching…";
        else if (state.small[r.key][c.key]) { bad = true; text = "Breaks"; }
        else text = "Not broken in the search";
        return el("td", { "data-label": c.label, class: bad ? "d92-bad" : null, text });
      }))))));
}

function startSmall() {
  const id = ++state.smallJob;
  const order = [state.rule, ...RULES.map((r) => r.key).filter((k) => k !== state.rule)].filter((k) => !state.small[k]);
  let i = 0, it = order.length ? searchSmall(order[0]) : null;
  const slice = () => {
    if (id !== state.smallJob) return;
    const t0 = performance.now();
    while (it && performance.now() - t0 < 25) {
      const step = it.next();
      if (step.done) {
        state.small[order[i]] = step.value;
        if (order[i] === state.rule) { drawCriteria(); drawWitnesses(); }
        drawArrow();
        i++;
        it = i < order.length ? searchSmall(order[i]) : null;
      }
    }
    if (it) { arrowProgress.textContent = `Searching the small profiles: ${ruleOf(order[i]).label} (${Object.keys(state.small).length + 1} of ${RULES.length})…`; setTimeout(slice, 0); return; }
    arrowProgress.textContent = `Done: ${fmt.int(searchSize().all)} profiles for each rule.`;
  };
  setTimeout(slice, 0);
}

loadExample(EXAMPLES[2]);
drawArrow();
startSmall();
