// Day 99: Coalition Builder. The model, with no DOM code.
// Every coalition of up to 18 parties is examined; the theories of coalition formation are definitions applied to
// that list, and the bargaining outcome is Gamson's law.

import { csv } from "../kit/kit.js";

export const LIMITS = { parties: 18, seats: 100000, name: 60, text: 20000, posts: 100 };

const sum = (a) => a.reduce((s, v) => s + v, 0);

/** Members of a coalition given as a bit mask. */
export const membersOf = (mask, n) => { const out = []; for (let i = 0; i < n; i++) if (mask & (1 << i)) out.push(i); return out; };

/**
 * Facts about one coalition: seats, whether it wins, whether it is minimal winning (every member needed), whether it
 * is connected on the first dimension (no non-member strictly between its leftmost and rightmost members), its range,
 * its seat-weighted centre and dispersion.
 */
export function describe(parties, mask, q, dims) {
  const n = parties.length;
  const m = membersOf(mask, n);
  const seats = sum(m.map((i) => parties[i].seats));
  const win = seats >= q;
  const minimal = win && m.every((i) => seats - parties[i].seats < q);
  const xs = m.map((i) => parties[i].pos[0]);
  const lo = Math.min(...xs), hi = Math.max(...xs);
  let connected = true;
  for (let j = 0; j < n; j++) if (!(mask & (1 << j)) && parties[j].pos[0] > lo && parties[j].pos[0] < hi) { connected = false; break; }
  // Range: the distance between the two members furthest apart (on a line, rightmost minus leftmost).
  let range = 0;
  for (const a of m) for (const b of m) range = Math.max(range, dist(parties[a].pos, parties[b].pos, dims));
  const centre = Array.from({ length: dims }, (_, d) => sum(m.map((i) => parties[i].seats * parties[i].pos[d])) / seats);
  const dispersion = sum(m.map((i) => parties[i].seats * dist(parties[i].pos, centre, dims) ** 2)) / seats;
  return { mask, members: m, seats, win, minimal, connected, range, centre, dispersion, size: m.length, surplus: seats - q };
}
export function dist(a, b, dims) {
  let s = 0;
  for (let d = 0; d < dims; d++) s += (a[d] - b[d]) ** 2;
  return Math.sqrt(s);
}

/**
 * Minimal connected winning (Axelrod): connected and winning, and no longer both once any one member is removed.
 * Removing a member from the middle leaves a gap, so in practice only the two ends must be needed.
 */
export function isMinimalConnected(parties, c, q) {
  if (!c.win || !c.connected) return false;
  const n = parties.length;
  for (const i of c.members) {
    const rest = c.mask & ~(1 << i);
    if (!rest) continue;
    const seats = c.seats - parties[i].seats;
    if (seats < q) continue;
    const xs = membersOf(rest, n).map((j) => parties[j].pos[0]);
    const lo = Math.min(...xs), hi = Math.max(...xs);
    let connected = true;
    for (let j = 0; j < n; j++) if (!(rest & (1 << j)) && parties[j].pos[0] > lo && parties[j].pos[0] < hi) { connected = false; break; }
    if (connected) return false;
  }
  return true;
}

/**
 * Examine every coalition. Runs in slices: call step() until it returns true, then result().
 * Keeps the minimal winning coalitions and the minimal connected winning ones, and counts the winning ones.
 */
export function createSearch(parties, q, dims) {
  const n = parties.length;
  const total = 2 ** n;
  let mask = 1, winning = 0;
  const kept = [];
  return {
    get progress() { return mask / total; },
    step(budget = 1000) {
      const end = Math.min(total, mask + budget);
      for (; mask < end; mask++) {
        let seats = 0, smallest = Infinity, lo = Infinity, hi = -Infinity;
        for (let i = 0; i < n; i++) {
          if (!(mask & (1 << i))) continue;
          const p = parties[i];
          seats += p.seats;
          if (p.seats < smallest) smallest = p.seats;
          if (p.pos[0] < lo) lo = p.pos[0];
          if (p.pos[0] > hi) hi = p.pos[0];
        }
        if (seats < q) continue;
        winning++;
        // Cheap tests first; the full description only for the coalitions that are kept.
        const minimal = seats - smallest < q;
        let connected = true;
        for (let j = 0; j < n && connected; j++) if (!(mask & (1 << j)) && parties[j].pos[0] > lo && parties[j].pos[0] < hi) connected = false;
        if (!minimal && !connected) continue;
        const c = describe(parties, mask, q, dims);
        c.mcw = connected && isMinimalConnected(parties, c, q);
        if (c.minimal || c.mcw) kept.push(c);
      }
      return mask >= total;
    },
    result() { return classify(kept, winning, n); },
  };
}

/** Mark which theory picks which coalitions. Ties are all kept: a theory can predict several coalitions. */
export function classify(kept, winning, n) {
  const keys = { minimum: (c) => c.seats, fewest: (c) => c.size, range: (c) => c.range, dispersion: (c) => c.dispersion };
  const low = { minimum: Infinity, fewest: Infinity, range: Infinity, dispersion: Infinity };
  let mw = 0, mcw = 0;
  for (const c of kept) {
    if (c.mcw) mcw++;
    if (!c.minimal) continue;
    mw++;
    for (const k in keys) { const v = keys[k](c); if (v < low[k]) low[k] = v; }
  }
  const picks = { minimum: [], fewest: [], range: [], dispersion: [] };
  for (const c of kept) {
    const tags = { minimum: false, fewest: false, range: false, dispersion: false };
    if (c.minimal) {
      for (const k in keys) {
        if (Math.abs(keys[k](c) - low[k]) <= 1e-9 * Math.max(1, Math.abs(low[k]))) { tags[k] = true; picks[k].push(c); }
      }
    }
    c.tags = tags;
  }
  return { coalitions: kept, minimalWinning: mw, minimalConnected: mcw, winning, all: 2 ** n - 1, picks };
}

/** Gamson's law: each member's share of the payoff equals its share of the coalition's seats. */
export const gamson = (parties, c) => c.members.map((i) => ({ i, share: parties[i].seats / c.seats }));

/** Cabinet posts in proportion to seats, by largest remainder (Hamilton). Equal remainders go to the larger party. */
export function posts(parties, c, k) {
  const shares = c.members.map((i) => (k * parties[i].seats) / c.seats);
  const base = shares.map(Math.floor);
  let left = k - sum(base);
  const order = shares.map((s, j) => [s - Math.floor(s), j]).sort((a, b) => b[0] - a[0] || parties[c.members[b[1]]].seats - parties[c.members[a[1]]].seats || a[1] - b[1]);
  for (const [, j] of order) { if (left-- <= 0) break; base[j] += 1; }
  return c.members.map((i, j) => ({ i, posts: base[j], exact: shares[j] }));
}

/* -------------------------------------------------------------------- input */

const CELL = (s) => String(s ?? "").trim();
const INT = (s) => { const t = CELL(s).replace(/[,_\s]/g, ""); return /^\d+$/.test(t) ? Number(t) : NaN; };
const NUM = (s) => { const t = CELL(s); return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN; };

/**
 * Read parties: name, seats, x and optionally y (positions on scales of the visitor's choosing, for example 0 to 10).
 * A first line naming the columns is optional. Returns { parties, dims, errors, warnings }.
 */
export function parseParties(text) {
  if (String(text).length > LIMITS.text) return { errors: [`The list is ${String(text).length.toLocaleString("en-GB")} characters long; the limit is ${LIMITS.text.toLocaleString("en-GB")}.`] };
  const rows = csv.parse(String(text)).map((r) => r.map(CELL)).filter((r) => r.some((c) => c !== ""));
  if (!rows.length) return { errors: ["The list is empty. Enter one party per line: name, seats, position (and a second position for two dimensions)."] };
  let body = rows;
  const head = rows[0].map((c) => c.toLowerCase());
  if (head[0] === "name" || head[0] === "party" || head.includes("seats")) body = rows.slice(1);
  if (!body.length) return { errors: ["The list has a header line but no parties under it."] };
  if (body.length > LIMITS.parties) return { errors: [`There are ${body.length} parties; the limit is ${LIMITS.parties} (that is already 262,143 coalitions).`] };
  const errors = [], parties = [], seen = new Map();
  let dims = null;
  body.forEach((r, k) => {
    const line = k + 1 + (body === rows ? 0 : 1);
    const name = r[0] ?? "";
    if (!name) { errors.push(`Line ${line}: the name is empty.`); return; }
    if (name.length > LIMITS.name) { errors.push(`Line ${line}: the name is ${name.length} characters long; the limit is ${LIMITS.name}.`); return; }
    if (seen.has(name.toLowerCase())) { errors.push(`Line ${line}: "${name}" is listed twice (also on line ${seen.get(name.toLowerCase())}).`); return; }
    seen.set(name.toLowerCase(), line);
    const seats = INT(r[1]);
    if (!Number.isFinite(seats) || seats < 1 || seats > LIMITS.seats) { errors.push(`Line ${line} (${name}): the seats must be a whole number from 1 to 100,000${r[1] ? `; "${r[1].slice(0, 30)}" is not` : ""}.`); return; }
    const x = NUM(r[2]), hasY = CELL(r[3]) !== "", y = NUM(r[3]);
    if (!Number.isFinite(x) || Math.abs(x) > 1e6) { errors.push(`Line ${line} (${name}): the position must be a number (for example 3.5) between -1,000,000 and 1,000,000.`); return; }
    if (hasY && (!Number.isFinite(y) || Math.abs(y) > 1e6)) { errors.push(`Line ${line} (${name}): the second position must be a number between -1,000,000 and 1,000,000.`); return; }
    const d = hasY ? 2 : 1;
    if (dims != null && d !== dims) { errors.push(`Line ${line} (${name}): give every party ${dims === 2 ? "two positions" : "one position"}, or none of them a second.`); return; }
    dims = d;
    parties.push({ name, seats, pos: hasY ? [x, y] : [x] });
  });
  if (errors.length) return { errors };
  if (parties.length < 2) return { errors: ["At least two parties are needed."] };
  return { parties, dims, errors: null, total: sum(parties.map((p) => p.seats)) };
}

/** The quota: a whole number of seats from 1 to the total. */
export function checkQuota(q, total) {
  if (!Number.isInteger(q) || q < 1) return "The majority must be a whole number of seats, at least 1.";
  if (q > total) return `The majority is more than all ${total.toLocaleString("en-GB")} seats. Lower it.`;
  return "";
}
