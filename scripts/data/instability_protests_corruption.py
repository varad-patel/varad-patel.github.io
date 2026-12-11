"""Build the bundled data for projects 109, 110 and 112 (Part 4, Politics x Data).

    pip install pyreadr openpyxl
    python scripts/data/instability_protests_corruption.py [--cache DIR]

Writes one module per page (each page needs a different slice, and one shared file would pass the guide's limit of
about 400 KB):

  365projects/109/data.js  Regime Instability Model: V-Dem regime changes and how each regime ended, V-Dem's
                           electoral democracy index, regime age and mass mobilisation, and World Bank GDP per
                           capita, every V-Dem country, 1940 to 2025.
  365projects/110/data.js  Protest Trends and Predictors: Mass Mobilization protest events counted by country,
                           year and issue, 1990 to 2019, with World Bank and V-Dem measures for the same years.
  365projects/112/data.js  Corruption and Development: V-Dem's political corruption index (with its interval), the
                           World Bank's Control of Corruption estimate (with its standard error), GDP per capita at
                           purchasing power parity, life expectancy and V-Dem's electoral democracy index,
                           1996 to 2025.

Sources (downloaded into --cache, never committed). Terms read on 2 December 2026:

  * V-Dem Country-Year Dataset v16 (Full+Others), V-Dem Institute, March 2026, https://doi.org/10.23696/vdemds26.
    Downloaded from the V-Dem Institute's own GitHub repository for its vdemdata package, pinned to the "v16 release"
    commit of 17 March 2026 (the file on the V-Dem website sits behind a form that asks for an e-mail address).
    Licence, from the V-Dem dataset page (https://v-dem.net/data/the-v-dem-dataset/): "The V-Dem Dataset is publicly
    available and published under a Creative Commons Attribution-ShareAlike (CC BY-SA) 4.0 license. This means that
    anyone is free to use, adapt, and share the data, including for commercial purposes, provided that appropriate
    attribution is given and that any derivative products are distributed under the same license terms." The three
    modules are derivative products and are released under CC BY-SA 4.0 as well. Only V-Dem's own variables are used
    (none of the "e_" variables that V-Dem copies from other projects, except its own region coding e_regionpol_6C).
    Variable names and definitions follow the V-Dem Codebook v16.
  * World Bank, World Development Indicators, https://api.worldbank.org/v2/ (source 2). Licence: CC BY 4.0
    ("License_Type: CC BY-4.0" in the metadata of every series used, checked through
    https://api.worldbank.org/v2/sources/2/series/<code>/metadata).
      NY.GDP.PCAP.KD      GDP per capita, constant 2015 US$                       (109, 110)
      SP.POP.TOTL         Population, total                                        (110)
      FP.CPI.TOTL.ZG      Inflation, consumer prices (annual %)                    (110)
      NY.GDP.PCAP.PP.KD   GDP per capita, PPP, constant 2021 international $       (112)
      SP.DYN.LE00.IN      Life expectancy at birth, total (years)                  (112)
  * World Bank, Worldwide Governance Indicators, 2026 update (source 3): Control of Corruption, governance estimate
    (GOV_WGI_CC.EST, approximately -2.5 to +2.5, higher is less corrupt) and its standard error (GOV_WGI_CC.SE).
    Licence: CC BY 4.0 ("License_Type: CC BY-4.0" in the series metadata).
  * Clark, David and Patrick Regan, "Mass Mobilization Protest Data", Harvard Dataverse, V5 (version 4.0 of the data,
    1 January 1990 to 31 March 2020), https://doi.org/10.7910/DVN/HTTWYL, file mmALL_073120_csv.tab. Licence on the
    Dataverse record: CC0 1.0 (public domain dedication). The original file is served from a file store that a network
    filter blocks on the machine that built this data, so the script asks Dataverse's own access API for the columns it
    needs (a server-side subset of the same tabular file) and checks the row count and the mean of the year column
    against the file's published DDI metadata. (On 11 December 2026 an independent review could reach the original
    CSV and found the counted columns identical to the subset.) The free-text columns (location, protester identity,
    notes) are not requested; "sources" is requested only to count which newspapers are cited.

Data that could not be used, and why (also said on the pages):
  * Powell and Thyne's list of coups (https://jonathanmpowell.com/coups/) states no licence, so copyright applies.
  * Archigos (leaders and how they left office) states no licence and ends in 2015.
  * ACLED: its End User License Agreement (https://acleddata.com/eula) requires an account and allows external use only
    of "transformative" materials that "cannot be reverse engineered to recreate the Licensed Content".
  * Transparency International's Corruption Perceptions Index: "Unless otherwise noted, Transparency International's
    content is covered by a Creative Commons Attribution-NoDerivs 4.0 licence" and "it is not permitted to remix or
    change the content" (CPI 2024 FAQs, in CPI-2024-Methodology.zip on images.transparencycdn.org).
  * Maddison Project Database 2023 is CC BY 4.0 and has longer GDP series, but its citation policy asks that every
    original paper be cited whenever the data are shown in graphical form, so the World Bank series is used instead.

Cleaning rules:
  * Countries are V-Dem's units, keyed by V-Dem's country_text_id. World Bank figures are joined by ISO 3166 alpha-3
    code. V-Dem's Palestine/West Bank (PSE) is not joined to the World Bank's "West Bank and Gaza" (also PSE), because
    the two cover different territory.
  * 109, regime changes: for each country and year t, "end" is
      -1    the regime in place on 31 December of t is the regime that was in place on 31 December of t-1;
      0-12  it is not, and the earlier regime's end type (v2regendtype, codebook 3.5.1.2) is this code;
      13    it is not, but the earlier regime's end type is 13 ("the regime still exists") or missing;
      null  either year is missing from V-Dem, or either year has no regime ID.
    Regime IDs are v2regidnr. A regime that began and ended inside one calendar year leaves no trace in country-year
    data and cannot be counted.
  * 109, regime age: years from the start date of the regime in place on 31 December of t (the first date in the
    bracket at the end of v2reginfo) to 1 January of t+1, in tenths of a year (days / 365.25). Where v2reginfo has no
    date, age is null. (V-Dem's own v2regdur counts days from the start date to 1 January of the same year; the two
    agree on every row checked.)
  * 109 and 110, World Bank GDP per capita rounded to whole dollars; 110 inflation to one decimal; population to the
    nearest thousand (stored in thousands). 112 GDP at PPP to whole dollars, life expectancy to one decimal.
  * V-Dem indices are kept to V-Dem's three decimals (stored as integers in thousandths); v2cagenmob to two decimals
    (stored in hundredths). WGI estimates and standard errors are rounded to three decimals (thousandths).
  * 110, protest events: one row of the Mass Mobilization file with protest = 1 is one event, counted in the year of its
    "year" column (which equals its start year in every row). Rows with protest = 0 mark a country-year with no event
    and count as zero. Each event names up to four demands (protesterdemand1 to protesterdemand4), each one of seven
    categories; an event is counted once under each distinct category it names, so the issue counts add up to more than
    the total. Demands that are empty or "." are not coded. 2020 covers only January to March and is left out.
    Mass Mobilization country names are matched to V-Dem units by name, with the exceptions in MM_NAMES (successor
    states and spelling); "Yugoslavia", "Serbia and Montenegro" and "Serbia" all map to V-Dem's Serbia, whose 2006 rows
    are summed; "USSR" (1990-1991) maps to V-Dem's Russia, which V-Dem uses for the Soviet Union.
  * The script leaves a module alone when nothing but the retrieval date would change.
"""

from __future__ import annotations

import argparse
import collections
import csv
import datetime as dt
import io
import json
import math
import re
import ssl
import tempfile
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = {n: ROOT / "365projects" / str(n) / "data.js" for n in (109, 110, 112)}
UA = {"User-Agent": "Mozilla/5.0 (compatible; data-script)"}  # generic: no personal details go to outside services
VDEM_COMMIT = "f4dd26922e658442524dfd954bf14f7ebe622d5d"  # vdeminstitute/vdemdata, "v16 release", 2026-03-17
VDEM_URL = f"https://raw.githubusercontent.com/vdeminstitute/vdemdata/{VDEM_COMMIT}/data/vdem.RData"
WB_URL = "https://api.worldbank.org/v2/country/all/indicator/{ind}?source={src}&format=json&per_page=20000&date={lo}:{hi}"
MM_FILE_ID = 4291456
MM_DDI = f"https://dataverse.harvard.edu/api/access/datafile/{MM_FILE_ID}/metadata/ddi"
MM_SUBSET = f"https://dataverse.harvard.edu/api/access/datafile/{MM_FILE_ID}?variables={{ids}}"
MM_COLUMNS = ["id", "country", "ccode", "year", "region", "protest", "protestnumber", "startday", "startmonth",
              "startyear", "endday", "endmonth", "endyear", "protesterviolence", "participants_category",
              "protesterdemand1", "protesterdemand2", "protesterdemand3", "protesterdemand4", "sources"]
MM_ROWS = 17145          # caseQnty in the DDI metadata of the file
MM_YEAR_MEAN = 2006.171653543307  # sumStat "mean" of the year column in the same metadata
NOT_JOINED = {"PSE"}

REGIONS = ["Eastern Europe and Central Asia", "Latin America and the Caribbean", "Middle East and North Africa",
           "Sub-Saharan Africa", "Western Europe and North America", "Asia and Pacific"]  # e_regionpol_6C 1..6

END_TYPES = [
    "A military coup d'etat",
    "A coup d'etat conducted by other groups than the military",
    "A self-coup (autogolpe) conducted by the sitting leader",
    "Assassination of the sitting leader (but not related to a coup d'etat)",
    "Natural death of the sitting leader",
    "Loss in civil war",
    "Loss in inter-state war",
    "Foreign intervention (other than loss in inter-state war)",
    "Popular uprising",
    "Substantial political liberalization/democratization with some form of guidance by sitting regime leaders",
    "Other type of directed and intentional transformational process of the regime under the guidance of sitting "
    "regime leaders (excluding political liberalization/democratization)",
    "Substantial political liberalization/democratization without guidance by sitting regime leaders, occurring from "
    "some other process (such as an unexpected election loss for the sitting regime) than those specified by "
    "categories 1-10",
    "Other process than those specified by categories 1-11",
]

ISSUES = [  # (key, label on the page, category text in the file)
    ("labour", "Labour and wages", "labor wage dispute"),
    ("land", "Land and farming", "land farm issue"),
    ("police", "Police brutality", "police brutality"),
    ("political", "Political behaviour and process", "political behavior, process"),
    ("prices", "Prices and taxes", "price increases, tax policy"),
    ("removal", "Removal of a politician", "removal of politician"),
    ("social", "Social restrictions", "social restrictions"),
]
MM_NAMES = {
    "Bosnia": "BIH", "Congo Brazzaville": "COG", "Congo Kinshasa": "COD", "Czech Republic": "CZE",
    "Czechoslovakia": "CZE", "Gambia": "GMB", "Germany East": "DDR", "Germany West": "DEU", "Macedonia": "MKD",
    "Myanmar": "MMR", "Serbia and Montenegro": "SRB", "Yugoslavia": "SRB", "Slovak Republic": "SVK",
    "Swaziland": "SWZ", "Timor Leste": "TLS", "Turkey": "TUR", "USSR": "RUS", "United Arab Emirate": "ARE",
}
# (key, name, regular expression searched in the lower-cased sources column). The Times is counted only where the
# citation names London ("the times , london", "times of london"): a bare "the times" can be another paper.
OUTLETS = [("nyt", "New York Times", r"new york times"), ("afp", "Agence France-Presse", r"agence france"),
           ("wapo", "Washington Post", r"washington post"), ("ap", "Associated Press", r"associated press"),
           ("times", "The Times (London)", r"the times\W{0,3}london|times of london|london times"),
           ("bbc", "BBC", r"bbc"), ("xinhua", "Xinhua", r"xinhua")]
START_DATE = re.compile(r"\((\d{1,2})/(\d{1,2})/(\d{3,4})\s*[^0-9()]+\s*(?:\d{1,2}/\d{1,2}/\d{3,4}|E)\s*\)")


def context() -> ssl.SSLContext:
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def fetch(url: str, path: Path) -> Path:
    if not path.exists():
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=600, context=context()) as r:
            path.write_bytes(r.read())
    return path


def num(x):
    if x is None:
        return None
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) else f


def scaled(x, scale):
    v = num(x)
    return None if v is None else int(round(v * scale))


def write_module(path: Path, header: str, obj: dict, retrieved: str) -> None:
    body = "export const DATA = " + json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + ";\n"
    text = header + body
    if path.exists():
        old = path.read_text(encoding="utf-8")
        m = re.search(r'"retrieved":"([0-9-]+)"', old)
        if m and old == text.replace(f'"retrieved":"{retrieved}"', f'"retrieved":"{m.group(1)}"'):
            print(f"{path.relative_to(ROOT)}: unchanged apart from the retrieval date, left alone")
            return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")
    print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size // 1024} KB)")


def header(page: int, title: str) -> str:
    return (f"// Project {page}, {title}: bundled data. Generated by scripts/data/instability_protests_corruption.py;"
            " do not edit by hand.\n// Sources, licences, cleaning rules and what each field means are in that"
            " script's docstring and in DATA.source.\n")


def load_mm(cache: Path):
    ddi = fetch(MM_DDI, cache / "mm_ddi.xml").read_text(encoding="utf-8")
    root = ET.fromstring(ddi)
    ns = {"d": "http://www.icpsr.umich.edu/DDI"}
    ids = {}
    for var in root.iter("{http://www.icpsr.umich.edu/DDI}var"):
        ids[var.get("name")] = var.get("ID")
    case_q = int(root.find(".//d:caseQnty", ns).text)
    if case_q != MM_ROWS:
        raise SystemExit(f"Mass Mobilization metadata now says {case_q} rows, not {MM_ROWS}: check the new version")
    want = ",".join(ids[c] for c in MM_COLUMNS)
    text = fetch(MM_SUBSET.format(ids=want), cache / "mm_subset.tab").read_text(encoding="utf-8")
    rows = list(csv.DictReader(io.StringIO(text), delimiter="\t"))
    if len(rows) != MM_ROWS:
        raise SystemExit(f"Mass Mobilization subset has {len(rows)} rows, expected {MM_ROWS}")
    mean_year = sum(int(r["year"]) for r in rows) / len(rows)
    if abs(mean_year - MM_YEAR_MEAN) > 1e-9:
        raise SystemExit(f"mean of year is {mean_year}, the metadata says {MM_YEAR_MEAN}")
    return rows


def main() -> None:
    import pyreadr
    import openpyxl  # noqa: F401  (only to fail early with a clear message if missing)

    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=None)
    args = ap.parse_args()
    cache = Path(args.cache) if args.cache else Path(tempfile.mkdtemp())
    cache.mkdir(parents=True, exist_ok=True)
    retrieved = dt.date.today().isoformat()

    # ------------------------------------------------------------------ V-Dem
    vcols = ["country_name", "country_text_id", "year", "e_regionpol_6C", "v2regidnr", "v2regendtype", "v2reginfo",
             "v2x_polyarchy", "v2cagenmob", "v2x_freexp_altinf", "v2xel_elecparl", "v2xel_elecpres",
             "v2x_corr", "v2x_corr_codelow", "v2x_corr_codehigh"]
    vdem = pyreadr.read_r(str(fetch(VDEM_URL, cache / "vdem_v16.RData")))["vdem"]
    vdem = vdem[vcols].copy()
    vdem["year"] = vdem["year"].astype(int)
    vdem = vdem[vdem["year"] >= 1930]
    V = {(r.country_text_id, r.year): r for r in vdem.itertuples(index=False)}
    names = vdem.sort_values("year").groupby("country_text_id")["country_name"].last().to_dict()
    region = {}
    for r in vdem.itertuples(index=False):
        g = num(r.e_regionpol_6C)
        if g is not None:
            region[r.country_text_id] = int(g) - 1

    # ------------------------------------------------------------------ World Bank
    def wb(ind, src, lo, hi):
        f = fetch(WB_URL.format(ind=ind, src=src, lo=lo, hi=hi), cache / f"wb_{ind}.json")
        data = json.loads(f.read_text(encoding="utf-8"))[1]
        return {(d["countryiso3code"], int(d["date"])): d["value"] for d in data
                if d["value"] is not None and d["countryiso3code"] and d["countryiso3code"] not in NOT_JOINED}

    gdp = wb("NY.GDP.PCAP.KD", 2, 1960, 2025)
    pop = wb("SP.POP.TOTL", 2, 1960, 2025)
    infl = wb("FP.CPI.TOTL.ZG", 2, 1960, 2025)
    gdpppp = wb("NY.GDP.PCAP.PP.KD", 2, 1990, 2025)
    life = wb("SP.DYN.LE00.IN", 2, 1990, 2025)
    wgi = wb("GOV_WGI_CC.EST", 3, 1996, 2025)
    wgise = wb("GOV_WGI_CC.SE", 3, 1996, 2025)

    source_common = {
        "vdem": "V-Dem Country-Year Dataset v16 (Full+Others), V-Dem Institute, March 2026, https://doi.org/10.23696/vdemds26 (CC BY-SA 4.0)",
        "worldbank": "World Bank, World Development Indicators and Worldwide Governance Indicators, https://api.worldbank.org/v2/ (CC BY 4.0)",
        "retrieved": retrieved,
        "licence": "CC BY-SA 4.0 (derived from V-Dem data); see scripts/data/instability_protests_corruption.py",
    }

    # ------------------------------------------------------------------ 109
    Y0_END, Y0, Y1 = 1940, 1950, 2025
    countries109 = []
    changes = []
    for iso in sorted(names, key=lambda k: names[k]):
        if not any((iso, y) in V for y in range(Y0, Y1 + 1)):
            continue
        end, dem, age, mob, gd = [], [], [], [], []
        for y in range(Y0_END, Y1 + 1):
            a, b = V.get((iso, y - 1)), V.get((iso, y))
            code = None
            if a is not None and b is not None and num(a.v2regidnr) is not None and num(b.v2regidnr) is not None:
                if num(a.v2regidnr) == num(b.v2regidnr):
                    code = -1
                else:
                    et = num(a.v2regendtype)
                    code = int(et) if et is not None and 0 <= et <= 12 else 13
                    if y >= Y0_END:
                        old = str(a.v2reginfo).strip() if a.v2reginfo is not None else ""
                        changes.append([iso, y, code, re.sub(r"\s+", " ", old)])
            end.append(code)
        for y in range(Y0, Y1 + 1):
            r = V.get((iso, y))
            dem.append(scaled(r.v2x_polyarchy, 1000) if r is not None else None)
            mob.append(scaled(r.v2cagenmob, 100) if r is not None else None)
            a_val = None
            if r is not None and r.v2reginfo is not None:
                m = START_DATE.search(str(r.v2reginfo))
                if m:
                    try:
                        start = dt.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
                        days = (dt.date(y + 1, 1, 1) - start).days
                        if days >= 0:
                            a_val = int(round(days / 365.25 * 10))
                    except ValueError:
                        a_val = None
            age.append(a_val)
            g = gdp.get((iso, y))
            gd.append(int(round(g)) if g is not None else None)
        countries109.append({"iso": iso, "name": names[iso], "region": region.get(iso), "end": end, "dem": dem,
                             "age": age, "mob": mob, "gdp": gd})
    data109 = {
        "source": {**source_common,
                   "fields": "end: regime change code per year from endFrom; dem: v2x_polyarchy in thousandths; age: regime age at 1 January of the next year in tenths of a year; mob: v2cagenmob in hundredths; gdp: NY.GDP.PCAP.KD in constant 2015 US$ (all from covFrom)"},
        "endFrom": Y0_END, "covFrom": Y0, "to": Y1,
        "regions": REGIONS, "endTypes": END_TYPES,
        "countries": countries109,
        "changes": changes,
    }
    write_module(OUT[109], header(109, "Regime Instability Model"), data109, retrieved)

    # ------------------------------------------------------------------ 110
    mm = load_mm(cache)
    vnames = {v: k for k, v in names.items()}
    issue_of = {txt: i for i, (_, _, txt) in enumerate(ISSUES)}
    years = list(range(1990, 2020))
    counts = collections.defaultdict(lambda: {"n": [0] * 30, "k": [[0] * 30 for _ in ISSUES], "u": [0] * 30, "v": [0] * 30})
    seen = collections.defaultdict(set)
    outlet_hits = collections.Counter()
    n_events = n_2020 = 0
    for r in mm:
        name = r["country"]
        iso = MM_NAMES.get(name) or vnames.get(name)
        if iso is None:
            raise SystemExit(f"Mass Mobilization country {name!r} has no V-Dem match: add it to MM_NAMES")
        y = int(r["year"])
        if r["protest"] == "1":
            n_events += 1
            src = r["sources"].lower()
            for key, _, pat in OUTLETS:
                if re.search(pat, src):
                    outlet_hits[key] += 1
        if y > 2019:
            n_2020 += r["protest"] == "1"
            continue
        if r["year"] != r["startyear"] and r["protest"] == "1":
            raise SystemExit(f"event {r['id']} has year {r['year']} but start year {r['startyear']}")
        c = counts[iso]
        seen[iso].add(y)
        if r["protest"] != "1":
            continue
        i = y - 1990
        c["n"][i] += 1
        named = {issue_of[r[f"protesterdemand{j}"]] for j in range(1, 5) if r[f"protesterdemand{j}"] in issue_of}
        for k in named:
            c["k"][k][i] += 1
        if not named:
            c["u"][i] += 1
        if r["protesterviolence"] == "1":
            c["v"][i] += 1
    countries110 = []
    for iso in sorted(counts, key=lambda k: names[k]):
        c = counts[iso]
        covered = [y in seen[iso] for y in years]
        row = {"iso": iso, "name": names[iso], "region": region.get(iso),
               "cov": [1 if x else 0 for x in covered],
               "n": [c["n"][i] if covered[i] else None for i in range(30)],
               "k": [[c["k"][k][i] if covered[i] else None for i in range(30)] for k in range(len(ISSUES))],
               "u": [c["u"][i] if covered[i] else None for i in range(30)],
               "v": [c["v"][i] if covered[i] else None for i in range(30)]}
        fac = {"gdp": [], "pop": [], "infl": [], "dem": [], "fx": [], "mob": [], "elec": []}
        for y in years:
            r = V.get((iso, y))
            g = gdp.get((iso, y))
            p = pop.get((iso, y))
            f = infl.get((iso, y))
            fac["gdp"].append(int(round(g)) if g is not None else None)
            fac["pop"].append(int(round(p / 1000)) if p is not None else None)
            fac["infl"].append(round(f, 1) if f is not None else None)
            fac["dem"].append(scaled(r.v2x_polyarchy, 1000) if r is not None else None)
            fac["fx"].append(scaled(r.v2x_freexp_altinf, 1000) if r is not None else None)
            fac["mob"].append(scaled(r.v2cagenmob, 100) if r is not None else None)
            if r is None or (num(r.v2xel_elecparl) is None and num(r.v2xel_elecpres) is None):
                fac["elec"].append(None)
            else:
                fac["elec"].append(1 if (num(r.v2xel_elecparl) or 0) >= 1 or (num(r.v2xel_elecpres) or 0) >= 1 else 0)
        row.update(fac)
        countries110.append(row)
    total = sum(sum(x for x in c["n"] if x) for c in countries110)
    if total != n_events - n_2020:
        raise SystemExit(f"counted {total} events in 1990-2019, expected {n_events - n_2020}")
    data110 = {
        "source": {**source_common,
                   "mm": "Clark, D. and Regan, P., Mass Mobilization Protest Data, Harvard Dataverse, V5, https://doi.org/10.7910/DVN/HTTWYL (CC0 1.0)",
                   "fields": "n: events; k[i]: events naming issue i; u: events with no coded demand; v: events in which protesters used violence; cov: 1 if the country-year is in the file; gdp: NY.GDP.PCAP.KD (constant 2015 US$); pop: thousands; infl: FP.CPI.TOTL.ZG (%); dem: v2x_polyarchy and fx: v2x_freexp_altinf in thousandths; mob: v2cagenmob in hundredths; elec: 1 if V-Dem records a legislative or presidential election that year"},
        "years": years,
        "issues": [label for _, label, _ in ISSUES],
        "issueText": [txt for _, _, txt in ISSUES],
        "regions": REGIONS,
        "events": n_events, "events2020": n_2020,
        "outlets": {key: {"name": label, "events": outlet_hits[key]} for key, label, _ in OUTLETS},
        "countries": countries110,
    }
    write_module(OUT[110], header(110, "Protest Trends and Predictors"), data110, retrieved)

    # ------------------------------------------------------------------ 112
    years112 = list(range(1996, 2026))
    countries112 = []
    for iso in sorted(names, key=lambda k: names[k]):
        if not any((iso, y) in V for y in years112):
            continue
        row = {"iso": iso, "name": names[iso], "region": region.get(iso), "vc": [], "vlo": [], "vhi": [], "wgi": [],
               "wse": [], "gdp": [], "life": [], "dem": []}
        for y in years112:
            r = V.get((iso, y))
            row["vc"].append(scaled(r.v2x_corr, 1000) if r is not None else None)
            row["vlo"].append(scaled(r.v2x_corr_codelow, 1000) if r is not None else None)
            row["vhi"].append(scaled(r.v2x_corr_codehigh, 1000) if r is not None else None)
            row["dem"].append(scaled(r.v2x_polyarchy, 1000) if r is not None else None)
            row["wgi"].append(scaled(wgi.get((iso, y)), 1000))
            row["wse"].append(scaled(wgise.get((iso, y)), 1000))
            g = gdpppp.get((iso, y))
            row["gdp"].append(int(round(g)) if g is not None else None)
            le = life.get((iso, y))
            row["life"].append(round(le, 1) if le is not None else None)
        if not any(v is not None for v in row["vc"]):
            continue
        countries112.append(row)
    data112 = {
        "source": {**source_common,
                   "fields": "vc, vlo, vhi: v2x_corr and its codelow and codehigh (68% interval) in thousandths, higher is more corrupt; wgi: GOV_WGI_CC.EST and wse: GOV_WGI_CC.SE in thousandths, higher is less corrupt; gdp: NY.GDP.PCAP.PP.KD (constant 2021 international $); life: SP.DYN.LE00.IN (years); dem: v2x_polyarchy in thousandths"},
        "years": years112,
        "regions": REGIONS,
        "countries": countries112,
    }
    write_module(OUT[112], header(112, "Corruption and Development"), data112, retrieved)


if __name__ == "__main__":
    main()
