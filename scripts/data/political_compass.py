"""Build 365projects/115/data.js: 28 policy questions from the CES 2025 Common Content, the axes found in the answers
by principal component analysis, and a random subsample of anonymous respondents, used by project 115 (The Political
Compass Rebuilt).

    python -I scripts/data/political_compass.py                 download afresh and rewrite the snapshot
    python -I scripts/data/political_compass.py --cache DIR     keep the downloads in DIR; a second run with the same
                                                                DIR rebuilds the same file without the network

Needs numpy and pandas. The module is left alone when nothing but the retrieval date would change.

Source (downloaded into --cache, never committed)
  Schaffner, B., Pope, J., and Shih, M. (2026). CES Common Content, 2025. Harvard Dataverse, version 1.0,
  doi:10.7910/DVN/DFUGJR. Licence: CC0 1.0 (public domain dedication), as declared in the dataset's metadata
  (checked below, and by hand on 2 December 2026). The release holds two files: the data (CES25_Common.tab, file
  13600926, 17,000 respondents) and the questionnaire (CES25_Common.pdf). The dataset description says "In odd years,
  the CES runs a common content only post-election wave"; the questionnaire says the survey was "conducted by YouGov".
  The question wording below is copied from the questionnaire. Downloads, anonymous, from the Dataverse API:
    data       https://dataverse.harvard.edu/api/access/datafile/13600926
    codebook   https://dataverse.harvard.edu/api/access/datafile/13600926/metadata/ddi   (DDI XML, the variable
               labels and the count of every answer)
    metadata   https://dataverse.harvard.edu/api/datasets/:persistentId/?persistentId=doi:10.7910/DVN/DFUGJR

What is kept
  * The 28 policy questions listed in GROUPS (every support-or-oppose grid on gun regulation, immigration, the
    environment, housing and health care, transgender issues and five bills before Congress, and the four-way abortion
    question). Left out: the two confirmations of named people (CC25_340a, b), the grid of the president's actions
    (CC25_342), which asks about policies as one named politician's record, and questions that are not about policy.
    None of the kept grids offers a "Not sure" answer: the questionnaire's only other codes are 8 (skipped) and
    9 (not asked), which the Dataverse file leaves blank, so a respondent who skipped any of the 28 is left out.
  * Respondents who answered all 28 (complete cases). "Support" is coded 1 and "Oppose" 0; the abortion question
    keeps its codes 1 to 4, from "never be permitted" to "always be able to obtain an abortion as a matter of
    personal choice".
  * The common weight (commonweight) for every statistic. Means and standard deviations are weighted; the
    correlation matrix is the weighted Pearson correlation of the codes.
  * The axes: principal components of that correlation matrix (eigenvectors, sorted by eigenvalue). Axis 1 is
    signed so that its scores correlate positively with self-placed ideology (ideo5, 1 "Very liberal" to 5 "Very
    conservative", "Not sure" left out); axis 2 so that its scores correlate positively with the share of the 27
    support-or-oppose questions answered "Support". Scores are standardised: weighted mean 0 and variance 1.
  * For comparison: principal axis factoring with two and three factors, iterated from eight starting
    communalities (squared multiple correlations, all 1, all 0.5 and five seeded random sets), which must agree, and
    its varimax rotation with Kaiser normalisation; the congruence of each factor with the matching component; and
    the varimax rotation of the first two components.
  * How many axes stand out from noise: Horn's parallel analysis (each column shuffled on its own, 50 times, seed
    115; the 95th percentile of each eigenvalue) and the Marchenko-Pastur upper edge (1 + sqrt(p / n))^2 with the
    weights' effective sample size n = (sum w)^2 / sum w^2.
  * A simple random sample of 3,000 complete cases (seed 115) with only their 28 answers, their weight (rescaled
    to average 1 in the sample, three decimals), party identification (pid3) and self-placed ideology (ideo5).
    No case number, place, age or other characteristic is kept. Changes to the data: questions and respondents
    selected as above, answers recoded, weights rescaled and rounded, statistics rounded (correlations to four
    decimals).

Checks
  1. The metadata names CC0 1.0 and the data file's MD5 is the one recorded here.
  2. 17,000 rows; every kept question's label in the codebook begins with the wording copied here, and the count of
     every answer in the data equals the codebook's count.
  3. The principal axis factoring agrees from every start; the components' scores have weighted variance 1.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import tempfile
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "365projects" / "115" / "data.js"
API = "https://dataverse.harvard.edu/api"
DOI = "doi:10.7910/DVN/DFUGJR"
FILES = {
    "CES25_Common.tab": f"{API}/access/datafile/13600926",
    "ddi.xml": f"{API}/access/datafile/13600926/metadata/ddi",
    "dataset.json": f"{API}/datasets/:persistentId/?persistentId={DOI}",
}
MD5 = "bbe3608a2f6101b37ee6b4c25372743a"
SEED, SAMPLE, SHUFFLES = 115, 3000, 50
DDI = "{http://www.icpsr.umich.edu/DDI}"

SUPPORT = ["Support", "Oppose"]
ABORTION = [
    "By law, abortion should never be permitted",
    "The law should permit abortion only in case of rape, incest, or when the woman's life is in danger",
    "The law should permit abortion for reasons other than rape, incest, or danger to the woman's life, but only "
    "after the need for the abortion has been clearly established",
    "By law, a woman should always be able to obtain an abortion as a matter of personal choice",
]
# Wording from the questionnaire (CES25_Common.pdf). label is the codebook's name for the grid.
GROUPS = [
    {"id": "guns", "label": "Gun control", "name": "Guns and policing",
     "stem": "On the issue of gun regulation, do you support or oppose a proposal that would do the following?",
     "items": [
         ("CC25_321a", "Ban assault rifles"),
         ("CC25_321b", "Make it easier for people to obtain concealed-carry permit"),
         ("CC25_321c", "Require criminal background checks on all gun sales"),
         ("CC25_321d", "Increase the number of police on the street by 10 percent, even if it means fewer funds for other public services"),
         ("CC25_321e", "Decrease the number of police on the street by 10 percent, and increase funding for other public services"),
     ]},
    {"id": "immigration", "label": "Immigration", "name": "Immigration",
     "stem": "What do you think the U.S. government should do about immigration? Do you support or oppose each of the following?",
     "items": [
         ("CC25_323a", "Grant legal status to all illegal immigrants who have held jobs and paid taxes for at least 3 years, and not been convicted of any felony crimes"),
         ("CC25_323b", "Increase the number of border patrols on the US-Mexican border"),
         ("CC25_323c", "Build a wall between the U.S. and Mexico"),
         ("CC25_323d", "Provide permanent resident status to children of immigrants who were brought to the United States by their parents (also known as Dreamers). Provide these immigrants a pathway to citizenship if they meet the citizenship requirements and have committed no crimes"),
     ]},
    {"id": "abortion", "label": "Abortion", "name": "Abortion",
     "stem": "Which one of the opinions on this page best agrees with your view on abortion?",
     "items": [("CC25_324", "Abortion")]},
    {"id": "environment", "label": "Environment", "name": "Environment",
     "stem": "Do you support or oppose each of the following proposals?",
     "items": [
         ("CC25_326a", "Give the Environmental Protection Agency power to regulate carbon dioxide emissions"),
         ("CC25_326b", "Require that at least 20 percent of electricity be generated with renewable sources such as wind, solar, or hydroelectric power"),
         ("CC25_326c", "Strengthen the Environmental Protection Agency enforcement of the Clean Air Act and Clean Water Act even if it costs U.S. jobs"),
         ("CC25_326d", "Increase fossil fuel production in the U.S."),
         ("CC25_326e", "Halt new oil and gas leases on federal lands"),
     ]},
    {"id": "housing", "label": "Tax policies", "name": "Housing and health care",
     "stem": "Do you support or oppose each of the following proposals?",
     "items": [
         ("CC25_328a", "Relax local zoning laws in your state to allow for construction of more apartments and condos"),
         ("CC25_328b", "Expand federal tax incentives to encourage developers to build homes for people who make less than half of the average income in your area"),
         ("CC25_328c", "Require able-bodied adults under 64 years of age who do not have dependents to have a job in order to receive Medicaid"),
         ("CC25_328d", "Repeal the Affordable Care Act"),
         ("CC25_328e", "Extending the Obamacare tax credits to help low and middle-income families afford health care?"),
     ]},
    {"id": "transgender", "label": "Transgender issues", "name": "Transgender issues",
     "stem": "Do you agree or disagree with the following statements? Do you support or oppose the following proposals?",
     "items": [
         ("CC25_343a", "Make it illegal for health care professionals to provide someone younger than 18 with medical care for a gender transition"),
         ("CC25_343b", "Prohibit classroom discussion or instruction on sexual orientation and identity in kindergarten to third grade or in older grades in \"a manner that is not age-appropriate or developmentally appropriate\""),
         ("CC25_343c", "Prohibit local municipalities and other public bodies from interfering with a person's ability to obtain a gender transition operation"),
     ]},
    {"id": "bills", "label": "Congress Bills", "name": "Bills before Congress",
     "stem": "Do you support or oppose each of the following bills before Congress?",
     "items": [
         ("CC25_340c", "Require detention of undocumented immigrants charged with theft-related crimes and allow states to sue the federal government for immigration failures."),
         ("CC25_340d", "Require documentary proof of U.S. citizenship when registering to vote in federal elections."),
         ("CC25_340e", "Require medical care for infants born alive after attempted abortions, with criminal penalties for doctors who fail to provide care."),
         ("CC25_340f", "A tax bill that would do all the following: Extend the 2017 tax cuts that reduced corporate and individual tax rates; increase the amount of income not subject to taxes by 8%; eliminate taxes on tips and overtime; spend $140 billion on defense including border wall construction; strengthen work requirements to qualify for food stamps, and cut federal contributions to Medicaid by 16% over 10 years. These changes are projected to decrease revenue by $3.7 trillion and decrease spending by $1.3 trillion over 10 years."),
         ("CC25_340g", "Cut $9.4 billion from previously allocated federal spending, including $8.3 billion from foreign aid programs (including PEPFAR HIV/AIDS treatment programs in Africa, World Food Programme emergency food aid, and UNHCR refugee assistance) and $1.1 billion from NPR and PBS public broadcasting."),
     ]},
]
ITEMS = [(code, text, g["id"]) for g in GROUPS for code, text in g["items"]]
CODES = [c for c, _, _ in ITEMS]
PID3 = {1: "Democrat", 2: "Republican", 3: "Independent", 4: "Other", 5: "Not sure"}
IDEO5 = {1: "Very liberal", 2: "Liberal", 3: "Moderate", 4: "Conservative", 5: "Very conservative", 6: "Not sure"}


def fail(msg: str) -> None:
    raise SystemExit(f"CHECK FAILED: {msg}")


def fetch(cache: Path) -> dict[str, Path]:
    paths = {}
    for name, url in FILES.items():
        path = cache / name
        if not path.exists():
            # Anonymous request: a generic client name and nothing else.
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=600) as r:
                path.write_bytes(r.read())
            (cache / "retrieved.txt").write_text(dt.date.today().isoformat(), encoding="utf-8")
        paths[name] = path
    return paths


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("’", "'").replace("�", "'")).strip()


def check_sources(paths: dict[str, Path], df: pd.DataFrame) -> None:
    meta = json.loads(paths["dataset.json"].read_text(encoding="utf-8"))["data"]["latestVersion"]
    if meta["license"]["name"] != "CC0 1.0":
        fail(f"licence is {meta['license']['name']}")
    md5 = hashlib.md5(paths["CES25_Common.tab"].read_bytes()).hexdigest()
    if md5 != MD5:
        fail(f"data file MD5 {md5}")
    if len(df) != 17000:
        fail(f"{len(df)} rows")
    ddi = {v.get("name"): v for v in ET.parse(paths["ddi.xml"]).getroot().iter(f"{DDI}var")}
    for code, text, _ in ITEMS:
        var = ddi[code]
        label = norm(var.find(f"{DDI}labl").text)
        cats = {int(c.find(f"{DDI}catValu").text): (norm(c.find(f"{DDI}labl").text), int(float(c.find(f"{DDI}catStat").text)))
                for c in var.findall(f"{DDI}catgry")}
        options = ABORTION if code == "CC25_324" else SUPPORT
        if code != "CC25_324":
            words = label.split(" -- ", 1)[1]
            if not norm(text).startswith(words):
                fail(f"{code}: codebook label '{words}' does not begin the wording")
        counts = df[code].value_counts().to_dict()
        for k, opt in enumerate(options, start=1):
            lab, n = cats[k]
            if not norm(opt).startswith(lab[:40]):
                fail(f"{code} answer {k}: codebook '{lab}'")
            if counts.get(k, 0) != n:
                fail(f"{code} answer {k}: {counts.get(k, 0)} in the data, {n} in the codebook")


def wcorr(a: np.ndarray, b: np.ndarray, w: np.ndarray) -> float:
    ma, mb = np.average(a, weights=w), np.average(b, weights=w)
    return float(np.average((a - ma) * (b - mb), weights=w) / np.sqrt(np.average((a - ma) ** 2, weights=w) * np.average((b - mb) ** 2, weights=w)))


def wmedian(x: np.ndarray, w: np.ndarray) -> float:
    o = np.argsort(x)
    c = np.cumsum(w[o]) / w.sum()
    return float(x[o][np.searchsorted(c, 0.5)])


def corr_matrix(Z: np.ndarray, w: np.ndarray) -> np.ndarray:
    return (Z * w[:, None]).T @ Z / w.sum()


def paf(R: np.ndarray, k: int, h0: np.ndarray, tol: float = 1e-10, cap: int = 20000) -> tuple[np.ndarray, int]:
    """Principal axis factoring: iterate communalities h on the diagonal until they settle."""
    h = h0.copy()
    for it in range(cap):
        Rr = R.copy()
        np.fill_diagonal(Rr, h)
        e, v = np.linalg.eigh(Rr)
        o = np.argsort(e)[::-1][:k]
        L = v[:, o] * np.sqrt(np.maximum(e[o], 0))
        hn = (L ** 2).sum(1)
        if np.max(np.abs(hn - h)) < tol:
            return L, it
        h = hn
    fail(f"principal axis factoring did not settle in {cap} iterations")


def varimax(L: np.ndarray, tol: float = 1e-12, cap: int = 1000) -> np.ndarray:
    """Varimax rotation (Kaiser 1958) with Kaiser normalisation: rows scaled to unit length while rotating."""
    h = np.sqrt((L ** 2).sum(1))
    A = L / h[:, None]
    p, k = A.shape
    T, d = np.eye(k), 0.0
    for _ in range(cap):
        B = A @ T
        u, s, vt = np.linalg.svd(A.T @ (B ** 3 - B @ np.diag((B ** 2).sum(0)) / p))
        T = u @ vt
        if s.sum() < d * (1 + tol):
            break
        d = s.sum()
    return (A @ T) * h[:, None]


def congruence(a: np.ndarray, b: np.ndarray) -> float:
    return float(a @ b / np.sqrt((a @ a) * (b @ b)))


def build(cache: Path) -> dict:
    paths = fetch(cache)
    df = pd.read_csv(paths["CES25_Common.tab"], sep="\t", low_memory=False)
    check_sources(paths, df)

    X = pd.DataFrame(index=df.index)
    for code in CODES:
        X[code] = df[code].where(df[code].isin([1, 2, 3, 4] if code == "CC25_324" else [1, 2]))
        if code != "CC25_324":
            X[code] = X[code].map({1: 1.0, 2: 0.0})
    ok = X.notna().all(axis=1).to_numpy()
    A = X[ok].to_numpy(float)
    w = df.loc[ok, "commonweight"].to_numpy(float)
    # A blank party or ideology (3 respondents leave ideo5 empty) becomes 0, which no group or correlation uses.
    pid = df.loc[ok, "pid3"].fillna(0).to_numpy(int)
    ideo = df.loc[ok, "ideo5"].fillna(0).to_numpy(int)
    n, p = A.shape
    mean = np.average(A, axis=0, weights=w)
    sd = np.sqrt(np.average((A - mean) ** 2, axis=0, weights=w))
    Z = (A - mean) / sd
    R = corr_matrix(Z, w)
    ev, V = np.linalg.eigh(R)
    o = np.argsort(ev)[::-1]
    ev, V = ev[o], V[:, o]

    binary = [j for j, c in enumerate(CODES) if c != "CC25_324"]
    share = A[:, binary].mean(1)
    known = (ideo >= 1) & (ideo <= 5)
    S = Z @ V[:, :3] / np.sqrt(ev[:3])
    if wcorr(S[known, 0], ideo[known].astype(float), w[known]) < 0:
        V[:, 0] *= -1
    if wcorr(S[:, 1], share, w) < 0:
        V[:, 1] *= -1
    if V[np.argmax(np.abs(V[:, 2])), 2] < 0:
        V[:, 2] *= -1  # axis 3: its largest coefficient positive
    S = Z @ V[:, :3] / np.sqrt(ev[:3])
    var = [float(np.average(S[:, k] ** 2, weights=w)) for k in range(3)]
    if max(abs(v - 1) for v in var) > 1e-9:
        fail(f"score variances {var}")
    L = V[:, :3] * np.sqrt(ev[:3])

    # Factor analysis for comparison, from eight starts.
    rnd = np.random.default_rng(SEED)
    smc = 1 - 1 / np.diag(np.linalg.inv(R))
    starts = [smc, np.ones(p), np.full(p, 0.5)] + [rnd.uniform(0.1, 0.9, p) for _ in range(5)]
    fa = {}
    for k in (2, 3):
        fits = [paf(R, k, h0) for h0 in starts]
        comm = [(F ** 2).sum(1) for F, _ in fits]
        spread = max(float(np.max(np.abs(c - comm[0]))) for c in comm)
        if spread > 1e-6:
            fail(f"principal axis factoring with {k} factors: communalities differ by {spread} between starts")
        F = fits[0][0].copy()
        for j in range(k):
            if congruence(F[:, j], L[:, j]) < 0:
                F[:, j] *= -1
        rot = varimax(F)
        fa[k] = {"loadings": F, "varimax": rot, "iterations": [it for _, it in fits], "spread": spread,
                 "congruence": [congruence(F[:, j], L[:, j]) for j in range(k)]}

    # Parallel analysis: shuffle each column on its own, keeping the weights with their rows.
    perm = np.empty((SHUFFLES, p))
    for s in range(SHUFFLES):
        Zs = np.column_stack([Z[rnd.permutation(n), j] for j in range(p)])
        perm[s] = np.sort(np.linalg.eigvalsh(corr_matrix(Zs, w)))[::-1]
    parallel = np.percentile(perm, 95, axis=0)
    neff = w.sum() ** 2 / (w ** 2).sum()
    mp = (1 + np.sqrt(p / neff)) ** 2

    groups = []
    for code in sorted(PID3):
        sel = pid == code
        groups.append({"code": code, "label": PID3[code], "n": int(sel.sum()), "share": round(float(w[sel].sum() / w.sum()), 4),
                       "median": [round(wmedian(S[sel, k], w[sel]), 3) for k in range(2)],
                       "mean": [round(float(np.average(S[sel, k], weights=w[sel])), 3) for k in range(2)]})
    ideology = []
    for code in sorted(IDEO5):
        sel = ideo == code
        ideology.append({"code": code, "label": IDEO5[code], "n": int(sel.sum()),
                         "mean": [round(float(np.average(S[sel, k], weights=w[sel])), 3) for k in range(2)]})

    sample = np.sort(np.random.default_rng(SEED).choice(n, SAMPLE, replace=False))
    ws = w[sample] / w[sample].mean()
    rows = [["".join(str(int(v)) for v in A[i]), round(float(ws[j]), 3), int(pid[i]), int(ideo[i])] for j, i in enumerate(sample)]

    r4 = lambda M: [[round(float(v), 4) for v in row] for row in M]
    retrieved = (cache / "retrieved.txt").read_text(encoding="utf-8").strip() if (cache / "retrieved.txt").exists() else dt.date.today().isoformat()
    return {
        "retrieved": retrieved,
        "source": {"title": "CES Common Content, 2025", "authors": "Schaffner, B., Pope, J., and Shih, M.", "year": 2026,
                   "doi": "10.7910/DVN/DFUGJR", "licence": "CC0 1.0"},
        "n": {"cases": int(len(df)), "complete": int(n), "effective": round(float(neff), 1), "sample": SAMPLE},
        "groups": [{"id": g["id"], "label": g["label"], "name": g["name"], "stem": g["stem"], "items": [c for c, _ in g["items"]]} for g in GROUPS],
        "items": [{"code": c, "text": t, "group": gid, "options": ABORTION if c == "CC25_324" else SUPPORT,
                   "values": [1, 2, 3, 4] if c == "CC25_324" else [1, 0],
                   "mean": round(float(mean[j]), 5), "sd": round(float(sd[j]), 5)} for j, (c, t, gid) in enumerate(ITEMS)],
        "R": r4(R),
        "pca": {"eigen": [round(float(v), 4) for v in ev], "loadings": r4(L), "varimax": r4(varimax(L[:, :2])),
                "cor": {"axis1Ideology": round(wcorr(S[known, 0], ideo[known].astype(float), w[known]), 4),
                        "axis2Ideology": round(wcorr(S[known, 1], ideo[known].astype(float), w[known]), 4),
                        "axis1Support": round(wcorr(S[:, 0], share, w), 4),
                        "axis2Support": round(wcorr(S[:, 1], share, w), 4)}},
        "fa": {str(k): {"loadings": r4(v["loadings"]), "varimax": r4(v["varimax"]), "congruence": [round(c, 4) for c in v["congruence"]],
                        "starts": len(starts), "iterations": [min(v["iterations"]), max(v["iterations"])]} for k, v in fa.items()},
        "parallel": [round(float(v), 4) for v in parallel],
        "mp": round(float(mp), 4),
        "parties": groups,
        "ideology": ideology,
        "fields": ["answers", "weight", "pid3", "ideo5"],
        "rows": rows,
    }


def module_text(data: dict) -> str:
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return ("// Generated by scripts/data/political_compass.py. Do not edit by hand.\n"
            "// 28 policy questions and a random sample of 3,000 anonymous respondents from the CES Common Content, 2025\n"
            "// (Schaffner, Pope and Shih 2026, Harvard Dataverse, doi:10.7910/DVN/DFUGJR), released under CC0 1.0\n"
            "// (https://creativecommons.org/publicdomain/zero/1.0/). Changes: questions and respondents selected, answers\n"
            "// recoded, weights rescaled, statistics computed and rounded.\n"
            f"// Retrieved {data['retrieved']}.\n"
            f"export const CES = {body};\n")


def write(data: dict) -> None:
    text = module_text(data)
    if OUT.exists():
        current = OUT.read_text(encoding="utf-8")
        old = json.loads(current.split("export const CES = ", 1)[1].rstrip().rstrip(";"))
        if old.get("retrieved") and module_text(dict(data, retrieved=old["retrieved"])) == current:
            print("Nothing but the retrieval date would change; data.js left alone.")
            return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8", newline="\n")
    print(f"Wrote {OUT} ({len(text.encode('utf-8')) / 1024:.0f} KB)")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path)
    args = ap.parse_args()
    cache = args.cache or Path(tempfile.mkdtemp(prefix="ces25-"))
    cache.mkdir(parents=True, exist_ok=True)
    data = build(cache)
    pca, fa = data["pca"], data["fa"]
    print(f"{data['n']['complete']} complete of {data['n']['cases']}; effective n {data['n']['effective']}")
    print("eigenvalues", pca["eigen"][:6], "parallel 95%", data["parallel"][:6], "MP edge", data["mp"])
    print("correlations", pca["cor"])
    print("factor congruence", {k: v["congruence"] for k, v in fa.items()}, "iterations", {k: v["iterations"] for k, v in fa.items()})
    for g in data["parties"]:
        print(g)
    for g in data["ideology"]:
        print(g)
    write(data)


if __name__ == "__main__":
    main()
