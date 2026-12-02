// Day 94: Apportionment Paradoxes. The model, with no DOM code.
// Six apportionment methods, the quota rule, and searches for the Alabama, population and new-states paradoxes.
// All arithmetic that decides a seat is exact: populations are whole numbers, Hamilton's quotas are compared as
// integer remainders, and a divisor method compares two priorities exactly (with BigInt) whenever the floating-point
// values are too close to call.

import { csv } from "../kit/kit.js";

export const LIMITS = { states: 100, seats: 10000, population: 1e10, name: 60, text: 20000, minimum: 5 };

export const METHODS = [
  { key: "hamilton", short: "Hamilton", name: "Hamilton (largest remainder)", divisor: false },
  { key: "jefferson", short: "Jefferson", name: "Jefferson (D'Hondt)", divisor: true, rule: "round down" },
  { key: "webster", short: "Webster", name: "Webster (Sainte-Laguë)", divisor: true, rule: "round at the arithmetic mean, a + ½" },
  { key: "adams", short: "Adams", name: "Adams", divisor: true, rule: "round up" },
  { key: "dean", short: "Dean", name: "Dean", divisor: true, rule: "round at the harmonic mean, 2a(a + 1)/(2a + 1)" },
  { key: "hh", short: "Huntington-Hill", name: "Huntington-Hill (equal proportions)", divisor: true, rule: "round at the geometric mean, √(a(a + 1))" },
];
export const methodOf = (key) => METHODS.find((m) => m.key === key);

/** The rounding point D(a) between a and a + 1 seats: a state with a seats gets the next one when p / λ ≥ D(a). */
export function roundingPoint(key, a) {
  switch (key) {
    case "jefferson": return a + 1;
    case "webster": return a + 0.5;
    case "adams": return a;
    case "dean": return (2 * a * (a + 1)) / (2 * a + 1);
    case "hh": return Math.sqrt(a * (a + 1));
    default: throw new Error(`not a divisor method: ${key}`);
  }
}
/** Methods whose rounding point at 0 is 0 give every state a first seat before any state gets a second. */
export const givesEveryoneOne = (key) => key === "adams" || key === "dean" || key === "hh";

/**
 * Compare the priority p_i / D(a_i) with p_j / D(a_j) exactly. Returns 1, 0 or -1.
 * The integer forms: Jefferson p_i(a_j + 1) vs p_j(a_i + 1); Webster p_i(2a_j + 1) vs p_j(2a_i + 1); Adams p_i a_j vs
 * p_j a_i; Dean p_i a_j(a_j + 1)(2a_i + 1) vs p_j a_i(a_i + 1)(2a_j + 1); Huntington-Hill p_i² a_j(a_j + 1) vs
 * p_j² a_i(a_i + 1). A rounding point of 0 (Adams, Dean and Huntington-Hill at a = 0) is an infinite priority.
 */
export function comparePriority(key, pi, ai, pj, aj) {
  const di = roundingPoint(key, ai), dj = roundingPoint(key, aj);
  if (di === 0 || dj === 0) return di === 0 && dj === 0 ? Math.sign(pi - pj) : di === 0 ? 1 : -1;
  const x = pi / di, y = pj / dj;
  if (Math.abs(x - y) > 1e-9 * Math.max(x, y)) return x > y ? 1 : -1;
  const P = BigInt(pi), Q = BigInt(pj), A = BigInt(ai), B = BigInt(aj);
  let l, r;
  switch (key) {
    case "jefferson": l = P * (B + 1n); r = Q * (A + 1n); break;
    case "webster": l = P * (2n * B + 1n); r = Q * (2n * A + 1n); break;
    case "adams": l = P * B; r = Q * A; break;
    case "dean": l = P * B * (B + 1n) * (2n * A + 1n); r = Q * A * (A + 1n) * (2n * B + 1n); break;
    case "hh": l = P * P * B * (B + 1n); r = Q * Q * A * (A + 1n); break;
    default: throw new Error(key);
  }
  return l > r ? 1 : l < r ? -1 : 0;
}

/** Exact floor of h·p / P and the remainder (h·p mod P), for whole numbers whose product stays below 2^53. */
export function quotaParts(h, p, P) {
  const num = h * p;
  let fl = Math.floor(num / P);
  let rem = num - fl * P;
  if (rem < 0) { fl -= 1; rem += P; } else if (rem >= P) { fl += 1; rem -= P; }
  return { floor: fl, rem };
}

const sum = (a) => a.reduce((s, v) => s + v, 0);

/** Hamilton's method on the states in `idx` with H seats. Returns seats (indexed like idx) and any tie at the cut. */
function hamiltonCore(pops, idx, H) {
  const P = sum(idx.map((i) => pops[i]));
  const parts = idx.map((i) => quotaParts(H, pops[i], P));
  const seats = parts.map((q) => q.floor);
  const left = H - sum(seats);
  // Largest remainders first; equal remainders go to the state listed first.
  const order = idx.map((_, k) => k).sort((a, b) => parts[b].rem - parts[a].rem || a - b);
  for (let k = 0; k < left; k++) seats[order[k]] += 1;
  // A tie at the cut: the states with the remainder of the last spare seat given, some of which got a seat and some not.
  let tie = null;
  if (left > 0 && left < order.length && parts[order[left - 1]].rem === parts[order[left]].rem) {
    const r = parts[order[left - 1]].rem;
    const tied = order.filter((k) => parts[k].rem === r);
    tie = { states: tied.map((k) => idx[k]).sort((a, b) => a - b), seats: tied.filter((k) => order.indexOf(k) < left).length };
  }
  return { seats, tie };
}

/**
 * Hamilton's method with a minimum of m seats. States whose quota is below m get m and leave the calculation; the
 * quotas of the rest are worked out again with the seats that remain, until no quota is below m. The remaining
 * states then share the remaining seats by largest remainder.
 */
export function hamilton(pops, h, m = 0) {
  const n = pops.length;
  const fixed = new Array(n).fill(false);
  if (m > 0) {
    for (;;) {
      const rest = pops.map((_, i) => i).filter((i) => !fixed[i]);
      const H = h - m * (n - rest.length);
      const P = sum(rest.map((i) => pops[i]));
      const low = rest.filter((i) => H * pops[i] < m * P);
      if (!low.length || low.length === rest.length) { for (const i of low) fixed[i] = true; break; }
      for (const i of low) fixed[i] = true;
    }
  }
  const rest = pops.map((_, i) => i).filter((i) => !fixed[i]);
  const seats = new Array(n).fill(m);
  let tie = null;
  if (rest.length) {
    const core = hamiltonCore(pops, rest, h - m * (n - rest.length));
    rest.forEach((i, k) => { seats[i] = core.seats[k]; });
    tie = core.tie;
  }
  return { seats, tie };
}

/**
 * A divisor method by highest priority: every state starts with its minimum (at least one seat for Adams, Dean and
 * Huntington-Hill), then each further seat goes to the state with the largest p / D(a), equal priorities to the state
 * listed first. The result is the same as rounding every p / λ at the method's rounding points for a suitable divisor λ.
 * Each state's current priority is kept as a float, so a seat costs one pass of float comparisons; two priorities
 * within one part in a billion of each other are compared exactly by comparePriority.
 */
export function divisor(key, pops, h, m = 0) {
  const start = Math.max(m, givesEveryoneOne(key) ? 1 : 0);
  const n = pops.length;
  const seats = pops.map(() => start);
  const prio = new Float64Array(n);
  const priority = (i) => { const d = roundingPoint(key, seats[i]); return d === 0 ? Infinity : pops[i] / d; };
  for (let i = 0; i < n; i++) prio[i] = priority(i);
  let last = -1;
  for (let k = sum(seats); k < h; k++) {
    let best = 0;
    for (let i = 1; i < n; i++) {
      const x = prio[i], y = prio[best];
      if (x > y * (1 + 1e-9)) best = i;
      else if (x >= y * (1 - 1e-9) && comparePriority(key, pops[i], seats[i], pops[best], seats[best]) > 0) best = i;
    }
    seats[best] += 1;
    prio[best] = priority(best);
    last = best;
  }
  // A tie at the cut: some state's next priority equals the priority of the last seat given. The tie then covers every
  // state that received a seat at that priority and every state waiting at it.
  let tie = null;
  if (last >= 0) {
    const at = (i, a) => comparePriority(key, pops[i], a, pops[last], seats[last] - 1) === 0;
    const waiting = pops.map((_, i) => i).filter((i) => i !== last && at(i, seats[i]));
    if (waiting.length) {
      const received = pops.map((_, i) => i).filter((i) => seats[i] > start && at(i, seats[i] - 1));
      tie = { states: [...received, ...waiting].sort((a, b) => a - b), seats: received.length };
    }
  }
  return { seats, tie };
}

/** Check that a problem can be solved, and say what to change if not. */
export function feasibility(key, n, h, m) {
  const need = n * Math.max(m, givesEveryoneOne(key) ? 1 : 0);
  if (h < need) {
    return m >= 1
      ? `${need} seats are needed to give each of the ${n} states its minimum of ${m}.`
      : `it gives every state a seat before any state gets a second, so it needs at least ${n} seats for ${n} states.`;
  }
  return "";
}

export function apportion(key, pops, h, m = 0) {
  return key === "hamilton" ? hamilton(pops, h, m) : divisor(key, pops, h, m);
}

/** Each state's quota h·p/P with its exact floor and ceiling, and whether each allocation keeps to quota. */
export function quotas(pops, h) {
  const P = sum(pops);
  return pops.map((p) => {
    const q = quotaParts(h, p, P);
    return { value: (h * p) / P, lower: q.floor, upper: q.floor + (q.rem > 0 ? 1 : 0) };
  });
}
export function quotaCheck(seats, qs, m = 0) {
  const out = [];
  seats.forEach((a, i) => {
    if (a < qs[i].lower) out.push({ i, side: "below", seats: a, bound: qs[i].lower });
    else if (a > qs[i].upper) out.push({ i, side: "above", seats: a, bound: qs[i].upper, byMinimum: a === m && m > qs[i].upper });
  });
  return out;
}

/* ---------------------------------------------------------------- paradoxes */

/**
 * Alabama paradox: a larger house in which a state has fewer seats. Scans house sizes H in [from, to) and compares
 * Hamilton at H with Hamilton at H + 1. Divisor methods give seats one at a time in order of priority, so they never
 * show it.
 */
export function alabamaScan(pops, m, from, to, prev = null) {
  const hits = [];
  let before = prev && prev.h === from ? prev.seats : hamilton(pops, from, m).seats;
  for (let H = from; H < to; H++) {
    const after = hamilton(pops, H + 1, m).seats;
    const losers = [];
    before.forEach((a, i) => { if (after[i] < a) losers.push(i); });
    if (losers.length) hits.push({ h: H, losers, before, after });
    before = after;
  }
  return { hits, last: { h: to, seats: before } };
}

/** The growth steps tried by the population-paradox search, as fractions: 0.5% to 30% in steps of 0.5%. */
export const GROWTH_STEPS = Array.from({ length: 60 }, (_, k) => (k + 1) / 200);

/**
 * Population paradox, from one list of populations: let state k grow by the fraction t and the others stay as they
 * are. If some other state i then loses a seat while a third state j gains one, i and j kept the same ratio of
 * populations and yet a seat moved from i to j (a breach of population monotonicity, Balinski and Young). The
 * example is then made strict by letting i grow too, by a hundredth of k's growth, so that i grows faster than j.
 * Returns the examples for one growth step, for every state k or only those listed in `ks` (so that the page can
 * search one state at a time).
 */
export function populationSearchStep(pops, h, m, t, base = null, ks = null) {
  const a = base || hamilton(pops, h, m).seats;
  const found = [];
  for (const k of ks ?? pops.keys()) {
    const grown = pops.slice();
    grown[k] = Math.round(pops[k] * (1 + t));
    if (grown[k] > LIMITS.population) continue;
    const b = hamilton(grown, h, m).seats;
    for (let i = 0; i < pops.length; i++) {
      if (i === k || b[i] >= a[i]) continue;
      for (let j = 0; j < pops.length; j++) {
        if (j === k || j === i || b[j] <= a[j]) continue;
        // Try i growing by a hundredth, then a thousandth of k's rate, then by one person.
        let best = null;
        for (const add of [Math.round((pops[i] * t) / 100), Math.round((pops[i] * t) / 1000), 1]) {
          if (add < 1) continue;
          const strict = grown.slice();
          strict[i] = pops[i] + add;
          const c = hamilton(strict, h, m).seats;
          if (c[i] < a[i] && c[j] > a[j]) { best = { pops: strict, after: c, add }; break; }
        }
        found.push(best
          ? { k, t, i, j, strict: true, add: best.add, pops: best.pops, before: a, after: best.after }
          : { k, t, i, j, strict: false, add: 0, pops: grown, before: a, after: b });
      }
    }
  }
  return found;
}

/**
 * Population paradox between two lists (an earlier and a later census): state i grew by a larger factor than state
 * j, yet i loses a seat and j gains one. Growth factors are compared exactly: later_i · p_j > later_j · p_i.
 */
export function populationPairs(pops, later, seatsBefore, seatsAfter) {
  const out = [];
  for (let i = 0; i < pops.length; i++) {
    if (seatsAfter[i] >= seatsBefore[i]) continue;
    for (let j = 0; j < pops.length; j++) {
      if (j === i || seatsAfter[j] <= seatsBefore[j]) continue;
      if (BigInt(later[i]) * BigInt(pops[j]) > BigInt(later[j]) * BigInt(pops[i])) out.push({ i, j, gi: later[i] / pops[i], gj: later[j] / pops[j] });
    }
  }
  return out;
}

/**
 * New-states paradox: take state k out together with the seats it receives, and share the rest among the others. If
 * their seats change, then adding k with its own seats moves seats between states that did not change at all.
 */
export function newStatesCheck(key, pops, h, m, seats) {
  const out = [];
  if (pops.length < 3) return out;
  for (let k = 0; k < pops.length; k++) {
    const others = pops.filter((_, i) => i !== k);
    const H = h - seats[k];
    if (H < others.length * Math.max(m, givesEveryoneOne(key) ? 1 : 0)) continue;
    const b = apportion(key, others, H, m).seats;
    const moves = [];
    let at = 0;
    for (let i = 0; i < pops.length; i++) {
      if (i === k) continue;
      if (b[at] !== seats[i]) moves.push({ i, without: b[at], with: seats[i] });
      at++;
    }
    if (moves.length) out.push({ k, moves });
  }
  return out;
}

/* -------------------------------------------------------------------- input */

const CELL = (s) => String(s ?? "").trim();
const NUM = (s) => {
  const t = CELL(s).replace(/[,_\s]/g, "");
  return /^\d+$/.test(t) ? Number(t) : NaN;
};

/**
 * Read the states from CSV text. Columns: name, population, and optionally later (a second population, for the
 * population paradox) and current (seats each state holds now, shown for comparison). A first line that names the
 * columns is optional; without one the columns are taken in that order. Returns { states, errors, warnings }.
 */
export function parseStates(text) {
  const errors = [], warnings = [];
  if (String(text).length > LIMITS.text) return { errors: [`The list is ${String(text).length.toLocaleString("en-GB")} characters long; the limit is ${LIMITS.text.toLocaleString("en-GB")}.`] };
  const rows = csv.parse(String(text)).map((r) => r.map(CELL)).filter((r) => r.some((c) => c !== ""));
  if (!rows.length) return { errors: ["The list is empty. Enter one state per line: a name, a comma and its population."] };
  let cols = { name: 0, population: 1, later: 2, current: 3 };
  let body = rows;
  const head = rows[0].map((c) => c.toLowerCase());
  if (head.includes("name") || head.includes("population") || head.includes("state")) {
    const find = (...names) => head.findIndex((c) => names.includes(c));
    cols = { name: find("name", "state"), population: find("population", "pop"), later: find("later", "population later", "later population"), current: find("current", "seats now", "current seats", "seats") };
    if (cols.name < 0 || cols.population < 0) return { errors: ["The first line names the columns but has no name or population column. Use: name,population (and optionally later,current)."] };
    body = rows.slice(1);
  } else if (Number.isFinite(NUM(rows[0][0])) && !Number.isFinite(NUM(rows[0][1]))) {
    return { errors: ["The first column should be the state's name and the second its population."] };
  }
  if (!body.length) return { errors: ["The list has a header line but no states under it."] };
  if (body.length > LIMITS.states) return { errors: [`There are ${body.length} states; the limit is ${LIMITS.states}.`] };
  const states = [];
  const seen = new Map();
  body.forEach((r, k) => {
    const line = k + 1 + (body === rows ? 0 : 1);
    const name = r[cols.name] ?? "";
    const pop = NUM(r[cols.population]);
    if (!name) { errors.push(`Line ${line}: the name is empty.`); return; }
    if (name.length > LIMITS.name) { errors.push(`Line ${line}: the name is ${name.length} characters long; the limit is ${LIMITS.name}.`); return; }
    if (seen.has(name.toLowerCase())) { errors.push(`Line ${line}: "${name}" is listed twice (also on line ${seen.get(name.toLowerCase())}).`); return; }
    seen.set(name.toLowerCase(), line);
    if (!Number.isFinite(pop) || pop < 1) { errors.push(`Line ${line} (${name}): the population must be a whole number of at least 1, written without decimals${r[cols.population] ? `; "${r[cols.population].slice(0, 30)}" is not` : ""}.`); return; }
    if (pop > LIMITS.population) { errors.push(`Line ${line} (${name}): the population is above the limit of 10,000,000,000.`); return; }
    const s = { name, pop };
    if (cols.later >= 0 && CELL(r[cols.later]) !== "") {
      const v = NUM(r[cols.later]);
      if (!Number.isFinite(v) || v < 1 || v > LIMITS.population) { errors.push(`Line ${line} (${name}): the later population must be a whole number from 1 to 10,000,000,000.`); return; }
      s.later = v;
    }
    if (cols.current >= 0 && CELL(r[cols.current]) !== "") {
      const v = NUM(r[cols.current]);
      if (!Number.isFinite(v) || v > LIMITS.seats) { errors.push(`Line ${line} (${name}): the current seats must be a whole number from 0 to 10,000.`); return; }
      s.current = v;
    }
    states.push(s);
  });
  if (errors.length) return { errors };
  if (states.length < 2) return { errors: ["At least two states are needed."] };
  const withLater = states.filter((s) => s.later != null).length;
  if (withLater && withLater < states.length) warnings.push(`Only ${withLater} of ${states.length} states have a later population, so the comparison of two censuses is left out. Give every state one, or none.`);
  const withCurrent = states.filter((s) => s.current != null).length;
  if (withCurrent && withCurrent < states.length) warnings.push(`Only ${withCurrent} of ${states.length} states have current seats, so that column is left out.`);
  if (sum(states.map((s) => s.pop)) * LIMITS.seats > Number.MAX_SAFE_INTEGER) return { errors: ["The populations add up to more than the tool can handle exactly (about 900 billion)."] };
  return {
    states: states.map((s) => ({ name: s.name, pop: s.pop, later: withLater === states.length ? s.later : undefined, current: withCurrent === states.length ? s.current : undefined })),
    errors: null,
    warnings,
  };
}

/** Everything the page shows for one problem. */
export function solve(states, h, m) {
  const pops = states.map((s) => s.pop);
  const qs = quotas(pops, h);
  const results = METHODS.map((method) => {
    const why = feasibility(method.key, pops.length, h, m);
    if (why) return { method, error: why };
    const r = apportion(method.key, pops, h, m);
    return { method, seats: r.seats, tie: r.tie, outside: quotaCheck(r.seats, qs, m) };
  });
  return { pops, quotas: qs, results, total: sum(pops) };
}
