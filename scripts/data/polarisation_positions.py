"""Build 365projects/102/data.js: parties' positions, vote shares and seat shares at national elections from 1970 to
2019, from V-Party, used by project 102 (Polarisation Index).

    python scripts/data/polarisation_positions.py                 download afresh and rewrite the snapshot
    python scripts/data/polarisation_positions.py --cache DIR     keep the download in DIR; a second run with the same
                                                                  DIR rebuilds the same file without the network

Needs pyreadr and pandas. The module is left alone when nothing but the retrieval date would change.

Source (downloaded into --cache, never committed)
  V-Party Dataset version 2 (Lindberg et al. 2022), as distributed by the V-Dem Institute in its R package vdemdata
  (https://github.com/vdeminstitute/vdemdata, data/vparty.RData). The package's README describes it as containing "the
  most recent V-Dem (Country-Year: V-Dem Full+Others) and V-Party datasets". V-Party covers 1,955 parties' positions
  for elections from 1970 to 2019, coded by experts for "all parties that reached more than 5% of the vote share at a
  given election" (codebook v2, introduction), and every party's vote and seat shares.
  Terms (checked 11 December 2026). The file comes from vdemdata, whose DESCRIPTION file declares "License: GPL-3"
  (the GNU General Public License, version 3); the repository has no other licence file. The V-Dem Institute's FAQ
  (https://v-dem.net/about/faq/) says "The V-Dem Dataset is publicly available and published under a Creative Commons
  Attribution-ShareAlike (CC BY-SA) 4.0 license", but names only the V-Dem Dataset; the V-Party dataset page gives no
  licence, and the V-Party codebook v2 (February 2022) carries "Copyright © University of Gothenburg, V-Dem Institute.
  All rights reserved". The bundled module is therefore shared under GPL-3, the one licence attached to the file
  downloaded; Creative Commons lists GPL-3 as a licence that CC BY-SA 4.0 material may be adapted under, so this also
  holds if V-Party is under CC BY-SA 4.0. Whether V-Party is meant to carry either licence has not been confirmed by
  the V-Dem Institute.

Variables kept (codebook v2 names)
  v2paenname       party name in English
  v2pavote         vote share at the election (per cent)
  v2paseatshare    seat share in the lower chamber (per cent)
  v2pariglef_osp   economic left-right scale, 0 far-left to 6 far-right, "linearized original scale posterior
                   prediction" of the measurement model; *_codelow and *_codehigh bound the interval in which the
                   measurement model places 70% of the probability mass, "approximately equivalent to one standard
                   deviation upper and lower bounds" (codebook v2, section 1.5)
  v2paimmig_osp    immigration, 0 strongly opposes to 4 strongly supports, with the same intervals
  historical_date  election date

What is kept
  * Elections from 1970 on whose parties include at least two with a vote share above zero and an economic
    position. A party without a vote share is dropped (alliance partners coded inside an alliance's row).
  * Countries with at least three such elections.
  * Only parties with an economic position are listed; for the others each election keeps their number and their
    total vote share ("uncoded").
  * Vote and seat shares rounded to 0.1, positions to 0.001 (the published figures have three decimals). Each 70%
    interval is kept as its half-width, (codehigh - codelow) / 2, rounded to 0.01: the page treats it as one standard
    deviation. Party names are stored once per country and referred to by number. Changes to the data:
    variables and rows selected as above, values rounded, names kept as V-Party prints them.

Checks
  1. vparty has the columns above, 11,898 rows and dates from 1900 to 2019.
  2. Anchors: United Kingdom 2017, Conservatives 42.5% of the vote and 48.9% of the seats; Labour 40.0%.
  3. Every position lies on its scale and every interval contains its point estimate (to 0.01).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import tempfile
import urllib.request
from pathlib import Path

import pyreadr

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "365projects" / "102" / "data.js"
URL = "https://raw.githubusercontent.com/vdeminstitute/vdemdata/master/data/vparty.RData"
COLS = ["country_name", "v2paenname", "historical_date", "year", "v2pavote", "v2paseatshare",
        "v2pariglef_osp", "v2pariglef_osp_codelow", "v2pariglef_osp_codehigh",
        "v2paimmig_osp", "v2paimmig_osp_codelow", "v2paimmig_osp_codehigh"]


def fail(msg: str) -> None:
    raise SystemExit(f"CHECK FAILED: {msg}")


def fetch(cache: Path) -> Path:
    path = cache / "vparty.RData"
    if not path.exists():
        with urllib.request.urlopen(urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"}), timeout=600) as r:
            path.write_bytes(r.read())
        path.with_suffix(".date").write_text(dt.date.today().isoformat(), encoding="utf-8")
    return path


def num(v, d):
    return None if v is None or (isinstance(v, float) and math.isnan(v)) else round(float(v), d)


def build(cache: Path) -> dict:
    df = pyreadr.read_r(fetch(cache))["vparty"]
    missing = [c for c in COLS if c not in df.columns]
    if missing:
        fail(f"columns missing: {missing}")
    if len(df) != 11898 or df.year.min() != 1900 or df.year.max() != 2019:
        fail(f"{len(df)} rows, years {df.year.min()} to {df.year.max()}")
    uk = df[(df.country_name == "United Kingdom") & (df.year == 2017)].set_index("v2paenname")
    if (uk.loc["Conservatives", "v2pavote"], uk.loc["Conservatives", "v2paseatshare"], uk.loc["Labour", "v2pavote"]) != (42.5, 48.9, 40.0):
        fail("United Kingdom 2017 anchors")
    df = df[(df.year >= 1970) & (df.v2pavote > 0)][COLS].copy()
    df["date"] = df.historical_date.astype(str).str[:10]
    countries = []
    for country, g in df.groupby("country_name"):
        elections, names = [], {}
        for date, h in g.groupby("date"):
            coded = h[h.v2pariglef_osp.notna()]
            if len(coded) < 2:
                continue
            parties = []
            uncoded = h[h.v2pariglef_osp.isna()]
            for r in coded.sort_values(["v2pavote", "v2paenname"], ascending=[False, True]).itertuples(index=False):
                row = [str(r.v2paenname), num(r.v2pavote, 1), num(r.v2paseatshare, 1),
                       num(r.v2pariglef_osp, 3), num(r.v2pariglef_osp_codelow, 3), num(r.v2pariglef_osp_codehigh, 3),
                       num(r.v2paimmig_osp, 3), num(r.v2paimmig_osp_codelow, 3), num(r.v2paimmig_osp_codehigh, 3)]
                for k, top in ((3, 6), (6, 4)):
                    p, lo, hi = row[k], row[k + 1], row[k + 2]
                    if p is None:
                        continue
                    if not (0 <= p <= top) or (lo is not None and not lo - 0.01 <= p <= hi + 0.01):
                        fail(f"{country} {date} {row[0]}: position {p} interval {lo} to {hi}")
                # Each interval is kept as its half-width, the standard deviation the page draws from.
                sd = lambda lo, hi: None if lo is None or hi is None else round((hi - lo) / 2, 2)
                if row[0] not in names:
                    names[row[0]] = len(names)
                parties.append([names[row[0]]] + row[1:4] + [sd(row[4], row[5]), row[6], sd(row[7], row[8])])
            elections.append({"date": date, "uncoded": [int(len(uncoded)), num(uncoded.v2pavote.sum(), 1)], "parties": parties})
        if len(elections) >= 3:
            countries.append({"name": str(country), "names": list(names), "elections": elections})
    stamp = cache / "vparty.date"
    return {"retrieved": stamp.read_text(encoding="utf-8").strip() if stamp.exists() else dt.date.today().isoformat(),
            "fields": ["name", "vote", "seat", "econ", "econSd", "immig", "immigSd"], "note": "name is an index into the country's names list",
            "countries": countries}


def module_text(data: dict) -> str:
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return ("// Generated by scripts/data/polarisation_positions.py. Do not edit by hand.\n"
            "// Party positions, vote and seat shares 1970-2019 from V-Party v2 (Lindberg et al. 2022, V-Dem Institute), as\n"
            "// distributed in the V-Dem Institute's R package vdemdata under the GNU General Public License v3 (GPL-3);\n"
            "// this selection is shared under GPL-3 (https://www.gnu.org/licenses/gpl-3.0.html) and is made by\n"
            "// scripts/data/polarisation_positions.py. Changes: rows and variables selected, values rounded.\n"
            f"// Retrieved {data['retrieved']}.\n"
            f"export const VPARTY = {body};\n")


def write(data: dict) -> None:
    text = module_text(data)
    if OUT.exists():
        current = OUT.read_text(encoding="utf-8")
        old = json.loads(current.split("export const VPARTY = ", 1)[1].rstrip().rstrip(";"))
        # Leave the file alone when only the retrieval date would change (header and data otherwise identical).
        if old.get("retrieved") and module_text(dict(data, retrieved=old["retrieved"])) == current:
            print("Nothing but the retrieval date would change; data.js left alone.")
            return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"Wrote {OUT} ({len(text.encode('utf-8')) / 1024:.0f} KB), {len(data['countries'])} countries")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path)
    args = ap.parse_args()
    cache = args.cache or Path(tempfile.mkdtemp(prefix="vparty-"))
    cache.mkdir(parents=True, exist_ok=True)
    write(build(cache))


if __name__ == "__main__":
    main()
