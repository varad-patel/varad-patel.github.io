// Day 91: Strategic Voting and Spoiler Effect. The model, with no DOM code.
// A profile of sincere rankings, six counting rules (from day 89, which tests them), and two questions: does
// striking a losing candidate off every ballot change the winner (a spoiler), and can voters who share an interest
// get a result they prefer by casting rankings that are not their own (strategic voting)? Ties are never broken by
// an arbitrary rule: a rule that cannot separate candidates names all of them, as on day 89.

import { plurality, twoRound, instantRunoff, borda, copeland, schulze, pairwise, condorcetWinner } from "../89/logic.js";

export const LETTERS = "ABCD";
export const LIMITS = { minCandidates: 3, maxCandidates: 4, lines: 40, voters: 1000, text: 4000 };

export const RULES = [
  { key: "plurality", label: "Plurality", inSentence: "plurality" },
  { key: "twoRound", label: "Two-round runoff", inSentence: "the two-round runoff" },
  { key: "irv", label: "Instant runoff", inSentence: "instant runoff" },
  { key: "borda", label: "Borda count", inSentence: "the Borda count" },
  { key: "copeland", label: "Copeland", inSentence: "Copeland" },
  { key: "schulze", label: "Schulze", inSentence: "Schulze" },
];
const RUN = { plurality, twoRound, irv: instantRunoff, borda, copeland, schulze };

/** The winners of one rule, as a sorted list of candidate numbers (more than one when the rule ties). */
export function winners(key, types, n) {
  if (n === 1) return [0];
  return RUN[key](types, n).winners;
}

const range = (n) => Array.from({ length: n }, (_, i) => i);

/** Every ranking of n candidates, as arrays of candidate numbers, in alphabetical order (A > B > C first). */
export function permutations(n) {
  const out = [];
  const go = (prefix, rest) => {
    if (!rest.length) { out.push(prefix); return; }
    rest.forEach((c, i) => go([...prefix, c], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  go([], range(n));
  return out;
}

/** Number of pairs of candidates that two rankings order differently (the Kendall tau distance). */
export function swaps(a, b) {
  const pos = new Map(b.map((c, i) => [c, i]));
  let d = 0;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (pos.get(a[i]) > pos.get(a[j])) d++;
  return d;
}

/* ------------------------------------------------------------------ reading a profile */

/**
 * One group of identical ballots per line: a count, a colon, then all the candidates from first to last as letters,
 * separated by ">", spaces or commas. Blank lines and lines starting with # are skipped. Lines with the same ranking
 * are merged into one group. Returns { types: [{ ranking, count }], total, notes } or { errors }.
 */
export function parseProfile(text, n) {
  if (typeof text !== "string" || !text.trim()) return { errors: ["There are no ballots yet. Pick an example, place the candidates on the line, or type a line such as 10: A > B > C."] };
  if (text.length > LIMITS.text) return { errors: [`The ballots are longer than ${LIMITS.text.toLocaleString("en-GB")} characters. Merge identical rankings into one line with their total count.`] };
  const letters = LETTERS.slice(0, n);
  const errors = [], notes = [];
  const byKey = new Map();
  let used = 0, total = 0, merged = 0;
  const lines = text.split(/\r?\n/);
  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li].trim();
    if (!raw || raw.startsWith("#")) continue;
    used++;
    if (used > LIMITS.lines) { errors.push(`More than ${LIMITS.lines} lines. Merge identical rankings into one line with their total count.`); break; }
    const where = `Line ${li + 1}`;
    const m = /^([^:\s]+)\s*(?::\s*|\s+)(.*)$/.exec(raw);
    if (!m) { errors.push(`${where}: write a count, a colon and a ranking, for example "12: ${letters.split("").join(" > ")}".`); continue; }
    if (/^[A-Za-z]/.test(m[1])) { errors.push(`${where}: start with how many voters cast this ranking, for example "10: ${letters.split("").join(" > ")}".`); continue; }
    if (!/^\d+$/.test(m[1])) { errors.push(`${where}: the count "${m[1].slice(0, 20)}" must be a whole number from 0 to ${LIMITS.voters.toLocaleString("en-GB")}.`); continue; }
    const count = Number(m[1]);
    if (count > LIMITS.voters) { errors.push(`${where}: ${m[1].slice(0, 20)} voters is more than the limit of ${LIMITS.voters.toLocaleString("en-GB")} for the whole profile.`); continue; }
    const body = m[2].toUpperCase();
    if (!body.trim()) { errors.push(`${where}: there is a count but no ranking. Add the candidates in order, for example "${count}: ${letters.split("").join(" > ")}".`); continue; }
    const stray = body.replace(/[\s>,]/g, "").split("").find((ch) => !letters.includes(ch));
    if (stray) {
      errors.push(/[A-Z]/.test(stray)
        ? `${where}: "${stray}" is not a candidate. With ${n} candidates use the letters ${letters[0]} to ${letters[n - 1]}.`
        : `${where}: "${stray}" is not allowed. Write the candidates as letters separated by ">", spaces or commas.`);
      continue;
    }
    const ranking = body.replace(/[\s>,]/g, "").split("").map((ch) => letters.indexOf(ch));
    const twice = ranking.find((c, i) => ranking.indexOf(c) !== i);
    if (twice !== undefined) { errors.push(`${where}: ${letters[twice]} appears twice. Rank each candidate once.`); continue; }
    if (ranking.length < n) {
      const missing = letters.split("").filter((_, c) => !ranking.includes(c));
      errors.push(`${where}: ${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} missing. Rank every candidate.`);
      continue;
    }
    total += count;
    const key = ranking.join("");
    if (byKey.has(key)) { byKey.get(key).count += count; merged++; } else byKey.set(key, { ranking, count });
  }
  if (!errors.length && total > LIMITS.voters) errors.push(`The counts add up to ${total.toLocaleString("en-GB")} voters; the limit is ${LIMITS.voters.toLocaleString("en-GB")}. Scale the counts down, keeping their proportions.`);
  if (!errors.length && total === 0) errors.push("Every count is zero, so there are no voters. Give at least one line a count above zero.");
  if (errors.length) return { errors };
  if (merged) notes.push(`${merged === 1 ? "One line repeats" : `${merged} lines repeat`} a ranking already given, so ${merged === 1 ? "it is" : "they are"} counted with it as one group.`);
  return { types: [...byKey.values()].filter((t) => t.count > 0), total, notes };
}

/** Write a profile back as text, one line per group. */
export const formatProfile = (types) => types.map((t) => `${t.count}: ${t.ranking.map((c) => LETTERS[c]).join(" > ")}`).join("\n");

/* ------------------------------------------------------------------ preferences between results */

/**
 * Does a voter with this ranking strictly prefer result `a` to result `b` (each a set of winners)? Only when every
 * candidate in `a` is ranked above every candidate in `b`, so whichever way a tie were broken they would be better off.
 */
export function prefers(ranking, a, b) {
  const pos = new Map(ranking.map((c, i) => [c, i]));
  return a.every((x) => b.every((y) => pos.get(x) < pos.get(y)));
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Split the voters by how a change of result from `before` to `after` affects them (judged by their sincere rankings). */
export function whoGains(types, before, after) {
  const out = { gain: [], lose: [], neither: [], gainCount: 0, loseCount: 0, neitherCount: 0 };
  types.forEach((t, g) => {
    const side = prefers(t.ranking, after, before) ? "gain" : prefers(t.ranking, before, after) ? "lose" : "neither";
    out[side].push(g);
    out[`${side}Count`] += t.count;
  });
  return out;
}

/* ------------------------------------------------------------------ spoilers */

/** The profile with candidate x struck off every ballot; candidates after x are renumbered down by one. */
export function withoutCandidate(types, x) {
  return types.map((t) => ({ ranking: t.ranking.filter((c) => c !== x).map((c) => (c > x ? c - 1 : c)), count: t.count }));
}

/**
 * For each candidate x: who wins when x is struck off every ballot, everything else unchanged. x is a spoiler when x
 * does not win with x on the ballot, and the set of winners without x differs from the set with x.
 */
export function spoilers(key, types, n) {
  const all = winners(key, types, n);
  const without = range(n).map((x) => {
    const w = winners(key, withoutCandidate(types, x), n - 1).map((c) => (c >= x ? c + 1 : c));
    const spoiler = !all.includes(x) && !same(w, all);
    return { candidate: x, winners: w, spoiler, effect: spoiler ? whoGains(types, all, w) : null };
  });
  return { winners: all, without, spoilers: without.filter((s) => s.spoiler).map((s) => s.candidate) };
}

/* ------------------------------------------------------------------ voting insincerely */

/**
 * Search, for one rule, whether the voters of one group (all voters with the same sincere ranking) can get a result
 * every one of them prefers, judged by that ranking, when some or all of them cast another ranking and everyone else
 * votes sincerely. Every other ranking is tried, and for each the number of switching voters runs from 1 up to the
 * whole group; the fewest voters that work is kept, and among equally few the ranking closest to the sincere one
 * (fewest pairs swapped), then the earliest alphabetically. Returns a function that searches group g, so that the
 * interface can run the groups in slices.
 */
function* groupSteps(key, types, n, before, g, options) {
  const t = types[g];
  const order = options.filter((r) => !same(r, t.ranking)).map((r) => ({ r, d: swaps(r, t.ranking) })).sort((a, b) => a.d - b.d);
  let best = null;
  for (const { r, d } of order) {
    // Only fewer voters than the best so far can improve on it.
    const cap = best ? best.m - 1 : t.count;
    for (let m = 1; m <= cap; m++) {
      const trial = types.map((x, i) => (i === g ? { ranking: x.ranking, count: x.count - m } : x)).filter((x) => x.count > 0);
      trial.push({ ranking: r, count: m });
      const after = winners(key, trial, n);
      yield;
      if (prefers(t.ranking, after, before)) { best = { group: g, m, ballot: r, swapped: d, before, after }; break; }
    }
  }
  if (best) best.effect = whoGains(types, before, best.after);
  return best;
}

function* coalitionSteps(key, types, n, before, options) {
  const found = [], tried = [];
  for (let y = 0; y < n; y++) {
    if (before.includes(y)) continue;
    const members = types.map((t, g) => (prefers(t.ranking, [y], before) ? g : -1)).filter((g) => g >= 0);
    const size = members.reduce((s, g) => s + types[g].count, 0);
    if (!size) continue;
    tried.push(y);
    const order = [...options.filter((r) => r[0] === y), ...options.filter((r) => r[0] !== y)];
    for (const r of order) {
      const trial = types.filter((_, g) => !members.includes(g));
      trial.push({ ranking: r, count: size });
      const after = winners(key, trial, n);
      yield;
      if (members.every((g) => prefers(types[g].ranking, after, before))) {
        found.push({ target: y, members, size, ballot: r, before, after, effect: whoGains(types, before, after) });
        break;
      }
    }
  }
  return { found, tried };
}

/**
 * The whole search for one rule, as a generator that yields after every trial count, so that an interface can run it
 * in slices; its return value is { before, groups, coalitions }.
 *
 * groups: for each group (all voters with the same sincere ranking), can some or all of them get a result that every
 * one of them prefers, judged by that ranking, by casting another ranking while everyone else votes sincerely? Every
 * other ranking is tried, and for each the number of switching voters runs from 1 up to the whole group. The fewest
 * voters that work is kept; among equally few, the ranking closest to the sincere one (fewest pairs swapped), then the
 * earliest alphabetically. One entry per group: the manipulation, or null.
 *
 * coalitions: for each candidate y who does not win, the coalition of every voter who ranks y above every current
 * winner. Every ranking they could all cast together is tried, rankings with y first before the others, for one that
 * gives a result every member prefers. { found: [{ target, members, size, ballot, after, effect }], tried }.
 */
export function* manipulationSearch(key, types, n) {
  const before = winners(key, types, n);
  const options = permutations(n);
  const groups = [];
  for (let g = 0; g < types.length; g++) groups.push(yield* groupSteps(key, types, n, before, g, options));
  const coalitions = yield* coalitionSteps(key, types, n, before, options);
  return { before, groups, coalitions };
}

/** manipulationSearch run to the end in one go (for tests). */
export function searchNow(key, types, n) {
  const it = manipulationSearch(key, types, n);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/* ------------------------------------------------------------------ voters on a line */

/**
 * `voters` voters evenly spread over 0 to 100 (voter i stands at (i + 0.5) × 100 / voters), each ranking the
 * candidates from nearest to furthest. positions are the candidates' places on the line. Returns ballot groups, most
 * common first, or { error } if two candidates share a place (every voter would then be indifferent between them).
 */
export function lineProfile(positions, voters = 100) {
  for (let a = 0; a < positions.length; a++) for (let b = a + 1; b < positions.length; b++) {
    if (positions[a] === positions[b]) return { error: `${LETTERS[a]} and ${LETTERS[b]} stand at the same place, so every voter would be indifferent between them. Move one of them.` };
  }
  const counts = new Map();
  for (let i = 0; i < voters; i++) {
    const v = ((i + 0.5) * 100) / voters;
    const ranking = positions.map((p, c) => [Math.abs(v - p), c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, c]) => c);
    const key = ranking.join("");
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return { types: [...counts.entries()].map(([k, count]) => ({ ranking: k.split("").map(Number), count })).sort((a, b) => b.count - a.count || a.ranking.join("").localeCompare(b.ranking.join(""))) };
}

/* ------------------------------------------------------------------ summary */

/** Everything the page shows that is quick to compute: winners, spoilers, the Condorcet winner, head-to-head counts. */
export function analyse(types, n) {
  const d = pairwise(types, n);
  const total = types.reduce((s, t) => s + t.count, 0);
  const rules = {};
  for (const r of RULES) rules[r.key] = spoilers(r.key, types, n);
  return { total, pairwise: d, condorcet: condorcetWinner(types, n, d), rules };
}
