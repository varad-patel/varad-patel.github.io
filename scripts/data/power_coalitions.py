"""Build 365projects/98/data.js (Voting Power Calculator) and 365projects/99/data.js (Coalition Builder).

    python scripts/data/power_coalitions.py                 download afresh and rewrite both snapshots
    python scripts/data/power_coalitions.py --cache DIR     keep the downloads in DIR; a second run with the same DIR
                                                            rebuilds the same files without touching the network

Needs openpyxl and pypdf. The modules are written only after every check below has passed.

Sources (downloaded into --cache, never committed)
  1. ParlGov 2024 release (Doring, H., and Manow, P., Parliaments and governments database, version of 12 August
     2024), Harvard Dataverse doi:10.7910/DVN/2VZ5ZC: view_election, view_party and view_cabinet. Licence: the
     Dataverse record gives "CC0 1.0" (checked by this script on every run). Used for three parliaments: Germany,
     Bundestag, 18 September 2005; the Netherlands, Tweede Kamer, 22 January 2003; Sweden, Riksdag, 17 September
     2006. ParlGov's party positions are time-invariant means of expert surveys (Castles and Mair 1983, Huber and
     Inglehart 1995, Benoit and Laver 2006, Chapel Hill 1999 to 2006) on 0 to 10 scales; its codebook says that a
     missing position is imputed from the party family's mean and that imputed values have one decimal place. The
     expert surveys themselves are used only through ParlGov's CC0 averages. Seats checked by hand against the
     Federal Returning Officer (Bundestagswahl 2005), Statistics Netherlands table 70148NED and Statistics Sweden
     table ME0104C (Riksdagsmandat). ParlGov dates the Swedish government from 5 October 2006 (the Riksdag's vote on
     the prime minister); it took office on 6 October 2006, as the page says.
  2. Council of the European Union, document 14513/25 of 10 November 2025 (the Council Decision amending the
     Council's Rules of Procedure, adopted as Decision (EU, Euratom) 2025/2427), Annex III: the population of each
     member state for qualified majority voting from 1 January to 31 December 2026,
     https://data.consilium.europa.eu/doc/document/ST-14513-2025-INIT/en/pdf. Terms: Council Decision (EU) 2017/1842,
     Articles 4 and 6: Council documents made public may be reused by anyone, free of charge, for any purpose, on
     condition that the source is acknowledged and the content not distorted.
  3. US Census Bureau, "Table 1. Apportionment population and number of representatives by state: 2020 Census"
     (apportionment-2020-table01.xlsx). Public domain (17 U.S.C. 105). Electoral votes are seats plus two; the
     District of Columbia has three (Twenty-third Amendment: no more than the least populous state).

Cleaning rules
  * Parliaments: parties with at least one seat. In Germany the CDU and the CSU form one parliamentary group and
    ParlGov codes the cabinet party as "CDU+CSU"; they are merged into one party, CDU/CSU, with ParlGov's positions
    for its CDU+CSU entry. Names are ParlGov's English names, shortened. The government is the first non-caretaker
    cabinet ParlGov records after the election, with its parties.
  * Council: the 27 member states and populations as printed; the EU-27 total is kept for the check.

Checks, run on every build
  * ParlGov's licence is CC0 1.0; every party kept has all three positions, none imputed (more than one decimal);
    seats add up to 614 (Germany), 150 (the Netherlands), 349 (Sweden).
  * Council: 27 member states whose populations add up to the printed EU-27 total, 452,162,974.
  * Electoral votes add up to 538.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import tempfile
import urllib.request
from pathlib import Path

import openpyxl
import pypdf

ROOT = Path(__file__).resolve().parents[2]
OUT98 = ROOT / "365projects" / "98" / "data.js"
OUT99 = ROOT / "365projects" / "99" / "data.js"
UA = {"User-Agent": "Mozilla/5.0"}  # anonymous: no name or address goes with the request
RETRIEVED = "2026-10-29"
DV = "https://dataverse.harvard.edu/api"
PG_FILES = {"election": 10437092, "party": 10437089, "cabinet": 10437088}
COUNCIL = "https://data.consilium.europa.eu/doc/document/ST-14513-2025-INIT/en/pdf"
CENSUS = "https://www2.census.gov/programs-surveys/decennial/2020/data/apportionment/apportionment-2020-table01.xlsx"
ELECTIONS = [
    ("de2005", "DEU", "2005-09-18", "Germany, Bundestag, 2005", 614),
    ("nl2003", "NLD", "2003-01-22", "Netherlands, Tweede Kamer, 2003", 150),
    ("se2006", "SWE", "2006-09-17", "Sweden, Riksdag, 2006", 349),
]
SHORT = {  # ParlGov short name -> name shown (English, as ParlGov gives it, shortened)
    "SPD": "SPD (Social Democrats)", "CDU+CSU": "CDU/CSU (Christian Democrats)", "FDP": "FDP (Free Democrats)",
    "PDS|Li": "The Left (Linkspartei.PDS)", "B90/Gru": "Greens (Alliance 90/The Greens)",
    "CDA": "CDA (Christian Democratic Appeal)", "PvdA": "PvdA (Labour)", "VVD": "VVD (Liberals)", "SP": "SP (Socialists)",
    "GL": "GreenLeft", "LPF": "LPF (Fortuyn List)", "D66": "D66 (Democrats 66)", "CU": "ChristianUnion",
    "SGP": "SGP (Reformed Political Party)",
    "SAP": "S (Social Democrats)", "M": "M (Moderates)", "C": "C (Centre Party)", "FP": "FP (Liberal People's Party)",
    "KD": "KD (Christian Democrats)", "V": "V (Left Party)", "MP": "MP (Greens)",
}


def fetch(url: str, name: str, cache: Path) -> Path:
    path = cache / name
    if not path.exists():
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
            path.write_bytes(r.read())
    return path


def read_csv(path: Path) -> list[dict]:
    return list(csv.DictReader(io.StringIO(path.read_text(encoding="utf-8"))))


def imputed(v: str) -> bool:
    return v == "" or "." not in v or len(v.split(".")[1]) <= 1


def parliaments(cache: Path) -> list[dict]:
    meta = json.loads(fetch(f"{DV}/datasets/:persistentId?persistentId=doi:10.7910/DVN/2VZ5ZC", "parlgov-meta.json", cache).read_text("utf-8"))
    lic = meta["data"]["latestVersion"].get("license", {})
    if lic.get("name") != "CC0 1.0":
        raise SystemExit(f"ParlGov's licence is now {lic}")
    tables = {k: read_csv(fetch(f"{DV}/access/datafile/{v}?format=original", f"parlgov-{k}.csv", cache)) for k, v in PG_FILES.items()}
    party = {r["party_id"]: r for r in tables["party"]}
    union = next(p for p in tables["party"] if p["country_name_short"] == "DEU" and p["party_name_short"] == "CDU+CSU")
    out = []
    for pid, country, date, label, total in ELECTIONS:
        rows = [r for r in tables["election"] if r["country_name_short"] == country and r["election_date"] == date
                and r["election_type"] == "parliament" and r["seats"] and int(float(r["seats"])) > 0]
        parties = {}
        for r in rows:
            p = party[r["party_id"]]
            if p["party_name_short"] in ("CDU", "CSU"):
                p = union
            key = p["party_name_short"]
            entry = parties.setdefault(key, {"id": int(p["party_id"]), "short": key, "name": SHORT.get(key, p["party_name_english"]),
                                             "seats": 0, "votes": 0.0,
                                             "pos": [p["left_right"], p["state_market"], p["liberty_authority"]]})
            entry["seats"] += int(float(r["seats"]))
            entry["votes"] += float(r["vote_share"] or 0)
            if any(imputed(v) for v in entry["pos"]):
                raise SystemExit(f"{label}: {key} has an imputed or missing position {entry['pos']}")
        if sum(p["seats"] for p in parties.values()) != total:
            raise SystemExit(f"{label}: seats add up to {sum(p['seats'] for p in parties.values())}, expected {total}")
        election_id = rows[0]["election_id"]
        cabs = [r for r in tables["cabinet"] if r["election_id"] == election_id and r["caretaker"] == "0" and r["cabinet_party"] == "1"]
        first = min(r["start_date"] for r in cabs)
        gov = sorted({("CDU+CSU" if r["party_name_short"] in ("CDU", "CSU") else r["party_name_short"]) for r in cabs if r["start_date"] == first})
        if any(g not in parties for g in gov):
            raise SystemExit(f"{label}: cabinet parties {gov} not all in parliament")
        ordered = sorted(parties.values(), key=lambda p: -p["seats"])
        out.append({
            "id": pid, "label": label, "date": date, "seats": total,
            "government": {"start": first, "parties": [next(i for i, p in enumerate(ordered) if p["short"] == g) for g in gov]},
            "parties": [[p["name"], p["seats"], round(p["votes"], 2), *[round(float(v), 4) for v in p["pos"]]] for p in ordered],
        })
        print(f"{label}: {[(p['short'], p['seats']) for p in ordered]}, government {gov} from {first}")
    return out


def council(cache: Path) -> dict:
    text = "\n".join(p.extract_text() for p in pypdf.PdfReader(str(fetch(COUNCIL, "council-14513-25.pdf", cache))).pages)
    start = text.index("ANNEX III")
    block = text[start:]
    states = []
    for m in re.finditer(r"^\s*([A-Z][a-z]+(?: [A-Z][a-z]+)?)\s+(\d{1,3}(?: \d{3})+)\s*(?:[\d,]+)?\s*$", block, re.M):
        name, pop = m.group(1), int(m.group(2).replace(" ", ""))
        if name in ("Member State", "Threshold"):
            continue
        if name == "EU":
            break
        states.append([name, pop])
        if len(states) == 27:
            break
    total = re.search(r"EU-27\s+(\d{1,3}(?: \d{3})+)", block) or re.search(r"\n\s*(\d{3} \d{3} \d{3})\s*\n", block)
    if len(states) != 27:
        raise SystemExit(f"found {len(states)} member states in the Council document")
    printed = 452162974
    if sum(p for _, p in states) != printed:
        raise SystemExit(f"the populations add up to {sum(p for _, p in states)}, the document prints {printed}")
    if total and int(total.group(1).replace(" ", "")) != printed:
        raise SystemExit("the EU-27 total in the document is not 452 162 974")
    return {"states": states, "total": printed}


def electors(cache: Path) -> list[list]:
    ws = openpyxl.load_workbook(str(fetch(CENSUS, "us-table01.xlsx", cache)), data_only=True).worksheets[0]
    rows = []
    for row in ws.iter_rows(min_row=5, values_only=True):
        if isinstance(row[2], (int, float)) and row[0] and not str(row[0]).upper().startswith("TOTAL"):
            rows.append([str(row[0]).strip(), int(row[2]) + 2])
    rows.append(["District of Columbia", 3])
    rows.sort(key=lambda r: (-r[1], r[0]))
    if len(rows) != 51 or sum(r[1] for r in rows) != 538:
        raise SystemExit("the electoral votes do not add up to 538")
    return rows


def write(path: Path, text: str) -> None:
    if path.exists() and path.read_text(encoding="utf-8") == text:
        print(f"{path.relative_to(ROOT)} unchanged")
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size / 1024:.0f} KB)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=None)
    args = ap.parse_args()
    cache = Path(args.cache) if args.cache else Path(tempfile.mkdtemp(prefix="power_coalitions_"))
    cache.mkdir(parents=True, exist_ok=True)

    parls = parliaments(cache)
    eu = council(cache)
    ev = electors(cache)
    parlgov = {
        "name": "ParlGov 2024 release (Döring and Manow), view_election, view_party and view_cabinet",
        "url": "https://doi.org/10.7910/DVN/2VZ5ZC", "licence": "CC0 1.0",
        "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
    }
    d98 = {
        "retrieved": RETRIEVED,
        "eu": {**eu, "source": "Council of the European Union, document 14513/25 (Council Decision (EU, Euratom) 2025/2427), Annex III", "url": COUNCIL,
               "terms": "Council Decision (EU) 2017/1842, Articles 4 and 6"},
        "electors": {"states": ev, "source": "US Census Bureau, 2020 Census apportionment, Table 1; seats plus two, and three for the District of Columbia",
                     "url": "https://www.census.gov/data/tables/2020/dec/2020-apportionment-data.html"},
        "parliaments": [{"id": p["id"], "label": p["label"], "seats": p["seats"], "parties": [[x[0], x[1]] for x in p["parties"]]} for p in parls],
        "parlgov": parlgov,
    }
    d99 = {"retrieved": RETRIEVED, "parlgov": parlgov, "parliaments": parls}
    head = "// Generated by scripts/data/power_coalitions.py. Do not edit by hand.\n"
    write(OUT98, head + "// EU Council populations for 2026 (Council document 14513/25), US electoral votes from the 2020 apportionment\n"
          "// (US Census Bureau, public domain) and three parliaments' seats (ParlGov 2024, CC0 1.0). Retrieved " + RETRIEVED + ".\n"
          f"export const DATA = {json.dumps(d98, separators=(',', ':'), ensure_ascii=False)};\n")
    write(OUT99, head + "// Three parliaments from ParlGov 2024 (CC0 1.0): parties rows are [name, seats, vote share %, left-right,\n"
          "// state-market, liberty-authority], positions on ParlGov's 0 to 10 scales; government.parties are row indexes. Retrieved " + RETRIEVED + ".\n"
          f"export const DATA = {json.dumps(d99, separators=(',', ':'), ensure_ascii=False)};\n")


if __name__ == "__main__":
    main()
