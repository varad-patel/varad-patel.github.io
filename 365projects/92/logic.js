// Day 92: Arrow's Theorem Explorer. The model, with no DOM code.
// Seven rules, each turning a profile of strict rankings into a set of winners and a social ranking; nine fairness
// criteria, checked on the visitor's profile by searching the profiles one change away from it, and on every small
// three-candidate profile by exhaustive search. Every violation is returned as concrete profiles that can be checked.

import { plurality, instantRunoff, borda, copeland, schulze, pairwise, condorcetWinner } from "../89/logic.js";

export const LETTERS = "ABCD";
export const LIMITS = { voters: 200, lines: 24, text: 4000, splits: 20000 };
const range = (n) => Array.from({ length: n }, (_, i) => i);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const key = (r) => r.join("");

/** Every ranking of n candidates, alphabetical order first. */
export function permutations(n) {
  const out = [];
  const go = (prefix, rest) => {
    if (!rest.length) { out.push(prefix); return; }
    rest.forEach((c, i) => go([...prefix, c], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  go([], range(n));
  return out;
}

/** Pairs of candidates two rankings order differently. */
export function swaps(a, b) {
  const pos = new Map(b.map((c, i) => [c, i]));
  let d = 0;
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (pos.get(a[i]) > pos.get(a[j])) d++;
  return d;
}

/* ------------------------------------------------------------------ reading a profile */

/**
 * One group of identical ballots per line: a count, a colon, then all the candidates from first to last. Lines with
 * the same ranking are merged into one group, in the order they first appear. Voter 1 (who matters only to the
 * dictatorship rule) is the first voter of the first line. Returns { voters, groups, total, notes } or { errors }.
 */
export function parseProfile(text, n) {
  if (typeof text !== "string" || !text.trim()) return { errors: ["There are no ballots yet. Pick an example or type a line such as 3: A > B > C."] };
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
    if (!m) { errors.push(`${where}: write a count, a colon and a ranking, for example "3: ${letters.split("").join(" > ")}".`); continue; }
    if (/^[A-Za-z]/.test(m[1])) { errors.push(`${where}: start with how many voters cast this ranking, for example "3: ${letters.split("").join(" > ")}".`); continue; }
    if (!/^\d+$/.test(m[1])) { errors.push(`${where}: the count "${m[1].slice(0, 20)}" must be a whole number from 0 to ${LIMITS.voters}.`); continue; }
    const count = Number(m[1]);
    if (count > LIMITS.voters) { errors.push(`${where}: ${m[1].slice(0, 20)} voters is more than the limit of ${LIMITS.voters} for the whole profile.`); continue; }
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
    const k = key(ranking);
    if (byKey.has(k)) { byKey.get(k).count += count; merged++; } else byKey.set(k, { ranking, count });
  }
  if (!errors.length && total > LIMITS.voters) errors.push(`The counts add up to ${total} voters; the limit is ${LIMITS.voters}. Scale the counts down, keeping their proportions.`);
  if (!errors.length && total === 0) errors.push("Every count is zero, so there are no voters. Give at least one line a count above zero.");
  if (errors.length) return { errors };
  if (merged) notes.push(`${merged === 1 ? "One line repeats" : `${merged} lines repeat`} a ranking already given, so ${merged === 1 ? "it is" : "they are"} counted with it.`);
  const groups = [...byKey.values()].filter((g) => g.count > 0);
  return { voters: groups.flatMap((g) => Array.from({ length: g.count }, () => g.ranking)), groups, total, notes };
}

/** Voters (rankings in order) to groups of identical ballots, in the order each ranking first appears. */
export function toGroups(voters) {
  const map = new Map();
  for (const r of voters) {
    const k = key(r);
    if (map.has(k)) map.get(k).count++; else map.set(k, { ranking: r, count: 1 });
  }
  return [...map.values()];
}

export const formatGroups = (groups) => groups.map((g) => `${g.count}: ${g.ranking.map((c) => LETTERS[c]).join(" > ")}`).join("\n");

/* ------------------------------------------------------------------ the rules */

export const RULES = [
  { key: "plurality", label: "Plurality", inSentence: "plurality", anonymous: true },
  { key: "irv", label: "Instant runoff", inSentence: "instant runoff", anonymous: true },
  { key: "borda", label: "Borda count", inSentence: "the Borda count", anonymous: true },
  { key: "copeland", label: "Copeland", inSentence: "Copeland", anonymous: true },
  { key: "schulze", label: "Schulze", inSentence: "Schulze", anonymous: true },
  { key: "majority", label: "Pairwise majority", inSentence: "pairwise majority", anonymous: true },
  { key: "dictator", label: "Dictatorship of voter 1", inSentence: "the dictatorship of voter 1", anonymous: false },
];

/** rel[x][y] is 1 when society ranks x above y, -1 when below, 0 when level. */
const fromScores = (s) => s.map((a) => s.map((b) => Math.sign(a - b)));
const fromTiers = (tier) => tier.map((a) => tier.map((b) => Math.sign(b - a)));
const argmax = (s) => { const m = Math.max(...s); return range(s.length).filter((c) => s[c] === m); };

/** Rank by repeated choice: the rule's winners first, then its winners among the candidates left, and so on. */
function iterated(fn, groups, n) {
  const tier = new Array(n);
  let left = range(n), level = 0;
  while (left.length) {
    const sub = left.length === 1 ? [0] : fn(groups.map((g) => ({ ranking: g.ranking.filter((c) => left.includes(c)).map((c) => left.indexOf(c)), count: g.count })), left.length).winners;
    for (const i of sub) tier[left[i]] = level;
    left = left.filter((_, i) => !sub.includes(i));
    level++;
  }
  return tier;
}

/**
 * One rule on one profile (groups in voter order: groups[0].ranking is voter 1's). Returns { winners, rel }, where
 * winners is a sorted list of candidates (empty only for pairwise majority when every candidate is beaten).
 */
export function evaluate(ruleKey, groups, n) {
  if (ruleKey === "plurality") { const r = plurality(groups, n); return { winners: r.winners, rel: fromScores(r.tally), scores: r.tally }; }
  if (ruleKey === "borda") { const r = borda(groups, n); return { winners: r.winners, rel: fromScores(r.tally), scores: r.tally }; }
  if (ruleKey === "copeland") { const r = copeland(groups, n); return { winners: r.winners, rel: fromScores(r.score), scores: r.score }; }
  if (ruleKey === "irv" || ruleKey === "schulze") {
    const fn = ruleKey === "irv" ? instantRunoff : schulze;
    const tier = iterated(fn, groups, n);
    return { winners: range(n).filter((c) => tier[c] === 0), rel: fromTiers(tier), tiers: tier };
  }
  if (ruleKey === "majority") {
    const d = pairwise(groups, n);
    const rel = range(n).map((x) => range(n).map((y) => Math.sign(d[x][y] - d[y][x])));
    return { winners: range(n).filter((x) => range(n).every((y) => rel[x][y] >= 0)), rel };
  }
  if (ruleKey === "dictator") {
    const r = groups[0].ranking, pos = new Map(r.map((c, i) => [c, i]));
    return { winners: [r[0]], rel: range(n).map((x) => range(n).map((y) => Math.sign(pos.get(y) - pos.get(x)))) };
  }
  throw new Error(`unknown rule ${ruleKey}`);
}
const evalVoters = (ruleKey, voters, n) => evaluate(ruleKey, toGroups(voters), n);

/** The social ranking as text, best first: "B > A = C". Returns null when the relation is not an ordering. */
export function rankingText(rel) {
  const n = rel.length;
  if (orderingViolation(rel)) return null;
  const above = range(n).map((x) => range(n).filter((y) => rel[y][x] === 1).length);
  const levels = [...new Set(above)].sort((a, b) => a - b);
  return levels.map((l) => range(n).filter((x) => above[x] === l).map((x) => LETTERS[x]).join(" = ")).join(" > ");
}

/* ------------------------------------------------------------------ the criteria */

export const CRITERIA = [
  { key: "ordering", label: "Social ordering", arrow: true },
  { key: "pareto", label: "Weak Pareto", arrow: true },
  { key: "iia", label: "Independence of irrelevant alternatives", arrow: true },
  { key: "dictator", label: "Non-dictatorship", arrow: true },
  { key: "monotonicity", label: "Monotonicity" },
  { key: "condorcetWinner", label: "Condorcet winner criterion" },
  { key: "condorcetLoser", label: "Condorcet loser criterion" },
  { key: "participation", label: "Participation" },
  { key: "consistency", label: "Consistency" },
];

/** A weak ordering needs "at least as good as" to be transitive: x R y and y R z but z above x breaks it. */
export function orderingViolation(rel) {
  const n = rel.length;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) {
    if (x === y || y === z || x === z) continue;
    if (rel[x][y] >= 0 && rel[y][z] >= 0 && rel[z][x] === 1) return [x, y, z];
  }
  return null;
}

/** Every voter ranks x above y, yet society does not: [x, y], or null. */
export function paretoViolation(groups, rel, n) {
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) {
    if (x === y) continue;
    if (groups.every((g) => g.ranking.indexOf(x) < g.ranking.indexOf(y)) && rel[x][y] !== 1) return [x, y];
  }
  return null;
}

/** The candidate beaten head to head by every other, or null. */
export function condorcetLoser(groups, n, d = pairwise(groups, n)) {
  for (let x = 0; x < n; x++) if (range(n).every((y) => y === x || d[y][x] > d[x][y])) return x;
  return null;
}

/** A voter with this ranking strictly prefers result a to result b: both have winners, and every winner in a is above every winner in b. */
export function prefers(ranking, a, b) {
  if (!a.length || !b.length) return false;
  const pos = new Map(ranking.map((c, i) => [c, i]));
  return a.every((x) => b.every((y) => pos.get(x) < pos.get(y)));
}

const raise = (r, x, k) => { const i = r.indexOf(x), out = r.filter((c) => c !== x); out.splice(i - k, 0, x); return out; };
const lower = (r, x, k) => { const i = r.indexOf(x), out = r.filter((c) => c !== x); out.splice(i + k, 0, x); return out; };
/** The last m voters who cast `from` cast `to` instead; everyone keeps their place in the list. */
function switchLast(voters, from, to, m) {
  const out = voters.slice();
  for (let i = out.length - 1, left = m; i >= 0 && left; i--) if (same(out[i], from)) { out[i] = to; left--; }
  return out;
}
function removeLast(voters, r, k) {
  const out = voters.slice();
  for (let i = out.length - 1, left = k; i >= 0 && left; i--) if (same(out[i], r)) { out.splice(i, 1); left--; }
  return out;
}
const intersect = (a, b) => a.filter((x) => b.includes(x));

/**
 * Check every criterion for one rule at one profile, as a generator that yields after each evaluation of the rule (so
 * an interface can run it in slices). The return value maps each criterion to { broken, ...witness } or a note.
 *
 * Arrow's conditions: social ordering and weak Pareto are read off this profile. Independence of irrelevant
 * alternatives is tested against every profile in which the last m voters of one group (m from 1 to all of them)
 * cast another ranking that orders the two candidates in question the same way. Non-dictatorship: for each group,
 * either one of its voters is overruled at this profile, or a profile is built where they are (another voter casts
 * their ranking reversed, then the two swap); with one voter, all the one-voter profiles are checked.
 * Monotonicity: if one candidate wins alone, the last m voters of a group move them up k places; and any candidate
 * who does not win is moved down k places by m voters of a group, to see whether they would have won alone before
 * being raised. Participation: k voters of one ranking are added (k up to the number already voting), or k voters
 * of a group stay at home. Consistency: every way of splitting the voters into two non-empty electorates, the first
 * few voters of each group going to the first, when there are at most LIMITS.splits ways.
 */
export function* checkProfile(ruleKey, voters, n) {
  const groups = toGroups(voters);
  const base = evaluate(ruleKey, groups, n);
  const W = base.winners;
  const d = pairwise(groups, n);
  const perms = permutations(n);
  const out = {};
  const evalV = (v) => evalVoters(ruleKey, v, n);

  const tri = orderingViolation(base.rel);
  out.ordering = tri ? { broken: true, kind: "one", profile: voters, result: base, triple: tri } : { broken: false };
  const par = paretoViolation(groups, base.rel, n);
  out.pareto = par ? { broken: true, kind: "one", profile: voters, result: base, pair: par } : { broken: false };
  const cw = condorcetWinner(groups, n, d);
  out.condorcetWinner = cw === null ? { broken: false, none: true }
    : !same(W, [cw]) ? { broken: true, kind: "one", profile: voters, result: base, candidate: cw } : { broken: false };
  const cl = condorcetLoser(groups, n, d);
  out.condorcetLoser = cl === null ? { broken: false, none: true }
    : W.includes(cl) ? { broken: true, kind: "one", profile: voters, result: base, candidate: cl } : { broken: false };

  // Independence of irrelevant alternatives.
  let best = null;
  for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) {
    for (const g of groups) {
      const xFirst = g.ranking.indexOf(x) < g.ranking.indexOf(y);
      const alts = perms.filter((r) => !same(r, g.ranking) && (r.indexOf(x) < r.indexOf(y)) === xFirst)
        .map((r) => ({ r, s: swaps(r, g.ranking) })).sort((a, b) => a.s - b.s);
      for (const { r } of alts) {
        const cap = best ? best.m - 1 : g.count;
        for (let m = 1; m <= cap; m++) {
          const v2 = switchLast(voters, g.ranking, r, m);
          const res = evalV(v2);
          yield;
          if (res.rel[x][y] !== base.rel[x][y]) { best = { broken: true, kind: "two", profiles: [voters, v2], results: [base, res], pair: [x, y], from: g.ranking, to: r, m }; break; }
        }
      }
    }
  }
  out.iia = best || { broken: false };

  // Non-dictatorship.
  const reverse = (r) => r.slice().reverse();
  const overruled = (ranking, rel) => {
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b && ranking.indexOf(a) < ranking.indexOf(b) && rel[a][b] !== 1) return [a, b];
    return null;
  };
  const per = [];
  for (const g of groups) {
    const i = voters.findIndex((r) => same(r, g.ranking));
    const here = overruled(g.ranking, base.rel);
    if (here) { per.push({ group: g, voter: i, pair: here, at: "here" }); continue; }
    let found = null;
    if (voters.length >= 2) {
      const j = i === 0 ? 1 : 0;
      const q1 = voters.slice(); q1[j] = reverse(g.ranking);
      const q2 = q1.slice(); [q2[i], q2[j]] = [q2[j], q2[i]];
      for (const q of [q1, q2]) {
        const res = evalV(q);
        yield;
        const p = overruled(q[i], res.rel);
        if (p) { found = { group: g, voter: i, pair: p, at: "built", profile: q, result: res, other: j }; break; }
      }
    }
    per.push(found || { group: g, voter: i, pair: null });
  }
  const unbeaten = per.filter((p) => !p.pair);
  if (unbeaten.length && voters.length === 1) {
    // One voter: check every one-voter profile.
    let ever = false;
    for (const r of perms) { const res = evalV([r]); yield; if (overruled(r, res.rel)) { ever = true; break; } }
    out.dictator = ever ? { broken: false, per } : { broken: true, kind: "dictator", per, single: true };
  } else out.dictator = unbeaten.length ? { broken: true, kind: "dictator", per } : { broken: false, per };

  // Monotonicity.
  let mono = null;
  if (W.length === 1) {
    const x = W[0];
    for (const g of groups) {
      const p = g.ranking.indexOf(x);
      for (let k = 1; k <= p; k++) {
        const to = raise(g.ranking, x, k);
        const cap = mono ? mono.m - 1 : g.count;
        for (let m = 1; m <= cap; m++) {
          const v2 = switchLast(voters, g.ranking, to, m);
          const res = evalV(v2);
          yield;
          if (!res.winners.includes(x)) { mono = { broken: true, kind: "two", profiles: [voters, v2], results: [base, res], candidate: x, from: g.ranking, to, m, k }; break; }
        }
      }
    }
  }
  if (!mono) {
    for (let y = 0; y < n && !mono; y++) {
      if (W.includes(y)) continue;
      for (const g of groups) {
        const p = g.ranking.indexOf(y);
        for (let k = 1; k <= n - 1 - p; k++) {
          const low = lower(g.ranking, y, k);
          const cap = mono ? mono.m - 1 : g.count;
          for (let m = 1; m <= cap; m++) {
            const v1 = switchLast(voters, g.ranking, low, m);
            const res = evalV(v1);
            yield;
            if (same(res.winners, [y])) {
              // Undo the lowering in the same voters' places: profile 2 is the visitor's.
              mono = { broken: true, kind: "two", profiles: [v1, voters], results: [res, base], candidate: y, from: low, to: g.ranking, m, k, reversed: true };
              break;
            }
          }
        }
      }
    }
  }
  out.monotonicity = mono || { broken: false, applies: W.length === 1 };

  // Participation.
  let part = null;
  const room = Math.min(voters.length, LIMITS.voters - voters.length);
  for (const r of perms) {
    const cap = part ? part.k - 1 : room;
    for (let k = 1; k <= cap; k++) {
      const v2 = voters.concat(Array.from({ length: k }, () => r));
      const res = evalV(v2);
      yield;
      if (prefers(r, W, res.winners)) { part = { broken: true, kind: "two", profiles: [voters, v2], results: [base, res], ranking: r, k, added: true }; break; }
    }
  }
  for (const g of groups) {
    const cap = part ? part.k - 1 : Math.min(g.count, voters.length - 1);
    for (let k = 1; k <= cap; k++) {
      const v1 = removeLast(voters, g.ranking, k);
      const res = evalV(v1);
      yield;
      if (prefers(g.ranking, res.winners, W)) { part = { broken: true, kind: "two", profiles: [v1, voters], results: [res, base], ranking: g.ranking, k, added: false }; break; }
    }
  }
  out.participation = part || { broken: false };

  // Consistency.
  const ways = groups.reduce((s, g) => s * (g.count + 1), 1) - 2;
  if (voters.length < 2) out.consistency = { broken: false, tooFew: true };
  else if (ways > LIMITS.splits) out.consistency = { broken: false, tooMany: ways };
  else {
    // A split in which none of the shared winners wins the whole electorate is preferred to one where the whole
    // electorate merely adds or drops a tied winner.
    let cons = null, consTie = null;
    const take = new Array(groups.length).fill(0);
    const total = voters.length;
    const gi = voters.map((r) => groups.findIndex((gg) => same(gg.ranking, r)));
    for (let s = 0; s <= ways + 1 && !cons; s++) {
      // take[] counts in mixed radix: group g sends its first take[g] voters to electorate 1.
      let rest = s;
      for (let g = 0; g < groups.length; g++) { take[g] = rest % (groups[g].count + 1); rest = Math.floor(rest / (groups[g].count + 1)); }
      const size1 = take.reduce((a, b) => a + b, 0);
      if (size1 === 0 || size1 === total) continue;
      const seen = groups.map(() => 0);
      const v1 = [], v2 = [];
      voters.forEach((r, i) => { (seen[gi[i]]++ < take[gi[i]] ? v1 : v2).push(r); });
      const r1 = evalV(v1), r2 = evalV(v2);
      yield;
      const both = intersect(r1.winners, r2.winners);
      if (!both.length || same(both, W)) continue;
      const w = { broken: true, kind: "three", profiles: [v1, v2, voters], results: [r1, r2, base], both };
      if (!W.some((x) => both.includes(x))) cons = w; else consTie ||= w;
    }
    cons ||= consTie;
    out.consistency = cons || { broken: false, ways };
  }
  return out;
}

/** checkProfile run to the end in one go (for tests). */
export function checkNow(ruleKey, voters, n) {
  const it = checkProfile(ruleKey, voters, n);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/* ------------------------------------------------------------------ the search over small profiles */

/** Every way of spreading v voters over k rankings, as count vectors, in a fixed order. */
export function compositions(v, k) {
  const out = [];
  const go = (i, left, acc) => {
    if (i === k - 1) { out.push([...acc, left]); return; }
    for (let c = left; c >= 0; c--) go(i + 1, left - c, [...acc, c]);
  };
  go(0, v, []);
  return out;
}

export const SEARCH = { candidates: 3, voters: 11, iiaVoters: 7, addMax: 2, split: [7, 4] };

/**
 * The exhaustive search over small profiles with three candidates. Every profile of 1 to SEARCH.voters voters is a
 * count of how many voters cast each of the six rankings; the rule is run once on each. Then, in order of size:
 * social ordering, weak Pareto and both Condorcet criteria are read off each profile; independence of irrelevant
 * alternatives compares each profile of up to SEARCH.iiaVoters voters with every profile in which one voter casts
 * another ranking that orders the pair in question the same way (any two profiles that agree on a pair are joined by
 * such steps, so this finds a violation among profiles of that size if there is one); monotonicity raises the sole
 * winner one place on one voter's ballot; participation adds one or two voters with the same ranking; consistency
 * joins every profile of up to 7 voters with every profile of up to 4. The dictatorship rule depends on who voter 1
 * is, which a count does not record, so for it the two-profile criteria are settled by its definition instead.
 * Yields after each stretch of work; returns { [criterion]: witness | null }, where null means none in the space.
 */
export function* searchSmall(ruleKey) {
  const n = SEARCH.candidates;
  const perms = permutations(n);
  const K = perms.length;
  const profiles = [];
  const index = new Map();
  for (let v = 1; v <= SEARCH.voters; v++) for (const c of compositions(v, K)) { index.set(c.join(","), profiles.length); profiles.push({ v, c }); }
  const groupsOf = (c) => {
    const g = [];
    c.forEach((k, i) => { if (k) g.push({ ranking: perms[i], count: k }); });
    return g;
  };
  const results = new Array(profiles.length);
  for (let i = 0; i < profiles.length; i++) {
    results[i] = evaluate(ruleKey, groupsOf(profiles[i].c), n);
    if (i % 100 === 99) yield;
  }
  const at = (c) => { const i = index.get(c.join(",")); return i === undefined ? null : i; };
  const prof = (i) => groupsOf(profiles[i].c);
  const out = {};

  // One profile at a time.
  out.ordering = null; out.pareto = null; out.condorcetWinner = null; out.condorcetLoser = null;
  let cwTie = null, clTie = null;
  for (let i = 0; i < profiles.length; i++) {
    if (i % 200 === 199) yield;
    const g = prof(i), r = results[i];
    if (!out.ordering) { const t = orderingViolation(r.rel); if (t) out.ordering = { broken: true, kind: "one", profile: g, result: r, triple: t }; }
    if (!out.pareto) { const p = paretoViolation(g, r.rel, n); if (p) out.pareto = { broken: true, kind: "one", profile: g, result: r, pair: p }; }
    if (!out.condorcetWinner) {
      const cw = condorcetWinner(g, n);
      if (cw !== null && !r.winners.includes(cw)) out.condorcetWinner = { broken: true, kind: "one", profile: g, result: r, candidate: cw };
      else if (cw !== null && !same(r.winners, [cw]) && !cwTie) cwTie = { broken: true, kind: "one", profile: g, result: r, candidate: cw };
    }
    if (!out.condorcetLoser) {
      const cl = condorcetLoser(g, n);
      if (cl !== null && same(r.winners, [cl])) out.condorcetLoser = { broken: true, kind: "one", profile: g, result: r, candidate: cl };
      else if (cl !== null && r.winners.includes(cl) && !clTie) clTie = { broken: true, kind: "one", profile: g, result: r, candidate: cl };
    }
  }
  // A violation in which the candidate is cleanly left out (or cleanly elected) is preferred to one that rests on a tie.
  out.condorcetWinner ||= cwTie;
  out.condorcetLoser ||= clTie;

  if (ruleKey === "dictator") {
    for (const k of ["iia", "monotonicity", "participation", "consistency"]) out[k] = null;
    return out;
  }

  // Independence of irrelevant alternatives: one voter changes ranking, keeping the pair's order.
  out.iia = null;
  search: for (let i = 0; i < profiles.length && profiles[i].v <= SEARCH.iiaVoters; i++) {
    if (i % 40 === 39) yield;
    const c = profiles[i].c;
    for (let x = 0; x < n; x++) for (let y = x + 1; y < n; y++) {
      for (let a = 0; a < K; a++) {
        if (!c[a]) continue;
        const xFirst = perms[a].indexOf(x) < perms[a].indexOf(y);
        for (let b = 0; b < K; b++) {
          if (b === a || (perms[b].indexOf(x) < perms[b].indexOf(y)) !== xFirst) continue;
          const c2 = c.slice(); c2[a]--; c2[b]++;
          const j = at(c2);
          if (results[j].rel[x][y] !== results[i].rel[x][y]) {
            out.iia = { broken: true, kind: "two", profiles: [prof(i), prof(j)], results: [results[i], results[j]], pair: [x, y], from: perms[a], to: perms[b], m: 1 };
            break search;
          }
        }
      }
    }
  }

  // Monotonicity: one voter moves the sole winner up one place.
  out.monotonicity = null;
  search: for (let i = 0; i < profiles.length; i++) {
    if (i % 200 === 199) yield;
    const r = results[i];
    if (r.winners.length !== 1) continue;
    const x = r.winners[0], c = profiles[i].c;
    for (let a = 0; a < K; a++) {
      const p = perms[a].indexOf(x);
      if (!c[a] || p === 0) continue;
      const to = raise(perms[a], x, 1);
      const b = perms.findIndex((q) => same(q, to));
      const c2 = c.slice(); c2[a]--; c2[b]++;
      const j = at(c2);
      if (!results[j].winners.includes(x)) {
        out.monotonicity = { broken: true, kind: "two", profiles: [prof(i), prof(j)], results: [r, results[j]], candidate: x, from: perms[a], to, m: 1, k: 1 };
        break search;
      }
    }
  }

  // Participation: one, then two, voters with the same ranking join.
  out.participation = null;
  search: for (let k = 1; k <= SEARCH.addMax; k++) {
    for (let i = 0; i < profiles.length; i++) {
      if (i % 300 === 299) yield;
      if (profiles[i].v + k > SEARCH.voters) continue;
      const c = profiles[i].c;
      for (let a = 0; a < K; a++) {
        const c2 = c.slice(); c2[a] += k;
        const j = at(c2);
        if (prefers(perms[a], results[i].winners, results[j].winners)) {
          out.participation = { broken: true, kind: "two", profiles: [prof(i), prof(j)], results: [results[i], results[j]], ranking: perms[a], k, added: true };
          break search;
        }
      }
    }
  }

  // Consistency: two electorates that share a winner, joined.
  // A violation in which none of the shared winners wins the joint electorate is preferred to one where the joint
  // result merely adds or drops a tied winner.
  out.consistency = null;
  let consTie = null;
  const [v1max, v2max] = SEARCH.split;
  search: for (let i = 0; i < profiles.length && profiles[i].v <= v1max; i++) {
    if (i % 10 === 9) yield;
    for (let j = 0; j < profiles.length && profiles[j].v <= v2max; j++) {
      const both = intersect(results[i].winners, results[j].winners);
      if (!both.length) continue;
      const u = at(profiles[i].c.map((x, a) => x + profiles[j].c[a]));
      if (same(results[u].winners, both)) continue;
      const w = { broken: true, kind: "three", profiles: [prof(i), prof(j), prof(u)], results: [results[i], results[j], results[u]], both };
      if (!results[u].winners.some((x) => both.includes(x))) { out.consistency = w; break search; }
      consTie ||= w;
    }
  }
  out.consistency ||= consTie;
  return out;
}

/** searchSmall run to the end in one go (for tests). */
export function searchSmallNow(ruleKey) {
  const it = searchSmall(ruleKey);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/** How many profiles the small search covers, for the page. */
export function searchSize() {
  const K = 6;
  let all = 0, iia = 0, v7 = 0, v4 = 0;
  for (let v = 1; v <= SEARCH.voters; v++) {
    const c = compositions(v, K).length;
    all += c;
    if (v <= SEARCH.iiaVoters) iia += c;
    if (v <= SEARCH.split[0]) v7 += c;
    if (v <= SEARCH.split[1]) v4 += c;
  }
  return { all, iia, pairs: v7 * v4 };
}

/* ------------------------------------------------------------------ what is proved */

/**
 * Criteria a rule satisfies at every profile, with the reason, for the cases the page states as settled. Every
 * entry is also checked by the tests: the search must find no violation of it.
 */
export const HOLDS = {
  plurality: {
    ordering: "Candidates are ranked by a number, their first preferences, so the result is always an ordering.",
    dictator: "Plurality treats voters alike, so a dictator would have to be every voter at once, which two voters with opposite rankings make impossible. Even a lone voter is not one: the candidates they do not rank first are left level.",
    monotonicity: "Moving the winner up a ballot can only add to the winner's first preferences and take from a rival's.",
    participation: "A voter who turns up adds one first preference to their favourite and nothing to anyone else, so the result cannot move against them.",
    consistency: "If a candidate has the most first preferences in each of two electorates, they have the most in both together (the encyclopedia's own example).",
  },
  irv: {
    ordering: "The ranking is built tier by tier, so it is always an ordering.",
    pareto: "If every voter ranks x above y, y has no first preferences while x is still in, so y is always among the fewest and goes out before anyone with a vote; y can never win while x remains, so y always lands in a lower tier than x.",
    dictator: "With two or more voters, instant runoff treats voters alike, so no single voter can always prevail. (A lone voter is always copied, so with one voter that voter is a dictator.)",
    condorcetLoser: "A Condorcet loser has no majority of first preferences and loses any final contest of two, so is never elected.",
  },
  borda: {
    ordering: "Candidates are ranked by their points, so the result is always an ordering.",
    pareto: "If every voter ranks x above y, x gets more points than y from every ballot.",
    dictator: "With two or more voters, the Borda count treats voters alike, so no single voter can always prevail. (A lone voter is always copied, so with one voter that voter is a dictator.)",
    monotonicity: "Moving the winner up one place gives them a point and takes one from a rival.",
    condorcetLoser: "A candidate's points equal the head-to-head votes they win; a Condorcet loser wins fewer than half of every contest, so has less than the average and cannot have the most.",
    participation: "A new ballot gives the voter's preferred candidate more points than the one they like less, so it cannot turn the result against them.",
    consistency: "Points add up across electorates, so a candidate with the most points in each has the most in both (Young 1975).",
  },
  copeland: {
    ordering: "Candidates are ranked by a number, wins minus losses, so the result is always an ordering.",
    pareto: "If everyone ranks x above y, x beats y and beats everyone y beats, so x has the higher score.",
    dictator: "With two or more voters, Copeland treats voters alike, so no single voter can always prevail. (A lone voter is always copied, so with one voter that voter is a dictator.)",
    monotonicity: "Moving the winner up can only win them contests; no contest between other candidates changes.",
    condorcetWinner: "A Condorcet winner wins every contest, the highest possible score, and no one else can reach it.",
    condorcetLoser: "A Condorcet loser loses every contest, the lowest possible score.",
  },
  schulze: {
    ordering: "The ranking is built tier by tier, so it is always an ordering.",
    dictator: "With two or more voters, Schulze treats voters alike, so no single voter can always prevail. (A lone voter is always copied, so with one voter that voter is a dictator.)",
    monotonicity: "Schulze (2011) proves that moving a winner up keeps them a winner.",
    condorcetWinner: "A Condorcet winner beats everyone directly, and no chain of defeats reaches them, so they win alone.",
    condorcetLoser: "A Condorcet loser beats no one, so no chain of defeats starts from them and every rival is stronger.",
    pareto: "If everyone ranks x above y, x beats y by every vote, the strongest possible link, and a chain back from y to x of equal strength would need everyone to rank y above x; so y never ties with x or beats them.",
  },
  majority: {
    pareto: "If everyone ranks x above y, x beats y head to head.",
    iia: "Whether x beats y depends only on how many voters rank x above y.",
    dictator: "With two or more voters, pairwise majority treats voters alike, so no single voter can always prevail. (A lone voter is always copied, so with one voter that voter is a dictator.)",
    monotonicity: "Moving a candidate up can only help them in their own contests, so an unbeaten candidate stays unbeaten.",
    condorcetWinner: "A Condorcet winner is the only candidate nobody beats.",
    condorcetLoser: "A Condorcet loser is beaten by everyone, so is never unbeaten.",
    participation: "A new voter who ranks w above y adds to w's lead over y, so y cannot become unbeaten in w's place.",
  },
  dictator: {
    ordering: "The social ranking is voter 1's ranking, which is an ordering.",
    pareto: "If everyone ranks x above y, so does voter 1, and so does society.",
    iia: "Society ranks x and y as voter 1 does, which depends only on voter 1's view of x and y.",
    monotonicity: "The winner is voter 1's favourite; other voters moving them up changes nothing, and voter 1 moving them up keeps them first.",
    participation: "Voters who join after voter 1 change nothing.",
    consistency: "Joined to another electorate, voter 1's electorate still decides, and voter 1 is the same person.",
  },
};
