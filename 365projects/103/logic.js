// Day 103: Speech Topic Explorer. The model, with no DOM code. The data script (scripts/data/speeches.mjs) uses the
// same tokeniser and the same log-odds, so a search on the page counts words exactly as the counts were built.

/**
 * Common English function words, left out of the counts of single words, the topic model and the distinctive words.
 * They are kept inside phrases ("cost of living").
 */
export const STOP = new Set(`a about above after again against all also am an and any are as at be because been before being below between both but by
can could did do does doing done down during each either for from further get gets getting got had has have having he her here hers herself him
himself his how however i if in into is it its itself just let lets may me might more most much must my myself neither no nor not now of off on
once only or other our ours ourselves out over own shall she should since so some such than that the their theirs them themselves then there
these they this those though through thus to too under until up upon us very was we were what whatever when where whether which while who whom
whose why will with within without would yet you your yours yourself yourselves`.split(/\s+/));

/** Forms of address and the chamber's own vocabulary, which every party uses equally and which say nothing about topic. */
export const ADDRESS = new Set(`hon honourable friend friends gentleman gentlemen lady ladies member members mr mrs ms madam sir dame speaker deputy rt
minister ministers secretary state house chamber colleague colleagues question questions answer constituency constituents debate statement
order indeed agree welcome thank thanks raise raises raised making made sure ensure important absolutely clear`.split(/\s+/));

/** The longest query the search accepts, in characters and in words. */
export const MAX_QUERY = 60;
export const MAX_PHRASE = 3;

/**
 * Lower-case words of letters only. Accents are removed, a possessive 's is dropped ("Government's" -> "government"),
 * other apostrophes are removed ("don't" -> "dont"), and anything that is not a letter separates words, so
 * "covid-19" gives "covid" and "two-child" gives "two child".
 */
export function tokens(text) {
  return String(text)
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/'s\b/g, "")
    .replace(/'/g, "")
    .match(/[a-z]+/g) || [];
}

/** True if a word counts as content: not a function word and at least two letters long. */
export const isContent = (w) => w.length >= 2 && !STOP.has(w);

/**
 * Read a search box: returns { term, error }. The term is the query's words joined by single spaces. A single word must
 * be a content word; a phrase must start and end with one.
 */
export function readQuery(q) {
  const raw = String(q ?? "");
  if (!raw.trim()) return { term: null, error: "Type a word or a short phrase, such as housing or cost of living." };
  if (raw.length > MAX_QUERY) return { term: null, error: `Keep the search to ${MAX_QUERY} characters: a word or a phrase of up to ${MAX_PHRASE} words.` };
  const w = tokens(raw);
  if (!w.length) return { term: null, error: "The search needs letters: numbers and symbols are not counted." };
  if (w.length > MAX_PHRASE) return { term: null, error: `Phrases of up to ${MAX_PHRASE} words are counted; this one has ${w.length}.` };
  if (w.length === 1 && !isContent(w[0])) return { term: null, error: `"${w[0]}" is one of the common words (such as the, and, would) that are not counted on their own.` };
  if (w.length > 1 && (!isContent(w[0]) || !isContent(w.at(-1)))) return { term: null, error: "A phrase is counted only if it starts and ends with a content word (cost of living, not the cost of)." };
  return { term: w.join(" "), error: null };
}

/**
 * Log-odds ratio with an informative Dirichlet prior (Monroe, Colaresi and Quinn 2008), for one
 * word, group A against group B. y: the word's count in each group; n: all words in each group; alpha: the prior
 * pseudo-count for this word; alpha0: the prior pseudo-count for all words.
 *   delta = log((yA + alpha) / (nA + alpha0 - yA - alpha)) - log((yB + alpha) / (nB + alpha0 - yB - alpha))
 *   var   ~ 1 / (yA + alpha) + 1 / (yB + alpha),   z = delta / sqrt(var)
 */
export function logOdds(yA, nA, yB, nB, alpha, alpha0) {
  const delta = Math.log((yA + alpha) / (nA + alpha0 - yA - alpha)) - Math.log((yB + alpha) / (nB + alpha0 - yB - alpha));
  const variance = 1 / (yA + alpha) + 1 / (yB + alpha);
  return { delta, variance, z: delta / Math.sqrt(variance) };
}

/**
 * The words most distinctive of one group against the rest: for each word with count y[g][w], the log-odds of group g
 * against every other group pooled, with the prior alpha_w = alpha0 * (word's share of the whole corpus). Returns the
 * k words with the largest z in each direction: { top: [...], bottom: [...] } of { w, z, delta, y, rest }.
 */
export function distinctive(counts, totals, g, { alpha0 = 1000, k = 15, minCount = 0 } = {}) {
  const groups = counts.length, V = counts[0].length;
  const N = totals.reduce((s, x) => s + x, 0);
  const all = new Float64Array(V);
  let allWords = 0;
  for (let h = 0; h < groups; h++) for (let w = 0; w < V; w++) all[w] += counts[h][w];
  for (let w = 0; w < V; w++) allWords += all[w];
  const out = [];
  for (let w = 0; w < V; w++) {
    const y = counts[g][w], rest = all[w] - y;
    if (all[w] < minCount) continue;
    const alpha = (alpha0 * all[w]) / allWords;
    const r = logOdds(y, totals[g], rest, N - totals[g], alpha, alpha0);
    out.push({ w, y, rest, ...r });
  }
  out.sort((a, b) => b.z - a.z || a.w - b.w);
  return { top: out.slice(0, k), bottom: out.slice(-k).reverse() };
}

/**
 * The 95% score interval for a Poisson count c, as a rate per `per` words of a total of n words:
 * lambda = c + z^2/2 +/- z sqrt(c + z^2/4), the solutions of (c - lambda)^2 = z^2 lambda.
 */
export function rateInterval(c, n, per = 10000, z = 1.959964) {
  if (!(n > 0)) return { rate: NaN, lo: NaN, hi: NaN };
  const half = z * Math.sqrt(c + (z * z) / 4);
  return { rate: (c / n) * per, lo: (Math.max(0, c + (z * z) / 2 - half) / n) * per, hi: ((c + (z * z) / 2 + half) / n) * per };
}

/** Unpack a column of counts written by the data script: base-36 numbers separated by commas, "" for 0. */
export const unpackCounts = (s) => s.split(",").map((x) => (x ? parseInt(x, 36) : 0));

/* ------------------------------------------------------------------ reading the bundled data */

/**
 * Unpack SPEECHES into arrays: terms (most used first), index (term -> position), counts[g] (Int32Array over terms),
 * totals[g] (all words spoken by group g), single (true for one-word terms), and contexts, speakers (MPs who used the
 * term, by group) and excerpts keyed by term, for the terms that have them.
 */
export function prepare(D) {
  const terms = D.vocab.split("|");
  const index = new Map(terms.map((t, i) => [t, i]));
  const counts = D.counts_.map((s) => Int32Array.from(unpackCounts(s)));
  if (counts.some((c) => c.length !== terms.length)) throw new Error("counts and vocabulary differ in length");
  const totals = D.groups.map((g) => g.words);
  const single = terms.map((t) => !t.includes(" "));
  const contexts = new Map(D.contexts.map(([k, uses, out]) => [k, { uses, words: out }]));
  const sp = D.speakers.counts.map(unpackCounts);
  const speakers = new Map(D.speakers.terms.map((k, i) => [k, sp.map((col) => col[i])]));
  const excerpts = new Map();
  for (const [k, g, before, match, after, name, party, date, moreBefore, moreAfter] of D.excerpts) {
    if (!excerpts.has(k)) excerpts.set(k, []);
    excerpts.get(k).push({ g, before, match, after, name, party, date, moreBefore, moreAfter });
  }
  return { D, terms, index, counts, totals, single, contexts, speakers, excerpts, groups: D.groups.map((g) => g.name) };
}

/** Each group's count of term k, its rate per 10,000 words with the 95% interval, and the rate of everyone else. */
export function termRates(P, k) {
  const all = P.counts.reduce((s, c) => s + c[k], 0), words = P.totals.reduce((s, x) => s + x, 0);
  return P.groups.map((name, g) => {
    const c = P.counts[g][k], n = P.totals[g];
    const restC = all - c, restN = words - n;
    return { g, name, count: c, words: n, ...rateInterval(c, n), restRate: (restC / restN) * 10000, ratio: restC > 0 ? (c / n) / (restC / restN) : NaN };
  });
}

/**
 * Log-odds z-score of each group's use of term k against all other groups pooled, with the informative prior
 * alpha = alpha0 * (term's share of all words) (logOdds above).
 */
export function termZ(P, k, alpha0 = 1000) {
  const all = P.counts.reduce((s, c) => s + c[k], 0), words = P.totals.reduce((s, x) => s + x, 0);
  return P.groups.map((_, g) => logOdds(P.counts[g][k], P.totals[g], all - P.counts[g][k], words - P.totals[g], (alpha0 * all) / words, alpha0).z);
}

/** The topics whose twelve top words include term k: [{ topic, rank }]. */
export function topicsOf(P, k) {
  const out = [];
  P.D.topics.words.forEach((ws, t) => { const r = ws.indexOf(P.terms[k]); if (r >= 0) out.push({ topic: t, rank: r }); });
  return out;
}

/** The single-word terms that are not forms of address, as counts per group, for the distinctive words. */
export function singleWords(P) {
  const idx = P.terms.map((_, i) => i).filter((i) => P.single[i] && !ADDRESS.has(P.terms[i]));
  return { idx, counts: P.counts.map((c) => idx.map((i) => c[i])) };
}

/**
 * Suggestions for a term that is not counted: counted terms that start with the whole query, most used first, then
 * those that share its first letters (all but the last two, at least three).
 */
export function suggest(P, q, k = 6) {
  const w = tokens(q).join(" ");
  if (!w) return [];
  const stem = w.slice(0, Math.max(3, w.length - 2));
  const full = P.terms.filter((t) => t.startsWith(w));
  const near = P.terms.filter((t) => !t.startsWith(w) && t.startsWith(stem));
  return [...full, ...near].slice(0, k);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** 2025-03-04 as 4 March 2025. */
export const longDate = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
