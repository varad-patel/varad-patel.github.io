// Build 365projects/102/speech.js: partisanship of speech in the House of Commons, Labour against Conservative MPs, for
// each calendar year from 2005 to 2025, measured from word frequencies. Used by project 102 (Polarisation Index).
//
//     node scripts/data/polarisation_speech.mjs [--cache DIR] [--download-only]
//
// With --cache the downloads are kept in DIR, and a second run with the same DIR rebuilds the same file without
// touching the network. The module is left alone when nothing but the retrieval date would change.
//
// Sources (downloaded into --cache, never committed)
//   1. Hansard, House of Commons, Commons Chamber, from the Hansard API (https://hansard-api.parliament.uk):
//      /overview/calendar.json for the sitting days of each year, /overview/sectiontrees.json for a day's top section,
//      /debates/debate/<id>.json for the whole day with every contribution and the speaking MP's member id.
//      A sample is used: 12 days a year, spread evenly through the days the calendar lists (spread() below). The
//      calendar also lists some recess days with no chamber debate (11 September 2006, 10 September 2008), so those
//      years have 11 days.
//      The series starts in 2005 because the API attaches member ids to contributions from then on: in the sample,
//      under 1% of the words spoken from 1990 to 2003 and 26% in 2004 carry a member id, against 94% or more in every
//      year from 2005 (measured when this script was written, 2 December 2026).
//   2. Each MP's party on the day, from the Members API (https://members-api.parliament.uk/api/Members/History).
//   Terms: UK Parliament data is published under the Open Parliament Licence v3.0, which lets anyone "copy, publish,
//   distribute and transmit the information" and "adapt the information", on condition of the statement "Contains
//   Parliamentary information licensed under the Open Parliament Licence v3.0." (SPDX copy, read 2 December 2026).
//   No text is republished: the module holds only yearly statistics.
//
// What is counted
//   * Contributions in the chamber by members with a member id whose party on the day was Labour (including Labour
//     Co-operative) or Conservative. Contributions from the chair (the Speaker, Deputy Speakers, Chairmen) are dropped,
//     and so is an MP who sat for both parties within one year.
//   * Text: 365projects/102/logic.js words() and phrases(): lower case, apostrophes and hyphens deleted, bracketed
//     insertions dropped, Snowball's English stop words and Commons forms of address removed; phrases are single words
//     or two-word phrases of consecutive kept words. Words are not stemmed (GST stem them with Porter2).
//   * A speaker is one MP in one calendar year. Phrases used by fewer than two speakers or fewer than MIN_COUNT times
//     in the year are dropped (logic.js restrict()); GST drop phrases used by a single speaker.
//   * For each year and phrase kind: the plug-in and leave-out estimates of partisanship (logic.js piPlugin,
//     piLeaveOut), and the leave-out estimate with party labels shuffled among the same speakers (10 shuffles).
//
// Checks, run on every build (any failure stops the script with the reason)
//   1. Every day file is the Commons chamber; every year from 2005 to 2025 is present.
//   2. At least 50 Labour and 50 Conservative speakers in every year.
//   3. The plug-in estimate is never below the leave-out estimate (its upward bias), and the shuffled-label estimate is
//      within 0.01 of one half (no partisanship) in every year.

import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { phrases, restrict, piPlugin, piLeaveOut, piShuffled } from "../../365projects/102/logic.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const UA = { "User-Agent": "365projects-data-script/1.0" };
const FIRST = 2005, LAST = 2025, DAYS_PER_YEAR = 12;

const args = process.argv.slice(2);
const cacheArg = args.includes("--cache") ? args[args.indexOf("--cache") + 1] : null;
const cache = resolve(cacheArg || join(tmpdir(), "polarisation-speech-cache"));
for (const d of ["calendar", "days", "members"]) mkdirSync(join(cache, d), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let newest = 0;
async function get(url, path) {
  if (path && existsSync(path)) { newest = Math.max(newest, statSync(path).mtimeMs); return readFileSync(path, "utf8"); }
  for (let attempt = 1; ; attempt++) {
    try {
      await sleep(200);
      const res = await fetch(url, { headers: UA });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (path) { writeFileSync(path, text); newest = Date.now(); }
      return text;
    } catch (e) {
      if (attempt >= 5) throw new Error(`${url}: ${e.message}`);
      await sleep(3000 * attempt);
    }
  }
}
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// Sitting days of each year, then DAYS_PER_YEAR of them spread evenly through the year.
export function spread(list, k) {
  if (list.length <= k) return [...list];
  return Array.from({ length: k }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / k)]);
}

const dayFiles = [];
for (let year = FIRST; year <= LAST; year++) {
  const sitting = [];
  for (let month = 1; month <= 12; month++) {
    const cal = JSON.parse(await get(`https://hansard-api.parliament.uk/overview/calendar.json?year=${year}&month=${month}&house=Commons`, join(cache, "calendar", `${year}-${month}.json`)));
    for (const d of cal) if (d.House === "Commons") sitting.push(d.ItemDate.slice(0, 10));
  }
  const chosen = spread([...new Set(sitting)].sort(), DAYS_PER_YEAR);
  for (const day of chosen) {
    const trees = JSON.parse(await get(`https://hansard-api.parliament.uk/overview/sectiontrees.json?date=${day}&house=Commons&section=Debate`, join(cache, "days", `tree-${day}.json`)));
    for (const t of trees) {
      const top = t.SectionTreeItems.find((s) => s.ParentId == null);
      if (!top) continue;
      const path = join(cache, "days", `day-${day}-${top.ExternalId}.json`);
      await get(`https://hansard-api.parliament.uk/debates/debate/${top.ExternalId}.json`, path);
      dayFiles.push({ year, day, path });
    }
  }
  log(`${year}: ${sitting.length} sitting days, ${chosen.length} chosen`);
}
log(`${dayFiles.length} day files`);
if (args.includes("--download-only")) process.exit(0);

/* ------------------------------------------------------------------ analysis */

const OUT = join(ROOT, "365projects", "102", "speech.js");
const MIN_COUNT = 10;
const CHAIR = /^(Mr\.?|Madam) (Deputy )?Speaker\b|^The (First |Second )?(Deputy )?Chair(man)?\b|^The Temporary Chair/;
const fail = (msg) => { console.error(`CHECK FAILED: ${msg}`); process.exit(1); };
const clean = (html) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');

// Contributions by member and day.
const byYear = new Map(); // year -> [{ member, day, text }]
const members = new Set();
let chairDropped = 0;
for (const { year, day, path } of dayFiles) {
  const d = JSON.parse(readFileSync(path, "utf8"));
  if (d.Overview.House !== "Commons" || d.Overview.Location !== "Commons Chamber") fail(`${path}: not the Commons chamber`);
  const walk = (s) => {
    for (const it of s.Items || []) {
      if (it.ItemType !== "Contribution" || !(it.MemberId > 0)) continue;
      if (CHAIR.test((it.AttributedTo || "").trim())) { chairDropped++; continue; }
      if (!byYear.has(year)) byYear.set(year, []);
      byYear.get(year).push({ member: it.MemberId, day, text: clean(it.Value || "") });
      members.add(it.MemberId);
    }
    for (const c of s.ChildDebates || []) walk(c);
  };
  walk(d);
}
log(`${members.size} members, ${chairDropped} contributions from the chair dropped`);

// Party on the day.
const ids = [...members].sort((a, b) => a - b);
const history = new Map();
for (let i = 0; i < ids.length; i += 20) {
  const batch = ids.slice(i, i + 20);
  const json = JSON.parse(await get(`https://members-api.parliament.uk/api/Members/History?${batch.map((id) => `ids=${id}`).join("&")}`, join(cache, "members", `history-${batch[0]}-${batch.at(-1)}-${batch.length}.json`)));
  for (const m of json) history.set(m.value.id, m.value.partyHistory || []);
}
const partyOn = (id, day) => {
  const h = (history.get(id) || []).find((p) => p.startDate.slice(0, 10) <= day && (!p.endDate || p.endDate.slice(0, 10) > day));
  if (!h) return null;
  const n = h.party.name;
  return /^Labour/.test(n) ? "D" : n === "Conservative" ? "R" : null; // D: Labour, R: Conservative (labels as in GST's code)
};

const years = [];
for (const [year, items] of [...byYear].sort((a, b) => a[0] - b[0])) {
  const row = { year, days: dayFiles.filter((f) => f.year === year).length };
  for (const kind of ["word", "bigram"]) {
    const sp = new Map();
    for (const it of items) {
      const party = partyOn(it.member, it.day);
      if (!party) continue;
      if (!sp.has(it.member)) sp.set(it.member, { party, counts: new Map(), parties: new Set() });
      const s = sp.get(it.member);
      s.parties.add(party);
      for (const p of phrases(it.text, kind)) s.counts.set(p, (s.counts.get(p) || 0) + 1);
    }
    // An MP who changed between the two parties within the year is left out.
    const speakers = restrict([...sp.values()].filter((s) => s.parties.size === 1), { minSpeakers: 2, minCount: MIN_COUNT });
    const lab = speakers.filter((s) => s.party === "D"), con = speakers.filter((s) => s.party === "R");
    const shuffled = piShuffled(speakers, { times: 10, seed: year });
    row[kind] = {
      plugin: +piPlugin(speakers).toFixed(5), leaveOut: +piLeaveOut(speakers).toFixed(5),
      shuffled: +shuffled.mean.toFixed(5), shuffledMax: +shuffled.max.toFixed(5),
      lab: lab.length, con: con.length,
      phrasesLab: lab.reduce((s, x) => s + x.m, 0), phrasesCon: con.reduce((s, x) => s + x.m, 0),
      vocabulary: new Set(speakers.flatMap((s) => [...s.counts.keys()])).size,
    };
  }
  years.push(row);
  log(year, JSON.stringify(row));
}
if (years.length !== LAST - FIRST + 1) fail(`${years.length} years`);
for (const y of years) for (const k of ["word", "bigram"]) {
  const r = y[k];
  if (!(r.lab >= 50 && r.con >= 50)) fail(`${y.year} ${k}: too few speakers (${r.lab} Labour, ${r.con} Conservative)`);
  if (!(r.plugin >= r.leaveOut)) fail(`${y.year} ${k}: plug-in below leave-out`);
  if (!(Math.abs(r.shuffled - 0.5) < 0.01)) fail(`${y.year} ${k}: shuffled labels give ${r.shuffled}`);
}

const retrieved = new Date(newest || Date.now()).toISOString().slice(0, 10);
const data = { retrieved, first: FIRST, last: LAST, daysPerYear: DAYS_PER_YEAR, minCount: MIN_COUNT, years };
const body = JSON.stringify(data);
const text = `// Generated by scripts/data/polarisation_speech.mjs. Do not edit by hand.\n// Partisanship of House of Commons speech, Labour against Conservative, ${FIRST}-${LAST}, from a sample of ${DAYS_PER_YEAR} sitting days a year.\n// Contains Parliamentary information licensed under the Open Parliament Licence v3.0. Retrieved ${retrieved}.\nexport const SPEECH = ${body};\n`;
if (existsSync(OUT)) {
  const old = JSON.parse(readFileSync(OUT, "utf8").split("export const SPEECH = ")[1].trim().replace(/;$/, ""));
  delete old.retrieved;
  const cmp = { ...data }; delete cmp.retrieved;
  if (JSON.stringify(old) === JSON.stringify(cmp)) { log("Nothing but the retrieval date would change; speech.js left alone."); process.exit(0); }
}
writeFileSync(OUT, text);
log(`Wrote ${OUT} (${(text.length / 1024).toFixed(0)} KB)`);
