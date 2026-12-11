"""Build 365projects/105/data.js: national votes and seats by party for 19 elections, used by project 105 (Seats
versus Votes).

    python scripts/data/seats_votes.py                 download afresh and rewrite the snapshot
    python scripts/data/seats_votes.py --cache DIR     keep the downloads in DIR; a second run with the same DIR
                                                       rebuilds the same file without touching the network

Needs pandas. The module is written only after every check below has passed, and it is left alone when nothing but
the retrieval date would change.

Sources (downloaded into --cache, never committed)
  1. United Kingdom, general elections of 2010, 2015, 2017, 2019 and 2024. House of Commons Library, "UK Parliament
     election results" (https://electionresults.parliament.uk/), as the SQLite copy the Library publishes in
     https://github.com/ukparliament/psephology-datasette (psephology.db): every candidacy with its votes, its party
     certification and whether it won. Terms: the site says "Re-use our content freely and flexibly with only a few
     conditions under the Open Parliament Licence", and the repository's metadata.json gives "license": "Open
     Parliament Licence". The Open Parliament Licence v3.0 lets anyone "copy, publish, distribute and transmit the
     information" and "adapt the information" on condition of the statement "Contains Parliamentary information
     licensed under the Open Parliament Licence v3.0." Read 2 December 2026.
  2. India, Lok Sabha general elections of 1977 to 2014. Rikhil R. Bhavnani, "India National and State Election
     Dataset", version 2.0 (April 2017), Harvard Dataverse, doi:10.7910/DVN/26526: one row per candidate with state,
     constituency, party and votes, "sourced from the Election Commission of India's online reports, and from field
     visits" (the dataset's documentation). Terms: the Dataverse record gives the licence as CC0 1.0. The tab-separated
     archival copy is downloaded (?format=tab), which Dataverse produces from the deposited Stata file. Later elections
     are not included: the Election Commission of India's website states its copyright without an open licence, and
     the Trivedi Centre's Lok Dhaba data allow use "for non-commercial purposes" only (terms in
     github.com/tcpd/IndianElectionsDataset_1951-to-1962, read 2 December 2026), which is not an open licence.
  3. Germany, Bundestag election of 23 February 2025. Die Bundeswahlleiterin, open data
     (https://www.bundeswahlleiterin.de/bundestagswahlen/2025/ergebnisse/opendata.html): erg0_0009902.xml (final
     federal result, votes by party) and sitze_02.xml (final seats by party). Terms (Impressum, read 2 December 2026):
     reproduction and distribution, also in part, are permitted with a source note, for commercial and non-commercial
     purposes, without express permission; "Die Bundeswahlleiterin" must be named as publisher, and changes must be
     marked as such.
  4. Netherlands, Tweede Kamer elections of 22 November 2023 and 29 October 2025. Kiesraad, "Verkiezingsuitslag
     Tweede Kamer 2023" and "... 2025" on data.overheid.nl, part 1 of each (Totaaltelling_TK<year>.eml.xml for the
     national votes per list, Resultaat_TK<year>.eml.xml for the elected candidates). Terms: the data.overheid.nl
     records give the licence as CC0 1.0.

What is kept, per election
  * Every party with its national votes and seats. Votes are valid votes: for the UK and India the candidates' votes
    summed over constituencies; for Germany the second (list) votes, on which seats are allocated; for the
    Netherlands the list votes. A party standing under two certifications (Labour and Co-operative) counts under its
    main certification (Labour).
  * Independent candidates. Each winning independent is kept by name of constituency (UK) or of constituency and state
    (India); losing independents are kept only as a count, a vote total, a sum of squared votes and the largest single
    vote, which is all the indices need to treat each as a party of one (and all a proportional allocation needs to
    show that none of them would win a seat). In the UK the Speaker seeking re-election is a unit of his own.
  * India: "None of the above" (2014 only, 6,002,942 votes) is not a party and is dropped. A constituency's winner
    is its candidate with most votes (no constituency has a tie). Seats are the constituencies in the dataset for that
    year: 1980, 529 (12 of Assam's 14 and one of Meghalaya's two are absent); 1984, 542 (with the Assam and Punjab
    polls held in 1985); 1989, 529 (no Assam); 1991, 534 (no Jammu and Kashmir, two Bihar and one Uttar Pradesh
    constituency absent; Punjab, which voted in February 1992, included).
  * India: a party is a party name together with every name that shares its abbreviation (party_keys() below). The
    file spells three parties two ways in 2009 (AJSUP, CPI(ML), PTSS), and in Mahbubnagar 2009 its abbreviation column
    is misaligned, so Congress, BJP, BSP and TRS candidates there carry "IND": they are counted under their party
    names. Grouping by name and abbreviation together, as an earlier version did, split those parties in two.

Checks, run on every build (any failure stops the script with the reason)
  1. UK: 650 winners in each election, one per constituency, and the parties' votes add up to the valid votes the
     Library records for the constituencies.
  2. India: one winner per constituency, no ties; NOTA in 2014 only.
  3. Germany: seats add up to 630 and list votes to the valid list votes (49,649,512).
  4. Netherlands: seats add up to 150.
  5. Anchors from the sources: UK 2024 Labour 9,708,716 votes and 411 seats; India 2014 BJP 282 seats;
     Germany 2025 CDU 11,196,374 list votes and 164 seats; Netherlands 2023 PVV 37 seats, 2025 D66 26 seats.
"""

from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import sqlite3
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "365projects" / "105" / "data.js"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
BW = "https://www.bundeswahlleiterin.de/bundestagswahlen/2025/ergebnisse/opendata/btw25/daten/"
NL = "https://data.overheid.nl/sites/default/files/dataset/"
FILES = {
    "psephology.db": "https://raw.githubusercontent.com/ukparliament/psephology-datasette/main/psephology.db",
    "bhavnani_national.tab": "https://dataverse.harvard.edu/api/access/datafile/3012113?format=tab",
    "btw25_erg0.xml": BW + "erg0_0009902.xml",
    "btw25_sitze.xml": BW + "sitze_02.xml",
    "tk2023.zip": NL + "e3fe6e42-06ab-4559-a466-a32b04247f68/resources/Verkiezingsuitslag%20Tweede%20Kamer%202023%20%28Deel%201%29.zip",
    "tk2025.zip": NL + "a16f3352-c9ce-4831-a314-f989d442a258/resources/Verkiezingsuitslag%20Tweede%20Kamer%202025%20%28Deel%201%29.zip",
}
EML = {"eml": "urn:oasis:names:tc:evs:schema:eml"}


def fail(msg: str) -> None:
    raise SystemExit(f"CHECK FAILED: {msg}")


def fetch(name: str, cache: Path) -> Path:
    path = cache / name
    if not path.exists():
        with urllib.request.urlopen(urllib.request.Request(FILES[name], headers=UA), timeout=600) as r:
            body = r.read()
        if body[:15].lower().startswith((b"<!doctype html", b"<html")):
            fail(f"{name}: the server sent a web page, not the file")
        path.write_bytes(body)
        path.with_suffix(path.suffix + ".date").write_text(dt.date.today().isoformat(), encoding="utf-8")
    return path


def retrieved(path: Path) -> str:
    stamp = path.with_suffix(path.suffix + ".date")
    return stamp.read_text(encoding="utf-8").strip() if stamp.exists() else dt.date.today().isoformat()


def election(country, year, date, chamber, system, source, parties, ind_winners=(), ind_losers=(0, 0, 0, 0)):
    parties = sorted(([n, int(v), int(s)] for n, v, s in parties), key=lambda p: (-p[1], p[0]))
    return {"id": f"{country.lower().replace(' ', '-')}-{year}", "country": country, "year": year, "date": date,
            "chamber": chamber, "system": system, "source": source, "parties": parties,
            "indWinners": sorted(([n, int(v)] for n, v in ind_winners), key=lambda p: -p[1]),
            "indLosers": [int(x) for x in ind_losers]}


def uk(cache: Path) -> list[dict]:
    db = sqlite3.connect(fetch("psephology.db", cache))
    q = """
    select ca.id, ca.vote_count, ca.is_winning_candidacy, ca.is_standing_as_commons_speaker, ca.is_standing_as_independent,
      (select group_concat(pp.name, '+') from certifications ce join political_parties pp on pp.id = ce.political_party_id
         where ce.candidacy_id = ca.id and ce.adjunct_to_certification_id is null) as party,
      cg.name, e.id, e.valid_vote_count
    from candidacies ca join elections e on e.id = ca.election_id join constituency_groups cg on cg.id = e.constituency_group_id
    where e.general_election_id = ? and e.is_notional = 0 and ca.is_notional = 0"""
    out = []
    for gid, date in db.execute("select id, polling_on from general_elections where is_notional = 0 order by polling_on"):
        votes, seats = Counter(), Counter()
        winners, losers = [], [0, 0, 0, 0]
        valid, won_in = {}, Counter()
        for _cid, vc, win, speaker, indep, party, place, eid, vv in db.execute(q, (gid,)):
            vc = vc or 0
            valid[eid] = vv
            won_in[eid] += 1 if win else 0
            if speaker:
                votes["Speaker seeking re-election"] += vc
                seats["Speaker seeking re-election"] += 1 if win else 0
            elif indep or not party:
                if win:
                    winners.append((f"Independent, {place}", vc))
                else:
                    losers[0] += 1; losers[1] += vc; losers[2] += vc * vc; losers[3] = max(losers[3], vc)
            else:
                votes[party] += vc
                seats[party] += 1 if win else 0
        n_win = sum(seats.values()) + len(winners)
        if n_win != 650 or len(won_in) != 650 or any(v != 1 for v in won_in.values()):
            fail(f"UK {date}: {n_win} winners in {len(won_in)} constituencies")
        total = sum(votes.values()) + sum(v for _, v in winners) + losers[1]
        if total != sum(valid.values()):
            fail(f"UK {date}: candidates' votes {total} differ from the valid votes {sum(valid.values())}")
        out.append(election("United Kingdom", int(date[:4]), date, "House of Commons", "First past the post in 650 single-member constituencies",
                            "hoc", [(k, votes[k], seats[k]) for k in votes], winners, losers))
    e24 = next(e for e in out if e["year"] == 2024)
    lab = next(p for p in e24["parties"] if p[0] == "Labour")
    if lab[1:] != [9708716, 411]:
        fail(f"UK 2024 Labour {lab}")
    return out


IND_NAMES = {"independent", "independents", "ind"}
# Spelling variants that share an abbreviation in Bhavnani's file and are one party (2009 only). Any other merge stops
# the script, so that a new file cannot join two parties silently.
ALLOWED_MERGES = {"AJSUP", "CPI(ML)", "PTSS"}


def party_keys(g: pd.DataFrame) -> tuple[list, dict]:
    """One key per party row of a year, and a label per key.

    A party is a set of names joined by a shared abbreviation. Rows whose abbreviation is IND but whose party name is a
    party's go with that name: in Mahbubnagar (Andhra Pradesh) in 2009 the file's abbreviation column is misaligned
    (Congress, BJP, BSP and TRS candidates carry IND, and two independents carry LSP and GRIP), while the names are
    right. Names are compared ignoring case, repeated spaces and a space before a parenthesis."""
    norm = lambda s: " ".join(str(s).split()).replace(" (", "(").casefold()
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for name, abbr in zip(g.partyname, g.partyabbre):
        a = str(abbr).strip()
        n = find("n:" + norm(name))
        if a and a.upper() != "IND" and a.lower() != "nan":
            parent[n] = find("a:" + a)
    keys = [find("n:" + norm(n)) for n in g.partyname]
    names, abbrs = defaultdict(Counter), defaultdict(Counter)
    for k, name, abbr, v in zip(keys, g.partyname, g.partyabbre, g.totvotpoll):
        names[k][str(name).strip()] += int(v)
        a = str(abbr).strip()
        if a and a.upper() != "IND" and a.lower() != "nan":
            abbrs[k][a] += int(v)
    labels = {}
    for k in names:
        variants = {norm(n) for n in names[k]}
        if len(variants) > 1 and not set(abbrs[k]) <= ALLOWED_MERGES:
            fail(f"India: names {sorted(names[k])} would be merged as one party ({sorted(abbrs[k])})")
        name = names[k].most_common(1)[0][0]
        abbr = abbrs[k].most_common(1)[0][0] if abbrs[k] else ""
        labels[k] = f"{name} ({abbr})" if abbr and abbr.upper() != name.upper() else name
    return keys, labels


def india(cache: Path) -> list[dict]:
    df = pd.read_csv(fetch("bhavnani_national.tab", cache), sep="\t", dtype={"partyname": str, "partyabbre": str})
    nota = df[df.partyabbre == "NOTA"]
    if sorted(nota.year.unique()) != [2014] or int(nota.totvotpoll.sum()) != 6002942:
        fail("NOTA rows are not 2014 only with 6,002,942 votes")
    df = df[df.partyabbre != "NOTA"].copy()
    out = []
    for year, g in df.groupby("year"):
        g = g.copy()
        g["seat"] = list(zip(g.st_name, g.pc_no))
        top = g.groupby("seat").totvotpoll.transform("max")
        g["win"] = g.totvotpoll == top
        per = g[g.win].groupby("seat").size()
        if (per != 1).any():
            fail(f"India {year}: a constituency has a tie for first place")
        votes, seats = Counter(), Counter()
        winners, losers = [], [0, 0, 0, 0]
        is_ind = g.partyname.astype(str).str.strip().str.lower().isin(IND_NAMES)
        keys, labels = party_keys(g[~is_ind])
        key_of = dict(zip(g[~is_ind].index, keys))
        for i, r in zip(g.index, g.itertuples(index=False)):
            if is_ind[i]:
                if r.win:
                    winners.append((f"Independent, {str(r.pc_name).title()} ({r.st_name})", r.totvotpoll))
                else:
                    losers[0] += 1; losers[1] += int(r.totvotpoll); losers[2] += int(r.totvotpoll) ** 2; losers[3] = max(losers[3], int(r.totvotpoll))
            else:
                label = labels[key_of[i]]
                votes[label] += int(r.totvotpoll)
                seats[label] += int(r.win)
        if len(set(labels.values())) != len(labels):
            fail(f"India {year}: two parties share a label")
        out.append(election("India", int(year), str(int(year)), "Lok Sabha", "First past the post in single-member constituencies",
                            "bhavnani", [(k, votes[k], seats[k]) for k in votes], winners, losers))
    bjp = next(p for p in next(e for e in out if e["year"] == 2014)["parties"] if p[0] == "BJP" or p[0].endswith("(BJP)"))
    if bjp[2] != 282:
        fail(f"India 2014 BJP seats {bjp}")
    return out


def germany(cache: Path) -> dict:
    erg = ET.parse(fetch("btw25_erg0.xml", cache)).getroot()
    sitze = ET.parse(fetch("btw25_sitze.xml", cache)).getroot()
    if erg.find(".//Daten").get("Status") != "ENDGUELTIG":
        fail("Germany 2025: the result file is not the final result")
    names, votes = {}, {}
    gebiet = erg.find("Gebietsergebnis")
    for g in gebiet.findall("Gruppenergebnis"):
        if g.get("Gruppe") == "400":
            valid = int(next(s.get("Anzahl") for s in g.findall("Stimmergebnis") if s.get("Stimmart") == "LISTE"))
        if g.get("Gruppenart") != "PARTEI":
            continue
        for s in g.findall("Stimmergebnis"):
            if s.get("Stimmart") == "LISTE":
                names[g.get("Gruppe")] = g.get("Name")
                votes[g.get("Gruppe")] = int(s.get("Anzahl"))
    bund = next(x for x in sitze.iter("Gebiet") if x.get("Gebietsart") == "BUND")
    seats = {sg.get("Gruppe"): int(sg.get("Gesamt")) for sg in bund.findall("SitzeGruppe")}
    if sum(seats.values()) != 630 or int(bund.get("SitzeGesamt")) != 630:
        fail("Germany 2025: seats do not add up to 630")
    if sum(votes.values()) != valid or valid != 49649512:
        fail(f"Germany 2025: list votes {sum(votes.values())} against valid {valid}")
    if any(k not in votes for k, s in seats.items() if s):
        fail("Germany 2025: a party with seats has no list votes")
    parties = [(names[k], votes[k], seats.get(k, 0)) for k in votes if votes[k] > 0]
    cdu = next(p for p in parties if p[0] == "CDU")
    if cdu[1:] != (11196374, 164):
        fail(f"Germany 2025 CDU {cdu}")
    return election("Germany", 2025, "2025-02-23", "Bundestag", "Mixed-member proportional: seats follow second (list) votes, with a 5% threshold",
                    "bundeswahlleiterin", parties)


def netherlands(cache: Path, year: int, date: str) -> dict:
    z = zipfile.ZipFile(fetch(f"tk{year}.zip", cache))
    tot = next(n for n in z.namelist() if n.endswith(f"Totaaltelling_TK{year}.eml.xml"))
    res = next(n for n in z.namelist() if n.endswith(f"Resultaat_TK{year}.eml.xml"))
    T = ET.fromstring(z.read(tot))
    votes, names = {}, {}
    for sel in T.find(".//eml:TotalVotes", EML).findall("eml:Selection", EML):
        aff = sel.find("eml:AffiliationIdentifier", EML)
        if aff is not None:
            names[aff.get("Id")] = aff.find("eml:RegisteredName", EML).text.strip()
            votes[aff.get("Id")] = int(sel.find("eml:ValidVotes", EML).text)
    R = ET.fromstring(z.read(res))
    seats, cur = Counter(), None
    for sel in R.iter("{urn:oasis:names:tc:evs:schema:eml}Selection"):
        aff = sel.find("eml:AffiliationIdentifier", EML)
        if aff is not None:
            cur = aff.get("Id")
            continue
        el = sel.find("eml:Elected", EML)
        if el is not None and el.text == "yes":
            seats[cur] += 1
    if sum(seats.values()) != 150:
        fail(f"Netherlands {year}: {sum(seats.values())} seats")
    parties = [(names[k], votes[k], seats.get(k, 0)) for k in votes]
    anchor = {2023: ("PVV (Partij voor de Vrijheid)", 37), 2025: ("D66", 26)}[year]
    if next(p for p in parties if p[0] == anchor[0])[2] != anchor[1]:
        fail(f"Netherlands {year}: {anchor[0]} seats")
    return election("Netherlands", year, date, "Tweede Kamer", "List proportional representation in one nationwide district of 150 seats",
                    "kiesraad", parties)


def build(cache: Path) -> dict:
    elections = uk(cache) + india(cache) + [germany(cache), netherlands(cache, 2023, "2023-11-22"), netherlands(cache, 2025, "2025-10-29")]
    stamp = lambda *names: " to ".join(sorted({retrieved(cache / n) for n in names}))
    sources = {
        "hoc": {"name": "House of Commons Library, UK Parliament election results", "url": "https://electionresults.parliament.uk/",
                "licence": "Open Parliament Licence v3.0", "licenceUrl": "https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/",
                "notice": "Contains Parliamentary information licensed under the Open Parliament Licence v3.0.", "retrieved": stamp("psephology.db")},
        "bhavnani": {"name": "Bhavnani, India National and State Election Dataset v2.0 (from Election Commission of India reports)", "url": "https://doi.org/10.7910/DVN/26526",
                     "licence": "CC0 1.0", "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/", "retrieved": stamp("bhavnani_national.tab")},
        "bundeswahlleiterin": {"name": "Die Bundeswahlleiterin, Bundestagswahl 2025, final result", "url": "https://www.bundeswahlleiterin.de/bundestagswahlen/2025/ergebnisse/opendata.html",
                               "licence": "Reuse permitted with source note (Impressum)", "licenceUrl": "https://www.bundeswahlleiterin.de/info/impressum.html",
                               "notice": "Source: Die Bundeswahlleiterin. Changed: only national list votes and seats by party are kept.", "retrieved": stamp("btw25_erg0.xml", "btw25_sitze.xml")},
        "kiesraad": {"name": "Kiesraad, Verkiezingsuitslag Tweede Kamer 2023 and 2025", "url": "https://data.overheid.nl/dataset/verkiezingsuitslag-tweede-kamer-2025",
                     "licence": "CC0 1.0", "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/", "retrieved": stamp("tk2023.zip", "tk2025.zip")},
    }
    return {"retrieved": stamp(*FILES), "sources": sources, "elections": elections}


def write(data: dict) -> None:
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    text = ("// Generated by scripts/data/seats_votes.py. Do not edit by hand.\n"
            "// National votes and seats by party: UK 2010-2024 (House of Commons Library, Open Parliament Licence v3.0), India 1977-2014\n"
            "// (Bhavnani, CC0 1.0), Germany 2025 (Die Bundeswahlleiterin), Netherlands 2023 and 2025 (Kiesraad, CC0 1.0).\n"
            f"// Retrieved {data['retrieved']}.\n"
            f"export const SEATS = {body};\n")
    if OUT.exists():
        old = OUT.read_text(encoding="utf-8")
        old_data = json.loads(old.split("export const SEATS = ", 1)[1].rstrip().rstrip(";"))
        old_cmp = {k: v for k, v in old_data.items() if k != "retrieved"}
        new_cmp = {k: v for k, v in data.items() if k != "retrieved"}
        for d in (old_cmp, new_cmp):
            for s in d["sources"].values():
                s.pop("retrieved", None)
        if old_cmp == new_cmp:
            print("Nothing but the retrieval date would change; data.js left alone.")
            return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"Wrote {OUT} ({len(text.encode('utf-8')) / 1024:.0f} KB)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path)
    args = ap.parse_args()
    if args.cache:
        args.cache.mkdir(parents=True, exist_ok=True)
        cache = args.cache
    else:
        import tempfile
        cache = Path(tempfile.mkdtemp(prefix="seats-votes-"))
    data = build(cache)
    for e in data["elections"]:
        print(e["id"], len(e["parties"]), "parties", sum(p[2] for p in e["parties"]) + len(e["indWinners"]), "seats")
    write(data)


if __name__ == "__main__":
    main()
