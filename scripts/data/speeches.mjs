// Build 365projects/103/data.js: what MPs of each party said in the House of Commons chamber in 2025, as word and
// phrase counts, a topic model, the words around the most used terms and short excerpts. Used by project 103 (Speech
// Topic Explorer).
//
//     node --max-old-space-size=6144 scripts/data/speeches.mjs [--cache DIR]
//
// With --cache the downloads are kept in DIR, and a second run with the same DIR rebuilds the same file without
// touching the network. The module is left alone when nothing but the retrieval date would change.
//
// Sources (downloaded into --cache, never committed)
//   1. Hansard, House of Commons, Commons Chamber, every sitting day from 1 January to 31 December 2025, from the
//      Hansard API (https://hansard-api.parliament.uk): /overview/calendar.json for the sitting days,
//      /overview/sectiontrees.json for each day's top section, and /debates/debate/<id>.json for the whole day, which
//      gives every contribution with the speaking MP's member id.
//   2. Each MP's party and name on the day, from the Members API (https://members-api.parliament.uk/api/Members/History).
//   Terms: UK Parliament data is published under the Open Parliament Licence v3.0. Its text (SPDX copy,
//   https://spdx.org/licenses/OPL-UK-3.0.html, read 29 October 2026; the parliament.uk copy refused automated requests
//   with HTTP 403 that day) lets anyone "copy, publish, distribute and transmit the information" and "adapt the
//   information", on condition of the statement "Contains Parliamentary information licensed under the Open
//   Parliament Licence v3.0." It does not cover "personal data in the information": the only personal data kept are
//   the names of MPs beside the short excerpts of their own published speeches, as Hansard prints them.
//
// What is counted
//   * Every contribution in the chamber by a member with a member id, except those made from the chair (attributed to
//     the Speaker, a Deputy Speaker or a Chairman or Deputy Chairman of Ways and Means). Tabled questions printed in
//     the record count as the asking MP's words. Text in square brackets ([Interruption.], [Hon. Members: ...]) is
//     dropped. Consecutive contributions by one MP in one debate are one speech.
//   * Party: the one the Members API gives for the MP on the day. A party is shown on its own if its MPs spoke at
//     least MIN_GROUP_WORDS words in the year; independents and smaller parties are pooled as one group, and the module
//     records which parties that group holds.
//   * Words: the tokeniser of 365projects/103/logic.js (letters only, lower case, accents and apostrophes removed).
//     A party's total is every word its MPs spoke, function words included, so rates are per word spoken.
//   * Terms that can be searched: every content word (not one of logic.js's STOP words) said at least MIN_WORD times,
//     and every phrase of two or three words that starts and ends with a content word, is not a form of address, is
//     said at least MIN_PHRASE times, and makes up at least 10% of the uses of its less common end word.
//   * The topic model: non-negative matrix factorisation (Lee and Seung's multiplicative updates for the squared
//     error) of the tf-idf matrix of documents, where a document is everything one MP said in one debate, kept if it
//     has at least 50 content words. Terms: content words that are not forms of address (logic.js ADDRESS) appearing
//     in at least 25 documents and at most 40% (searchable or not: the model does not depend on the search limits). tf-idf: (1 + ln tf) * ln(N / df), each document scaled to length 1.
//     K is chosen from KS by stability: for each K the model is fitted from three seeded random starts, and the
//     stability is the average, over pairs of fits and over topics, of the Jaccard similarity between a topic's ten
//     top words and the best-matching topic's in the other fit. The K with the highest stability is used (ties go to
//     the larger K), and its fit with the smallest squared error. The coherence of each K (mean normalised pointwise
//     mutual information of top-word pairs over documents) is recorded beside it.
//   * Contexts: for the CONTEXT_TERMS most used terms and the examples, every content word that is not a form of address
//     within five words either side of each use, by group. For each group with at least 30 uses, the CONTEXT_WORDS
//     words with the largest
//     log-odds z-score (logic.js logOdds; group against the other groups, prior = the term's pooled contexts with
//     alpha0 = 100), if that z-score is above 1.96.
//   * Excerpts: for the EXCERPT_TERMS most used terms and the examples, one use per group (with at least five uses)
//     chosen at random with a fixed seed: up to EXCERPT_WINDOW words either side, as printed, with the MP's name and
//     the date. MPs who used a term are counted for the SPEAKER_TERMS most used terms and the examples.
//   * Distinctive words are computed on the page from the counts (logic.js distinctive, alpha0 = DISTINCT_PRIOR).

import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { tokens, isContent, ADDRESS, logOdds } from "../../365projects/103/logic.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "365projects", "103", "data.js");
const UA = { "User-Agent": "365projects-data-script/1.0" };
const YEAR = 2025;
const MIN_GROUP_WORDS = 30000, MIN_WORD = 60, MIN_PHRASE = 100, MAX_PHRASES = 1000;
const KS = [10, 15, 20, 25, 30], SEEDS = [1, 2, 3], ITERATIONS = 250;
const CONTEXT_TERMS = 300, EXCERPT_TERMS = 40, SPEAKER_TERMS = 1500, CONTEXT_WORDS = 5, EXCERPT_WINDOW = 6, DISTINCT_PRIOR = 1000;
// Example searches offered on the page: subjects every party spoke about in 2025. Each must be a counted term.
const EXAMPLE_TERMS = ["tax", "housing", "nhs", "immigration", "net zero", "farmers", "defence", "cost of living", "child poverty", "energy bills", "welfare", "small boats", "gaza"];
const FORMS = new Set("hon honourable friend friends gentleman gentlemen lady ladies member members mr mrs ms madam sir rt speaker deputy".split(" "));
const CHAIR = /^(Mr|Madam) (Deputy )?Speaker\b|^The (First |Second )?(Deputy )?Chair(man)?\b|^The Temporary Chair/;

const args = process.argv.slice(2);
const cacheArg = args.includes("--cache") ? args[args.indexOf("--cache") + 1] : null;
const cache = resolve(cacheArg || join(tmpdir(), "speeches-cache"));
mkdirSync(join(cache, "days"), { recursive: true });
mkdirSync(join(cache, "members"), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The retrieval date is the day the newest download used was made (from the cache, or now).
let newest = 0;
async function get(url, path) {
  if (path && existsSync(path)) { newest = Math.max(newest, statSync(path).mtimeMs); return readFileSync(path, "utf8"); }
  for (let attempt = 1; ; attempt++) {
    try {
      await sleep(150);
      const res = await fetch(url, { headers: UA });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (path) { writeFileSync(path, text); newest = Date.now(); }
      return text;
    } catch (e) {
      if (attempt >= 4) throw new Error(`${url}: ${e.message}`);
      await sleep(2000 * attempt);
    }
  }
}
const fail = (msg) => { console.error(`CHECK FAILED: ${msg}`); process.exit(1); };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ------------------------------------------------------------------ download */

const days = [];
for (let month = 1; month <= 12; month++) {
  const cal = JSON.parse(await get(`https://hansard-api.parliament.uk/overview/calendar.json?year=${YEAR}&month=${month}&house=Commons`, join(cache, `calendar-${YEAR}-${month}.json`)));
  for (const d of cal) days.push(d.ItemDate.slice(0, 10));
}
const dayFiles = [];
for (const day of days) {
  const trees = JSON.parse(await get(`https://hansard-api.parliament.uk/overview/sectiontrees.json?date=${day}&house=Commons&section=Debate`, join(cache, "days", `tree-${day}.json`)));
  for (const t of trees) {
    const top = t.SectionTreeItems.find((s) => s.ParentId == null);
    if (!top) continue;
    const path = join(cache, "days", `day-${day}-${top.ExternalId}.json`);
    await get(`https://hansard-api.parliament.uk/debates/debate/${top.ExternalId}.json`, path);
    dayFiles.push({ day, path });
  }
}
log(`${days.length} sitting days, ${dayFiles.length} day files`);

/* ------------------------------------------------------------------ contributions into speeches */

const clean = (html) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
const speeches = []; // { member, day, section, text }
let chairItems = 0, items = 0;
for (const { day, path } of dayFiles) {
  const d = JSON.parse(readFileSync(path, "utf8"));
  if (d.Overview.House !== "Commons" || d.Overview.Location !== "Commons Chamber") fail(`${path}: not the Commons chamber`);
  const walk = (s) => {
    const section = s.Overview?.ExtId || "";
    let last = null;
    for (const it of s.Items || []) {
      if (it.ItemType !== "Contribution" || !it.MemberId) { if (it.ItemType === "Contribution" && it.HRSTag !== "hs_ColumnNumber") last = null; continue; }
      items++;
      if (CHAIR.test((it.AttributedTo || "").trim())) { chairItems++; last = null; continue; }
      const text = clean(it.Value || "");
      if (!text) continue;
      if (last && last.member === it.MemberId) last.text += " " + text;
      else { last = { member: it.MemberId, day, section, title: s.Overview?.Title || "", text }; speeches.push(last); }
    }
    for (const c of s.ChildDebates || []) walk(c);
  };
  walk(d);
}
log(`${items} contributions by members, ${chairItems} from the chair left out, ${speeches.length} speeches`);

/* ------------------------------------------------------------------ parties and names on the day */

const ids = [...new Set(speeches.map((s) => s.member))].sort((a, b) => a - b);
const history = new Map();
for (let i = 0; i < ids.length; i += 20) {
  const batch = ids.slice(i, i + 20);
  const json = JSON.parse(await get(`https://members-api.parliament.uk/api/Members/History?${batch.map((id) => `ids=${id}`).join("&")}`, join(cache, "members", `history-${batch[0]}-${batch.at(-1)}-${batch.length}.json`)));
  for (const x of json) history.set(x.value.id, x.value);
}
const onDay = (list, day) => list.find((p) => p.startDate.slice(0, 10) <= day && (!p.endDate || p.endDate.slice(0, 10) >= day));
let unknown = 0;
for (const s of speeches) {
  const h = history.get(s.member);
  const party = h && onDay(h.partyHistory, s.day);
  const name = h && (onDay(h.nameHistory, s.day) || h.nameHistory.at(-1));
  s.party = party ? party.party.name : "Unknown";
  s.name = name ? name.nameDisplayAs : `Member ${s.member}`;
  if (!party) unknown++;
}
const chairParty = speeches.filter((s) => /^(Speaker|Deputy Speaker)$/.test(s.party));
if (unknown > speeches.length * 0.001) fail(`${unknown} speeches with no party on the day`);
const kept = speeches.filter((s) => s.party !== "Unknown" && !/^(Speaker|Deputy Speaker)$/.test(s.party));
log(`${unknown} speeches without a party and ${chairParty.length} by the Speaker or a deputy left out; ${kept.length} kept`);

/* ------------------------------------------------------------------ tokens and groups */

const partyWords = new Map();
for (const s of kept) {
  // Original words, and for each a list of tokens, so an excerpt can be printed as Hansard has it.
  s.chunks = s.text.split(" ");
  s.tok = []; s.chunkOf = [];
  s.chunks.forEach((c, k) => { for (const t of tokens(c)) { s.tok.push(t); s.chunkOf.push(k); } });
  partyWords.set(s.party, (partyWords.get(s.party) || 0) + s.tok.length);
}
const parties = [...partyWords.entries()].sort((a, b) => b[1] - a[1]);
log("words by party:", parties.map(([p, w]) => `${p} ${w}`).join("; "));
const own = parties.filter(([p, w]) => w >= MIN_GROUP_WORDS && p !== "Independent").map(([p]) => p);
const OTHER = "Independents and other parties";
const groups = [...own, OTHER];
const groupOf = (party) => (own.includes(party) ? groups.indexOf(party) : groups.length - 1);
for (const s of kept) s.g = groupOf(s.party);
const G = groups.length;
const totals = new Array(G).fill(0), speechCount = new Array(G).fill(0), speakerSets = groups.map(() => new Set());
for (const s of kept) { totals[s.g] += s.tok.length; speechCount[s.g]++; speakerSets[s.g].add(s.member); }

/* ------------------------------------------------------------------ the searchable terms */

const uni = new Map();
for (const s of kept) for (const t of s.tok) if (isContent(t)) uni.set(t, (uni.get(t) || 0) + 1);
const common = (w) => (uni.get(w) || 0) >= MIN_WORD;
const grams = new Map();
for (const s of kept) {
  const t = s.tok;
  for (let i = 0; i < t.length; i++) {
    if (!isContent(t[i]) || FORMS.has(t[i]) || !common(t[i])) continue;
    if (i + 1 < t.length && isContent(t[i + 1]) && !FORMS.has(t[i + 1]) && common(t[i + 1])) { const k = `${t[i]} ${t[i + 1]}`; grams.set(k, (grams.get(k) || 0) + 1); }
    if (i + 2 < t.length && isContent(t[i + 2]) && !FORMS.has(t[i + 2]) && !FORMS.has(t[i + 1]) && common(t[i + 2])) { const k = `${t[i]} ${t[i + 1]} ${t[i + 2]}`; grams.set(k, (grams.get(k) || 0) + 1); }
  }
}
const phrases = [...grams.entries()]
  .filter(([k, c]) => { const w = k.split(" "); return c >= MIN_PHRASE && c >= 0.1 * Math.min(uni.get(w[0]), uni.get(w.at(-1))); })
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_PHRASES).map(([k]) => k);
grams.clear();
const words = [...uni.entries()].filter(([, c]) => c >= MIN_WORD).map(([w]) => w);
const termList = [...words, ...phrases];
const termIndex = new Map(termList.map((t, i) => [t, i]));
const T = termList.length;
const counts = groups.map(() => new Int32Array(T));
const speakersOf = groups.map(() => new Map()); // term -> Set of members, for the most used terms only (filled below)
for (const s of kept) {
  const t = s.tok, c = counts[s.g];
  for (let i = 0; i < t.length; i++) {
    let k = termIndex.get(t[i]); if (k != null) c[k]++;
    if (i + 1 < t.length) { k = termIndex.get(`${t[i]} ${t[i + 1]}`); if (k != null && k >= words.length) c[k]++; }
    if (i + 2 < t.length) { k = termIndex.get(`${t[i]} ${t[i + 1]} ${t[i + 2]}`); if (k != null && k >= words.length) c[k]++; }
  }
}
const totalOf = (k) => counts.reduce((s, c) => s + c[k], 0);
const order = termList.map((_, k) => k).sort((a, b) => totalOf(b) - totalOf(a) || termList[a].localeCompare(termList[b]));
const rank = new Int32Array(T); order.forEach((k, r) => { rank[k] = r; });
log(`${words.length} words and ${phrases.length} phrases can be searched`);

/* ------------------------------------------------------------------ contexts and excerpts */

// The example searches always get contexts and excerpts, whatever their rank.
const exampleIdx = EXAMPLE_TERMS.filter((t) => termIndex.has(t)).map((t) => termIndex.get(t));
const withExamples = (list) => [...new Set([...list, ...exampleIdx])];
const ctxTerms = withExamples(order.slice(0, CONTEXT_TERMS));
const ctxSet = new Map(ctxTerms.map((k, i) => [k, i]));
const exTerms = withExamples(order.slice(0, EXCERPT_TERMS));
const exSet = new Map(exTerms.map((k, i) => [k, i]));
const spTerms = withExamples(order.slice(0, SPEAKER_TERMS));
const spSet = new Map(spTerms.map((k, i) => [k, i]));
const ctx = ctxTerms.map(() => groups.map(() => new Map()));
const uses = ctxTerms.map(() => new Int32Array(G));
const speakerSet = spTerms.map(() => groups.map(() => new Set()));
const reservoir = exTerms.map(() => groups.map(() => ({ n: 0, ex: null })));
const rnd = mulberry32(103);
for (const s of kept) {
  const t = s.tok;
  for (let i = 0; i < t.length; i++) {
    for (let len = 1; len <= 3 && i + len <= t.length; len++) {
      const k = termIndex.get(len === 1 ? t[i] : t.slice(i, i + len).join(" "));
      if (k == null || (len > 1 && k < words.length)) continue;
      const sp = spSet.get(k);
      if (sp != null) speakerSet[sp][s.g].add(s.member);
      const c = ctxSet.get(k);
      if (c != null) {
        uses[c][s.g]++;
        const m = ctx[c][s.g];
        for (let j = Math.max(0, i - 5); j < Math.min(t.length, i + len + 5); j++) {
          if (j >= i && j < i + len) continue;
          const w = t[j];
          if (!isContent(w) || ADDRESS.has(w)) continue;
          const wi = termIndex.get(w);
          if (wi != null) m.set(wi, (m.get(wi) || 0) + 1);
        }
      }
      const e = exSet.get(k);
      if (e != null) {
        const slot = reservoir[e][s.g];
        slot.n++;
        if (rnd() * slot.n < 1) {
          const c0 = s.chunkOf[i], c1 = s.chunkOf[i + len - 1];
          const W = EXCERPT_WINDOW;
          slot.ex = [s.chunks.slice(Math.max(0, c0 - W), c0).join(" "), s.chunks.slice(c0, c1 + 1).join(" "), s.chunks.slice(c1 + 1, c1 + 1 + W).join(" "), s.name, s.party, s.day,
            c0 - W > 0 ? 1 : 0, c1 + 1 + W < s.chunks.length ? 1 : 0];
        }
      }
    }
  }
}
const contexts = ctxTerms.map((k, c) => {
  const pooled = new Map();
  for (const m of ctx[c]) for (const [w, n] of m) pooled.set(w, (pooled.get(w) || 0) + n);
  const pooledTotal = [...pooled.values()].reduce((s, x) => s + x, 0);
  const groupTotal = ctx[c].map((m) => [...m.values()].reduce((s, x) => s + x, 0));
  const out = [];
  groups.forEach((_, g) => {
    if (uses[c][g] < 30) return;
    const scored = [...pooled.keys()].map((w) => {
      const y = ctx[c][g].get(w) || 0, rest = pooled.get(w) - y;
      const r = logOdds(y, groupTotal[g], rest, pooledTotal - groupTotal[g], (100 * pooled.get(w)) / pooledTotal, 100);
      return [w, r.z];
    }).filter(([w, z]) => z > 1.959964 && termList[w] !== termList[k]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, CONTEXT_WORDS);
    out.push([g, scored.map(([w]) => rank[w])]);
  });
  return [rank[k], Array.from(uses[c]), out];
});
// MPs who used each of the most used terms, by group: one base-36 list per group, in the order of spTermsByRank.
const spTermsByRank = [...spTerms].sort((a, b) => rank[a] - rank[b]);
const speakers = { terms: spTermsByRank.map((k) => rank[k]), counts: groups.map((_, g) => spTermsByRank.map((k) => speakerSet[spSet.get(k)][g].size.toString(36)).join(",")) };
const excerpts = [];
exTerms.forEach((k, e) => reservoir[e].forEach((slot, g) => {
  if (slot.n >= 5 && slot.ex) excerpts.push([rank[k], g, ...slot.ex]);
}));
log(`${contexts.length} terms with contexts, ${excerpts.length} excerpts`);

/* ------------------------------------------------------------------ checks */

// Every count recounted another way: the totals of single words add up to the content words spoken.
for (let g = 0; g < G; g++) {
  let content = 0; for (const s of kept) if (s.g === g) for (const t of s.tok) if (isContent(t) && (uni.get(t) || 0) >= MIN_WORD) content++;
  let sum = 0; for (let k = 0; k < words.length; k++) sum += counts[g][k];
  if (content !== sum) fail(`${groups[g]}: single-word counts add to ${sum}, content words ${content}`);
}
if (G < 4) fail("fewer than four groups");
for (const t of EXAMPLE_TERMS) if (!termIndex.has(t)) fail(`the example "${t}" is not a counted term`);

/* ------------------------------------------------------------------ topic model */

const docMap = new Map();
for (const s of kept) {
  const key = `${s.member}|${s.section}`;
  if (!docMap.has(key)) docMap.set(key, { g: s.g, tok: [] });
  const d = docMap.get(key);
  for (const t of s.tok) if (isContent(t) && !ADDRESS.has(t)) d.tok.push(t);
}
const docs = [...docMap.values()].filter((d) => d.tok.length >= 50);
docMap.clear();
const df = new Map();
for (const d of docs) for (const t of new Set(d.tok)) df.set(t, (df.get(t) || 0) + 1);
const N = docs.length;
const nmfVocab = [...df.entries()].filter(([t, c]) => c >= 25 && c <= 0.4 * N).map(([t]) => t).sort();
const nmfIndex = new Map(nmfVocab.map((t, i) => [t, i]));
const V = nmfVocab.length;
// Sparse rows of the tf-idf matrix.
const rowStart = [0], colIdx = [], vals = [];
for (const d of docs) {
  const tf = new Map();
  for (const t of d.tok) { const j = nmfIndex.get(t); if (j != null) tf.set(j, (tf.get(j) || 0) + 1); }
  const entries = [...tf.entries()].sort((a, b) => a[0] - b[0]).map(([j, c]) => [j, (1 + Math.log(c)) * Math.log(N / df.get(nmfVocab[j]))]);
  const norm = Math.sqrt(entries.reduce((s, [, v]) => s + v * v, 0)) || 1;
  for (const [j, v] of entries) { colIdx.push(j); vals.push(v / norm); }
  rowStart.push(colIdx.length);
  d.len = d.tok.length;
  delete d.tok;
}
const RS = Int32Array.from(rowStart), CI = Int32Array.from(colIdx), XV = Float64Array.from(vals);
const nnz = CI.length;
log(`topic model: ${N} documents, ${V} terms, ${nnz} non-zero entries`);

// The speeches are no longer needed: free their tokens before the topic model, which needs only the matrix.
for (const s of kept) { s.tok = null; s.chunks = null; s.chunkOf = null; s.text = null; }
for (const c of ctx) for (const m of c) m.clear();
speeches.length = 0;

// Fitted factors are kept in the cache, keyed by the matrix and the settings, so a rebuild with the same speeches and
// settings reads them back instead of fitting again (each fit takes minutes).
mkdirSync(join(cache, "nmf"), { recursive: true });
let fingerprint = 0; for (let t = 0; t < nnz; t++) fingerprint += XV[t] * ((CI[t] % 97) + 1);
const FP = `${N}-${V}-${nnz}-${fingerprint.toFixed(6)}-${ITERATIONS}`;
function nmf(K, seed) {
  const r = mulberry32(seed);
  let mean = 0; for (let t = 0; t < nnz; t++) mean += XV[t]; mean /= N * V;
  const scale = Math.sqrt(mean / K);
  let W = Float64Array.from({ length: N * K }, () => r() * scale), H = Float64Array.from({ length: K * V }, () => r() * scale);
  const eps = 1e-12;
  const wPath = join(cache, "nmf", `W-${FP}-K${K}-s${seed}.bin`), hPath = join(cache, "nmf", `H-${FP}-K${K}-s${seed}.bin`);
  const cached = existsSync(wPath) && existsSync(hPath);
  if (cached) { W = new Float64Array(readFileSync(wPath).buffer.slice(0)); H = new Float64Array(readFileSync(hPath).buffer.slice(0)); }
  for (let it = 0; it < (cached ? 0 : ITERATIONS); it++) {
    // H <- H * (W'X) / (W'W H)
    const WtX = new Float64Array(K * V);
    for (let d = 0; d < N; d++) for (let t = RS[d]; t < RS[d + 1]; t++) { const j = CI[t], x = XV[t]; for (let k = 0; k < K; k++) WtX[k * V + j] += W[d * K + k] * x; }
    const WtW = new Float64Array(K * K);
    for (let d = 0; d < N; d++) for (let a = 0; a < K; a++) { const wa = W[d * K + a]; if (wa) for (let b = 0; b < K; b++) WtW[a * K + b] += wa * W[d * K + b]; }
    for (let k = 0; k < K; k++) for (let j = 0; j < V; j++) { let den = 0; for (let b = 0; b < K; b++) den += WtW[k * K + b] * H[b * V + j]; H[k * V + j] *= WtX[k * V + j] / (den + eps); }
    // W <- W * (X H') / (W H H')
    const HHt = new Float64Array(K * K);
    for (let a = 0; a < K; a++) for (let b = a; b < K; b++) { let s = 0; for (let j = 0; j < V; j++) s += H[a * V + j] * H[b * V + j]; HHt[a * K + b] = HHt[b * K + a] = s; }
    for (let d = 0; d < N; d++) {
      const XHt = new Float64Array(K);
      for (let t = RS[d]; t < RS[d + 1]; t++) { const j = CI[t], x = XV[t]; for (let k = 0; k < K; k++) XHt[k] += x * H[k * V + j]; }
      for (let k = 0; k < K; k++) { let den = 0; for (let b = 0; b < K; b++) den += W[d * K + b] * HHt[b * K + k]; W[d * K + k] *= XHt[k] / (den + eps); }
    }
  }
  if (!cached) { writeFileSync(wPath, Buffer.from(W.buffer)); writeFileSync(hPath, Buffer.from(H.buffer)); }
  // Squared error ||X - WH||^2 = ||X||^2 - 2 tr(W' X H') + tr(W'W HH').
  let xx = 0; for (let t = 0; t < nnz; t++) xx += XV[t] * XV[t];
  let cross = 0;
  for (let d = 0; d < N; d++) for (let t = RS[d]; t < RS[d + 1]; t++) { const j = CI[t]; let s = 0; for (let k = 0; k < K; k++) s += W[d * K + k] * H[k * V + j]; cross += XV[t] * s; }
  const WtW = new Float64Array(K * K), HHt = new Float64Array(K * K);
  for (let d = 0; d < N; d++) for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) WtW[a * K + b] += W[d * K + a] * W[d * K + b];
  for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) { let s = 0; for (let j = 0; j < V; j++) s += H[a * V + j] * H[b * V + j]; HHt[a * K + b] = s; }
  let tr = 0; for (let a = 0; a < K; a++) for (let b = 0; b < K; b++) tr += WtW[a * K + b] * HHt[b * K + a];
  const top = Array.from({ length: K }, (_, k) => Array.from({ length: V }, (_, j) => j).sort((a, b) => H[k * V + b] - H[k * V + a] || a - b).slice(0, 12));
  return { K, seed, W, H, error: xx - 2 * cross + tr, top };
}

const jaccard = (a, b) => { const A = new Set(a); let i = 0; for (const x of b) if (A.has(x)) i++; return i / (a.length + b.length - i); };
function stability(fits) {
  const vals = [];
  for (let p = 0; p < fits.length; p++) for (let q = 0; q < fits.length; q++) {
    if (p === q) continue;
    for (const t of fits[p].top) vals.push(Math.max(...fits[q].top.map((u) => jaccard(t.slice(0, 10), u.slice(0, 10)))));
  }
  return vals.reduce((s, x) => s + x, 0) / vals.length;
}
// Documents in which each term appears, for coherence.
const docsOf = Array.from({ length: V }, () => []);
for (let d = 0; d < N; d++) for (let t = RS[d]; t < RS[d + 1]; t++) docsOf[CI[t]].push(d);
function coherence(fit) {
  let s = 0, n = 0;
  for (const t of fit.top) {
    const w = t.slice(0, 10);
    for (let a = 0; a < w.length; a++) for (let b = a + 1; b < w.length; b++) {
      const A = new Set(docsOf[w[a]]);
      let both = 0; for (const d of docsOf[w[b]]) if (A.has(d)) both++;
      const pa = docsOf[w[a]].length / N, pb = docsOf[w[b]].length / N, pab = both / N;
      s += pab > 0 ? Math.log(pab / (pa * pb)) / -Math.log(pab) : -1;
      n++;
    }
  }
  return s / n;
}
const table = [];
let best = null;
for (const K of KS) {
  const fits = SEEDS.map((seed) => { const f = nmf(K, seed); log(`  K = ${K}, seed ${seed}: squared error ${f.error.toFixed(2)}`); return f; });
  const st = stability(fits), co = fits.reduce((s, f) => s + coherence(f), 0) / fits.length;
  const chosen = fits.reduce((a, b) => (b.error < a.error ? b : a));
  table.push([K, Number(st.toFixed(4)), Number(co.toFixed(4)), Number(chosen.error.toFixed(2))]);
  log(`K = ${K}: stability ${st.toFixed(4)}, coherence ${co.toFixed(4)}`);
  if (!best || st > best.st || (st === best.st && K > best.fit.K)) best = { st, fit: chosen };

}
const fit = best.fit, K = fit.K;
// Each group's share of its words on each topic: document shares weighted by the document's content words.
const share = groups.map(() => new Float64Array(K)), groupLen = new Float64Array(G);
docs.forEach((d, i) => {
  let s = 0; for (let k = 0; k < K; k++) s += fit.W[i * K + k];
  if (!(s > 0)) return;
  for (let k = 0; k < K; k++) share[d.g][k] += (d.len * fit.W[i * K + k]) / s;
  groupLen[d.g] += d.len;
});
const topics = {
  method: "NMF of tf-idf, multiplicative updates", documents: N, terms: V, iterations: ITERATIONS, seeds: SEEDS, k: K, table,
  words: fit.top.map((t) => t.map((j) => nmfVocab[j])),
  share: share.map((row, g) => Array.from(row, (x) => Number((x / groupLen[g]).toFixed(4)))),
  docsByGroup: groups.map((_, g) => docs.filter((d) => d.g === g).length),
  groupWords: Array.from(groupLen),
};
log(`chose K = ${K} (stability ${best.st.toFixed(4)})`);

/* ------------------------------------------------------------------ checks and the module */



const vocabSorted = order.map((k) => termList[k]);
const enc = (n) => (n ? n.toString(36) : "");
const today = new Date(newest || Date.now()).toISOString().slice(0, 10);
const data = {
  retrieved: today, year: YEAR, days: days.length, from: days[0], to: days.at(-1),
  source: { name: "Hansard, House of Commons (Commons Chamber), via the Hansard API; parties and names from the Members API", url: "https://hansard-api.parliament.uk", licence: "Open Parliament Licence v3.0", licenceUrl: "https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/", attribution: "Contains Parliamentary information licensed under the Open Parliament Licence v3.0." },
  counts: { contributions: items, chair: chairItems, speeches: kept.length, noParty: unknown, speakerOrDeputy: chairParty.length },
  groups: groups.map((name, g) => ({ name, parties: g === G - 1 ? parties.filter(([p]) => !own.includes(p)).map(([p, w]) => [p, w]) : [[name, totals[g]]], words: totals[g], speeches: speechCount[g], speakers: speakerSets[g].size })),
  words: words.length, phrases: phrases.length,
  vocab: vocabSorted.join("|"),
  counts_: groups.map((_, g) => order.map((k) => enc(counts[g][k])).join(",")),
  topics, contexts, excerpts, speakers,
  examples: EXAMPLE_TERMS.filter((t) => termIndex.has(t)),
  settings: { MIN_GROUP_WORDS, MIN_WORD, MIN_PHRASE, MAX_PHRASES, CONTEXT_TERMS, EXCERPT_TERMS, SPEAKER_TERMS, CONTEXT_WORDS, EXCERPT_WINDOW, window: 5, contextPrior: 100, distinctPrior: DISTINCT_PRIOR },
};
const header = `// Generated by scripts/data/speeches.mjs. Do not edit by hand.
// What MPs said in the House of Commons chamber, ${days[0]} to ${days.at(-1)} (${days.length} sitting days): word and phrase counts
// by party, a topic model, the words around the most used terms and short excerpts. Hansard and the Members API,
// UK Parliament. Contains Parliamentary information licensed under the Open Parliament Licence v3.0. Retrieved ${today}.
// vocab: terms joined by "|", most used first; counts_[group]: each term's count in base 36, "" for 0, in vocab order.
// contexts: [term index, [uses by group], [[group, [distinctive context word indices]]]]. speakers: MPs who used each
// of speakers.terms, by group (base 36). excerpts: [term index, group, words before, the term as printed, words after,
// MP, party, date, 1 if there is more before, 1 if more after]. topics.words: each topic's twelve top words.
`;
const body = `export const SPEECHES = ${JSON.stringify(data)};\n`;
if (existsSync(OUT)) {
  const strip = (s) => s.replace(/Retrieved [0-9-]+/g, "").replace(/"retrieved":"[0-9-]+"/g, "");
  if (strip(readFileSync(OUT, "utf8")) === strip(header + body)) { log("unchanged except the retrieval date: left alone"); process.exit(0); }
}
writeFileSync(OUT, header + body);
log(`wrote ${OUT}: ${(Buffer.byteLength(header + body) / 1024).toFixed(0)} KB`);
log("groups:", data.groups.map((g) => `${g.name} ${g.words}`).join("; "));
log("topics table:", JSON.stringify(table));
fit.top.forEach((t, k) => log(`topic ${k + 1}:`, t.slice(0, 10).map((j) => nmfVocab[j]).join(" "), groups.map((_, g) => topics.share[g][k].toFixed(3)).join(" ")));
