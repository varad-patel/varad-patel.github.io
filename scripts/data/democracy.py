"""Build the bundled data for projects 106, 107 and 108 (Part 4, Politics x Data).

    pip install pyreadr
    python scripts/data/democracy.py [--cache DIR]

Writes three modules, one per page, because each page needs a different slice and one shared
file would be far over the guide's limit of about 400 KB:

  365projects/106/data.js  Democracy Indices Disagree: eight democracy indices and the V-Dem
                           components and subcomponents behind them, every country, 1990 to 2025.
  365projects/107/data.js  Democracy and Development: two V-Dem indices and four World Bank
                           development measures, every country with World Bank data, 1960 to 2025.
  365projects/108/data.js  Backsliding Detector: the V-Dem electoral and liberal democracy indices
                           with V-Dem's own uncertainty (68% interval and standard deviation),
                           every country, 1900 to 2025.

Sources (downloaded into --cache, never committed). Terms read on 2 December 2026:

  * V-Dem Country-Year Dataset v16 (Full+Others), V-Dem Institute, March 2026,
    https://doi.org/10.23696/vdemds26. Downloaded from the V-Dem Institute's own GitHub repository
    for its vdemdata package, pinned to the "v16 release" commit of 17 March 2026 (the file on the
    V-Dem website sits behind a form that asks for an e-mail address). Licence: CC BY-SA 4.0. The
    V-Dem FAQ (https://www.v-dem.net/about/faq/), "Do I need to request permission to use V-Dem data
    in my project?": "The V-Dem Dataset is publicly available and published under a Creative
    Commons Attribution-ShareAlike (CC BY-SA) 4.0 license", "anyone is free to use, adapt, and share
    the data, including for commercial purposes", "provided that appropriate attribution is given"
    and "any derivative products are distributed under the same license terms." The three modules
    written here are derivative products and are therefore released under CC BY-SA 4.0 as well.
    Variable names, scales and aggregation formulas follow the V-Dem Codebook v16.
  * Two non-V-Dem indices are taken from the V-Dem Full+Others file, which reproduces them:
      e_lexical_index  Lexical Index of Electoral Democracy (LIED) dataset v6.8, Skaaning (2025),
                       https://doi.org/10.7910/DVN/WPKNIT. Licence on Harvard Dataverse: CC0 1.0.
      e_boix_regime    Boix-Miller-Rosato Dichotomous Coding of Democracy, 1800-2020, version 4,
                       Miller, Boix and Rosato (2022), https://doi.org/10.7910/DVN/FENWWR.
                       Licence on Harvard Dataverse: CC0 1.0.
    (The original Dataverse files could not be fetched from this machine: the file store's TLS
    certificate is replaced by a network filter whose authority the machine does not trust. Both
    are public-domain dedications, so the copies inside the V-Dem file can be republished.)
  * World Bank, World Development Indicators, https://api.worldbank.org/v2/ (source 2). Licence:
    CC BY 4.0 ("License_Type: CC BY-4.0" in each series' metadata).
      NY.GDP.PCAP.KD     GDP per capita, constant 2015 US$
      SP.DYN.LE00.IN     Life expectancy at birth, total (years); UN World Population Prospects
      SP.URB.TOTL.IN.ZS  Urban population (% of total population); UN World Urbanization Prospects
      SP.DYN.IMRT.IN     Mortality rate, infant (per 1,000 live births); UN IGME estimates
  * World Bank, Worldwide Governance Indicators, 2026 update (source 3): Voice and Accountability,
    governance estimate (GOV_WGI_VA.EST, approximately -2.5 to +2.5). Licence: "Creative Commons
    Attribution 4.0" (World Bank Data Catalog, dataset 0038026).

Indices left out because their terms do not allow republishing them here:
  * Freedom House, Freedom in the World: "Use of Freedom House content for noncommercial purposes
    is permitted", but "All use of Freedom House content for commercial purposes must be formally
    approved by Freedom House prior to publication" (freedomhouse.org/about-us/content-permissions).
    Not an open licence. (The V-Dem file contains e_fh_* copies; they are not used.)
  * Polity5, Center for Systemic Peace: "Reproduction or redistribution of these resources, or
    substantial portions thereof, is prohibited" without "prior, written permission"
    (systemicpeace.org/inscrdata.html). (The V-Dem file contains e_polity2; it is not used.)
  * EIU Democracy Index: sold under the Economist Intelligence Unit's own terms; Our World in Data,
    which republishes it, marks its copy "nonRedistributable".

Cleaning rules:
  * V-Dem values are kept exactly (V-Dem publishes three decimals) and stored as integers in
    thousandths. Nothing is interpolated or filled in; a missing value is null.
  * Legislative constraints (v2xlg_legcon) are set to 0 where v2lgbicam is 0 (no legislature), as
    the codebook does before it averages the liberal component (codebook section 2.2.8).
  * WGI estimates are rounded to three decimals. WGI was published every two years before 2002, so
    1997, 1999 and 2001 are null.
  * World Bank figures are joined to V-Dem countries by ISO 3166 alpha-3 code (V-Dem's
    country_text_id). The WGI rows for Taiwan come from the API with an empty code under the name
    "Taiwan, China"; they are joined to V-Dem's Taiwan (TWN) by that name (WB_UNCODED). WDI has no
    rows for Taiwan. V-Dem units the World Bank does not cover are left without World Bank data
    (German Democratic Republic, Palestine/Gaza, Somaliland, Republic of Vietnam, South Yemen,
    Zanzibar; Taiwan in WDI). The World Bank's "West Bank and Gaza" (PSE) is not joined to V-Dem's
    "Palestine/West Bank" (also PSE), because the two cover different territory.
  * GDP per capita is rounded to whole dollars, life expectancy, urban share and infant mortality
    to one decimal.
  * 106 and 108 pack their numbers into strings, two characters per value, to stay small (see
    pack() below and decode() in each page's logic.js): value = 91 * a + b, where a and b are the
    positions of the two characters in ALPHABET, and "!!" is a missing value. Stored value =
    round((x + offset) * scale), with scale and offset listed per variable in the module.
  * The script leaves a module alone when nothing but the retrieval date would change.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import re
import ssl
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = {n: ROOT / "365projects" / str(n) / "data.js" for n in (106, 107, 108)}
# A generic client name: no personal details go to outside services.
UA = {"User-Agent": "Mozilla/5.0 (compatible; data-script)"}
VDEM_COMMIT = "f4dd26922e658442524dfd954bf14f7ebe622d5d"  # vdeminstitute/vdemdata, "v16 release", 2026-03-17
VDEM_URL = f"https://raw.githubusercontent.com/vdeminstitute/vdemdata/{VDEM_COMMIT}/data/vdem.RData"
WB_URL = "https://api.worldbank.org/v2/country/all/indicator/{ind}?source={src}&format=json&per_page=20000&date={lo}:{hi}"
WB_COUNTRIES = "https://api.worldbank.org/v2/country?format=json&per_page=400"

ALPHABET = "".join(chr(c) for c in range(35, 127) if c != 92)  # '#' to '~' without the backslash: 91 characters
assert len(ALPHABET) == 91
NULL = "!!"

# 106: (key, V-Dem column or source, scale, offset)
VARS_106 = [
    ("edi", "v2x_polyarchy", 1000, 0), ("ldi", "v2x_libdem", 1000, 0), ("pdi", "v2x_partipdem", 1000, 0),
    ("ddi", "v2x_delibdem", 1000, 0), ("gdi", "v2x_egaldem", 1000, 0),
    ("lied", "e_lexical_index", 1, 0), ("bmr", "e_boix_regime", 1, 0), ("wgi", "GOV_WGI_VA.EST", 1000, 3),
    ("elecoff", "v2x_elecoff", 1000, 0), ("frefair", "v2xel_frefair", 1000, 0), ("frassoc", "v2x_frassoc_thick", 1000, 0),
    ("suffr", "v2x_suffr", 1000, 0), ("freexp", "v2x_freexp_altinf", 1000, 0),
    ("liberal", "v2x_liberal", 1000, 0), ("rol", "v2xcl_rol", 1000, 0), ("jucon", "v2x_jucon", 1000, 0), ("legcon", "v2xlg_legcon", 1000, 0),
    ("partip", "v2x_partip", 1000, 0), ("cspart", "v2x_cspart", 1000, 0), ("dd", "v2xdd_dd", 1000, 0),
    ("locelec", "v2xel_locelec", 1000, 0), ("regelec", "v2xel_regelec", 1000, 0),
    ("delib", "v2xdl_delib", 1000, 0),
    ("egal", "v2x_egal", 1000, 0), ("eqprotec", "v2xeg_eqprotec", 1000, 0), ("eqaccess", "v2xeg_eqaccess", 1000, 0), ("eqdr", "v2xeg_eqdr", 1000, 0),
]
VARS_108 = [
    ("edi", "v2x_polyarchy"), ("ediLo", "v2x_polyarchy_codelow"), ("ediHi", "v2x_polyarchy_codehigh"), ("ediSd", "v2x_polyarchy_sd"),
    ("ldi", "v2x_libdem"), ("ldiLo", "v2x_libdem_codelow"), ("ldiHi", "v2x_libdem_codehigh"), ("ldiSd", "v2x_libdem_sd"),
]
WDI = [("gdp", "NY.GDP.PCAP.KD", 0), ("life", "SP.DYN.LE00.IN", 1), ("urban", "SP.URB.TOTL.IN.ZS", 1), ("imr", "SP.DYN.IMRT.IN", 1)]
NOT_JOINED = {"PSE"}  # World Bank PSE is West Bank and Gaza; V-Dem PSE is the West Bank only
WB_UNCODED = {"Taiwan, China": "TWN"}  # API rows with an empty country code that match a V-Dem unit
LICENCE = "CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/"


def context() -> ssl.SSLContext:
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def fetch(url: str, path: Path) -> Path:
    if not path.exists():
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300, context=context()) as r:
            path.write_bytes(r.read())
    return path


def pack(values, scale, offset) -> str:
    out = []
    for x in values:
        if x is None or (isinstance(x, float) and math.isnan(x)):
            out.append(NULL)
            continue
        v = round((x + offset) * scale)
        if not 0 <= v < 91 * 91:
            raise SystemExit(f"value {x} does not fit the packing (scale {scale}, offset {offset})")
        out.append(ALPHABET[v // 91] + ALPHABET[v % 91])
    return "".join(out)


def num(x):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else float(x)


def write_module(path: Path, header: str, name: str, obj: dict) -> None:
    body = f"export const {name} = " + json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + ";\n"
    text = header + body
    if path.exists():
        old = path.read_text(encoding="utf-8")
        m = re.search(r'"retrieved":"([0-9-]+)"', old)
        if m and old == text.replace(f'"retrieved":"{obj["source"]["retrieved"]}"', f'"retrieved":"{m.group(1)}"'):
            print(f"{path.relative_to(ROOT)}: unchanged apart from the retrieval date, left alone")
            return
    path.write_text(text, encoding="utf-8", newline="\n")
    print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size // 1024} KB)")


def main() -> None:
    import pyreadr

    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=None)
    args = ap.parse_args()
    cache = Path(args.cache) if args.cache else Path(tempfile.mkdtemp())
    cache.mkdir(parents=True, exist_ok=True)
    retrieved = dt.date.today().isoformat()

    vdem = pyreadr.read_r(str(fetch(VDEM_URL, cache / "vdem_v16.RData")))["vdem"]
    cols = ["country_name", "country_text_id", "year", "v2lgbicam"] + [c for _, c, *_ in VARS_106 if not c.startswith("GOV_")] + [c for _, c in VARS_108]
    vdem = vdem[list(dict.fromkeys(cols))].copy()
    vdem["year"] = vdem["year"].astype(int)
    vdem = vdem[vdem["year"] >= 1900]
    vdem.loc[vdem["v2lgbicam"] == 0, "v2xlg_legcon"] = 0.0
    rows = {(r.country_text_id, r.year): r for r in vdem.itertuples(index=False)}
    names = vdem.groupby("country_text_id")["country_name"].first().to_dict()

    def wb_series(ind, src, lo, hi):
        f = fetch(WB_URL.format(ind=ind, src=src, lo=lo, hi=hi), cache / f"wb_{ind}.json")
        data = json.loads(f.read_text(encoding="utf-8"))[1]
        out = {}
        for d in data:
            iso = d["countryiso3code"] or WB_UNCODED.get(d["country"]["value"])
            if iso and d["value"] is not None:
                out[(iso, int(d["date"]))] = d["value"]
        return out

    wb_meta = json.loads(fetch(WB_COUNTRIES, cache / "wb_countries.json").read_text(encoding="utf-8"))[1]
    wb_ids = {c["id"] for c in wb_meta if c["region"]["value"] != "Aggregates"}
    joinable = lambda iso: (iso in wb_ids or iso in WB_UNCODED.values()) and iso not in NOT_JOINED
    wgi = wb_series("GOV_WGI_VA.EST", 3, 1996, 2025)

    source = {
        "vdem": "V-Dem Country-Year Dataset v16 (Full+Others), V-Dem Institute, March 2026, https://doi.org/10.23696/vdemds26 (CC BY-SA 4.0)",
        "retrieved": retrieved,
        "licence": LICENCE + " (adapted from V-Dem data); see scripts/data/democracy.py",
    }

    # ---------------------------------------------------------------- 106
    years106 = list(range(1990, 2026))
    countries106 = []
    for iso in sorted(names, key=lambda k: names[k]):
        if not any((iso, y) in rows and num(rows[(iso, y)].v2x_polyarchy) is not None for y in years106):
            continue
        parts = []
        for key, col, scale, offset in VARS_106:
            if col.startswith("GOV_"):
                vals = [wgi.get((iso, y)) if joinable(iso) else None for y in years106]
                vals = [None if v is None else round(v, 3) for v in vals]
            else:
                vals = [num(getattr(rows[(iso, y)], col)) if (iso, y) in rows else None for y in years106]
            parts.append(pack(vals, scale, offset))
        countries106.append({"name": names[iso], "id": iso, "d": "".join(parts)})
    write_module(OUT[106],
                 "// Generated by scripts/data/democracy.py. Do not edit by hand.\n"
                 f"// Licence: {LICENCE}. Adapted from V-Dem v16 (V-Dem Institute) and World Bank WGI (CC BY 4.0): variables selected, legislative constraints set to 0 where there is no legislature, values packed.\n"
                 "// Eight democracy indices and the V-Dem components behind them, 1990 to 2025, packed two characters per value.\n",
                 "DATA", {
                     "source": {**source,
                                "lied": "Lexical Index of Electoral Democracy v6.8 (Skaaning 2025), https://doi.org/10.7910/DVN/WPKNIT (CC0 1.0), as reproduced in V-Dem v16 (e_lexical_index)",
                                "bmr": "Boix-Miller-Rosato Dichotomous Coding of Democracy v4 (Miller, Boix and Rosato 2022), https://doi.org/10.7910/DVN/FENWWR (CC0 1.0), as reproduced in V-Dem v16 (e_boix_regime)",
                                "wgi": "World Bank, Worldwide Governance Indicators 2026 update, Voice and Accountability estimate GOV_WGI_VA.EST (CC BY 4.0)"},
                     "years": years106, "alphabet": ALPHABET,
                     "vars": [{"key": k, "tag": c, "scale": s, "offset": o} for k, c, s, o in VARS_106],
                     "countries": countries106,
                 })

    # ---------------------------------------------------------------- 108
    countries108 = []
    for iso in sorted(names, key=lambda k: names[k]):
        ys = [y for y in range(1900, 2026) if (iso, y) in rows and num(rows[(iso, y)].v2x_polyarchy) is not None]
        if not ys:
            continue
        start, end = ys[0], ys[-1]
        span = range(start, end + 1)
        parts = [pack([num(getattr(rows[(iso, y)], col)) if (iso, y) in rows else None for y in span], 1000, 0) for _, col in VARS_108]
        countries108.append({"name": names[iso], "id": iso, "start": start, "end": end, "d": "".join(parts)})
    write_module(OUT[108],
                 "// Generated by scripts/data/democracy.py. Do not edit by hand.\n"
                 f"// Licence: {LICENCE}. Adapted from V-Dem v16 (V-Dem Institute): variables selected, values packed; nothing altered.\n"
                 "// V-Dem electoral and liberal democracy indices with their 68% intervals and standard deviations, packed two characters per value.\n",
                 "DATA", {
                     "source": source, "alphabet": ALPHABET,
                     "vars": [{"key": k, "tag": c, "scale": 1000, "offset": 0} for k, c in VARS_108],
                     "countries": countries108,
                 })

    # ---------------------------------------------------------------- 107
    years107 = list(range(1960, 2026))
    wdi = {key: wb_series(ind, 2, 1960, 2025) for key, ind, _ in WDI}

    def trimmed(vals):
        idx = [i for i, v in enumerate(vals) if v is not None]
        if not idx:
            return None
        return [years107[idx[0]], vals[idx[0]: idx[-1] + 1]]

    countries107 = []
    for iso in sorted(names, key=lambda k: names[k]):
        if not joinable(iso):
            continue
        entry = {"name": names[iso], "id": iso}
        for key, col in (("edi", "v2x_polyarchy"), ("ldi", "v2x_libdem")):
            vals = [num(getattr(rows[(iso, y)], col)) if (iso, y) in rows else None for y in years107]
            entry[key] = trimmed([None if v is None else round(v * 1000) for v in vals])
        for key, _, digits in WDI:
            vals = [wdi[key].get((iso, y)) for y in years107]
            entry[key] = trimmed([None if v is None else (round(v) if digits == 0 else round(v, digits)) for v in vals])
        if entry["edi"] and entry["gdp"]:
            countries107.append(entry)
    write_module(OUT[107],
                 "// Generated by scripts/data/democracy.py. Do not edit by hand.\n"
                 f"// Licence: {LICENCE}. Adapted from V-Dem v16 (V-Dem Institute) and World Bank WDI (CC BY 4.0): variables selected, figures rounded.\n"
                 "// Per country, each series is [first year, [values...]]: edi and ldi in thousandths, gdp in constant 2015 US$,\n"
                 "// life in years, urban in % of population, imr per 1,000 live births. null is a missing year.\n",
                 "DATA", {
                     "source": {**source,
                                "wdi": "World Bank, World Development Indicators: NY.GDP.PCAP.KD, SP.DYN.LE00.IN, SP.URB.TOTL.IN.ZS, SP.DYN.IMRT.IN (CC BY 4.0)"},
                     "years": [years107[0], years107[-1]],
                     "countries": countries107,
                 })

    print(f"106: {len(countries106)} countries; 107: {len(countries107)} countries; 108: {len(countries108)} units")


if __name__ == "__main__":
    main()
