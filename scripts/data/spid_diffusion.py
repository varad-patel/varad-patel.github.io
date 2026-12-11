"""Build 365projects/113/data.js: the year each US state first adopted each of 724 policies, and which states border
which, for project 113 (Policy Diffusion Curves).

    python scripts/data/spid_diffusion.py                 download afresh and rewrite the snapshot
    python scripts/data/spid_diffusion.py --cache DIR     keep the downloads in DIR; a second run with the same DIR
                                                          rebuilds the same file without touching the network

Needs pandas (to read the Stata files). The module is written only after every check below has passed, and it is
left alone when nothing but the retrieval date would change.

Sources (downloaded into --cache, never committed)
  1. Boehmke, Frederick J.; Mark Brockway; Bruce A. Desmarais; Jeffrey J. Harden; Scott LaCombe; Fridolin Linder; and
     Hanna Wallach. "State Policy Innovation and Diffusion (SPID) Database v1.2", Harvard Dataverse,
     https://doi.org/10.7910/DVN/CVYSR7 (version 6.0, released 12 July 2021). Files: SPID_v1.2.dta (one row per
     state and policy: the year of the state's first adoption), SPID_v1.2_policies.dta (one row per policy: source,
     description, topic, first and last year, number of adopters) and SPID_v1.2_Documentation.pdf. Terms: the
     Dataverse record gives the licence as "CC0 1.0" (https://creativecommons.org/publicdomain/zero/1.0/), read
     2 December 2026. The database is described in Boehmke et al. (2020), "SPID: A New Database for Inferring Public
     Policy Innovativeness and Diffusion Networks", Policy Studies Journal 48(2), 517-545.
     How it is fetched: the dataset's metadata (file ids and MD5 checksums) comes from the Dataverse API at
     dataverse.harvard.edu. Single-file downloads from Dataverse redirect to Amazon S3, which the network this was
     built on does not reach, so the files are taken through Dataverse's own zip endpoint
     (/api/access/datafiles/<ids>?format=original) and each one is accepted only if its MD5 equals the checksum the
     API publishes.
  2. US Census Bureau, "2026 County Adjacency File" (county_adjacency2026.txt,
     https://www2.census.gov/geo/docs/reference/county_adjacency/), pipe-delimited: each county, each neighbouring
     county and the length in metres of their shared boundary. The Bureau's notes (census.gov, "County Adjacency
     File", read 2 December 2026): "Counties are considered adjacent if they share an edge or have a point-to-point
     connection"; a point-to-point connection has a shared length of zero; a boundary may "fall within a body of
     water" and such counties are listed as neighbours. Terms: works of the US government are not subject to
     copyright (17 U.S.C. 105).

What is kept
  * Every policy in SPID v1.2 (724), with its id, description, source and Policy Agendas Project major topic, and
    every recorded adoption (17,823) as a pair of state number and year. A state with no row for a policy is a state
    with no recorded adoption; SPID does not say until when each source looked, so "no adoption" means "none recorded
    by the source".
  * The 50 states, in alphabetical order of name, with their postal codes.
  * Neighbours: two states are neighbours when the adjacency file lists at least one pair of their counties with a
    shared boundary of positive length. This counts boundaries that run through water, as the Bureau does, and leaves
    out the two Four Corners point contacts (Arizona-Colorado, New Mexico-Utah). The District of Columbia and the
    territories are dropped; Alaska and Hawaii have no neighbours.
  * Sources: the short name SPID uses for each source, with the reference given in SPID's documentation where it
    gives one. The documentation says the Walker (1969) policies exclude Alaska and Hawaii completely; this is checked
    and recorded so the page can leave those two states out of such a policy's denominator.

Changes made to the data (noted on the page): SPID's state names are replaced by state numbers; nothing else is
changed. The neighbour list is derived from the Census file as described above.

Checks, run on every build (any failure stops the script with the reason)
  1. The MD5 of every Dataverse file equals the checksum the API publishes, and the Dataverse record's licence is
     still CC0 1.0.
  2. 724 policies and 17,823 adoptions (the documentation's own figures); 50 states; no state adopts a policy twice;
     for every policy adopt_count equals its number of rows and first_year and last_year equal the earliest and
     latest year among them; every year lies in 1691 to 2017 (the documentation's range).
  3. No Walker policy records an adoption by Alaska or Hawaii.
  4. Anchors from the sources: the lottery policy "gambling_lottery_adoptio" has 44 adopters, first New Hampshire in
     1964, last Wyoming in 2013; "aboldeapen" records Alaska in 1957 and Maine in 1887.
  5. Neighbours: the relation is symmetric; Missouri and Tennessee have eight neighbours each (the most of any state),
     Maine has one (New Hampshire), Alaska and Hawaii none; Arizona-Colorado and New Mexico-Utah are not neighbours.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import ssl
import tempfile
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "365projects" / "113" / "data.js"
UA = {"User-Agent": "Mozilla/5.0"}  # anonymous: no name or address goes with any request
DOI = "doi:10.7910/DVN/CVYSR7"
DV = "https://dataverse.harvard.edu"
WANT = ["SPID_v1.2.tab", "SPID_v1.2_policies.tab", "SPID_v1.2_Documentation.pdf"]
ADJ_URL = "https://www2.census.gov/geo/docs/reference/county_adjacency/county_adjacency2026.txt"

POSTAL = {
    "Alabama": "AL", "Alaska": "AK", "Arizona": "AZ", "Arkansas": "AR", "California": "CA", "Colorado": "CO",
    "Connecticut": "CT", "Delaware": "DE", "Florida": "FL", "Georgia": "GA", "Hawaii": "HI", "Idaho": "ID",
    "Illinois": "IL", "Indiana": "IN", "Iowa": "IA", "Kansas": "KS", "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME",
    "Maryland": "MD", "Massachusetts": "MA", "Michigan": "MI", "Minnesota": "MN", "Mississippi": "MS", "Missouri": "MO",
    "Montana": "MT", "Nebraska": "NE", "Nevada": "NV", "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM",
    "New York": "NY", "North Carolina": "NC", "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK", "Oregon": "OR",
    "Pennsylvania": "PA", "Rhode Island": "RI", "South Carolina": "SC", "South Dakota": "SD", "Tennessee": "TN",
    "Texas": "TX", "Utah": "UT", "Vermont": "VT", "Virginia": "VA", "Washington": "WA", "West Virginia": "WV",
    "Wisconsin": "WI", "Wyoming": "WY",
}
# State FIPS codes, for reading the Census file (Census Bureau, state-geocodes).
FIPS = {
    "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA", "08": "CO", "09": "CT", "10": "DE", "12": "FL",
    "13": "GA", "15": "HI", "16": "ID", "17": "IL", "18": "IN", "19": "IA", "20": "KS", "21": "KY", "22": "LA", "23": "ME",
    "24": "MD", "25": "MA", "26": "MI", "27": "MN", "28": "MS", "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH",
    "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND", "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI",
    "45": "SC", "46": "SD", "47": "TN", "48": "TX", "49": "UT", "50": "VT", "51": "VA", "53": "WA", "54": "WV", "55": "WI",
    "56": "WY",
}

# The reference for each SPID source name, as SPID v1.2's documentation gives it (its bibliography and source notes).
# Sources without a full reference there are described in words only.
SOURCES = {
    "Biggers": "Biggers, D., and Hanmer, M. (2017). Understanding the adoption of voter identification laws in the American states. American Politics Research, 45(4), 560-588.",
    "Boehmke-Skinner": "Boehmke, F., and Skinner, P. (2012). State policy innovativeness revisited. State Politics and Policy Quarterly, 12(3), 303-329.",
    "Boushey": "Boushey, G. (2016). Targeted for diffusion? How the use and acceptance of stereotypes shape the diffusion of criminal justice policy innovations in the American states. American Political Science Review, 110(1), 198-214.",
    "Caughey-Warshaw": "Caughey, D., and Warshaw, C. (2016). The dynamics of state policy liberalism, 1936-2014. American Journal of Political Science, 60(4), 899-913.",
    "Curran": "Curran, F. C. (2015). Expanding downward: innovation, diffusion, and state policy adoptions of universal preschool. Education Policy Analysis Archives, 23.",
    "Doyle": "Doyle, W. (2006). Adoption of merit-based student grant programs: an event history analysis. Educational Evaluation and Policy Analysis, 28(3), 259-285.",
    "Gray Et Al": "Gray, V., Lowery, D., Monogan, J., and Godwin, E. (2010). Incrementing toward nowhere: universal health care coverage in the states. Publius: The Journal of Federalism, 40(1), 82-113.",
    "Karch": "Karch, A., Nicholson-Crotty, S., Woods, N., and Bowman, A. (2016). Policy diffusion and the pro-innovation bias. Political Research Quarterly, 69(1), 83-95; with national interstate compacts added by the SPID team from the National Center for Interstate Compacts database.",
    "Kreitzer": "Kreitzer, R. (2015). Politics and morality in state abortion policy. State Politics and Policy Quarterly, 15(1), 41-66.",
    "Lacy": "Lacy, A., and Tandberg, D. (2014). Rethinking policy diffusion: the interstate spread of 'finance innovations'. Research in Higher Education, 55(7), 627-649.",
    "Makse": "Makse, T., and Volden, C. (2011). The role of policy attributes in the diffusion of innovations. The Journal of Politics, 73(1), 108-124.",
    "Mallinson": "Mallinson, D. (2016). Building a better speed trap: measuring policy adoption speed in the American states. State Politics and Policy Quarterly, 16(1), 98-120.",
    "Matisoff": "Matisoff, D., and Edwards, J. (2014). Kindred spirits or intergovernmental competition? The innovation and diffusion of energy policies in the American states (1990-2008). Environmental Politics, 23(5), 795-817.",
    "Michiganstate": "Michigan State University, Institute for Public Policy and Social Research, Correlates of State Policy project.",
    "Min Hee Go": "Go, M. H. Building a safe state: hybrid diffusion of building code adoption in American states. American Review of Public Administration (cited by SPID's documentation without year or volume).",
    "Other": "Collected by the SPID research team from about 50 published studies of policy adoption; SPID's documentation does not name the study behind each policy.",
    "Sheprd": "State Health Policy Research Dataset (SHEPRD), 1980-2010, distributed by ICPSR (study 34789).",
    "Uniform Law": "Uniform Law Commission, enactment records of uniform acts (uniformlaws.org), as compiled by the SPID team.",
    "Walker": "Walker, J. L. (1969). The diffusion of innovations among the American states. American Political Science Review, 63(3), 880-899; as included in Boehmke and Skinner (2012).",
}


def fail(msg: str) -> None:
    raise SystemExit(f"CHECK FAILED: {msg}")


def get(url: str, timeout: int = 600) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout, context=ssl.create_default_context()) as r:
        return r.read()


def stamp_path(path: Path) -> Path:
    return path.with_suffix(path.suffix + ".date")


def retrieved(path: Path) -> str:
    """The date a cached download was made (written next to it the first time it is seen)."""
    stamp = stamp_path(path)
    if not stamp.exists():
        stamp.write_text(dt.date.today().isoformat(), encoding="utf-8")
    return stamp.read_text(encoding="utf-8").strip()


def fetch_dataverse(cache: Path) -> tuple[dict, str]:
    meta_path = cache / "spid_meta.json"
    if not meta_path.exists():
        meta_path.write_bytes(get(f"{DV}/api/datasets/:persistentId/?persistentId={DOI}"))
    meta = json.loads(meta_path.read_text(encoding="utf-8"))["data"]["latestVersion"]
    if meta.get("license", {}).get("name") != "CC0 1.0":
        fail(f"the Dataverse licence is now {meta.get('license')}, not CC0 1.0")
    files = {}
    for f in meta["files"]:
        df = f["dataFile"]
        if df["filename"] in WANT:
            files[df["filename"]] = {"id": df["id"], "md5": df["md5"], "name": df.get("originalFileName") or df["filename"]}
    if set(files) != set(WANT):
        fail(f"the Dataverse record no longer lists {set(WANT) - set(files)}")
    missing = [v for v in files.values() if not (cache / v["name"]).exists()]
    if missing:
        ids = ",".join(str(v["id"]) for v in missing)
        body = get(f"{DV}/api/access/datafiles/{ids}?format=original", timeout=1800)
        with zipfile.ZipFile(io.BytesIO(body)) as z:
            for v in missing:
                (cache / v["name"]).write_bytes(z.read(v["name"]))
    for v in files.values():
        got = hashlib.md5((cache / v["name"]).read_bytes()).hexdigest()
        if got != v["md5"]:
            fail(f"{v['name']}: MD5 {got}, but Dataverse publishes {v['md5']}")
    return files, retrieved(meta_path)


def fetch_adjacency(cache: Path) -> tuple[Path, str]:
    path = cache / "county_adjacency2026.txt"
    if not path.exists():
        body = get(ADJ_URL)
        if body[:15].lower().startswith((b"<!doctype html", b"<html")):
            fail("the Census server sent a web page, not the adjacency file")
        path.write_bytes(body)
    return path, retrieved(path)


def neighbours(path: Path, codes: list[str]) -> list[list[int]]:
    rows = list(csv.reader(io.StringIO(path.read_text(encoding="latin-1")), delimiter="|"))
    if rows[0][:5] != ["County Name", "County GEOID", "Neighbor Name", "Neighbor GEOID", "Length"]:
        fail(f"unexpected columns in the adjacency file: {rows[0]}")
    shared: dict[tuple[str, str], float] = defaultdict(float)
    for r in rows[1:]:
        if len(r) < 5 or not r[1] or not r[3]:
            continue  # counties with no neighbour (Hawaii, some islands) have empty neighbour columns
        a, b = FIPS.get(r[1][:2]), FIPS.get(r[3][:2])
        if a and b and a != b:
            shared[tuple(sorted((a, b)))] += float(r[4] or 0)
    index = {c: i for i, c in enumerate(codes)}
    out = [[] for _ in codes]
    for (a, b), length in shared.items():
        if length > 0:
            out[index[a]].append(index[b])
            out[index[b]].append(index[a])
    return [sorted(x) for x in out]


def build(cache: Path) -> dict:
    files, spid_date = fetch_dataverse(cache)
    adj_path, adj_date = fetch_adjacency(cache)
    d = pd.read_stata(cache / files["SPID_v1.2.tab"]["name"])
    p = pd.read_stata(cache / files["SPID_v1.2_policies.tab"]["name"])

    # 2. Counts and consistency.
    if len(p) != 724 or len(d) != 17823:
        fail(f"{len(p)} policies and {len(d)} adoptions, expected 724 and 17,823")
    names = sorted(d.statenam.unique())
    if len(names) != 50 or set(names) != set(POSTAL):
        fail(f"unexpected states: {set(names) ^ set(POSTAL)}")
    if d.duplicated(["policy", "statenam"]).any():
        fail("a state adopts a policy twice")
    if d.adopt_year.min() < 1691 or d.adopt_year.max() > 2017:
        fail(f"years run {d.adopt_year.min()} to {d.adopt_year.max()}")
    g = d.groupby("policy").adopt_year.agg(["size", "min", "max"])
    chk = p.set_index("policy").join(g)
    bad = chk[(chk["size"] != chk.adopt_count) | (chk["min"] != chk.first_year) | (chk["max"] != chk.last_year)]
    if len(bad):
        fail(f"policy table disagrees with the adoptions for {list(bad.index[:5])}")
    unknown = set(p.source) - set(SOURCES)
    if unknown:
        fail(f"sources without a reference here: {unknown}")

    # 3. Walker excludes Alaska and Hawaii.
    walker = set(p[p.source == "Walker"].policy)
    if d[d.policy.isin(walker) & d.statenam.isin(["Alaska", "Hawaii"])].shape[0]:
        fail("a Walker policy records Alaska or Hawaii")

    # 4. Anchors.
    lot = d[d.policy == "gambling_lottery_adoptio"].sort_values("adopt_year")
    if len(lot) != 44 or (lot.iloc[0].statenam, lot.iloc[0].adopt_year) != ("New Hampshire", 1964) or (lot.iloc[-1].statenam, lot.iloc[-1].adopt_year) != ("Wyoming", 2013):
        fail("the lottery anchors no longer hold")
    ab = d[d.policy == "aboldeapen"].set_index("statenam").adopt_year
    if ab.get("Alaska") != 1957 or ab.get("Maine") != 1887:
        fail("the aboldeapen anchors no longer hold")

    codes = [POSTAL[n] for n in names]
    nb = neighbours(adj_path, codes)
    # 5. Neighbour checks.
    idx = {c: i for i, c in enumerate(codes)}
    for i, lst in enumerate(nb):
        for j in lst:
            if i not in nb[j]:
                fail(f"neighbours not symmetric: {codes[i]} {codes[j]}")
    counts = {codes[i]: len(x) for i, x in enumerate(nb)}
    if counts["MO"] != 8 or counts["TN"] != 8 or max(counts.values()) != 8:
        fail(f"Missouri {counts['MO']}, Tennessee {counts['TN']}, most {max(counts.values())}")
    if [codes[j] for j in nb[idx["ME"]]] != ["NH"] or counts["AK"] or counts["HI"]:
        fail("Maine, Alaska or Hawaii neighbours are wrong")
    if idx["CO"] in nb[idx["AZ"]] or idx["UT"] in nb[idx["NM"]]:
        fail("a Four Corners point contact was counted")

    topics = sorted(p.majortopic_str.unique())
    srcs = sorted(SOURCES)
    by_policy = {k: v.sort_values(["adopt_year", "statenam"]) for k, v in d.groupby("policy")}
    policies = []
    for r in p.sort_values("policy").itertuples():
        rows = by_policy[r.policy]
        flat = []
        for s, y in zip(rows.statenam, rows.adopt_year):
            flat += [names.index(s), int(y)]
        policies.append([r.policy, r.description.strip(), srcs.index(r.source), topics.index(r.majortopic_str), flat])
    return {
        "retrieved": max(spid_date, adj_date),
        "spid": {"name": "State Policy Innovation and Diffusion (SPID) Database v1.2", "doi": "https://doi.org/10.7910/DVN/CVYSR7",
                 "licence": "CC0 1.0", "licenceUrl": "https://creativecommons.org/publicdomain/zero/1.0/", "retrieved": spid_date},
        "census": {"name": "US Census Bureau, 2026 County Adjacency File", "url": ADJ_URL, "licence": "Public domain (17 U.S.C. 105)", "retrieved": adj_date},
        "states": [[c, n] for c, n in zip(codes, names)],
        "neighbours": nb,
        "sources": [[s, SOURCES[s], s == "Walker"] for s in srcs],
        "topics": topics,
        "policies": policies,
    }


def write(data: dict) -> None:
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    text = ("// Generated by scripts/data/spid_diffusion.py. Do not edit by hand.\n"
            "// Year of first adoption by each US state for 724 policies: SPID v1.2 (Boehmke et al.), Harvard Dataverse, CC0 1.0.\n"
            "// State neighbours from the US Census Bureau's 2026 County Adjacency File (public domain).\n"
            "// policies: [id, description, source index, topic index, [state, year, state, year, ...]]; states in alphabetical order.\n"
            f"// Retrieved {data['retrieved']}.\n"
            f"export const SPID = {body};\n")
    if OUT.exists():
        old = json.loads(OUT.read_text(encoding="utf-8").split("export const SPID = ", 1)[1].rstrip().rstrip(";"))
        strip = lambda x: {k: ({kk: vv for kk, vv in v.items() if kk != "retrieved"} if isinstance(v, dict) else v) for k, v in x.items() if k != "retrieved"}
        if strip(old) == strip(data):
            print("Nothing but the retrieval date would change; data.js left alone.")
            return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"Wrote {OUT} ({len(text.encode('utf-8')) / 1024:.0f} KB)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path)
    args = ap.parse_args()
    cache = args.cache or Path(tempfile.mkdtemp(prefix="spid-"))
    cache.mkdir(parents=True, exist_ok=True)
    data = build(cache)
    print(len(data["policies"]), "policies,", sum(len(x[4]) // 2 for x in data["policies"]), "adoptions,",
          sum(len(x) for x in data["neighbours"]) // 2, "neighbouring pairs")
    write(data)


if __name__ == "__main__":
    main()
