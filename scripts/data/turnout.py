"""Build 365projects/104/data.js: turnout at the 2024 UK general election and Census 2021 characteristics for the 575
constituencies of England and Wales, used by project 104 (Turnout Predictor).

    python scripts/data/turnout.py                 download afresh and rewrite the snapshot
    python scripts/data/turnout.py --cache DIR     keep the downloads in DIR; a second run with the same DIR rebuilds
                                                   the same file without touching the network

The module is written only after every check below has passed, and it is left alone when nothing but the retrieval
date would change.

Sources (downloaded into --cache, never committed)
  1. Turnout. House of Commons Library, "UK Parliament election results" (https://electionresults.parliament.uk/), as
     the SQLite copy the Library publishes in https://github.com/ukparliament/psephology-datasette (psephology.db): for
     each constituency at the general election of 4 July 2024 the electorate and the valid votes. Terms: "Re-use our
     content freely and flexibly with only a few conditions under the Open Parliament Licence" (site footer); the
     Open Parliament Licence v3.0 requires the statement "Contains Parliamentary information licensed under the Open
     Parliament Licence v3.0." Read 2 December 2026.
  2. Census 2021 for England and Wales, Office for National Statistics, from the Nomis API
     (https://www.nomisweb.co.uk/api/v01/). Tables published for the July 2024 constituencies (geography TYPE172):
     TS001 usual residents (NM_2021_1), TS004 country of birth (NM_2024_1), TS006 population density (NM_2026_1),
     TS066 economic activity (NM_2083_1). Tables published only for smaller areas, taken for the 188,880 output areas
     (TYPE150) and summed into constituencies with source 3: TS007A age by five-year bands
     (NM_2020_1), TS067 highest qualification (NM_2084_1), TS054 tenure (NM_2072_1), TS037 general health (NM_2055_1).
     Terms (Nomis copyright page, read 2 December 2026): Crown copyright; "Under the terms of the Open Government
     Licence (OGL) ... anyone wishing to use or re-use ONS material, whether commercially or privately, may do so
     freely". Attribution: Source: Office for National Statistics licensed under the Open Government Licence v.3.0.
  3. ONS, "OA (2021) to Westminster Parliamentary Constituency (July 2024) Best Fit Lookup in EW", from the Open
     Geography Portal's feature service (OA21_PCON25_LAD21_EW_LU; its PCON25CD field carries the July 2024 codes). Terms (ONS geography licences page, read
     2 December 2026): lookup products are supplied under the Open Government Licence v3.0.

What is kept, per constituency (England and Wales only: Scotland and Northern Ireland hold their own censuses)
  * name, ONS code, region (English region or Wales), electorate, valid votes. Turnout is valid votes divided by the
    electorate, the House of Commons Library's definition (rejected ballots are not counted).
  * Eight characteristics, each a share (rounded to 0.0001) except density:
      age65     residents aged 65 and over, as a share of residents aged 20 and over (TS007A)
      students  full-time students (economically active or inactive), share of residents aged 16 and over (TS066)
      degree    residents aged 16 and over with level 4 qualifications or above (TS067)
      owners    households owning outright or with a mortgage or loan (TS054)
      badHealth residents in bad or very bad health (TS037)
      bornAbroad residents born outside the UK (TS004)
      unemployed unemployed (excluding full-time students), share of the economically active excluding students (TS066)
      density   usual residents per square kilometre (TS006)

Checks, run on every build (any failure stops the script with the reason)
  1. 575 constituencies in England and Wales in both the results and every census table, with the same codes.
  2. Every output area has one constituency in the lookup, and the output-area tables cover all 188,880 of them.
  3. The output-area sums agree with the constituency figure ONS publishes: for every constituency the residents in
     TS007A summed over its output areas are within 0.2% of TS001's residents for it (TS001 is published for TYPE172
     directly). They are not identical; the largest gap was 0.13%.
  4. Every share lies in [0, 1], every turnout in (0.3, 0.9); anchors: Bishop Auckland (E14001101) has 92,284
     residents (TS004 total) and 76,746 residents aged 16 and over (TS066 total).
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import json
import sqlite3
import tempfile
import time
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "365projects" / "104" / "data.js"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
NOMIS = "https://www.nomisweb.co.uk/api/v01/dataset/"
LOOKUP = "https://services1.arcgis.com/ESMARspQHYMw9BZ9/arcgis/rest/services/OA21_PCON25_LAD21_EW_LU/FeatureServer/0/query"
PSEPHOLOGY = "https://raw.githubusercontent.com/ukparliament/psephology-datasette/main/psephology.db"
# Constituency tables: dataset, category dimension, categories.
PCON_TABLES = {
    "ts001": ("NM_2021_1", "C2021_RESTYPE_3", "0"),
    "ts004": ("NM_2024_1", "C2021_COB_12", "0,1"),
    "ts006": ("NM_2026_1", "CELL", "0"),
    "ts066": ("NM_2083_1", "C2021_EASTAT_20", "0,1001,7,1006,16"),
}
OA_TABLES = {
    "ts007a": ("NM_2020_1", "C2021_AGE_19", "0,1,2,3,4,14,15,16,17,18"),
    "ts067": ("NM_2084_1", "C2021_HIQUAL_8", "0,6"),
    "ts054": ("NM_2072_1", "C2021_TENURE_9", "0,1001"),
    "ts037": ("NM_2055_1", "C2021_HEALTH_6", "0,4,5"),
}
N_OA = 188880
MAX_GAP = 0.002  # largest relative gap allowed between best-fit sums and ONS's constituency totals


def fail(msg: str) -> None:
    raise SystemExit(f"CHECK FAILED: {msg}")


def get(url: str, path: Path, binary: bool = False):
    if not path.exists():
        for attempt in range(1, 6):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
                    body = r.read()
                break
            except Exception as e:  # network hiccup: wait and retry
                if attempt == 5:
                    raise
                time.sleep(5 * attempt)
        path.write_bytes(body)
        path.with_suffix(path.suffix + ".date").write_text(dt.date.today().isoformat(), encoding="utf-8")
    return path.read_bytes() if binary else path.read_text(encoding="utf-8")


def retrieved(cache: Path) -> str:
    dates = sorted({p.read_text(encoding="utf-8").strip() for p in cache.glob("*.date")})
    return dates[-1] if dates else dt.date.today().isoformat()


def nomis(cache: Path, name: str, ds: str, dim: str, cats: str, geo: str) -> dict:
    """{area code: {category: value}}, paging through Nomis's 25,000-row limit."""
    out = defaultdict(dict)
    offset = 0
    while True:
        url = (f"{NOMIS}{ds}.data.csv?date=latest&geography={geo}&measures=20100&{dim}={cats}"
               f"&select=GEOGRAPHY_CODE,{dim},OBS_VALUE&recordoffset={offset}&recordlimit=25000")
        path = cache / f"{name}-{geo}-{offset}.csv"
        text = get(url, path)
        if not text.startswith('"GEOGRAPHY_CODE"'):
            path.unlink()
            fail(f"{name}: Nomis did not send the table ({text[:120]!r})")
        rows = list(csv.DictReader(io.StringIO(text)))
        for r in rows:
            out[r["GEOGRAPHY_CODE"]][r[dim]] = float(r["OBS_VALUE"])
        if len(rows) < 25000:
            break
        offset += 25000
    return out


def lookup(cache: Path) -> dict:
    """{output area: constituency}, read 1,000 rows at a time in ObjectId order (the service refuses large offsets)."""
    oa = {}
    last = 0
    while True:
        url = f"{LOOKUP}?where=ObjectId%3E{last}&outFields=ObjectId,OA21CD,PCON25CD&orderByFields=ObjectId&resultRecordCount=1000&f=json"
        path = cache / f"lookup-{last}.json"
        d = json.loads(get(url, path))
        if "error" in d:
            path.unlink()
            fail(f"the lookup service answered {d['error']}")
        feats = d.get("features", [])
        for f in feats:
            a = f["attributes"]
            if a["OA21CD"] in oa:
                fail(f"output area {a['OA21CD']} appears twice in the lookup")
            oa[a["OA21CD"]] = a["PCON25CD"]
            last = max(last, a["ObjectId"])
        if not feats:
            break
    if len(oa) != N_OA:
        fail(f"the lookup has {len(oa)} output areas, not {N_OA}")
    return oa


def results(cache: Path) -> dict:
    get(PSEPHOLOGY, cache / "psephology.db", binary=True)
    db = sqlite3.connect(cache / "psephology.db")
    q = """
    select ca.geographic_code, ca.name, coalesce(er.name, co.name), el.population_count, e.valid_vote_count
    from elections e
      join general_elections ge on ge.id = e.general_election_id
      join constituency_groups cg on cg.id = e.constituency_group_id
      join constituency_areas ca on ca.id = cg.constituency_area_id
      join countries co on co.id = ca.country_id
      left join english_regions er on er.id = ca.english_region_id
      join electorates el on el.id = e.electorate_id
    where ge.polling_on = '2024-07-04' and ge.is_notional = 0 and e.is_notional = 0"""
    out = {}
    for code, name, region, electorate, valid in db.execute(q):
        if code[0] in "EW":
            out[code] = {"name": name, "region": region, "electorate": electorate, "valid": valid}
    return out


def build(cache: Path) -> dict:
    res = results(cache)
    if len(res) != 575:
        fail(f"{len(res)} constituencies in England and Wales in the 2024 results")
    pcon = {k: nomis(cache, k, *v, "TYPE172") for k, v in PCON_TABLES.items()}
    for k, t in pcon.items():
        if set(t) != set(res):
            fail(f"{k}: constituency codes differ from the results ({len(t)} areas)")
    lk = lookup(cache)
    agg = {}
    for k, v in OA_TABLES.items():
        t = nomis(cache, k, *v, "TYPE150")
        if set(t) != set(lk):
            fail(f"{k}: {len(t)} output areas, not the lookup's {len(lk)}")
        sums = defaultdict(lambda: defaultdict(float))
        for code, cats in t.items():
            for c, val in cats.items():
                sums[lk[code]][c] += val
        agg[k] = sums
    if set(agg["ts007a"]) != set(res):
        fail("the lookup's constituencies differ from the results")
    # Check 3: the best-fit sums agree with ONS's own constituency totals. They are not identical (ONS builds its
    # constituency figures differently, and an output area can straddle a boundary): the largest gap when this script
    # was written was 0.13% of a constituency's residents (E14001200), the median 0.03%.
    gaps = {code: abs(agg["ts007a"][code]["0"] - pcon["ts001"][code]["0"]) / pcon["ts001"][code]["0"] for code in res}
    worst = max(gaps, key=gaps.get)
    print(f"Best-fit residents against TS001: largest gap {gaps[worst]:.3%} ({worst})")
    if gaps[worst] > MAX_GAP:
        fail(f"{worst}: output-area residents {agg['ts007a'][worst]['0']} against TS001 {pcon['ts001'][worst]['0']}")
    if pcon["ts004"]["E14001101"]["0"] != 92284 or pcon["ts066"]["E14001101"]["0"] != 76746:
        fail("Bishop Auckland anchors")
    rows = []
    for code in sorted(res, key=lambda c: res[c]["name"]):
        r = res[code]
        a, q, t, h = agg["ts007a"][code], agg["ts067"][code], agg["ts054"][code], agg["ts037"][code]
        e, b = pcon["ts066"][code], pcon["ts004"][code]
        adults20 = a["0"] - sum(a[c] for c in "1234")
        x = {
            "age65": sum(a[c] for c in ["14", "15", "16", "17", "18"]) / adults20,
            "students": (e["1006"] + e["16"]) / e["0"],
            "degree": q["6"] / q["0"],
            "owners": t["1001"] / t["0"],
            "badHealth": (h["4"] + h["5"]) / h["0"],
            "bornAbroad": 1 - b["1"] / b["0"],
            "unemployed": e["7"] / e["1001"],
        }
        for k, v in x.items():
            if not 0 <= v <= 1:
                fail(f"{code} {k} = {v}")
        turnout = r["valid"] / r["electorate"]
        if not 0.3 < turnout < 0.9:
            fail(f"{code} turnout {turnout}")
        rows.append([r["name"], code, r["region"], r["electorate"], r["valid"]]
                    + [round(x[k], 4) for k in ["age65", "students", "degree", "owners", "badHealth", "bornAbroad", "unemployed"]]
                    + [round(pcon["ts006"][code]["0"], 1)])
    return {
        "retrieved": retrieved(cache),
        "columns": ["name", "code", "region", "electorate", "valid", "age65", "students", "degree", "owners", "badHealth", "bornAbroad", "unemployed", "density"],
        "rows": rows,
    }


def write(data: dict) -> None:
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    text = ("// Generated by scripts/data/turnout.py. Do not edit by hand.\n"
            "// Turnout at the 2024 UK general election and Census 2021 characteristics, 575 constituencies of England and Wales.\n"
            "// Contains Parliamentary information licensed under the Open Parliament Licence v3.0. Source: Office for National\n"
            f"// Statistics licensed under the Open Government Licence v.3.0. Retrieved {data['retrieved']}.\n"
            f"export const TURNOUT = {body};\n")
    if OUT.exists():
        old = json.loads(OUT.read_text(encoding="utf-8").split("export const TURNOUT = ", 1)[1].rstrip().rstrip(";"))
        if {k: v for k, v in old.items() if k != "retrieved"} == {k: v for k, v in data.items() if k != "retrieved"}:
            print("Nothing but the retrieval date would change; data.js left alone.")
            return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"Wrote {OUT} ({len(text.encode('utf-8')) / 1024:.0f} KB)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path)
    args = ap.parse_args()
    cache = args.cache or Path(tempfile.mkdtemp(prefix="turnout-"))
    cache.mkdir(parents=True, exist_ok=True)
    write(build(cache))


if __name__ == "__main__":
    main()
