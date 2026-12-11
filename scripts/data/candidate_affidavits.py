"""Build 365projects/111/data.js: candidates' declared assets and pending criminal charges, with how each candidate
finished, for Indian state assembly elections from 2008 to 2017, used by project 111 (Candidate Wealth and Winning).

    python scripts/data/candidate_affidavits.py                 download afresh and rewrite the snapshot
    python scripts/data/candidate_affidavits.py --cache DIR     keep the downloads in DIR; a second run with the same
                                                                DIR rebuilds the same file without the network

Needs pandas (to read the Stata files). The module is written only after every check below has passed, and it is
left alone when nothing but the retrieval date would change.

Source (downloaded into --cache, never committed)
  The SHRUG (Socioeconomic High-resolution Rural-Urban Geographic Platform for India), Development Data Lab,
  "Elections" module, deposited on Harvard Dataverse as https://doi.org/10.7910/DVN/DPESAK (version 5.0):
    * affidavits_clean.dta: "Data on political candidate characteristics (chiefly, assets and criminal charges) from
      affidavits filed with the Electoral Commission of India from 2003-2017" (SHRUG documentation, "ADR Candidate
      Affidavits"). Variables used: sh_cand_id (links to the results), year, bye_election, assets ("Candidate total
      assets from affidavit"), num_crim ("Number of open charges listed on affidavit"), source. The documentation:
      "These were hand-entered from scanned PDFs by the Association for Democratic Reform (ADR) and re-entered by
      Prakash et al. (2019) for winners and runners-up from 2004 to 2007."
    * trivedi_candidates_clean.dta and trivedi_elections_clean.dta: election results compiled by the Trivedi Centre
      for Political Data, Ashoka University (Jensenius and Verniers 2017) from the Election Commission of India's
      reports: every candidate's party, votes and finishing position, and each constituency's reservation status.
  Terms. The SHRUG documentation's "License and Terms of Use" page (docs.devdatalab.org, read 2 December 2026): "The
  SHRUG is made available for non-commercial use under the Creative Commons Attribution-NonCommercial-ShareAlike 4.0
  International (CC BY-NC-SA 4.0) license. You may use, share, and adapt the SHRUG for non-commercial purposes
  subject to the terms of that license, including attribution and share-alike requirements." The Dataverse record
  itself lists "CC0 1.0"; the stricter of the two, CC BY-NC-SA 4.0, is followed here, so this derived module is
  shared under CC BY-NC-SA 4.0 as well. The site is non-commercial. ADR's own website terms
  (adrindia.org/content/adr-terms-use) do not allow redistribution of material from its site or automated
  collection, so nothing is taken from ADR's or MyNeta's sites; the figures come only from the SHRUG release.
  Attribution asked for by SHRUG: Asher, Lunt, Matsuura and Novosad (2021), World Bank Economic Review 35(4),
  845-871; for the results, Jensenius and Verniers (2017); for the affidavits, Prakash, Rockmore and Uppal (2019).
  How it is fetched: file ids and MD5 checksums come from the Dataverse API (dataverse.harvard.edu). Single-file
  downloads redirect to Amazon S3, which the network this was built on does not reach, so the files are taken
  through Dataverse's own zip endpoint (/api/access/datafiles/<id>?format=original) and accepted only if their MD5
  equals the checksum the API publishes.

What is kept
  * General (not bye-) elections to state assemblies held from 2008 to 2017 for which the affidavit file has full
    candidate lists. Elections before 2008 are left out because for 2004 to 2007 the file holds mostly winners and
    runners-up, entered by a different team that counted charges differently (the documentation says so).
  * Races won unopposed (one candidate, no votes cast) are left out, and counted per election as "unopposed".
  * "None of the above" rows in the results (from late 2013) are dropped and every candidate's finishing position is
    recounted among real candidates.
  * Each candidate with an affidavit record linked to the results (sh_cand_id): declared total assets, the number of
    open (pending) criminal charges declared, party, and finishing group (won, second, third, fourth or lower). A
    record whose sh_cand_id appears twice is dropped (both copies).
  * For each constituency race: reservation status (general, SC, ST, or Sikkim's Bhutia-Lepcha seats), the number of
    candidates (from the results, excluding "None of the above"), the effective number of candidates computed here
    from the votes as 1 / sum of squared vote shares among real candidates (Laakso and Taagepera's index, with each
    candidate counted separately), and the party that won the same constituency at the state's previous general election when
    both elections fall in the same delimitation period as the results code it (delimid: 1973-2007, or 2008 on);
    otherwise none is given. The code is by period, so a first election after 2008 is treated as having no
    comparable previous result even in a state whose boundaries did not change then.
  * Coverage. The affidavit file does not hold every candidate: it has about 83% of winners and runners-up and about
    60% of other candidates. For each election the module records, per finishing group, how many candidates the
    results list and how many have an affidavit record, so the page can weight the records back to the official
    counts. Elections where the file covers fewer than half the candidates or fewer than 70% of the winners are left
    out, and listed.
  * Parties: each party that won at least one seat, or has at least 5 candidates in the records, keeps its own code
    (as the results give it); the rest are pooled as "Other parties"; independents are "Independent". Where that
    leaves more than 62 parties (the packing holds 62), the 5 is raised one at a time until it does not, and the
    value used is stored as minRecords. For each kept party the
    seats it won and the candidates it fielded, from the results, are recorded.
  * State names follow the results, written in title case, except that Orissa, Pondicherry and Jammu Kashmir are
    written with their current official names (Odisha, Puducherry, Jammu and Kashmir).

Packing (to keep the module small). Each election's races are one string of base-64 characters
(A-Z, a-z, 0-9, +, /). A race is a 6-character header followed by 4 characters per candidate with a record.
  Header, 36 bits: type (2 bits: 0 general, 1 SC, 2 ST, 3 BL) | candidates standing (7 bits, at most 127) |
  effective number of candidates x 20, rounded (8 bits, at most 255) | previous winner's party (7 bits: index into the
  election's party list, 127 for none) | number of candidate records that follow (12 bits).
  Candidate, 24 bits: assets code (11 bits) | open charges (5 bits, 31 means 31 or more) | party index (6 bits) |
  finishing group (2 bits: 0 won, 1 second, 2 third, 3 fourth or lower).
  Assets code: 0 for declared assets below Rs 1,000 (including none); otherwise 1 + round((log10(assets) - 3) / 7.5 x
  2046), so codes 1 to 2047 cover Rs 1,000 to Rs 3.16e10 in steps of 0.85% (half a step, 0.43%, is the largest
  rounding error).

Checks, run on every build (any failure stops the script with the reason)
  1. The MD5 of every file equals the checksum the Dataverse API publishes.
  2. Every kept race has exactly one winner in the results; positions among real candidates run 1, 2, 3, ...
  3. Every packed field fits its bits; decoding the packed strings gives back every stored value; the asset rounding
     error is below 0.43%.
  4. Anchors from the official results (Election Commission of India, through the Trivedi Centre's data): Uttar
     Pradesh 2012, 403 seats, Samajwadi Party (SP) 224; Delhi 2015, Aam Aadmi Party (coded AAAP in the results) 67 of 70; Bihar 2015, RJD
     80, JD(U) 71, BJP 53.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import io
import json
import math
import ssl
import tempfile
import urllib.request
import zipfile
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "365projects" / "111" / "data.js"
UA = {"User-Agent": "Mozilla/5.0"}  # anonymous: no name or address goes with any request
DV = "https://dataverse.harvard.edu"
DOI = "doi:10.7910/DVN/DPESAK"
WANT = {"affidavits_clean.tab": "affidavits_clean.dta", "trivedi_elections_clean.tab": "trivedi_elections_clean.dta",
        "trivedi_candidates_clean.dta": "trivedi_candidates_clean.dta"}
B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
TYPES = ["GEN", "SC", "ST", "BL"]
NAMES = {"Orissa": "Odisha", "Pondicherry": "Puducherry", "Jammu Kashmir": "Jammu and Kashmir"}
MIN_COVER, MIN_WINNERS = 0.5, 0.7


def fail(msg: str) -> None:
    raise SystemExit(f"CHECK FAILED: {msg}")


def get(url: str, timeout: int = 600) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout, context=ssl.create_default_context()) as r:
        return r.read()


def retrieved(path: Path) -> str:
    stamp = path.with_suffix(path.suffix + ".date")
    if not stamp.exists():
        stamp.write_text(dt.date.today().isoformat(), encoding="utf-8")
    return stamp.read_text(encoding="utf-8").strip()


def fetch(cache: Path) -> str:
    meta_path = cache / "shrug_meta.json"
    if not meta_path.exists():
        meta_path.write_bytes(get(f"{DV}/api/datasets/:persistentId/?persistentId={DOI}"))
    meta = json.loads(meta_path.read_text(encoding="utf-8"))["data"]["latestVersion"]
    files = {f["dataFile"]["filename"]: f["dataFile"] for f in meta["files"]}
    for name, local in WANT.items():
        if name not in files:
            fail(f"the Dataverse record no longer lists {name}")
        path = cache / local
        if not path.exists():
            body = get(f"{DV}/api/access/datafiles/{files[name]['id']}?format=original", timeout=3600)
            with zipfile.ZipFile(io.BytesIO(body)) as z:
                path.write_bytes(z.read(local))
        got = hashlib.md5(path.read_bytes()).hexdigest()
        if got != files[name]["md5"]:
            fail(f"{local}: MD5 {got}, but Dataverse publishes {files[name]['md5']}")
    return retrieved(meta_path)


def asset_code(x: float) -> int:
    if not (x >= 1000):
        return 0
    return max(1, min(2047, 1 + round((math.log10(x) - 3) / 7.5 * 2046)))


def asset_value(code: int) -> float:
    return 0.0 if code == 0 else 10 ** (3 + (code - 1) * 7.5 / 2046)


def pack(value: int, chars: int) -> str:
    if value < 0 or value >= 64 ** chars:
        fail(f"value {value} does not fit {chars} characters")
    return "".join(B64[(value >> (6 * (chars - 1 - k))) & 63] for k in range(chars))


def title(s: str) -> str:
    t = " ".join(w.capitalize() for w in s.split())
    return NAMES.get(t, t)


def build(cache: Path) -> dict:
    date = fetch(cache)
    tc = pd.read_stata(cache / "trivedi_candidates_clean.dta", columns=[
        "sh_election_id", "sh_cand_id", "pc01_state_id", "year", "bye_election", "position", "cand_name", "party", "votes",
        "assembly_no", "delimid", "eci_state_name"])
    te = pd.read_stata(cache / "trivedi_elections_clean.dta", columns=["sh_election_id", "year", "bye_election", "constituency_type", "enop", "delimid", "assembly_no", "pc01_state_id"])
    af = pd.read_stata(cache / "affidavits_clean.dta", columns=["sh_cand_id", "year", "bye_election", "assets", "num_crim", "source"])

    tc = tc[tc.bye_election == 0].copy()
    te = te[te.bye_election == 0].copy()
    tc["nota"] = tc.cand_name.str.upper().str.contains("NONE OF THE ABOVE") | (tc.party.str.upper() == "NOTA")
    tc = tc[~tc.nota].copy()
    # Recount positions among real candidates, by the published rank (votes break no ties differently).
    tc = tc.sort_values(["sh_election_id", "position"])
    tc["pos"] = tc.groupby("sh_election_id").cumcount() + 1
    tc["n"] = tc.groupby("sh_election_id").pos.transform("size")
    tc["state_ac"] = tc.sh_election_id.str.split("-").str[2]
    te["ac"] = te.sh_election_id.str.split("-").str[2]

    # Previous general election in the same state, and whether it used the same boundaries.
    gens = tc.groupby(["pc01_state_id", "assembly_no"]).agg(year=("year", "min"), delimid=("delimid", "first")).reset_index()
    winners = tc[tc.pos == 1][["pc01_state_id", "assembly_no", "state_ac", "party"]]

    af = af[(af.year >= 2008) & (af.year <= 2017) & (af.bye_election == 0) & (af.sh_cand_id != "")]
    dup = af.sh_cand_id.duplicated(keep=False)
    dropped_dups = int(dup.sum())
    af = af[~dup].set_index("sh_cand_id")

    elections, excluded = [], []
    for (st, ano), g in tc[(tc.year >= 2008) & (tc.year <= 2017)].groupby(["pc01_state_id", "assembly_no"]):
        year = int(g.year.min())
        name = title(g.eci_state_name.iloc[0])
        races = g.groupby("sh_election_id")
        # 2. One winner per race; positions 1..n.
        for rid, r in races:
            if (r.pos == 1).sum() != 1 or list(r.pos) != list(range(1, len(r) + 1)):
                fail(f"race {rid}: positions {list(r.pos)}")
        rec = g[g.sh_cand_id.isin(af.index)]
        seats = g.sh_election_id.nunique()
        cover, won = len(rec) / len(g), (rec.pos == 1).sum() / seats
        if cover < MIN_COVER or won < MIN_WINNERS:
            excluded.append([name, year, round(cover, 3), round(float(won), 3)])
            continue
        prev = gens[(gens.pc01_state_id == st) & (gens.assembly_no < ano)].sort_values("assembly_no")
        same = len(prev) > 0 and int(prev.iloc[-1].delimid) == int(g.delimid.iloc[0])
        prev_win = {}
        if same:
            pw = winners[(winners.pc01_state_id == st) & (winners.assembly_no == prev.iloc[-1].assembly_no)]
            prev_win = dict(zip(pw.state_ac, pw.party))
        # Parties.
        rec_party = rec.party.value_counts()
        seat_party = g[g.pos == 1].party.value_counts()
        stood = g.party.value_counts()
        for min_rec in range(5, 200):
            keep = sorted([p for p in stood.index if p != "IND" and (rec_party.get(p, 0) >= min_rec or seat_party.get(p, 0) >= 1)],
                          key=lambda p: (-seat_party.get(p, 0), -stood.get(p, 0), p))
            if len(keep) <= 62:
                break
        else:
            fail(f"{name} {year}: more than 62 parties won seats")
        pidx = {p: i for i, p in enumerate(keep)}
        party_of = lambda p: 63 if p == "IND" else pidx.get(p, 62)
        parties = [[p, int(seat_party.get(p, 0)), int(stood.get(p, 0))] for p in keep]
        other = [p for p in stood.index if p != "IND" and p not in pidx]
        parties_other = [int(sum(seat_party.get(p, 0) for p in other)), int(sum(stood.get(p, 0) for p in other))]
        parties_ind = [int(seat_party.get("IND", 0)), int(stood.get("IND", 0))]

        groups_all, groups_rec = [0, 0, 0, 0], [0, 0, 0, 0]
        ete = te.set_index("sh_election_id")
        out = []
        unopposed = 0
        for rid, r in races:
            if len(r) == 1:
                unopposed += 1  # elected unopposed: no contest to win or lose
                continue
            e = ete.loc[rid]
            ctype = TYPES.index(e.constituency_type) if e.constituency_type in TYPES else None
            if ctype is None:
                fail(f"race {rid}: reservation type {e.constituency_type!r}")
            v = r.votes.astype(float)
            if not (v.sum() > 0) or v.isna().any():
                fail(f"race {rid}: votes missing")
            enop = 1 / float(((v / v.sum()) ** 2).sum())
            pp = prev_win.get(r.state_ac.iloc[0])
            prev_code = 127 if pp is None else party_of(pp) if party_of(pp) < 62 else 127
            cands = []
            for c in r.itertuples():
                grp = min(3, c.pos - 1)
                groups_all[grp] += 1
                if c.sh_cand_id not in af.index:
                    continue
                a = af.loc[c.sh_cand_id]
                if pd.isna(a.assets) or pd.isna(a.num_crim):
                    continue
                groups_rec[grp] += 1
                code = asset_code(float(a.assets))
                if code and abs(asset_value(code) / float(a.assets) - 1) > 0.0043:
                    fail(f"asset rounding too coarse for {a.assets}")
                crim = int(min(31, a.num_crim))
                cands.append((code << 13) | (crim << 8) | (party_of(c.party) << 2) | grp)
            header = (ctype << 22) | (min(127, len(r)) << 15) | (min(255, round(enop * 20)) << 7) | prev_code
            out.append(pack(header, 4) + pack(len(cands), 2) + "".join(pack(v, 4) for v in cands))
        elections.append({
            "id": f"{st}-{int(ano):02d}", "state": name, "year": year, "seats": seats, "unopposed": unopposed, "prevSame": bool(same), "minRecords": min_rec,
            "parties": parties, "other": parties_other, "independent": parties_ind,
            "groupsAll": groups_all, "groupsRec": groups_rec, "races": "".join(out),
        })

    # 4. Anchors.
    def seats_of(state, year, party):
        e = next(x for x in elections if x["state"] == state and x["year"] == year)
        return e["seats"], next((p[1] for p in e["parties"] if p[0] == party), None)
    if seats_of("Uttar Pradesh", 2012, "SP") != (403, 224):
        fail(f"Uttar Pradesh 2012: {seats_of('Uttar Pradesh', 2012, 'SP')}")
    if seats_of("Delhi", 2015, "AAAP") != (70, 67):
        fail("Delhi 2015 anchor")
    if [seats_of("Bihar", 2015, p)[1] for p in ("RJD", "JD(U)", "BJP")] != [80, 71, 53]:
        fail("Bihar 2015 anchors")
    elections.sort(key=lambda e: (e["state"], e["year"]))
    return {"retrieved": date, "droppedDuplicates": dropped_dups, "excluded": sorted(excluded), "elections": elections}


def decode_check(data: dict) -> None:
    """3. Decode every packed string and compare the record counts with the stored group counts."""
    for e in data["elections"]:
        s, i, recs = e["races"], 0, [0, 0, 0, 0]
        val = lambda a, b: sum(B64.index(ch) << (6 * (b - a - 1 - k)) for k, ch in enumerate(s[a:b]))
        while i < len(s):
            n = val(i + 4, i + 6)
            i += 6
            for _ in range(n):
                recs[val(i, i + 4) & 3] += 1
                i += 4
        if recs != e["groupsRec"]:
            fail(f"{e['state']} {e['year']}: decoded groups {recs} != {e['groupsRec']}")


def write(data: dict) -> None:
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    text = ("// Generated by scripts/data/candidate_affidavits.py. Do not edit by hand.\n"
            "// Declared assets and open criminal charges from candidates' affidavits, with results, for Indian state assembly elections 2008-2017.\n"
            "// Source: the SHRUG, Development Data Lab (Elections module: ADR affidavits as compiled by Prakash, Rockmore and Uppal; results from the\n"
            "// Trivedi Centre for Political Data). Licence: CC BY-NC-SA 4.0 (https://creativecommons.org/licenses/by-nc-sa/4.0/); this derived file is\n"
            "// shared under the same licence. Changes: see the script's docstring (election selection, packing, rounding of assets to within 0.43%).\n"
            f"// Retrieved {data['retrieved']}. Packing described in the script.\n"
            f"export const AFF = {body};\n")
    if OUT.exists():
        old = json.loads(OUT.read_text(encoding="utf-8").split("export const AFF = ", 1)[1].rstrip().rstrip(";"))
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
    cache = args.cache or Path(tempfile.mkdtemp(prefix="affidavits-"))
    cache.mkdir(parents=True, exist_ok=True)
    data = build(cache)
    decode_check(data)
    print(len(data["elections"]), "elections kept;", len(data["excluded"]), "left out:", data["excluded"])
    print(sum(sum(e["groupsRec"]) for e in data["elections"]), "candidate records;", data["droppedDuplicates"], "duplicate records dropped")
    write(data)


if __name__ == "__main__":
    main()
