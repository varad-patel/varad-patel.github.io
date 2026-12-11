// Day 105: Seats versus Votes. The model, with no DOM code.
// Disproportionality (Gallagher's least-squares index, Loosemore-Hanby) and the effective number of parties,
// computed on "units": parties, independent candidates, or groups of zero-seat candidates kept as aggregates.

/**
 * Gallagher's published values for the elections bundled here, from his "Election indices" document of 16 June 2025
 * (Trinity College Dublin). Netherlands 2025 came after that version. India 2004 to 2014 only: his series starts in 2004.
 */
export const PUBLISHED = {
  "united-kingdom-2010": { lsq: 15.13, enep: 3.72, enpp: 2.57 },
  "united-kingdom-2015": { lsq: 15.02, enep: 3.93, enpp: 2.54 },
  "united-kingdom-2017": { lsq: 6.47, enep: 2.89, enpp: 2.48 },
  "united-kingdom-2019": { lsq: 11.8, enep: 3.23, enpp: 2.39 },
  "united-kingdom-2024": { lsq: 23.64, enep: 4.76, enpp: 2.24 },
  "india-2004": { lsq: 4.53, enep: 7.59, enpp: 6.52 },
  "india-2009": { lsq: 7.83, enep: 7.74, enpp: 5.01 },
  "india-2014": { lsq: 17.53, enep: 6.82, enpp: 3.45 },
  "germany-2025": { lsq: 6.49, enep: 6.64, enpp: 5.11 },
  "netherlands-2023": { lsq: 1.46, enep: 7.64, enpp: 7.03 },
};

const unit = (name, votes, seats, kind, n = 1, sumSq = votes * votes) => ({ name, votes, seats, kind, n, sumSq });

/**
 * The units for an election. Each winning independent is a party of one. Losing independents are either each a
 * party of one (kept as one aggregate with n members and their sum of squared votes) or, with `poolIndependents`,
 * one group. Parties below `othersBelow` (a share of the vote, 0 to 1) are lumped into one "Others" unit.
 */
export const SPEAKER = "Speaker seeking re-election";
export function unitsOf(e, { poolIndependents = false, othersBelow = 0 } = {}) {
  const out = e.parties.map(([name, votes, seats]) => unit(name, votes, seats, name === SPEAKER ? "speaker" : "party"));
  const [nLose, vLose, sqLose] = e.indLosers || [0, 0, 0];
  if (poolIndependents) {
    const w = e.indWinners || [];
    const votes = w.reduce((s, x) => s + x[1], 0) + vLose;
    if (w.length || nLose) out.push(unit(`Independents (${w.length + nLose} candidates)`, votes, w.length, "pooled"));
  } else {
    for (const [name, votes] of e.indWinners || []) out.push(unit(name, votes, 1, "independent"));
    if (nLose) out.push(unit(`Other independent candidates (${nLose}, each counted as a party)`, vLose, 0, "independents", nLose, sqLose));
  }
  if (!(othersBelow > 0)) return out;
  const V = out.reduce((s, u) => s + u.votes, 0);
  const keep = [], lump = [];
  for (const u of out) (u.votes / V < othersBelow ? lump : keep).push(u);
  if (lump.length < 2) return out;
  const votes = lump.reduce((s, u) => s + u.votes, 0), seats = lump.reduce((s, u) => s + u.seats, 0);
  const members = lump.reduce((s, u) => s + u.n, 0);
  keep.push(unit(`Others (${members} below ${fmtShare(othersBelow)})`, votes, seats, "others"));
  return keep;
}
const fmtShare = (x) => `${Number((x * 100).toFixed(2))}%`;

/**
 * Indices on units. Shares in per cent for LSq and LH, as Gallagher reports them.
 *   LSq = sqrt( (1/2) * sum (v_i - s_i)^2 )      Gallagher (1991)
 *   LH  = (1/2) * sum |v_i - s_i|                 Loosemore and Hanby (1971)
 *   ENEP = 1 / sum v_i^2, ENPP = 1 / sum s_i^2    Laakso and Taagepera (1979), shares as fractions
 * An aggregate of n zero-seat members contributes sum of its members' v^2 and v, which is the same as listing them.
 */
export function indices(units) {
  if (!Array.isArray(units) || units.length < 1) return { error: "There are no parties to compare." };
  const V = units.reduce((s, u) => s + u.votes, 0), S = units.reduce((s, u) => s + u.seats, 0);
  if (!(V > 0)) return { error: "The votes add up to zero, so there are no vote shares." };
  if (!(S > 0)) return { error: "The seats add up to zero, so there are no seat shares." };
  let sq = 0, abs = 0, v2 = 0, s2 = 0;
  for (const u of units) {
    if (u.n > 1 && u.seats) throw new Error("an aggregate of several candidates cannot hold seats");
    const v = u.votes / V, s = u.seats / S;
    sq += u.sumSq / (V * V) - 2 * v * s + s * s;
    abs += Math.abs(v - s);
    v2 += u.sumSq / (V * V);
    s2 += s * s;
  }
  const count = units.reduce((s, u) => s + u.n, 0);
  return {
    V, S, parties: count,
    lsq: 100 * Math.sqrt(Math.max(0, sq) / 2),
    lh: 100 * abs / 2,
    enep: 1 / v2,
    enpp: 1 / s2,
  };
}

/** Per-unit rows: vote and seat shares (fractions), the gap in points and the advantage ratio s/v. */
export function rows(units) {
  const V = units.reduce((s, u) => s + u.votes, 0), S = units.reduce((s, u) => s + u.seats, 0);
  return units.map((u) => {
    const v = u.votes / V, s = u.seats / S;
    return { ...u, v, s, gap: 100 * (s - v), ratio: u.n > 1 ? null : v > 0 ? s / v : null };
  }).sort((a, b) => b.votes - a.votes || b.seats - a.seats || a.name.localeCompare(b.name));
}

/**
 * Seats allocated in proportion to national votes. method: "sainte-lague" | "dhondt" | "hare" (largest remainder).
 * Pass the units that may win seats (the page passes registered parties only, as Gallagher does in his illustration
 * for the UK in 2024). A unit whose share of `totalVotes` (default: the units' own votes) is below `threshold` gets
 * nothing. Ties for the last seat are broken by votes, then by name, and reported.
 */
export function allocate(units, seats, { method = "sainte-lague", threshold = 0, totalVotes } = {}) {
  if (!Number.isInteger(seats) || seats < 1) return { error: "The number of seats must be a whole number of at least 1." };
  const V = totalVotes ?? units.reduce((s, u) => s + u.votes, 0);
  const eligible = units.filter((u) => u.n === 1 && u.votes > 0 && u.votes / V >= threshold);
  if (!eligible.length) return { error: "No party passes the threshold." };
  const won = new Map(eligible.map((u) => [u.name, 0]));
  let tie = false, lastQuotient = 0;
  if (method === "hare") {
    const Ve = eligible.reduce((s, u) => s + u.votes, 0);
    const quota = Ve / seats;
    let given = 0;
    const rem = eligible.map((u) => { const q = u.votes / quota, f = Math.floor(q); won.set(u.name, f); given += f; return { u, r: q - f }; });
    rem.sort((a, b) => b.r - a.r || b.u.votes - a.u.votes || a.u.name.localeCompare(b.u.name));
    const left = seats - given;
    if (left > 0 && left < rem.length && Math.abs(rem[left - 1].r - rem[left].r) < 1e-12) tie = true;
    for (let i = 0; i < left; i++) won.set(rem[i].u.name, won.get(rem[i].u.name) + 1);
    lastQuotient = left > 0 ? quota * rem[left - 1].r : quota;
  } else {
    const div = method === "dhondt" ? (k) => k + 1 : (k) => 2 * k + 1;
    // Highest averages: give seats one at a time to the largest quotient votes / div(seats so far).
    const heap = eligible.map((u) => ({ u, k: 0, q: u.votes / div(0) }));
    const better = (a, b) => a.q > b.q || (a.q === b.q && (a.u.votes > b.u.votes || (a.u.votes === b.u.votes && a.u.name < b.u.name)));
    for (let i = 0; i < seats; i++) {
      let best = 0;
      for (let j = 1; j < heap.length; j++) if (better(heap[j], heap[best])) best = j;
      const h = heap[best];
      lastQuotient = h.q;
      won.set(h.u.name, h.k + 1);
      h.k += 1; h.q = h.u.votes / div(h.k);
    }
    // A tie: the best quotient left equals the last one used.
    const next = Math.max(...heap.map((h) => h.q));
    if (Math.abs(next - lastQuotient) < 1e-9 * Math.max(1, lastQuotient)) tie = true;
  }
  return { seats: won, tie, lastQuotient };
}

/** The same units with seats replaced by an allocation (units without seats keep zero). */
export const withSeats = (units, won) => units.map((u) => ({ ...u, seats: won.get(u.name) ?? 0 }));

const MAX_ROWS = 300, MAX_NAME = 80, MAX_VOTES = 2e9, MAX_SEATS = 10000;

/**
 * Parse "party, votes, seats" lines (comma, tab or semicolon; a header line is allowed). Returns { units } or
 * { error } naming the line to fix. Thousands separators in numbers ("1,234" only when the separator is a tab or ";").
 */
export function parseElection(text) {
  if (typeof text !== "string" || !text.trim()) return { error: "Type at least two lines, each with a party, its votes and its seats." };
  if (text.length > 60000) return { error: "That is more than 60,000 characters. Paste at most 300 parties." };
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > MAX_ROWS + 1) return { error: `That is ${lines.length} lines. The limit is ${MAX_ROWS} parties.` };
  const first = lines[0];
  const sep = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const units = [];
  const names = new Set();
  for (let i = 0; i < lines.length; i++) {
    const cells = lines[i].split(sep).map((c) => c.trim());
    const at = `Line ${i + 1}`;
    if (cells.length !== 3) {
      if (i === 0 && cells.length >= 2) return { error: `${at} has ${cells.length} values. Each line needs exactly three: party, votes, seats.` };
      return { error: `${at} has ${cells.length} value${cells.length === 1 ? "" : "s"}. Each line needs exactly three: party, votes, seats${sep === "," ? " (do not use commas inside numbers)" : ""}.` };
    }
    const [name, vRaw, sRaw] = cells;
    const num = (x) => (sep === "," ? x : x.replace(/[,\s]/g, ""));
    const v = Number(num(vRaw)), s = Number(num(sRaw));
    if (i === 0 && !/\d/.test(vRaw) && !/\d/.test(sRaw)) continue; // a header line: no digits in either number column
    if (!name) return { error: `${at} has no party name.` };
    if (name.length > MAX_NAME) return { error: `${at}: the party name is ${name.length} characters long. Shorten it to ${MAX_NAME} or fewer.` };
    if (!/^\d+$/.test(num(vRaw)) || !Number.isFinite(v)) return { error: `${at}: votes must be a whole number of 0 or more, not "${vRaw.slice(0, 20)}".` };
    if (!/^\d+$/.test(num(sRaw)) || !Number.isFinite(s)) return { error: `${at}: seats must be a whole number of 0 or more, not "${sRaw.slice(0, 20)}".` };
    if (v > MAX_VOTES) return { error: `${at}: ${vRaw} votes is more than the limit of 2,000,000,000.` };
    if (s > MAX_SEATS) return { error: `${at}: ${sRaw} seats is more than the limit of 10,000.` };
    const key = name.toLowerCase();
    if (names.has(key)) return { error: `${at}: "${name}" appears twice. Give each party one line.` };
    names.add(key);
    units.push(unit(name, v, s, "party"));
  }
  if (units.length < 2) return { error: "Enter at least two parties." };
  // The line check above allows one extra line for a header; without a header that line is a 301st party.
  if (units.length > MAX_ROWS) return { error: `That is ${units.length} parties. The limit is ${MAX_ROWS} parties.` };
  if (units.every((u) => u.votes === 0)) return { error: "Every party has zero votes. Enter the votes each party won." };
  if (units.every((u) => u.seats === 0)) return { error: "Every party has zero seats. Enter the seats each party won." };
  return { units };
}
