// Day 102: Polarisation Index. The model, with no DOM code.
// Part 1: distance measures on party positions (V-Party expert codings) weighted by votes or seats.
// Part 2: partisanship of parliamentary speech from word frequencies (Gentzkow, Shapiro and Taddy's estimators).

import { rng, stats } from "../kit/kit.js";

/* ---------------------------------------------------------------- positions */

/** The two position scales, as V-Party codes them, and their stretch to 0-10. */
export const DIMENSIONS = {
  econ: { label: "Economic left-right", max: 6, ends: ["Far-left (0)", "Far-right (6)"] },
  immig: { label: "Immigration", max: 4, ends: ["Strongly opposes (0)", "Strongly supports (4)"] },
};

export const MEASURES = {
  dalton: { label: "Dalton index, vote-weighted", short: "Dalton (votes)" },
  seats: { label: "Dalton formula, seat-weighted", short: "Seat-weighted" },
  equal: { label: "Dalton formula, every party equal", short: "Unweighted" },
  top2: { label: "Distance between the two largest parties", short: "Two largest" },
  range: { label: "Range: most distant pair of parties", short: "Range" },
};

/**
 * Parties of one election that can be measured: a position on the dimension and a positive weight.
 * `minVote` (per cent) drops parties below that vote share. Positions are stretched to 0-10.
 */
export function measurable(parties, dim, { minVote = 0 } = {}) {
  const max = DIMENSIONS[dim].max;
  return parties
    .filter((p) => Number.isFinite(p[dim]) && Number.isFinite(p.vote) && p.vote > 0 && p.vote >= minVote)
    .map((p) => ({ ...p, x: (p[dim] * 10) / max }));
}

/**
 * Dalton's index with weights w (any non-negative numbers; they are rescaled to sum to 1):
 *   PI = 10 * sqrt( sum_i w_i ((x_i - xbar) / 5)^2 ),  xbar = sum_i w_i x_i,  x on 0-10.
 * 0 when every party sits at one point, 10 when the weight is split equally between the two ends.
 */
export function dalton(xs, ws) {
  const W = stats.sum(ws);
  if (!(W > 0) || xs.length !== ws.length || !xs.length) return NaN;
  const w = ws.map((v) => v / W);
  const mean = stats.sum(xs.map((x, i) => w[i] * x));
  return 10 * Math.sqrt(stats.sum(xs.map((x, i) => w[i] * ((x - mean) / 5) ** 2)));
}

/** One measure for one election. Returns NaN when it cannot be computed (fewer than two parties, no seats). */
export function measure(name, ps) {
  if (ps.length < 2) return NaN;
  const xs = ps.map((p) => p.x);
  if (name === "dalton") return dalton(xs, ps.map((p) => p.vote));
  if (name === "equal") return dalton(xs, ps.map(() => 1));
  if (name === "seats") {
    const withSeats = ps.filter((p) => Number.isFinite(p.seat) && p.seat > 0);
    return withSeats.length >= 2 ? dalton(withSeats.map((p) => p.x), withSeats.map((p) => p.seat)) : NaN;
  }
  if (name === "top2") {
    const [a, b] = [...ps].sort((p, q) => q.vote - p.vote || p.name.localeCompare(q.name));
    return Math.abs(a.x - b.x);
  }
  if (name === "range") return stats.max(xs) - stats.min(xs);
  throw new Error(`unknown measure ${name}`);
}

/** Share of the vote held by the parties measured (per cent), and how many there are. */
export const coverage = (ps) => ({ n: ps.length, vote: stats.sum(ps.map((p) => p.vote)) });

/**
 * Measurement uncertainty: V-Party gives a 70% interval (lo, hi) for each position, about one standard deviation each
 * side; the data keep its half-width as sd. Draw each position from a normal distribution with that sd, clamped to the
 * scale, `draws` times, and
 * return the 5th and 95th percentiles of the measure. Seeded, so the band is the same on every visit.
 */
export function band(name, ps, dim, { draws = 400, seed = 7 } = {}) {
  // The parties the measure uses, with fixed weights; each draw only moves the positions.
  const use = name === "seats" ? ps.filter((p) => Number.isFinite(p.seat) && p.seat > 0) : ps;
  if (use.length < 2 || !Number.isFinite(measure(name, ps))) return [NaN, NaN];
  const r = rng(seed);
  const max = DIMENSIONS[dim].max, n = use.length;
  const raw = use.map((p) => (name === "seats" ? p.seat : name === "equal" ? 1 : p.vote));
  const W = stats.sum(raw), w = raw.map((v) => v / W);
  const sd = use.map((p) => (Number.isFinite(p[`${dim}Sd`]) ? Math.max(0, p[`${dim}Sd`]) : 0));
  const order = use.map((p, i) => i).sort((i, j) => use[j].vote - use[i].vote || use[i].name.localeCompare(use[j].name));
  const [a, b] = order;
  const x = new Float64Array(n), out = new Float64Array(draws);
  for (let d = 0; d < draws; d++) {
    for (let i = 0; i < n; i++) x[i] = (Math.min(max, Math.max(0, use[i][dim] + (sd[i] ? r.normal(0, sd[i]) : 0))) * 10) / max;
    let m;
    if (name === "top2") m = Math.abs(x[a] - x[b]);
    else if (name === "range") { let lo = Infinity, hi = -Infinity; for (let i = 0; i < n; i++) { if (x[i] < lo) lo = x[i]; if (x[i] > hi) hi = x[i]; } m = hi - lo; }
    else { let mean = 0; for (let i = 0; i < n; i++) mean += w[i] * x[i]; let v = 0; for (let i = 0; i < n; i++) v += w[i] * ((x[i] - mean) / 5) ** 2; m = 10 * Math.sqrt(v); }
    out[d] = m;
  }
  const s = [...out];
  return [stats.quantile(s, 0.05), stats.quantile(s, 0.95)];
}

// Two-sided 95% critical values of Student's t for 1 to 30 degrees of freedom; 1.96 beyond.
const T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
export const tCrit = (df) => (df >= 1 && df <= 30 ? T975[df - 1] : df > 30 ? 1.96 : NaN);

/**
 * Least-squares trend of a measure against the year, per decade, with a 95% interval that treats the elections as
 * independent. verdict: "rises" or "falls" only when the interval excludes zero, else "no clear trend";
 * "too few" with fewer than four elections.
 */
export function trend(points) {
  const pts = points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (pts.length < 4) return { n: pts.length, verdict: "too few" };
  const x = pts.map((p) => p[0]), y = pts.map((p) => p[1]);
  const fit = stats.linreg(x, y);
  if (!Number.isFinite(fit.slope)) return { n: pts.length, verdict: "too few" };
  const se = fit.seSlope, t = tCrit(pts.length - 2);
  const lo = (fit.slope - t * se) * 10, hi = (fit.slope + t * se) * 10;
  const verdict = se === 0 ? (fit.slope > 0 ? "rises" : fit.slope < 0 ? "falls" : "no clear trend") : lo > 0 ? "rises" : hi < 0 ? "falls" : "no clear trend";
  return { n: pts.length, perDecade: fit.slope * 10, lo, hi, verdict };
}

/* ------------------------------------------------------------------- speech */

/**
 * Snowball's English stop-word list (snowball.tartarus.org/algorithms/english/stop.txt, the list Gentzkow, Shapiro
 * and Taddy use), with apostrophes removed as the tokeniser removes them, plus forms of address used in the Commons.
 */
const SNOWBALL = "i me my myself we our ours ourselves you your yours yourself yourselves he him his himself she her hers herself it its itself they them their theirs themselves what which who whom this that these those am is are was were be been being have has had having do does did doing would should could ought im youre hes shes its were theyre ive youve weve theyve id youd hed shed wed theyd ill youll hell shell well theyll isnt arent wasnt werent hasnt havent hadnt doesnt dont didnt wont wouldnt shant shouldnt cant cannot couldnt mustnt lets thats whos whats heres theres whens wheres whys hows a an the and but if or because as until while of at by for with about against between into through during before after above below to from up down in out on off over under again further then once here there when where why how all any both each few more most other some such no nor not only own same so than too very";
const ADDRESS = "hon honourable friend friends gentleman gentlemen lady ladies member members mr mrs ms madam sir rt right speaker deputy";
export const STOP = new Set(`${SNOWBALL} ${ADDRESS}`.split(" "));

/**
 * Words of a speech: lower case, apostrophes and hyphens deleted, text in square brackets ([Interruption.]) dropped,
 * every other non-letter a space, stop words and single letters removed.
 */
export function words(text) {
  return String(text).toLowerCase().replace(/\[[^\]]*\]/g, " ").replace(/['’‘-]/g, "").replace(/[^a-z]+/g, " ")
    .split(" ").filter((w) => w.length > 1 && !STOP.has(w));
}

/** Phrases: single words, or two-word phrases of consecutive kept words (stop words removed first, as in GST). */
export function phrases(text, kind = "bigram") {
  const w = words(text);
  if (kind === "word") return w;
  const out = [];
  for (let i = 1; i < w.length; i++) out.push(`${w[i - 1]} ${w[i]}`);
  return out;
}

/**
 * Drop phrases that fewer than `minSpeakers` speakers used or that were said fewer than `minCount` times in all
 * (GST exclude any phrase spoken by a single speaker). speakers: [{ party: "R" | "D", counts: Map }].
 * Returns new speakers with filtered counts and m (total kept phrases); speakers left with none are dropped.
 */
export function restrict(speakers, { minSpeakers = 2, minCount = 1 } = {}) {
  const users = new Map(), total = new Map();
  for (const s of speakers) for (const [p, c] of s.counts) { users.set(p, (users.get(p) || 0) + 1); total.set(p, (total.get(p) || 0) + c); }
  const keep = (p) => users.get(p) >= minSpeakers && total.get(p) >= minCount;
  const out = [];
  for (const s of speakers) {
    const counts = new Map();
    let m = 0;
    for (const [p, c] of s.counts) if (keep(p)) { counts.set(p, c); m += c; }
    if (m > 0) out.push({ ...s, counts, m });
  }
  return out;
}

function partyTotals(speakers) {
  const C = { R: new Map(), D: new Map() }, M = { R: 0, D: 0 };
  for (const s of speakers) {
    const c = C[s.party];
    for (const [p, n] of s.counts) c.set(p, (c.get(p) || 0) + n);
    M[s.party] += s.m;
  }
  return { C, M };
}

/**
 * Plug-in (maximum likelihood) partisanship, GST equation (6):
 *   pi = 1/2 qR . rho + 1/2 qD . (1 - rho),  rho_j = qR_j / (qR_j + qD_j),  qP = party P's phrase frequencies.
 */
export function piPlugin(speakers) {
  const { C, M } = partyTotals(speakers);
  if (!M.R || !M.D) return NaN;
  const all = new Set([...C.R.keys(), ...C.D.keys()]);
  let pi = 0;
  for (const p of all) {
    const qr = (C.R.get(p) || 0) / M.R, qd = (C.D.get(p) || 0) / M.D;
    const rho = qr / (qr + qd);
    pi += 0.5 * qr * rho + 0.5 * qd * (1 - rho);
  }
  return pi;
}

/**
 * Leave-out partisanship, GST equation (8): each speaker's own phrase frequencies q_i are scored with rho computed
 * from everyone else's speech, then averaged within each party and the two party means averaged.
 *   pi_LO = 1/2 mean_{i in R} q_i . rho_{-i} + 1/2 mean_{i in D} q_i . (1 - rho_{-i})
 * Phrases must have been restricted to at least two speakers, so rho_{-i} is always defined.
 */
export function piLeaveOut(speakers) {
  const { C, M } = partyTotals(speakers);
  const nR = speakers.filter((s) => s.party === "R").length, nD = speakers.length - nR;
  if (nR < 2 || nD < 2) return NaN;
  let sumR = 0, sumD = 0;
  for (const s of speakers) {
    const own = s.party;
    const MR = M.R - (own === "R" ? s.m : 0), MD = M.D - (own === "D" ? s.m : 0);
    let score = 0;
    for (const [p, c] of s.counts) {
      const cr = (C.R.get(p) || 0) - (own === "R" ? c : 0), cd = (C.D.get(p) || 0) - (own === "D" ? c : 0);
      const qr = cr / MR, qd = cd / MD;
      if (qr + qd === 0) throw new Error(`phrase "${p}" is used by one speaker only: restrict() first`);
      const rho = qr / (qr + qd);
      score += (c / s.m) * (own === "R" ? rho : 1 - rho);
    }
    if (own === "R") sumR += score; else sumD += score;
  }
  return 0.5 * (sumR / nR) + 0.5 * (sumD / nD);
}

/** The leave-out estimate with party labels shuffled among the same speakers (same party sizes), `times` times. */
export function piShuffled(speakers, { times = 10, seed = 1 } = {}) {
  const r = rng(seed);
  const labels = speakers.map((s) => s.party);
  const out = [];
  for (let k = 0; k < times; k++) {
    const shuffled = r.shuffle(labels);
    out.push(piLeaveOut(speakers.map((s, i) => ({ ...s, party: shuffled[i] }))));
  }
  return { mean: stats.mean(out), max: stats.max(out), values: out };
}
