"""Build 365projects/94/data.js, the populations and seats behind project 94 (Apportionment Paradoxes).

    python scripts/data/apportionment.py                 download afresh and rewrite the snapshot
    python scripts/data/apportionment.py --cache DIR     keep the downloads in DIR; a second run with the same DIR
                                                         rebuilds the same file without touching the network

Needs xlrd, openpyxl and pypdf. The module is written only after every check below has passed.

Sources (downloaded into --cache, never committed)
  1. India, populations. Office of the Registrar General and Census Commissioner, India, Census of India 2011,
     Table A-02 "Decadal variation in population since 1901", India (PC11_A02-00), file "00 A 2-India.xls" from the
     Census Digital Library, https://censusindia.gov.in/nada/index.php/catalog/43333. It gives the population of
     every state and union territory at each census from 1901 to 2011, recast to the boundaries of 2011.
     Terms: the Census of India website's Terms and Conditions (English page, censusindia.gov.in/census.website/en/
     node/288, read 29 October 2026) say: "Material featured on this website if used, has to be reproduced
     accurately and should not be used in a derogatory manner or in a misleading context. Wherever the material is
     being published or issued to others, the source must be prominently acknowledged." The figures are reproduced
     unchanged and the source is named on the page. The same table on data.gov.in (Government Open Data Licence -
     India) is offered only behind a form, so the census file itself is used.
  2. India, seats. The First Schedule to the Representation of the People Act, 1950 (Allocation of seats in the
     House of the People), as substituted by the Representation of the People (Amendment) Act, 2008 (10 of 2008),
     column 5, "Number of seats in the House as subsequently constituted as per the Delimitation of Parliamentary
     and Assembly Constituencies Order, 2008". Text from the copy of the Act published by the Chief Electoral
     Officer, Telangana (https://ceotelangana.nic.in/GE_2023/Representation of the people act, 1950.pdf). India
     Code could not be reached on 29 October 2026. The schedule lists the 28 states and 7 union territories that
     the 2011 census also uses; Acts of 2014 and 2019 later divided Andhra Pradesh and Jammu and Kashmir and merged
     Dadra and Nagar Haveli with Daman and Diu, which the page explains. Acts of Parliament may be reproduced with
     commentary (Copyright Act, 1957, section 52(1)(q)(ii)); only the seat totals are taken.
  3. United States. US Census Bureau, 2020 Census apportionment results: "Table 1. Apportionment population and
     number of representatives by state: 2020 Census" (apportionment-2020-table01.xlsx) and "Priority values for
     2020 Census apportionment" (2020PriorityValues.xlsx), https://www2.census.gov/programs-surveys/decennial/2020/
     data/apportionment/. Works of the US government are in the public domain (17 U.S.C. 105).

Cleaning rules
  * India: one row per state or union territory of 2011 (35), with the persons figure for 1971 and for 2011. Names
    are written as in the 2011 census with "&" spelled "and", footnote marks removed, "NCT OF Delhi" as "Delhi".
    The schedule's spellings "Orissa" and "Tamilnadu" are matched to the census's "Odisha" and "Tamil Nadu".
  * United States: the 50 states, their apportionment population and number of representatives; the priority list
    as (state, House seat number, priority value), seats 51 to 435 and the next ten.

Checks, run on every build
  * India: 35 units, 28 of them states with 530 seats; the units' 1971 and 2011 figures add up to the table's own India totals (548,159,652 and
    1,210,854,977); the seats add up to 543, the schedule's own total; every unit has at least one seat; every unit's total in column 5 (2008 order) equals its total in column 2
    (1976 order as amended), so the 2008 delimitation kept each state's number of seats.
  * United States: 50 states; the populations add up to 331,108,434 and the seats to 435; the priority list runs
    from House seat 51 without a gap.
"""

from __future__ import annotations

import argparse
import io
import json
import re
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

import openpyxl
import pypdf
import xlrd

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "365projects" / "94" / "data.js"
UA = {"User-Agent": "Mozilla/5.0"}  # anonymous: no name or address goes with the request
RETRIEVED = "2026-10-29"
CENSUS_IN = "https://censusindia.gov.in/nada/index.php/catalog/43333/download/47001/00%20A%202-India.xls"
RPA = "https://ceotelangana.nic.in/GE_2023/" + urllib.parse.quote("Representation of the people act, 1950.pdf")
US = "https://www2.census.gov/programs-surveys/decennial/2020/data/apportionment/"
SPELLING = {"Orissa": "Odisha", "Tamilnadu": "Tamil Nadu", "Delhi": "Delhi"}


def fetch(url: str, name: str, cache: Path) -> Path:
    path = cache / name
    if not path.exists():
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
            path.write_bytes(r.read())
    return path


def clean(name: str) -> str:
    name = re.sub(r"[*^$#@+]+", "", name).replace("&", "and").strip()
    name = re.sub(r"\s+", " ", name)
    return "Delhi" if name.upper() == "NCT OF DELHI" else name


def india_populations(path: Path) -> tuple[list[dict], dict]:
    sheet = xlrd.open_workbook(str(path)).sheet_by_index(0)
    units, totals, current = [], {}, None
    for r in range(6, sheet.nrows):
        row = [sheet.cell_value(r, c) for c in range(sheet.ncols)]
        if str(row[2]).strip():
            if row[0] == "" or not re.fullmatch(r"\d\d", str(row[0]).strip()):
                break  # the footnotes start here
            current = {"code": str(row[0]).strip(), "name": clean(str(row[2]))}
            if current["code"] != "00":
                units.append(current)
        year = str(row[3]).strip()[:4]
        if year in ("1971", "2011") and current is not None:
            value = int(row[4])
            if current["code"] == "00":
                totals[year] = value
            else:
                current["p" + year] = value
    return units, totals


def india_seats(path: Path) -> dict:
    text = "\n".join(p.extract_text() for p in pypdf.PdfReader(str(path)).pages)
    start = text.index("THE FIRST SCHEDULE")
    end = text.index("THE SECOND SCHEDULE", start)
    block = text[start:end]
    seats = {}
    union = block.index("UNION TERRITORIES")
    # "1. Andhra Pradesh 42 6 2 42 7 3": name, then columns 2 to 7 (a dash where there is no reserved seat).
    for m in re.finditer(r"(\d+)\.\s+([A-Za-z][A-Za-z &]+?)\s+(\d+)\s+([\d-]+)\s+([\d-]+)\s+(\d+)\s", block):
        name = re.sub(r"\s+", " ", m.group(2)).strip()
        if int(m.group(3)) != int(m.group(6)):
            raise SystemExit(f"{name}: the 2008 total {m.group(6)} differs from the earlier total {m.group(3)}")
        seats[SPELLING.get(name, name)] = (int(m.group(6)), "ut" if m.start() > union else "state")
    total = re.search(r"\n\s*(\d{3})\s+\d+\s+\d+\s+(\d{3})\s+\d+\s+\d+", block)
    if not total:
        raise SystemExit("the schedule's total line was not found")
    seats["__total__"] = int(total.group(2))
    return seats


def us_tables(table1: Path, priority: Path) -> tuple[list[dict], list[list]]:
    ws = openpyxl.load_workbook(str(table1), data_only=True).worksheets[0]
    states = []
    for row in ws.iter_rows(min_row=5, values_only=True):
        if isinstance(row[1], (int, float)) and isinstance(row[2], (int, float)) and row[0] and not str(row[0]).upper().startswith("TOTAL"):
            states.append({"name": str(row[0]).strip(), "pop": int(row[1]), "seats": int(row[2])})
    ws = openpyxl.load_workbook(str(priority), data_only=True).worksheets[0]
    names = [s["name"] for s in states]
    plist = []
    for row in ws.iter_rows(min_row=5, values_only=True):
        if row[0] in names and isinstance(row[1], (int, float)):
            plist.append([names.index(row[0]), int(row[1]), int(row[2]), round(float(row[3]), 4)])
    return states, plist


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=None)
    args = ap.parse_args()
    cache = Path(args.cache) if args.cache else Path(tempfile.mkdtemp(prefix="apportionment_"))
    cache.mkdir(parents=True, exist_ok=True)

    units, totals = india_populations(fetch(CENSUS_IN, "A2-India.xls", cache))
    seats = india_seats(fetch(RPA, "rpa1950.pdf", cache))
    if len(units) != 35:
        raise SystemExit(f"expected 35 states and union territories, found {len(units)}")
    for y in ("1971", "2011"):
        s = sum(u["p" + y] for u in units)
        if s != totals[y]:
            raise SystemExit(f"{y}: units add up to {s}, the table's India total is {totals[y]}")
    if totals["1971"] != 548159652 or totals["2011"] != 1210854977:
        raise SystemExit(f"unexpected India totals {totals}")
    for u in units:
        if u["name"] not in seats:
            raise SystemExit(f"no seats found in the schedule for {u['name']}")
        u["seats"], u["kind"] = seats[u["name"]]
    if sum(u["seats"] for u in units) != 543 or seats["__total__"] != 543:
        raise SystemExit("the seats do not add up to 543")
    if sum(1 for u in units if u["kind"] == "state") != 28 or sum(u["seats"] for u in units if u["kind"] == "state") != 530:
        raise SystemExit("expected 28 states holding 530 seats")
    if min(u["seats"] for u in units) < 1:
        raise SystemExit("a unit has no seat")

    states, plist = us_tables(fetch(US + "apportionment-2020-table01.xlsx", "us-table01.xlsx", cache),
                              fetch(US + "2020PriorityValues.xlsx", "us-priority.xlsx", cache))
    if len(states) != 50 or sum(s["pop"] for s in states) != 331108434 or sum(s["seats"] for s in states) != 435:
        raise SystemExit("the US table does not have 50 states, 331,108,434 people and 435 seats")
    if [p[1] for p in plist] != list(range(51, 51 + len(plist))) or len(plist) < 385:
        raise SystemExit("the priority list is not a run of House seats from 51")

    data = {
        "retrieved": RETRIEVED,
        "india": {
            "source": "Office of the Registrar General and Census Commissioner, India. Census of India 2011, Table A-02: Decadal variation in population since 1901 (PC11_A02-00)",
            "url": "https://censusindia.gov.in/nada/index.php/catalog/43333",
            "terms": "https://censusindia.gov.in/census.website/en/node/288",  # the English page; without /en/ the site serves Hindi
            "seatsSource": "Representation of the People Act, 1950, First Schedule, as substituted by Act 10 of 2008 (column 5)",
            "seatsUrl": RPA,
            "units": [[u["name"], u["p1971"], u["p2011"], u["seats"], u["kind"]] for u in units],
        },
        "usa": {
            "source": "US Census Bureau, 2020 Census apportionment results, Table 1 and priority values",
            "url": "https://www.census.gov/data/tables/2020/dec/2020-apportionment-data.html",
            "states": [[s["name"], s["pop"], s["seats"]] for s in states],
            "priority": plist,
        },
    }
    body = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
    text = ("// Generated by scripts/data/apportionment.py. Do not edit by hand.\n"
            "// India: populations at the 1971 and 2011 censuses (Census of India 2011, Table A-02) and seats in the House of\n"
            "// the People (Representation of the People Act, 1950, First Schedule as substituted in 2008); india.units rows are\n"
            "// [name, population 1971, population 2011, seats, 'state' or 'ut' (union territory)]. United States: 2020 Census\n"
            f"// apportionment population and seats (US Census Bureau, public domain); usa.priority rows are [state index, House seat, state seat, priority value]. Retrieved {RETRIEVED}.\n"
            f"export const DATA = {body};\n")
    if OUT.exists() and OUT.read_text(encoding="utf-8") == text:
        print("unchanged")
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1024:.0f} KB), cache at {cache}")


if __name__ == "__main__":
    main()
