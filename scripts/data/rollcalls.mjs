// Build 365projects/data/rollcalls.js: every contested recorded vote of two legislatures, shared by projects 100
// (Roll-Call Ideology Map) and 101 (Parliament Voting Network).
//
//     node scripts/data/rollcalls.mjs [--cache DIR]
//
// With --cache the downloads are kept in DIR, and a second run with the same DIR rebuilds the same file without
// touching the network. The module is written only after every check below has passed, and it is left alone when
// nothing but the retrieval date would change.
//
// Sources (downloaded into --cache, never committed)
//   1. UK House of Commons, the Parliament elected on 4 July 2024: every division from the first sitting to
//      27 October 2026, from the Commons Votes API (https://commonsvotes-api.parliament.uk/data/divisions.json/search
//      for the list, /data/division/<id>.json for each division). Each division lists the MPs who voted Aye and No,
//      the four tellers separately, and every other MP then in the House under "NoVoteRecorded", each with the party
//      the House recorded for them on that day. Terms: UK Parliament data is published under the Open Parliament
//      Licence v3.0. Its text (SPDX copy, https://spdx.org/licenses/OPL-UK-3.0.html, read 29 October 2026; the
//      parliament.uk copy refused automated requests with HTTP 403 that day) lets anyone "copy, publish, distribute
//      and transmit the information" and "adapt the information", on condition of the attribution statement
//      "Contains Parliamentary information licensed under the Open Parliament Licence v3.0." It does not cover
//      "personal data in the information": the names and votes kept here are those Parliament itself publishes as
//      the official record of each division.
//   2. US House of Representatives, 118th Congress (3 January 2023 to 3 January 2025): every roll call of 2023 and
//      2024 from the Clerk of the House (https://clerk.house.gov/evs/<year>/roll<NNN>.xml). Terms: works of the US
//      government are not subject to copyright (17 U.S.C. 105), so they are in the public domain.
//   3. Representatives' full names and districts: the @unitedstates project's congress-legislators files
//      (legislators-current.json and legislators-historical.json, https://github.com/unitedstates/congress-legislators),
//      whose README says the project is "dedicated to the public domain" under CC0 1.0. The Clerk's files give only
//      surnames.
//
// What is kept
//   * A vote is kept when both sides have someone on them and the smaller side has at least 2.5% of the yes and no
//     votes together. That is W-NOMINATE's default rule for lopsided votes (lop = 0.025; Poole, Lewis, Lo and Carroll
//     2011): a vote that nearly everyone takes the same side of says almost nothing about who stands where. The
//     number dropped is written into the module.
//   * Commons: Aye and No as listed. Tellers count the votes and are listed apart from them, so they are treated as
//     not voting in that division. An MP listed in both lobbies (113 times in 78 divisions: walking through both is
//     a way of recording an abstention) is treated as not voting in it; the count is written into the module. Deferred divisions (votes cast on paper) are kept like any other. Each MP's
//     party is the one recorded in each division; a change of party (a whip suspended or restored, a defection) is
//     kept as the vote at which it first appears.
//   * US House: Yea and Aye count as yes, Nay and No as no; Present and Not Voting as no vote. Quorum calls and the
//     elections of the Speaker (whose "votes" are names) are left out. Party is the Clerk's letter. The delegates of
//     the District of Columbia, Guam, the Virgin Islands, American Samoa and the Northern Mariana Islands and the
//     Resident Commissioner of Puerto Rico may vote only in the Committee of the Whole, so they are left out, and the
//     lopsided rule counts only the 435 voting seats; the Clerk's totals (which include them) are kept as announced.
//   * Each member's window of service is the first to the last kept vote at which the source lists them at all
//     (voting or not); outside it they were not members.
//   * Titles are cut to 60 characters at a word boundary, with an ellipsis.
//
// Encoding of the votes. For each member, the votes from the first to the last in their window, one trit each
// (0 = in the House but no yes or no recorded, 1 = yes, 2 = no), four trits to a character: code = t0 + 3 t1 + 9 t2
// + 27 t3, written as the character ALPHABET[code], where ALPHABET is the 82 characters from "(" to "y" without the
// backslash. A short last character is padded with zeros.
//
// Checks, run on every build (any failure stops the script with the reason)
//   1. Commons: nobody is listed twice in one division other than in both lobbies, and between 640 and 650 MPs are listed in each (650 seats,
//      less vacancies). The lists of names and the announced AyeCount and NoCount often differ by a vote or two (in
//      482 of the 620 divisions; by 1 or 2 in 358 of those, by 32 at most): the lists are used, the number of
//      divisions that differ and the largest gap are written into the module, and a gap of more than 40 votes or 10%
//      stops the build.
//   2. US House: in each roll call the yes, no, present and not-voting counts (delegates included) recount to the Clerk's totals,
//      nobody is listed twice, between 420 and 441 members are listed, and every member is found in
//      congress-legislators with a House term in the 118th Congress.
//   3. Decoding the written module gives back every member's votes exactly, and the anchor figures below.

import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "365projects", "data", "rollcalls.js");
const UA = { "User-Agent": "365projects-data-script/1.0" };
const UK_FROM = "2024-07-04", UK_TO = "2026-10-27";
const US_YEARS = [2023, 2024];
const LOP = 0.025;
const TITLE_MAX = 60;
const ALPHABET = Array.from({ length: 82 }, (_, i) => String.fromCharCode(40 + i)).filter((c) => c !== "\\").join("");
if (ALPHABET.length !== 81) throw new Error("alphabet");

const args = process.argv.slice(2);
const cacheArg = args.includes("--cache") ? args[args.indexOf("--cache") + 1] : null;
const cache = resolve(cacheArg || join(tmpdir(), "rollcalls-cache"));
mkdirSync(join(cache, "uk"), { recursive: true });
mkdirSync(join(cache, "us"), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The retrieval date is the day the newest download used was made (from the cache, or now).
let newest = 0;
let fetched = 0;
async function get(url, path, { optional = false } = {}) {
  if (existsSync(path)) { newest = Math.max(newest, statSync(path).mtimeMs); return readFileSync(path, "utf8"); }
  for (let attempt = 1; ; attempt++) {
    try {
      await sleep(120);
      const res = await fetch(url, { headers: UA });
      if (res.status === 404 && optional) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      writeFileSync(path, text);
      newest = Date.now();
      if (++fetched % 50 === 0) console.log(`  ${fetched} downloads`);
      return text;
    } catch (e) {
      if (attempt >= 4) throw new Error(`${url}: ${e.message}`);
      await sleep(1500 * attempt);
    }
  }
}
const fail = (msg) => { console.error(`CHECK FAILED: ${msg}`); process.exit(1); };
const shorten = (t) => {
  t = t.replace(/\s+/g, " ").trim();
  if (t.length <= TITLE_MAX) return t;
  const cut = t.slice(0, TITLE_MAX - 1);
  return cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,;:.(-]+$/, "") + "…";
};
const lopsided = (y, n) => y === 0 || n === 0 || Math.min(y, n) / (y + n) < LOP;

function pack(trits) {
  let s = "";
  for (let i = 0; i < trits.length; i += 4) s += ALPHABET[(trits[i] || 0) + 3 * (trits[i + 1] || 0) + 9 * (trits[i + 2] || 0) + 27 * (trits[i + 3] || 0)];
  return s;
}
function unpack(s, n) {
  const out = new Array(n);
  for (let i = 0; i < n; i++) { let c = ALPHABET.indexOf(s[i >> 2]); for (let k = 0; k < (i & 3); k++) c = Math.floor(c / 3); out[i] = c % 3; }
  return out;
}

/* ------------------------------------------------------------------ UK House of Commons */

async function commons() {
  console.log("Commons divisions");
  const list = [];
  for (let skip = 0; ; skip += 25) {
    const url = `https://commonsvotes-api.parliament.uk/data/divisions.json/search?queryParameters.startDate=${UK_FROM}&queryParameters.endDate=${UK_TO}&queryParameters.skip=${skip}&queryParameters.take=25`;
    const page = JSON.parse(await get(url, join(cache, "uk", `list-${UK_FROM}-${UK_TO}-${skip}.json`)));
    list.push(...page);
    if (page.length < 25) break;
  }
  const ids = [...new Set(list.map((d) => d.DivisionId))];
  const divisions = [];
  for (const id of ids) divisions.push(JSON.parse(await get(`https://commonsvotes-api.parliament.uk/data/division/${id}.json`, join(cache, "uk", `division-${id}.json`))));
  divisions.sort((a, b) => a.Date.localeCompare(b.Date) || a.Number - b.Number);
  const inWindow = divisions.filter((d) => d.Date.slice(0, 10) >= UK_FROM && d.Date.slice(0, 10) <= UK_TO);

  const people = new Map(); // MemberId -> { name, from, seen: [{ v, party, vote }] }
  const votes = [];
  let dropped = 0, gaps = 0, maxGap = 0, bothLobbies = 0;
  for (const d of inWindow) {
    const ayes = d.Ayes || [], noes = d.Noes || [];
    // The announced totals (the tellers' count) and the House's lists of names often differ by a vote or two. The
    // lists are used, because the analysis needs names; the gaps are counted, and a gross one stops the build.
    const gap = Math.max(Math.abs(ayes.length - d.AyeCount), Math.abs(noes.length - d.NoCount));
    if (gap) { gaps++; maxGap = Math.max(maxGap, gap); }
    if (gap > Math.max(40, 0.1 * (d.AyeCount + d.NoCount))) fail(`division ${d.DivisionId}: lists ${ayes.length}/${noes.length}, counts ${d.AyeCount}/${d.NoCount}`);
    const others = [...(d.AyeTellers || []), ...(d.NoTellers || []), ...(d.NoVoteRecorded || [])];
    // An MP may walk through both lobbies, which the House records in both lists (an active abstention): no vote here.
    const ayeIds = new Set(ayes.map((m) => m.MemberId));
    const both = new Set(noes.filter((m) => ayeIds.has(m.MemberId)).map((m) => m.MemberId));
    bothLobbies += both.size;
    const all = [...ayes, ...noes.filter((m) => !both.has(m.MemberId)), ...others];
    const idsHere = all.map((m) => m.MemberId);
    if (new Set(idsHere).size !== idsHere.length) fail(`division ${d.DivisionId}: a member is listed twice other than in both lobbies`);
    if (all.length < 640 || all.length > 650) fail(`division ${d.DivisionId}: ${all.length} members listed`);
    const yes = ayes.length - both.size, no = noes.length - both.size;
    if (lopsided(yes, no)) { dropped++; continue; }
    const v = votes.length;
    votes.push([d.Date.slice(0, 10), shorten(d.Title), d.AyeCount, d.NoCount, d.DivisionId, yes, no]);
    const mark = (m, vote) => {
      if (!people.has(m.MemberId)) people.set(m.MemberId, { name: m.Name.trim(), from: (m.MemberFrom || "").trim(), seen: [] });
      const p = people.get(m.MemberId);
      p.name = m.Name.trim(); p.from = (m.MemberFrom || "").trim();
      p.seen.push({ v, party: (m.Party || "").trim(), vote });
    };
    ayes.forEach((m) => mark(m, both.has(m.MemberId) ? 0 : 1));
    noes.forEach((m) => { if (!both.has(m.MemberId)) mark(m, 2); });
    others.forEach((m) => mark(m, 0));
  }
  return { votes, people: [...people.entries()].map(([id, p]) => ({ id, ...p })), all: inWindow.length, dropped, other: 0, gaps, maxGap, bothLobbies };
}

/* ------------------------------------------------------------------ US House */

const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)); return m ? m[1].trim() : ""; };
const unxml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const MONTHS = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
const isoDate = (d) => { const [day, mon, yr] = d.split("-"); return `${yr}-${MONTHS[mon]}-${day.padStart(2, "0")}`; };

async function usHouse() {
  console.log("US House roll calls");
  const legis = [];
  for (const f of ["legislators-current.json", "legislators-historical.json"]) {
    legis.push(...JSON.parse(await get(`https://unitedstates.github.io/congress-legislators/${f}`, join(cache, "us", f))));
  }
  const byBio = new Map(legis.map((l) => [l.id.bioguide, l]));
  const rolls = [];
  for (const year of US_YEARS) {
    for (let n = 1; ; n++) {
      const num = String(n).padStart(3, "0");
      const xml = await get(`https://clerk.house.gov/evs/${year}/roll${num}.xml`, join(cache, "us", `roll-${year}-${num}.xml`), { optional: true });
      if (!xml || !xml.includes("<rollcall-vote>")) break;
      rolls.push({ year, n, xml });
    }
  }
  const people = new Map();
  const votes = [];
  let dropped = 0, other = 0, delegateVotes = 0;
  const YES = new Set(["Yea", "Aye"]), NO = new Set(["Nay", "No"]), NONE = new Set(["Present", "Not Voting"]);
  const TERRITORIES = new Set(["DC", "PR", "GU", "VI", "AS", "MP"]);
  const termOf = (id) => byBio.get(id)?.terms.filter((t) => t.type === "rep" && t.start <= "2025-01-03" && t.end >= "2023-01-03").at(-1);
  for (const { year, n, xml } of rolls) {
    if (tag(xml, "congress") !== "118") fail(`roll ${year}/${n}: congress ${tag(xml, "congress")}`);
    const recs = [...xml.matchAll(/<recorded-vote>\s*<legislator ([^>]*)>[\s\S]*?<\/legislator>\s*<vote>([\s\S]*?)<\/vote>/g)].map((m) => {
      const at = Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
      return { id: at["name-id"], party: at.party, state: at.state, vote: m[2].trim() };
    });
    if (!recs.every((r) => YES.has(r.vote) || NO.has(r.vote) || NONE.has(r.vote))) { other++; continue; }
    const y = recs.filter((r) => YES.has(r.vote)).length, no = recs.filter((r) => NO.has(r.vote)).length;
    const tot = tag(xml, "totals-by-vote");
    const want = { y: +tag(tot, "yea-total"), n: +tag(tot, "nay-total"), p: +tag(tot, "present-total"), nv: +tag(tot, "not-voting-total") };
    const got = { y, n: no, p: recs.filter((r) => r.vote === "Present").length, nv: recs.filter((r) => r.vote === "Not Voting").length };
    if (JSON.stringify(want) !== JSON.stringify(got)) fail(`roll ${year}/${n}: recount ${JSON.stringify(got)} against ${JSON.stringify(want)}`);
    if (new Set(recs.map((r) => r.id)).size !== recs.length) fail(`roll ${year}/${n}: a member is listed twice`);
    if (recs.length < 420 || recs.length > 441) fail(`roll ${year}/${n}: ${recs.length} members listed`);
    // Delegates and the Resident Commissioner may vote only in the Committee of the Whole: they are left out.
    // (The Clerk writes their state as "XX"; the territory is read from congress-legislators.)
    const voting = recs.filter((r) => !TERRITORIES.has(termOf(r.id)?.state));
    delegateVotes += recs.length - voting.length;
    const y2 = voting.filter((r) => YES.has(r.vote)).length, no2 = voting.filter((r) => NO.has(r.vote)).length;
    if (y2 === 0 && no2 === 0) { other++; continue; }
    if (lopsided(y2, no2)) { dropped++; continue; }
    const v = votes.length;
    const legisNum = unxml(tag(xml, "legis-num")), question = unxml(tag(xml, "vote-question")), desc = unxml(tag(xml, "vote-desc"));
    votes.push([isoDate(tag(xml, "action-date")), shorten(`${legisNum && legisNum !== "0" ? legisNum + ": " : ""}${question}${desc ? ", " + desc : ""}`), y, no, year * 1000 + n, y2, no2]);
    for (const r of voting) {
      if (!people.has(r.id)) {
        const l = byBio.get(r.id);
        if (!l) fail(`roll ${year}/${n}: ${r.id} is not in congress-legislators`);
        const term = l.terms.filter((t) => t.type === "rep" && t.start <= "2025-01-03" && t.end >= "2023-01-03").at(-1);
        if (!term) fail(`${r.id} has no House term in the 118th Congress`);
        const name = l.name.official_full || `${l.name.first} ${l.name.last}`;
        people.set(r.id, { id: r.id, name, from: `${term.state}-${term.district === 0 ? "AL" : term.district}`, seen: [] });
      }
      people.get(r.id).seen.push({ v, party: { D: "Democrat", R: "Republican", I: "Independent" }[r.party] || r.party, vote: YES.has(r.vote) ? 1 : NO.has(r.vote) ? 2 : 0 });
    }
  }
  console.log(`  ${delegateVotes} records of delegates and the Resident Commissioner left out`);
  return { votes, people: [...people.values()], all: rolls.length, dropped, other, gaps: 0, maxGap: 0, bothLobbies: 0 };
}

/* ------------------------------------------------------------------ assemble */

function chamber(raw, meta) {
  const partyCount = new Map();
  for (const p of raw.people) for (const s of p.seen) if (s.vote) partyCount.set(s.party, (partyCount.get(s.party) || 0) + 1);
  const parties = [...partyCount.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  const members = raw.people
    .map((p) => {
      const first = p.seen[0].v, last = p.seen.at(-1).v;
      const trits = new Array(last - first + 1).fill(0);
      for (const s of p.seen) trits[s.v - first] = s.vote;
      // Party at each vote cast: the first, then every change.
      const changes = [];
      for (const s of p.seen) if (s.vote && (!changes.length || parties[changes.at(-1)[1]] !== s.party)) changes.push([s.v, parties.indexOf(s.party)]);
      return { name: p.name, from: p.from, first, n: last - first + 1, packed: pack(trits), changes, trits, id: p.id };
    })
    .filter((m) => m.changes.length) // never cast a vote (the Speaker, members who do not take their seats)
    .sort((a, b) => a.name.localeCompare(b.name, "en") || a.from.localeCompare(b.from, "en"));
  for (const m of members) if (unpack(m.packed, m.n).some((t, i) => t !== m.trits[i])) fail(`${meta.id}: ${m.name} does not decode`);
  // Every vote's yes and no, recounted from the packed module, equals the source's lists.
  const tally = raw.votes.map(() => [0, 0]);
  for (const m of members) unpack(m.packed, m.n).forEach((t, i) => { if (t) tally[m.first + i][t - 1]++; });
  raw.votes.forEach((v, k) => { if (tally[k][0] !== v[5] || tally[k][1] !== v[6]) fail(`${meta.id}: vote ${v[4]} recounts to ${tally[k]} against lists ${v[5]}/${v[6]}`); });
  return {
    ...meta,
    counts: { all: raw.all, kept: raw.votes.length, lopsided: raw.dropped, other: raw.other, members: members.length, neverVoted: raw.people.length - members.length, listsDiffer: raw.gaps, listsMaxGap: raw.maxGap, bothLobbies: raw.bothLobbies },
    parties,
    votes: raw.votes.map((v) => v.slice(0, 4)),
    refs: raw.votes.map((v) => v[4]),
    lists: raw.votes.map((v) => [v[5], v[6]]),
    members: members.map((m) => [m.name, m.from, m.first, m.n, m.packed, m.changes]),
  };
}

const uk = chamber(await commons(), {
  id: "commons2024", name: "UK House of Commons", term: "2024 Parliament", from: UK_FROM, to: UK_TO,
  words: { yes: "Aye", no: "No", member: "MP", place: "Constituency", vote: "division" },
  source: { name: "UK Parliament, Commons Votes API", url: "https://commonsvotes-api.parliament.uk/", licence: "Open Parliament Licence v3.0", licenceUrl: "https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/", attribution: "Contains Parliamentary information licensed under the Open Parliament Licence v3.0." },
});
const us = chamber(await usHouse(), {
  id: "house118", name: "US House of Representatives", term: "118th Congress", from: "2023-01-03", to: "2025-01-03",
  words: { yes: "Yea", no: "Nay", member: "Representative", place: "District", vote: "roll call" },
  source: { name: "Clerk of the US House of Representatives, roll call votes; names and districts from the @unitedstates congress-legislators project", url: "https://clerk.house.gov/Votes", licence: "Public domain (works of the US government, 17 U.S.C. 105; congress-legislators under CC0 1.0)", licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/" },
});

// Anchors: the source's own figures, checked against the decoded module (and pinned again in the tests).
for (const [c, ref] of [[uk, 2462], [us, 2024100]]) {
  const v = c.refs.indexOf(ref);
  if (v < 0) fail(`${c.id}: anchor ${ref} missing`);
  let y = 0, n = 0;
  for (const m of c.members) { if (v < m[2] || v >= m[2] + m[3]) continue; const t = unpack(m[4], m[3])[v - m[2]]; if (t === 1) y++; if (t === 2) n++; }
  if (y !== c.lists[v][0] || n !== c.lists[v][1]) fail(`${c.id}: anchor ${ref} decodes to ${y}/${n}, lists ${c.lists[v]}`);
  console.log(`${c.id}: anchor ${ref} ${c.votes[v][1]}: ${y} to ${n}`);
}

const today = new Date(newest || Date.now()).toISOString().slice(0, 10);
const data = { retrieved: today, alphabet: ALPHABET, lop: LOP, chambers: [uk, us].map(({ lists, ...c }) => c) };
const header = `// Generated by scripts/data/rollcalls.mjs. Do not edit by hand.
// Contested recorded votes of the UK House of Commons (2024 Parliament, ${UK_FROM} to ${UK_TO}; Commons Votes API,
// Open Parliament Licence v3.0: Contains Parliamentary information licensed under the Open Parliament Licence v3.0)
// and the US House of Representatives (118th Congress; Clerk of the House, public domain; names from the
// @unitedstates congress-legislators project, CC0), retrieved ${today}.
// A vote is kept when the smaller side has at least ${LOP * 100}% of the yes and no votes. votes: [date, title, yes, no]
// as the source announces them (the Commons' lists of names can differ by a few: see counts.listsDiffer); refs: the
// source's id for each vote (Commons: DivisionId; House: year * 1000 + roll number). members: [name, constituency or district, index of
// the first vote in their window, length of the window, votes packed four to a character (see the script), party
// changes [[vote index, party index], ...] among the votes they cast].
`;
const body = `export const ROLLCALLS = ${JSON.stringify(data)};\n`;
if (existsSync(OUT)) {
  const old = readFileSync(OUT, "utf8");
  const strip = (s) => s.replace(/retrieved [0-9-]+/g, "").replace(/"retrieved":"[0-9-]+"/g, "");
  if (strip(old) === strip(header + body)) { console.log("unchanged except the retrieval date: left alone"); process.exit(0); }
}
writeFileSync(OUT, header + body);
console.log(`wrote ${OUT}: ${(Buffer.byteLength(header + body) / 1024).toFixed(0)} KB`);
for (const c of [uk, us]) console.log(c.id, JSON.stringify(c.counts), c.parties.join(", "));
