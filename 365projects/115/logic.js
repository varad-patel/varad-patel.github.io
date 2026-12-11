// Day 115: The Political Compass Rebuilt. Model: principal components of survey answers, refitted in the browser.
import { CES } from "./data.js";

export { CES };
export const ITEMS = CES.items;
export const P = ITEMS.length;
export const ABORTION = ITEMS.findIndex((it) => it.code === "CC25_324");
export const MIN_ITEMS = 3;
export const MIN_ANSWERS = 8;

// Short names for tables and lists, cut down from the questionnaire's wording (the full wording is in the survey).
export const SHORT = {
  CC25_321a: "Ban assault rifles",
  CC25_321b: "Make it easier to obtain a concealed-carry permit",
  CC25_321c: "Criminal background checks on all gun sales",
  CC25_321d: "10 percent more police, even with fewer funds for other services",
  CC25_321e: "10 percent fewer police, more funding for other services",
  CC25_323a: "Legal status for illegal immigrants who have held jobs and paid taxes for at least 3 years, with no felony convictions",
  CC25_323b: "More border patrols on the US-Mexican border",
  CC25_323c: "Build a wall between the U.S. and Mexico",
  CC25_323d: "Permanent resident status for Dreamers",
  CC25_324: "Abortion (from 1, never permitted, to 4, always a matter of personal choice)",
  CC25_326a: "EPA power to regulate carbon dioxide emissions",
  CC25_326b: "At least 20 percent of electricity from renewable sources",
  CC25_326c: "Stronger EPA enforcement of the Clean Air and Clean Water Acts, even if it costs jobs",
  CC25_326d: "Increase fossil fuel production",
  CC25_326e: "Halt new oil and gas leases on federal lands",
  CC25_328a: "Relax local zoning to allow more apartments and condos",
  CC25_328b: "Tax incentives to build homes for people on less than half the average income",
  CC25_328c: "Work requirement for Medicaid for able-bodied adults without dependants",
  CC25_328d: "Repeal the Affordable Care Act",
  CC25_328e: "Extend the Obamacare tax credits",
  CC25_343a: "Make gender-transition care for under-18s illegal",
  CC25_343b: "Prohibit classroom instruction on sexual orientation and identity up to third grade, and later if not age-appropriate",
  CC25_343c: "Prohibit public bodies from interfering with access to a gender transition operation",
  CC25_340c: "Detain undocumented immigrants charged with theft-related crimes; let states sue over immigration",
  CC25_340d: "Documentary proof of citizenship to register to vote",
  CC25_340e: "Required care for infants born alive after attempted abortions",
  CC25_340f: "Tax bill: extend the 2017 tax cuts, end taxes on tips and overtime, more defense spending, cut Medicaid contributions by 16%",
  CC25_340g: "Cut $9.4 billion from foreign aid and public broadcasting",
};
export const shortName = (j) => SHORT[ITEMS[j].code] ?? ITEMS[j].text;

/* ---------- the bundled respondents ---------- */

/** Answers of the bundled sample as numbers (rows x P), with weights, party and ideology codes. */
export const SAMPLE = (() => {
  const n = CES.rows.length;
  const X = new Float64Array(n * P), w = new Float64Array(n), pid = new Int8Array(n), ideo = new Int8Array(n);
  CES.rows.forEach(([ans, wt, p, id], i) => {
    for (let j = 0; j < P; j++) X[i * P + j] = ans.charCodeAt(j) - 48;
    w[i] = wt; pid[i] = p; ideo[i] = id;
  });
  return { n, X, w, pid, ideo };
})();

/* ---------- linear algebra ---------- */

/**
 * Eigen-decomposition of a symmetric matrix by cyclic Jacobi rotations. Returns the eigenvalues in decreasing order
 * and the eigenvectors as the columns of V (V[i][k] is element i of vector k).
 */
export function jacobi(A, { tol = 1e-12, maxSweeps = 100 } = {}) {
  const n = A.length;
  const a = A.map((r) => r.slice());
  const V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    if (off < tol * tol) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-300) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p], akq = a[k][q];
          a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k], aqk = a[q][k];
          a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p], vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = a.map((_, i) => i).sort((i, j) => a[j][j] - a[i][i]);
  return { values: order.map((i) => a[i][i]), V: V.map((row) => order.map((i) => row[i])) };
}

/** Varimax rotation (Kaiser 1958) of a loadings matrix (rows: items), with Kaiser normalisation. Returns { loadings, T }. */
export function varimax(L, { tol = 1e-12, maxIter = 1000 } = {}) {
  const p = L.length, k = L[0].length;
  const h = L.map((r) => Math.hypot(...r));
  const A = L.map((r, i) => r.map((v) => v / h[i]));
  let T = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? 1 : 0)));
  let d = 0;
  if (k !== 2) throw new Error("varimax here rotates two axes");
  // With two axes the rotation is one angle; iterate the closed-form update until the criterion stops rising.
  for (let it = 0; it < maxIter; it++) {
    const B = A.map((r) => [r[0] * T[0][0] + r[1] * T[1][0], r[0] * T[0][1] + r[1] * T[1][1]]);
    const col2 = [0, 1].map((c) => B.reduce((s, r) => s + r[c] * r[c], 0) / p);
    // G = A' (B^3 - B diag(col2))
    const G = [[0, 0], [0, 0]];
    for (let i = 0; i < p; i++) for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) G[a][c] += A[i][a] * (B[i][c] ** 3 - B[i][c] * col2[c]);
    const { U, S, Vt } = svd2(G);
    T = [[U[0][0] * Vt[0][0] + U[0][1] * Vt[1][0], U[0][0] * Vt[0][1] + U[0][1] * Vt[1][1]],
         [U[1][0] * Vt[0][0] + U[1][1] * Vt[1][0], U[1][0] * Vt[0][1] + U[1][1] * Vt[1][1]]];
    const dn = S[0] + S[1];
    if (dn < d * (1 + tol)) break;
    d = dn;
  }
  const loadings = A.map((r, i) => [h[i] * (r[0] * T[0][0] + r[1] * T[1][0]), h[i] * (r[0] * T[0][1] + r[1] * T[1][1])]);
  return { loadings, T };
}

/** Singular value decomposition of a 2 x 2 matrix: M = U diag(S) Vt. */
export function svd2(M) {
  const [[a, b], [c, d]] = M;
  const MtM = [[a * a + c * c, a * b + c * d], [a * b + c * d, b * b + d * d]];
  const { values, V } = jacobi(MtM);
  const S = values.map((v) => Math.sqrt(Math.max(v, 0)));
  const U = [[0, 0], [0, 0]];
  for (let k = 0; k < 2; k++) {
    const u0 = a * V[0][k] + b * V[1][k], u1 = c * V[0][k] + d * V[1][k];
    const s = Math.hypot(u0, u1);
    if (s > 1e-300) { U[0][k] = u0 / s; U[1][k] = u1 / s; }
  }
  if (S[1] <= 1e-300 * Math.max(1, S[0])) { U[0][1] = -U[1][0]; U[1][1] = U[0][0]; }
  return { U, S, Vt: [[V[0][0], V[1][0]], [V[0][1], V[1][1]]] };
}

/* ---------- statistics ---------- */

export function wcorr(x, y, w) {
  let sw = 0, mx = 0, my = 0;
  for (let i = 0; i < x.length; i++) { sw += w[i]; mx += w[i] * x[i]; my += w[i] * y[i]; }
  mx /= sw; my /= sw;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { const dx = x[i] - mx, dy = y[i] - my; sxy += w[i] * dx * dy; sxx += w[i] * dx * dx; syy += w[i] * dy * dy; }
  return sxy / Math.sqrt(sxx * syy);
}

/** Weighted median: the smallest value at which the cumulative weight reaches half. */
export function wmedian(x, w) {
  const o = Array.from(x, (_, i) => i).sort((i, j) => x[i] - x[j]);
  let tot = 0;
  for (const i of o) tot += w[i];
  let c = 0;
  for (const i of o) { c += w[i]; if (c / tot >= 0.5) return x[i]; }
  return NaN;
}

/** Weighted share of values below v, counting ties as half. */
export function shareBelow(x, w, v) {
  let below = 0, tot = 0;
  for (let i = 0; i < x.length; i++) { tot += w[i]; if (x[i] < v) below += w[i]; else if (x[i] === v) below += w[i] / 2; }
  return below / tot;
}

/* ---------- the model ---------- */

export const z = (j, v) => (v - ITEMS[j].mean) / ITEMS[j].sd;

/**
 * Principal components of the bundled weighted correlation matrix restricted to the chosen items.
 * Axis 1 is signed so that the sample's scores rise with self-placed ideology (codes 1 to 5); axis 2 so that they
 * rise with the share of "Support" answers among the chosen support-or-oppose questions. Rotation "varimax" turns
 * the first two axes by the varimax criterion. Scores are standardised (weighted variance 1 in the full survey).
 */
export function fit(items, { rotate = "none" } = {}) {
  const idx = [...new Set(items)].sort((a, b) => a - b);
  if (idx.length < MIN_ITEMS) return { error: `Choose questions adding up to at least ${MIN_ITEMS}: a plane needs two axes, and two axes need at least three questions.` };
  const R = idx.map((i) => idx.map((j) => CES.R[i][j]));
  const { values, V } = jacobi(R);
  const k = 2;
  let W = idx.map((_, r) => [V[r][0] / Math.sqrt(values[0]), V[r][1] / Math.sqrt(values[1])]); // score weights
  let L = idx.map((_, r) => [V[r][0] * Math.sqrt(values[0]), V[r][1] * Math.sqrt(values[1])]);
  const scores = (Wm) => {
    const n = SAMPLE.n, x = new Float64Array(n), y = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let a = 0, b = 0;
      for (let r = 0; r < idx.length; r++) { const zz = z(idx[r], SAMPLE.X[i * P + idx[r]]); a += Wm[r][0] * zz; b += Wm[r][1] * zz; }
      x[i] = a; y[i] = b;
    }
    return [x, y];
  };
  let [x, y] = scores(W);
  const known = [], share = new Float64Array(SAMPLE.n);
  const binary = idx.filter((j) => j !== ABORTION);
  for (let i = 0; i < SAMPLE.n; i++) {
    if (SAMPLE.ideo[i] >= 1 && SAMPLE.ideo[i] <= 5) known.push(i);
    let s = 0;
    for (const j of binary) s += SAMPLE.X[i * P + j];
    share[i] = s / binary.length;
  }
  const kx = Float64Array.from(known, (i) => x[i]), ki = Float64Array.from(known, (i) => SAMPLE.ideo[i]), kw = Float64Array.from(known, (i) => SAMPLE.w[i]);
  const flip = [wcorr(kx, ki, kw) < 0 ? -1 : 1, wcorr(y, share, SAMPLE.w) < 0 ? -1 : 1];
  W = W.map((r) => [r[0] * flip[0], r[1] * flip[1]]);
  L = L.map((r) => [r[0] * flip[0], r[1] * flip[1]]);
  let T = [[1, 0], [0, 1]];
  if (rotate === "varimax") {
    const vm = varimax(L);
    T = vm.T; L = vm.loadings;
    W = W.map((r) => [r[0] * T[0][0] + r[1] * T[1][0], r[0] * T[0][1] + r[1] * T[1][1]]);
  }
  [x, y] = scores(W);
  if (rotate === "varimax") {
    // Name the rotated axes in the same way: axis 1 rises with ideology, axis 2 with saying "Support".
    const f2 = [wcorr(Float64Array.from(known, (i) => x[i]), ki, kw) < 0 ? -1 : 1, wcorr(y, share, SAMPLE.w) < 0 ? -1 : 1];
    W = W.map((r) => [r[0] * f2[0], r[1] * f2[1]]); L = L.map((r) => [r[0] * f2[0], r[1] * f2[1]]);
    [x, y] = scores(W);
  }
  const ky = Float64Array.from(known, (i) => y[i]);
  const total = idx.length;
  return {
    items: idx, eigen: values, loadings: L, weights: W, rotate, T, x, y, share,
    explained: [L.reduce((s, r) => s + r[0] * r[0], 0) / total, L.reduce((s, r) => s + r[1] * r[1], 0) / total],
    cor: {
      axis1Ideology: wcorr(Float64Array.from(known, (i) => x[i]), ki, kw), axis2Ideology: wcorr(ky, ki, kw),
      axis1Support: wcorr(x, share, SAMPLE.w), axis2Support: wcorr(y, share, SAMPLE.w),
    },
  };
}

/** Indices of the items in the chosen groups, in questionnaire order. */
export function itemsOf(groupIds) {
  const want = new Set(groupIds);
  return ITEMS.map((it, j) => (want.has(it.group) ? j : -1)).filter((j) => j >= 0);
}

/** Check a visitor's answers: an array of P entries, each null (skipped) or one of the item's codes. */
export function checkAnswers(answers) {
  if (!Array.isArray(answers) || answers.length !== P) return "There should be one answer slot per question.";
  for (let j = 0; j < P; j++) {
    const v = answers[j];
    if (v !== null && !ITEMS[j].values.includes(v)) return `Answer ${j + 1} is not one of the question's options.`;
  }
  return "";
}

/**
 * Place a visitor on the fitted axes by least squares on the answered questions: the scores f that make L_a f
 * closest to the answered standardised answers z_a. With every question answered this equals the respondents'
 * standardised scores. Returns { x, y, used, contrib } where contrib[r] is each answered item's part of x and y
 * (they add up to x and y), or { error }.
 */
export function project(model, answers) {
  const bad = checkAnswers(answers);
  if (bad) return { error: bad };
  const rows = model.items.map((j, r) => ({ j, r })).filter(({ j }) => answers[j] !== null);
  if (rows.length < Math.min(MIN_ANSWERS, model.items.length)) {
    return { error: `Answer at least ${Math.min(MIN_ANSWERS, model.items.length)} of the questions used for the axes (${rows.length} so far).`, used: rows.length };
  }
  let a = 0, b = 0, d = 0;
  for (const { r } of rows) { const [l1, l2] = model.loadings[r]; a += l1 * l1; b += l1 * l2; d += l2 * l2; }
  const det = a * d - b * b;
  if (!(det > 1e-9 * Math.max(1, a * d))) return { error: "These answers do not fix a position on both axes: answer a few more questions.", used: rows.length };
  const inv = [[d / det, -b / det], [-b / det, a / det]];
  let x = 0, y = 0;
  const contrib = rows.map(({ j, r }) => {
    const zz = z(j, answers[j]), [l1, l2] = model.loadings[r];
    const m1 = inv[0][0] * l1 + inv[0][1] * l2, m2 = inv[1][0] * l1 + inv[1][1] * l2;
    x += m1 * zz; y += m2 * zz;
    return { j, x: m1 * zz, y: m2 * zz };
  });
  return { x, y, used: rows.length, contrib };
}

/** Weighted medians of the sample's scores for the three main party identifications (pid3 codes 1 to 3). */
export function partyMedians(model) {
  return CES.parties.filter((g) => g.code <= 3).map((g) => {
    const sel = [];
    for (let i = 0; i < SAMPLE.n; i++) if (SAMPLE.pid[i] === g.code) sel.push(i);
    const w = Float64Array.from(sel, (i) => SAMPLE.w[i]);
    return { code: g.code, label: g.label, n: sel.length, x: wmedian(Float64Array.from(sel, (i) => model.x[i]), w), y: wmedian(Float64Array.from(sel, (i) => model.y[i]), w) };
  });
}

/** Weighted mean score on each axis by self-placed ideology (ideo5 codes 1 to 6). */
export function ideologyMeans(model) {
  return CES.ideology.map((g) => {
    let sw = 0, sx = 0, sy = 0, n = 0;
    for (let i = 0; i < SAMPLE.n; i++) if (SAMPLE.ideo[i] === g.code) { const w = SAMPLE.w[i]; sw += w; sx += w * model.x[i]; sy += w * model.y[i]; n++; }
    return { code: g.code, label: g.label, n, x: sx / sw, y: sy / sw };
  });
}

/** The questions with the largest loadings at each end of an axis. */
export function axisEnds(model, axis, k = 3) {
  const rows = model.items.map((j, r) => ({ j, l: model.loadings[r][axis] }));
  const pos = rows.filter((r) => r.l > 0).sort((a, b) => b.l - a.l).slice(0, k);
  const neg = rows.filter((r) => r.l < 0).sort((a, b) => a.l - b.l).slice(0, k);
  return { pos, neg, positive: rows.filter((r) => r.l > 0).length, total: rows.length };
}

/** Correlation across the sample between two fits' axis scores (used to compare an item set with the full one). */
export const agreement = (m1, m2, axis = 0) => wcorr(axis === 0 ? m1.x : m1.y, axis === 0 ? m2.x : m2.y, SAMPLE.w);

/** Marchenko-Pastur upper edge for p uncorrelated items and an effective sample of n. */
export const mpEdge = (p, n = CES.n.effective) => (1 + Math.sqrt(p / n)) ** 2;

/** A random respondent's answers from the sample, for trying the page without answering. */
export function sampleAnswers(i) {
  return ITEMS.map((_, j) => SAMPLE.X[i * P + j]);
}
