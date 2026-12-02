"""Build 365projects/96/data.js: US congressional districts of the 118th Congress (the maps used at the November
2022 election) for every state with two or more districts, with compactness scores and the 2022 House results.
Used by project 96 (Gerrymandering Metrics).

    python scripts/data/house_districts.py                 download afresh and rewrite the snapshot
    python scripts/data/house_districts.py --cache DIR     keep the downloads in DIR; a second run with the same DIR
                                                           rebuilds the same file without touching the network

Needs pyshp, shapely (2.1 or later, for coverage_simplify), pyproj, numpy and openpyxl. The module is written only
after every check below has passed.

Sources (downloaded into --cache, never committed)
  1. District boundaries. US Census Bureau, 2022 TIGER/Line Shapefiles, 118th Congressional Districts, one file per
     state: https://www2.census.gov/geo/tiger/TIGER2022/CD/tl_2022_SS_cd118.zip. These are the legal boundaries at
     full detail; along coasts and the Great Lakes they run out to the state's boundary in the water. Terms, from the
     files' metadata (Use Constraints, read 29 October 2026): "The TIGER/Line Shapefile products are not copyrighted
     however TIGER/Line and Census TIGER are registered trademarks of the U.S. Census Bureau. These products are free
     to use in a product or publication, however acknowledgement must be given to the U.S. Census Bureau as the
     source."
  2. The same districts as cartographic boundary files, clipped to the shoreline and generalised by the Bureau to
     1:500,000, 1:5,000,000 and 1:20,000,000: https://www2.census.gov/geo/tiger/GENZ2022/shp/cb_2022_us_cd118_RES.zip.
     Their metadata says they "are free to use in a product or publication, however acknowledgement must be given to
     the U.S. Census Bureau as the source", and also: "Cartographic boundary files should not be used for geographic
     analysis including area or perimeter calculation." They are used here only to show how much the scores move
     with resolution and with the shoreline; every score the page leads with comes from TIGER/Line.
  3. Election results. Federal Election Commission, Federal Elections 2022: Election Results for the U.S. Senate and
     the U.S. House of Representatives (federalelections2022.xlsx, sheet "8. US House Results by State"), compiled by
     the FEC from the states' official results: https://www.fec.gov/documents/5676/federalelections2022.xlsx. A work
     of the US government, not subject to copyright (17 U.S.C. 105), so in the public domain.

What is kept and how
  * States with two or more districts in the 118th Congress (44 states). At-large states have no district map and
    are left out, as are the District of Columbia and the territories.
  * Projection: the Lambert azimuthal equal-area projection on the GRS 1980 ellipsoid. Scores are computed with the
    projection centred on each district's own centroid (to 0.001 degree); the drawn map uses one projection per
    state, centred on the centroid of its districts (rounded to 0.1 degree), so that districts fit together.
    Equal-area, so areas are exact; lengths are stretched or shrunk a little away from the centre, and the script
    measures how much by comparing projected perimeters with geodesic perimeters on the ellipsoid (check 2).
  * Compactness of a district counts all its parts together (islands included): area A and perimeter P sum over
    every ring (holes add to the perimeter and subtract from the area); Polsby-Popper is 4 pi A / P^2; Reock is
    A / (area of the smallest circle containing every part); the convex-hull ratio is A / (area of the convex hull
    of every part). Computed with shapely (GEOS) on the full-detail TIGER/Line districts ("ref"), and on the three
    cartographic boundary files ("cb"), each on the district's own projection.
  * The outline drawn on the page is the TIGER/Line districts simplified together with shapely's coverage
    simplification (Visvalingam-Whyatt, keeping shared borders shared) at a tolerance of 2,000 m (roughly, triangles
    of up to 4 square kilometres are removed), then rounded to the nearest 100 m and stored as integers in units of
    100 m, each ring as a start point followed by differences. Exteriors run anticlockwise, holes clockwise. Rings
    that collapse to fewer than three distinct points after rounding are dropped (the script counts them). Scores
    of the stored outline, computed here in Python ("drawn"), let the page's own geometry code be tested against an
    independent implementation.
  * Votes: for each district, the votes of the Democratic and the Republican candidates in the general election.
    A candidate is Democratic if one of their party labels is D, DFL or DNL and Republican if one is R (labels such
    as R* or D/WF are split on "/" and stripped of "*"); write-in labels W(...) do not count. A candidate on several
    party lines (fusion, as in New York) has the FEC's combined total. Where several candidates of one party ran
    (Louisiana's open election, California's and Washington's top-two), their votes are added. Where ranked-choice
    rounds are reported (Maine's 2nd district), the last round is used. A district where one of the two parties had
    no candidate, or whose candidate is listed as "Unopposed" with no count (Florida, Louisiana), is marked
    uncontested; the page then imputes a share or counts it as recorded, as the visitor chooses.
  * The winner's party is taken from the FEC's general-election winner flag. For Indiana's 2nd district the regular
    election for the full term is used; the special election held the same day for the rest of the old term is not.
    The file gives no winner flag for that full-term race; the candidate with most votes is taken as its winner.

Checks, run on every build (any failure stops the script with the reason)
  1. Every state file has the expected number of districts (the 118th Congress apportionment: 435 seats in all,
     429 of them in the 44 states kept), with no duplicated or missing district numbers, and the cartographic files
     have the same district codes.
  2. For every district, the projected area agrees with the geodesic area on the ellipsoid to within 0.01%, and the
     projected perimeter with the geodesic perimeter to within 0.1% (the largest gap, and the largest on the state
     projections used for drawing, are printed and stored).
  3. Every district has FEC results; in every contested district the party with more two-party votes is the FEC
     winner's party; nationally the FEC winner flags give 213 Democratic and 222 Republican seats.
  4. For each state, the general-election votes on the Democratic and the Republican lines, summed over the rows,
     match the FEC's own state totals in "6. Table 5 House by Party" (less Indiana's special election, which the
     table includes) within 0.5%. The votes the page uses differ from those totals where a candidate's fusion lines
     are added (Connecticut, New York) and where Maine's last ranked-choice round is used; the differences are printed.
  5. Scores are finite and in (0, 1]; the drawn outline keeps every district with positive area.
  6. Each district's projected area agrees within 0.5% with the Bureau's own area for it, land plus water (the ALAND20
     and AWATER20 fields of the TIGER/Line file); the largest gap is printed.
"""
import argparse, io, json, math, os, sys, urllib.request, zipfile
from datetime import date

import numpy as np
import openpyxl
import shapefile
import shapely
from pyproj import Geod, Transformer
from shapely.geometry import shape

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "365projects", "96", "data.js")
TIGER = "https://www2.census.gov/geo/tiger/TIGER2022/CD/tl_2022_{fips}_cd118.zip"
CB = "https://www2.census.gov/geo/tiger/GENZ2022/shp/cb_2022_us_cd118_{res}.zip"
FEC = "https://www.fec.gov/documents/5676/federalelections2022.xlsx"
TOLERANCE = 2000.0
QUANT = 100.0
STATES = {  # FIPS: (abbreviation, name, districts in the 118th Congress)
    "01": ("AL", "Alabama", 7), "04": ("AZ", "Arizona", 9), "05": ("AR", "Arkansas", 4), "06": ("CA", "California", 52),
    "08": ("CO", "Colorado", 8), "09": ("CT", "Connecticut", 5), "12": ("FL", "Florida", 28), "13": ("GA", "Georgia", 14),
    "15": ("HI", "Hawaii", 2), "16": ("ID", "Idaho", 2), "17": ("IL", "Illinois", 17), "18": ("IN", "Indiana", 9),
    "19": ("IA", "Iowa", 4), "20": ("KS", "Kansas", 4), "21": ("KY", "Kentucky", 6), "22": ("LA", "Louisiana", 6),
    "23": ("ME", "Maine", 2), "24": ("MD", "Maryland", 8), "25": ("MA", "Massachusetts", 9), "26": ("MI", "Michigan", 13),
    "27": ("MN", "Minnesota", 8), "28": ("MS", "Mississippi", 4), "29": ("MO", "Missouri", 8), "30": ("MT", "Montana", 2),
    "31": ("NE", "Nebraska", 3), "32": ("NV", "Nevada", 4), "33": ("NH", "New Hampshire", 2), "34": ("NJ", "New Jersey", 12),
    "35": ("NM", "New Mexico", 3), "36": ("NY", "New York", 26), "37": ("NC", "North Carolina", 14), "39": ("OH", "Ohio", 15),
    "40": ("OK", "Oklahoma", 5), "41": ("OR", "Oregon", 6), "42": ("PA", "Pennsylvania", 17), "44": ("RI", "Rhode Island", 2),
    "45": ("SC", "South Carolina", 7), "47": ("TN", "Tennessee", 9), "48": ("TX", "Texas", 38), "49": ("UT", "Utah", 4),
    "51": ("VA", "Virginia", 11), "53": ("WA", "Washington", 10), "54": ("WV", "West Virginia", 2), "55": ("WI", "Wisconsin", 8),
}
D_LABELS, R_LABELS = {"D", "DFL", "DNL"}, {"R"}


def fail(msg):
    sys.exit(f"CHECK FAILED: {msg}")


def fetch(url, cache):
    name = os.path.join(cache, url.rsplit("/", 1)[1]) if cache else None
    if name and os.path.exists(name):
        with open(name, "rb") as f:
            return f.read()
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (data snapshot script)"})
    data = urllib.request.urlopen(req, timeout=300).read()
    if name:
        with open(name, "wb") as f:
            f.write(data)
    return data


def read_shapes(blob):
    zf = zipfile.ZipFile(io.BytesIO(blob))
    base = [n for n in zf.namelist() if n.endswith(".shp")][0][:-4]
    r = shapefile.Reader(shp=io.BytesIO(zf.read(base + ".shp")), dbf=io.BytesIO(zf.read(base + ".dbf")), shx=io.BytesIO(zf.read(base + ".shx")))
    return [(rec.as_dict(), shape(s.__geo_interface__)) for rec, s in zip(r.records(), r.shapes())]


def scores(g):
    a = g.area
    p = g.length  # all rings of all parts, holes included
    mec = math.pi * shapely.minimum_bounding_radius(g) ** 2
    return {"area": a, "perim": p, "pp": 4 * math.pi * a / p ** 2, "reock": a / mec, "hull": a / g.convex_hull.area}


def geodesic(g, inverse, geod):
    """Area and perimeter of a projected geometry measured on the ellipsoid after projecting back."""
    back = shapely.transform(g, lambda xy: np.column_stack(inverse.transform(xy[:, 0], xy[:, 1])))
    # Ring by ring: pyproj's geometry_area_perimeter leaves holes out of the perimeter.
    area, per = 0.0, 0.0
    for poly in shapely.get_parts(back):
        for k, ring in enumerate([poly.exterior, *poly.interiors]):
            xy = np.asarray(ring.coords)
            a, p = geod.polygon_area_perimeter(xy[:, 0], xy[:, 1])
            area += abs(a) if k == 0 else -abs(a)
            per += p
    return area, per


def encode(g):
    """Rings of a projected (Multi)Polygon as integer 100 m units: [x0, y0, dx1, dy1, ...]; drops collapsed rings."""
    rings, dropped = [], 0
    for poly in shapely.get_parts(shapely.geometry.polygon.orient(g, 1.0) if g.geom_type == "Polygon" else shapely.MultiPolygon([shapely.geometry.polygon.orient(p, 1.0) for p in g.geoms])):
        for k, ring in enumerate([poly.exterior, *poly.interiors]):
            pts = np.rint(np.asarray(ring.coords)[:-1] / QUANT).astype(np.int64)
            keep = [pts[0]]
            for q in pts[1:]:
                if q[0] != keep[-1][0] or q[1] != keep[-1][1]:
                    keep.append(q)
            if len(keep) > 1 and keep[-1][0] == keep[0][0] and keep[-1][1] == keep[0][1]:
                keep.pop()
            if len({(int(x), int(y)) for x, y in keep}) < 3:
                dropped += 1
                continue
            arr = np.array(keep)
            flat = [int(arr[0, 0]), int(arr[0, 1])]
            d = np.diff(arr, axis=0)
            flat += [int(v) for v in d.reshape(-1)]
            rings.append(flat)
    return rings, dropped


def decode(rings):
    """Back to coordinate arrays (in metres), as the page does."""
    out = []
    for flat in rings:
        xs, ys = [flat[0]], [flat[1]]
        for i in range(2, len(flat), 2):
            xs.append(xs[-1] + flat[i]); ys.append(ys[-1] + flat[i + 1])
        out.append(np.column_stack([xs, ys]).astype(float) * QUANT)
    return out


def ring_scores(rings):
    """Scores of decoded rings exactly as the page computes them: signed shoelace areas (holes are clockwise, so
    they subtract), perimeter over all rings, hull and circle over all points."""
    area = sum(0.5 * float(np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1])) for r in rings)
    per = sum(float(np.sum(np.hypot(*(np.roll(r, -1, axis=0) - r).T))) for r in rings)
    pts = shapely.MultiPoint(np.vstack(rings))
    mec = math.pi * shapely.minimum_bounding_radius(pts) ** 2
    return {"area": area, "perim": per, "pp": 4 * math.pi * area / per ** 2, "reock": area / mec, "hull": area / pts.convex_hull.area}


def parse_fec(blob):
    wb = openpyxl.load_workbook(io.BytesIO(blob), read_only=True, data_only=True)
    ws = wb["8. US House Results by State"]
    cands, special, own = {}, {}, {}
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i == 0:
            if str(row[19]).strip() != "COMBINED GE PARTY TOTALS (when applicable)" or str(row[22]).strip() != "GE WINNER INDICATOR":
                fail(f"FEC sheet columns changed: {row}")
            continue
        st, dist, fid, name, party = row[1], row[3], row[4], row[8], row[10]
        if not st or not dist or not name or str(fid).strip() == "n/a":
            continue
        # Indiana's 2nd district had two contests: the regular election for the full term (kept) and a special
        # election for the rest of the old term (left out).
        dist = str(dist).strip()
        if "unexpired" in dist.lower():
            # Kept aside only so that the FEC's state totals, which include it, can be checked (check 4).
            tok = {t.strip().rstrip("*").strip() for t in str(party or "").split("/")}
            p = "D" if tok & D_LABELS else "R" if tok & R_LABELS else None
            if p and isinstance(row[15], (int, float)):
                special[(st.strip(), p)] = special.get((st.strip(), p), 0) + row[15]
            continue
        dist = dist.split("-")[0].strip()
        party = str(party or "").strip()
        # FEC ID and name together: the file gives two Illinois 3rd district candidates the same ID.
        key = (st.strip(), str(dist).strip().zfill(2), str(fid).strip(), " ".join(str(name).split()))
        c = cands.setdefault(key, {"labels": set(), "general": None, "combined": None, "unopposed": False, "win": False, "rcv": None, "runoff": None, "name": str(name).strip()})
        if party and party != "Combined Parties:":
            for tok in party.split("/"):
                tok = tok.strip().rstrip("*").strip()
                if tok and not tok.startswith("W"):
                    c["labels"].add(tok)
        gv, rv, comb, gew = row[15], row[17], row[19], row[22]
        # Votes on the parties' own lines, row by row, for check 4.
        tok = {t.strip().rstrip("*").strip() for t in party.split("/")} if party != "Combined Parties:" else set()
        line = "D" if tok & D_LABELS else "R" if tok & R_LABELS else None
        if line and isinstance(gv, (int, float)):
            own[(st.strip(), line)] = own.get((st.strip(), line), 0) + gv
        if isinstance(gv, (int, float)):
            c["general"] = (c["general"] or 0) + gv if party != "Combined Parties:" else c["general"]
        elif isinstance(gv, str) and gv.strip().lower() == "unopposed":
            c["unopposed"] = True
        if isinstance(comb, (int, float)):
            c["combined"] = comb
        if isinstance(rv, (int, float)):
            c["runoff"] = rv
        if gew and str(gew).strip().upper().startswith("W"):
            c["win"] = True
        rounds = [row[k] for k in (24, 26, 28)]
        last = [v for v in rounds if isinstance(v, (int, float))]
        if last:
            c["rcv"] = last[-1]
    # Per district totals.
    out = {}
    for (st, dist, _, _), c in cands.items():
        d = out.setdefault((st, dist), {"D": 0, "R": 0, "Dc": 0, "Rc": 0, "unopposed": set(), "winner": None, "rcv": False, "runoff": False})
        votes = c["combined"] if c["combined"] is not None else (c["general"] or 0)
        party = "D" if c["labels"] & D_LABELS else "R" if c["labels"] & R_LABELS else None
        if c["labels"] & D_LABELS and c["labels"] & R_LABELS:
            fail(f"{st}-{dist}: a candidate on both major party lines")
        if c["rcv"] is not None:
            d["rcv"] = True
        if c["runoff"] is not None:
            d["runoff"] = True
        if party:
            d[party + "c"] += 1
            d[party] += votes
            if c["unopposed"]:
                d["unopposed"].add(party)
        if c["win"]:
            d["winner"] = party or "O"
        c["votes"], c["party"] = votes, party
    # A district with no winner flag (the file gives none for Indiana's 2nd, full term): the candidate with most votes.
    for (st, dist), d in out.items():
        if d["winner"] is None:
            mine = [c for (s2, d2, _, _), c in cands.items() if (s2, d2) == (st, dist)]
            top = max(mine, key=lambda c: c["votes"])
            d["winner"] = top["party"] or "O"
            print(f"note: {st}-{dist} has no winner flag; the most votes went to the {d['winner']} candidate ({top['votes']:,})")
    # Ranked-choice and runoff districts: use the last round reported, for the two parties.
    for (st, dist), d in out.items():
        if d["rcv"] or d["runoff"]:
            d["D"] = d["R"] = 0
            for (s2, d2, _, _), c in cands.items():
                if (s2, d2) == (st, dist) and c["party"]:
                    v = c["rcv"] if d["rcv"] else c["runoff"]
                    d[c["party"]] += v or 0
    # FEC state totals for check 4.
    t5 = {}
    for r in wb["6. Table 5 House by Party"].iter_rows(values_only=True):
        if r[0] and isinstance(r[4], (int, float)) and isinstance(r[5], (int, float)):
            t5[str(r[0]).strip()] = (r[4] - special.get((str(r[0]).strip(), "D"), 0), r[5] - special.get((str(r[0]).strip(), "R"), 0))
    return out, t5, own


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache")
    args = ap.parse_args()
    if args.cache:
        os.makedirs(args.cache, exist_ok=True)
    geod = Geod(ellps="GRS80")
    results, t5, own = parse_fec(fetch(FEC, args.cache))

    # Check 3 (seats of the 50 states; the file also lists the non-voting delegates).
    fifty = {a for a, _, _ in STATES.values()} | {"AK", "DE", "ND", "SD", "VT", "WY"}
    if len(fifty) != 50:
        fail("state list")
    wins = {"D": 0, "R": 0, "O": 0}
    for (st, _), d in results.items():
        if d["winner"] and st in fifty:
            wins[d["winner"]] += 1
    if (wins["D"], wins["R"], wins["O"]) != (213, 222, 0):
        fail(f"FEC winner flags give {wins}, expected 213 D and 222 R")
    if sum(n for _, _, n in STATES.values()) != 429:
        fail("expected 429 districts in the states kept")

    cb_all = {res: read_shapes(fetch(CB.format(res=res), args.cache)) for res in ("500k", "5m", "20m")}
    states, worst_len, worst_area, state_len, worst_census, dropped_total, vertices = [], 0.0, 0.0, 0.0, 0.0, 0, 0
    for fips, (abbr, name, n) in STATES.items():
        recs = [(a, g) for a, g in read_shapes(fetch(TIGER.format(fips=fips), args.cache)) if a["CD118FP"] not in ("ZZ",)]
        cds = sorted(a["CD118FP"] for a, _ in recs)
        if cds != [f"{k:02d}" for k in range(1, n + 1)]:
            fail(f"{abbr}: TIGER districts {cds}, expected 1 to {n}")
        recs.sort(key=lambda r: r[0]["CD118FP"])
        geoms = [g if g.is_valid else shapely.make_valid(g) for _, g in recs]
        c = shapely.union_all(geoms).centroid
        lat0, lon0 = round(c.y, 1), round(c.x, 1)
        proj = f"+proj=laea +lat_0={lat0} +lon_0={lon0} +ellps=GRS80 +units=m +no_defs"
        fwd = Transformer.from_crs("EPSG:4269", proj, always_xy=True)
        inv = Transformer.from_crs(proj, "EPSG:4269", always_xy=True)
        project = lambda g: shapely.transform(g, lambda xy: np.column_stack(fwd.transform(xy[:, 0], xy[:, 1])))
        pg = [project(g) for g in geoms]
        # Cartographic boundary versions, same projection.
        cbraw = {}
        for res, rows in cb_all.items():
            mine = {a["CD118FP"]: g for a, g in rows if a["STATEFP"] == fips}
            if sorted(mine) != cds:
                fail(f"{abbr}: cartographic {res} districts {sorted(mine)} differ from TIGER")
            cbraw[res] = [mine[cd] for cd in cds]
        simp = shapely.coverage_simplify(np.array(pg, dtype=object), TOLERANCE)
        districts = []
        for k, cd in enumerate(cds):
            # Scores use a projection centred on the district itself, so lengths are distorted least; the drawn map
            # uses the state's projection, so that districts fit together.
            dc = geoms[k].centroid
            dproj = f"+proj=laea +lat_0={dc.y:.3f} +lon_0={dc.x:.3f} +ellps=GRS80 +units=m +no_defs"
            dfwd = Transformer.from_crs("EPSG:4269", dproj, always_xy=True)
            dinv = Transformer.from_crs(dproj, "EPSG:4269", always_xy=True)
            dproject = lambda g: shapely.transform(g, lambda xy: np.column_stack(dfwd.transform(xy[:, 0], xy[:, 1])))
            own_g = dproject(geoms[k])
            ref = scores(own_g)
            ga, gp = geodesic(own_g, dinv, geod)
            worst_area = max(worst_area, abs(ga - ref["area"]) / ga)
            worst_len = max(worst_len, abs(gp - ref["perim"]) / gp)
            census = (recs[k][0]["ALAND20"] + recs[k][0]["AWATER20"])
            worst_census = max(worst_census, abs(ref["area"] - census) / census)
            sa, sp = geodesic(pg[k], inv, geod)
            state_len = max(state_len, abs(sp - pg[k].length) / sp)
            rings, dropped = encode(simp[k])
            dropped_total += dropped
            vertices += sum(len(r) // 2 for r in rings)
            drawn = ring_scores(decode(rings))
            if not (drawn["area"] > 0):
                fail(f"{abbr}-{cd}: drawn outline has no area")
            cbs = [scores(dproject(cbraw[res][k])) for res in ("500k", "5m", "20m")]
            for s in [ref, drawn, *cbs]:
                for key in ("pp", "reock", "hull"):
                    if not (0 < s[key] <= 1 + 1e-9):
                        fail(f"{abbr}-{cd}: {key} = {s[key]}")
            r = results.get((abbr, cd))
            if not r:
                fail(f"{abbr}-{cd}: no FEC result")
            contested = r["D"] > 0 and r["R"] > 0 and not r["unopposed"]
            if contested:
                two = "D" if r["D"] > r["R"] else "R"
                if two != r["winner"]:
                    fail(f"{abbr}-{cd}: two-party leader {two} but FEC winner {r['winner']}")
            if contested:
                unc = ""
            elif len(r["unopposed"]) == 1:
                unc = next(iter(r["unopposed"]))
            elif r["D"] > 0 and r["R"] == 0:
                unc = "D"
            elif r["R"] > 0 and r["D"] == 0:
                unc = "R"
            else:
                fail(f"{abbr}-{cd}: cannot tell which party ran unopposed")
            if unc and unc != r["winner"]:
                fail(f"{abbr}-{cd}: {unc} ran unopposed by the other party but the winner is {r['winner']}")
            note = "rcv" if r["rcv"] else "runoff" if r["runoff"] else ""
            districts.append({
                "cd": int(cd),
                "rings": rings,
                "ref": [round(ref["area"] / 1e6, 2), round(ref["perim"] / 1e3, 2), round(ref["pp"], 5), round(ref["reock"], 5), round(ref["hull"], 5)],
                "cb": [[round(s["area"] / 1e6, 2), round(s["perim"] / 1e3, 2), round(s["pp"], 5), round(s["reock"], 5), round(s["hull"], 5)] for s in cbs],
                "drawn": [round(drawn["pp"], 9), round(drawn["reock"], 9), round(drawn["hull"], 9)],
                "votes": [int(r["D"]), int(r["R"])],
                "win": r["winner"],
                "unc": unc,
                "note": note,
            })
        # Check 4: votes on the parties' own lines against the FEC's own state table. (The page uses each candidate's
        # combined total across fusion lines and the last ranked-choice round, which can differ more; printed.)
        fd, fr = t5.get(abbr, (None, None))
        if fd is None:
            fail(f"{abbr}: not in Table 5")
        for party, theirs in (("D", fd), ("R", fr)):
            mine = own.get((abbr, party), 0)
            if theirs and abs(mine - theirs) / theirs > 0.005:
                fail(f"{abbr} {party}: own-line votes {mine} vs FEC state total {theirs}")
            used = sum(x["votes"][0 if party == "D" else 1] for x in districts)
            if theirs and abs(used - theirs) / theirs > 0.005:
                print(f"note: {abbr} {party} votes used {used:,} vs FEC own-line total {theirs:,} ({(used - theirs) / theirs:+.2%})")
        states.append({"fips": fips, "abbr": abbr, "name": name, "lat0": lat0, "lon0": lon0, "districts": districts})
        print(f"{abbr}: {n} districts, {sum(len(r) // 2 for x in districts for r in x['rings'])} vertices drawn")

    if worst_area > 1e-4:
        fail(f"projected areas differ from geodesic areas by up to {worst_area:.4%}")
    if worst_census > 0.005:
        fail(f"areas differ from the Census Bureau's land plus water areas by up to {worst_census:.3%}")
    print(f"largest gap from the Census Bureau's own land plus water area: {worst_census:.4%}")
    if worst_len > 0.001:
        fail(f"projected perimeters differ from geodesic perimeters by up to {worst_len:.3%}")
    print(f"largest gap, projected vs geodesic: area {worst_area:.6%}, perimeter {worst_len:.4%} (on the state projections: {state_len:.3%}); rings dropped {dropped_total}; vertices {vertices}")

    meta = {
        "retrieved": "2026-10-29",
        "projection": "Lambert azimuthal equal-area, GRS 1980 ellipsoid, centred on each state",
        "maxPerimeterDistortion": round(worst_len, 6), "maxPerimeterDistortionState": round(state_len, 5),
        "tolerance": TOLERANCE, "quantum": QUANT, "droppedRings": dropped_total, "vertices": vertices,
        "sources": {
            "tiger": {"name": "US Census Bureau, 2022 TIGER/Line Shapefiles: 118th Congressional Districts", "url": "https://www2.census.gov/geo/tiger/TIGER2022/CD/", "terms": "Not copyrighted; acknowledgement to the US Census Bureau as the source is required"},
            "cb": {"name": "US Census Bureau, 2022 Cartographic Boundary Files: 118th Congressional Districts, 1:500,000, 1:5,000,000 and 1:20,000,000", "url": "https://www2.census.gov/geo/tiger/GENZ2022/shp/", "terms": "Free to use with acknowledgement; the Bureau advises against using them for area or perimeter calculation"},
            "fec": {"name": "Federal Election Commission, Federal Elections 2022 (House results by state)", "url": FEC, "terms": "Public domain (a work of the US government)"},
        },
    }
    text = ("// Generated by scripts/data/house_districts.py. Do not edit by hand.\n"
            "// Congressional districts of the 118th Congress (2022 elections) from the US Census Bureau's 2022 TIGER/Line and\n"
            "// cartographic boundary files, with the 2022 House results from the Federal Election Commission (public domain).\n"
            "// Per district: rings of the simplified outline in 100 m units on the state's equal-area projection (start point, then\n"
            "// differences); ref = [area km2, perimeter km, Polsby-Popper, Reock, convex hull] at full TIGER/Line detail; cb = the\n"
            "// same at 1:500,000, 1:5,000,000 and 1:20,000,000 (shoreline-clipped); drawn = [PP, Reock, hull] of the stored outline;\n"
            "// votes = [Democratic, Republican]; win = winner's party; unc = party that ran unopposed by the other, if any.\n"
            "export const DISTRICTS = " + json.dumps({"meta": meta, "states": states}, separators=(",", ":")) + ";\n")
    old = open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else ""
    if old and old.replace(meta["retrieved"], "") == text.replace(meta["retrieved"], ""):
        print("unchanged apart from the retrieval date; file left alone")
        return
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    print(f"wrote {OUT}: {len(text) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
