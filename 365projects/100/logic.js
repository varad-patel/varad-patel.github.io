// Day 100: Roll-Call Ideology Map. The model, with no DOM code.
// Legislators are placed from their recorded votes by two separate methods: a singular value decomposition of the
// centred vote matrix (equivalently, of the double-centred agreement matrix) and a one-dimensional probabilistic
// spatial model (logistic item response) fitted by penalised maximum likelihood. Long fits are generators, so the
// page can run them in slices and the tests can run them to the end.

import { rng } from "../kit/kit.js";

/** W-NOMINATE's default: a legislator needs this many votes in the period to be placed. */
export const MIN_VOTES = 20;
/** Prior standard deviation of each vote's two parameters in the probabilistic model (Clinton, Jackman and Rivers' default). */
export const ITEM_SD = 5;

/* ------------------------------------------------------------------ decoding */

/**
 * Unpack one chamber of ROLLCALLS. Each member gets votes: Int8Array over every vote (1 yes, -1 no, 0 none or not a
 * member), the window [first, last] in which they were a member, and partyAt(v): their party at vote v.
 */
export function decode(chamber, alphabet) {
  const code = new Int16Array(128).fill(-1);
  for (let i = 0; i < alphabet.length; i++) code[alphabet.charCodeAt(i)] = i;
  const m = chamber.votes.length;
  const pow = [1, 3, 9, 27];
  const members = chamber.members.map(([name, from, first, n, packed, changes], id) => {
    if (!(first >= 0 && n >= 1 && first + n <= m && packed.length === Math.ceil(n / 4))) throw new Error(`member ${name}: bad window`);
    const votes = new Int8Array(m);
    for (let t = 0; t < n; t++) {
      const c = code[packed.charCodeAt(t >> 2)];
      if (c < 0) throw new Error(`member ${name}: bad character`);
      const trit = Math.floor(c / pow[t & 3]) % 3;
      votes[first + t] = trit === 1 ? 1 : trit === 2 ? -1 : 0;
    }
    const partyAt = (v) => { let p = changes[0][1]; for (const [at, q] of changes) if (at <= v) p = q; return chamber.parties[p]; };
    return { id, name, from, first, last: first + n - 1, votes, changes, partyAt };
  });
  return { ...chamber, members, dates: chamber.votes.map((v) => v[0]) };
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const longDate = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/**
 * The whole term, then each calendar year with at least 40 votes: { value, label, detail, from, to, votes }, with ISO
 * dates and the detail naming the first and last vote's dates.
 */
export function periods(dec) {
  const d = dec.dates;
  const one = (value, label, list) => ({ value, label, from: list[0], to: list.at(-1), votes: list.length, detail: `${longDate(list[0])} to ${longDate(list.at(-1))}: ${list.length} votes` });
  const out = [one("all", "Whole term", d)];
  for (const y of [...new Set(d.map((x) => x.slice(0, 4)))]) {
    const inYear = d.filter((x) => x.startsWith(y));
    if (inYear.length >= 40) out.push(one(y, `${y} only`, inYear));
  }
  return out;
}

/**
 * The votes between from and to (ISO dates, inclusive) and the members who cast at least minVotes of them. Each row
 * carries its party: the one recorded at the last vote it cast in the period, and every party it voted under.
 */
export function selectPeriod(dec, from, to, minVotes = MIN_VOTES) {
  const cols = [];
  dec.dates.forEach((d, j) => { if (d >= from && d <= to) cols.push(j); });
  const rows = [];
  let tooFew = 0;
  for (const mem of dec.members) {
    let cast = 0, yes = 0, sat = 0, lastCast = -1;
    const parties = [];
    for (const j of cols) {
      if (j >= mem.first && j <= mem.last) sat++;
      const v = mem.votes[j];
      if (!v) continue;
      cast++; if (v > 0) yes++; lastCast = j;
      const p = mem.partyAt(j);
      if (parties.at(-1) !== p) parties.push(p);
    }
    if (!cast) continue;
    if (cast < minVotes) { tooFew++; continue; }
    rows.push({ ...mem, cast, yes, sat, party: mem.partyAt(lastCast), parties: [...new Set(parties)] });
  }
  return { cols, rows, tooFew, from, to };
}

/** Party sizes in a selection, largest first: [{ party, n }]. */
export function partySizes(rows) {
  const n = new Map();
  for (const r of rows) n.set(r.party, (n.get(r.party) || 0) + 1);
  return [...n.entries()].map(([party, k]) => ({ party, n: k })).sort((a, b) => b.n - a.n || a.party.localeCompare(b.party));
}

/* ------------------------------------------------------------------ the vote matrix */

/** Dense matrix of the selection: x = +1 yes, -1 no, 0 missing (row-major n by m), and each vote's mean over voters. */
export function voteMatrix(sel) {
  const n = sel.rows.length, m = sel.cols.length;
  const X = new Float64Array(n * m), obs = new Uint8Array(n * m), mean = new Float64Array(m);
  const yes = new Int32Array(m), no = new Int32Array(m);
  sel.rows.forEach((r, i) => sel.cols.forEach((j, k) => {
    const v = r.votes[j];
    if (!v) return;
    X[i * m + k] = v; obs[i * m + k] = 1;
    if (v > 0) yes[k]++; else no[k]++;
  }));
  for (let k = 0; k < m; k++) mean[k] = yes[k] + no[k] ? (yes[k] - no[k]) / (yes[k] + no[k]) : 0;
  const C = new Float64Array(n * m); // centred, missing left at 0 (the vote's mean)
  for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) if (obs[i * m + k]) C[i * m + k] = X[i * m + k] - mean[k];
  return { n, m, X, obs, mean, C, yes, no };
}

/* ------------------------------------------------------------------ small dense linear algebra */

/** Eigen-decomposition of a small symmetric matrix by cyclic Jacobi rotations: { values, vectors } sorted from largest, vectors as columns. */
export function symEigen(A) {
  const p = A.length;
  const a = A.map((r) => [...r]);
  const v = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < p; i++) for (let j = i + 1; j < p; j++) off += a[i][j] ** 2;
    if (off < 1e-30) break;
    for (let i = 0; i < p; i++) for (let j = i + 1; j < p; j++) {
      if (Math.abs(a[i][j]) < 1e-300) continue;
      const theta = (a[j][j] - a[i][i]) / (2 * a[i][j]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < p; k++) { const x = a[k][i], y = a[k][j]; a[k][i] = c * x - s * y; a[k][j] = s * x + c * y; }
      for (let k = 0; k < p; k++) { const x = a[i][k], y = a[j][k]; a[i][k] = c * x - s * y; a[j][k] = s * x + c * y; }
      for (let k = 0; k < p; k++) { const x = v[k][i], y = v[k][j]; v[k][i] = c * x - s * y; v[k][j] = s * x + c * y; }
    }
  }
  const order = a.map((r, i) => i).sort((x, y) => a[y][y] - a[x][x]);
  return { values: order.map((i) => a[i][i]), vectors: v.map((row) => order.map((i) => row[i])) };
}

/** Orthonormalise the columns of an m by p matrix (array of columns) in place, by modified Gram-Schmidt. */
function orthonormalise(Q) {
  for (let a = 0; a < Q.length; a++) {
    for (let b = 0; b < a; b++) {
      let d = 0;
      for (let k = 0; k < Q[a].length; k++) d += Q[a][k] * Q[b][k];
      for (let k = 0; k < Q[a].length; k++) Q[a][k] -= d * Q[b][k];
    }
    let s = 0;
    for (const x of Q[a]) s += x * x;
    s = Math.sqrt(s) || 1;
    for (let k = 0; k < Q[a].length; k++) Q[a][k] /= s;
  }
}

/* ------------------------------------------------------------------ method 1: singular value decomposition */

/**
 * The top `dims` right singular vectors of the centred vote matrix C (n by m), by subspace iteration on C'C with
 * dims + 2 vectors and a Rayleigh-Ritz step each round, until the residual ||C'C v - lambda v|| / lambda of each wanted
 * vector is below tol. Yields { iter, residual } after each round; returns { values, V, iterations, total }.
 */
export function* svdSteps(M, { dims = 2, tol = 1e-9, maxIter = 3000, seed = 100 } = {}) {
  const { n, m, C } = M;
  const p = Math.min(dims + 2, m, n);
  const r = rng(seed);
  let Q = Array.from({ length: p }, () => Float64Array.from({ length: m }, () => r() - 0.5));
  orthonormalise(Q);
  let total = 0;
  for (let k = 0; k < n * m; k++) total += C[k] * C[k];
  for (let iter = 1; ; iter++) {
    // Y = C Q (n by p)
    const Y = Array.from({ length: p }, () => new Float64Array(n));
    for (let i = 0; i < n; i++) {
      const row = i * m;
      for (let c = 0; c < p; c++) { let s = 0; const q = Q[c]; for (let k = 0; k < m; k++) s += C[row + k] * q[k]; Y[c][i] = s; }
    }
    yield { iter, residual: NaN };
    // Rayleigh-Ritz: G = Y'Y = Q' C'C Q
    const G = Array.from({ length: p }, (_, a) => Array.from({ length: p }, (_, b) => { let s = 0; for (let i = 0; i < n; i++) s += Y[a][i] * Y[b][i]; return s; }));
    const { values, vectors } = symEigen(G);
    const V = vectors[0].map((_, c) => { const v = new Float64Array(m); for (let a = 0; a < p; a++) { const w = vectors[a][c]; if (w) for (let k = 0; k < m; k++) v[k] += w * Q[a][k]; } return v; });
    const YV = vectors[0].map((_, c) => { const y = new Float64Array(n); for (let a = 0; a < p; a++) { const w = vectors[a][c]; if (w) for (let i = 0; i < n; i++) y[i] += w * Y[a][i]; } return y; });
    // Z = C' (C V) = C'C V (m by p)
    const Z = Array.from({ length: p }, () => new Float64Array(m));
    for (let i = 0; i < n; i++) {
      const row = i * m;
      for (let c = 0; c < p; c++) { const y = YV[c][i]; if (y) { const z = Z[c]; for (let k = 0; k < m; k++) z[k] += C[row + k] * y; } }
    }
    let residual = 0;
    for (let d = 0; d < dims; d++) {
      let s = 0;
      for (let k = 0; k < m; k++) s += (Z[d][k] - values[d] * V[d][k]) ** 2;
      residual = Math.max(residual, Math.sqrt(s) / Math.max(values[d], 1e-300));
    }
    if (residual < tol || iter >= maxIter) return { values: values.slice(0, dims), V: V.slice(0, dims), iterations: iter, total, converged: residual < tol, residual };
    yield { iter, residual };
    Q = Z;
    orthonormalise(Q);
  }
}

/** Run a step generator to the end and return its result. */
export function finish(gen) {
  for (;;) { const s = gen.next(); if (s.done) return s.value; }
}

/**
 * Legislators' coordinates from the vote loadings V: each one's least-squares position on the votes they cast,
 * min over z of the sum over their votes of (c_ij - z . v_j)^2. With every vote cast this is exactly the row of U S.
 * Rows from `from` to `to` (all by default), so the page can place members a slice at a time.
 */
export function positions(M, V, from = 0, to = M.n) {
  const { m, C, obs } = M;
  const dims = V.length;
  return Array.from({ length: Math.max(0, to - from) }, (_, r) => {
    const i = from + r;
    const G = Array.from({ length: dims }, () => new Array(dims).fill(0)), b = new Array(dims).fill(0);
    for (let k = 0; k < m; k++) {
      if (!obs[i * m + k]) continue;
      const c = C[i * m + k];
      for (let a = 0; a < dims; a++) { b[a] += c * V[a][k]; for (let e = 0; e < dims; e++) G[a][e] += V[a][k] * V[e][k]; }
    }
    if (dims === 1) return [b[0] / G[0][0]];
    const det = G[0][0] * G[1][1] - G[0][1] * G[1][0];
    return [(G[1][1] * b[0] - G[0][1] * b[1]) / det, (G[0][0] * b[1] - G[1][0] * b[0]) / det];
  });
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/** The sign convention: each dimension is turned so that the median member of the largest party is not below zero. */
export function orientation(rows, scores) {
  const big = partySizes(rows)[0].party;
  const dims = scores[0].length;
  return Array.from({ length: dims }, (_, d) => {
    const mine = rows.map((r, i) => (r.party === big ? scores[i][d] : null)).filter((x) => x != null);
    const med = median(mine);
    const tie = Math.abs(med) < 1e-12 ? mine.reduce((s, x) => s + x, 0) : med;
    return tie < 0 ? -1 : 1;
  });
}

/** The whole first method on a selection: oriented, scaled so the furthest member on dimension 1 sits at 1 or -1. */
export function* scaleSteps(sel, opts = {}) {
  const M = voteMatrix(sel);
  yield { iter: 0 };
  const gen = svdSteps(M, { dims: 2, ...opts });
  let s;
  while (!(s = gen.next()).done) yield s.value;
  const svd = s.value;
  // Each member's own fit is cheap, but all of them together are not: a slice of rows at a time.
  const raw = [];
  for (let i = 0; i < M.n; i += 120) {
    yield { iter: svd.iterations, placing: i };
    raw.push(...positions(M, svd.V, i, Math.min(M.n, i + 120)));
  }
  const sign = orientation(sel.rows, raw);
  const z = raw.map((p) => p.map((x, d) => x * sign[d]));
  const V = svd.V.map((v, d) => v.map((x) => x * sign[d]));
  const scale = Math.max(...z.map((p) => Math.abs(p[0])));
  return {
    M, V, raw: z, sign, scale, iterations: svd.iterations, converged: svd.converged,
    coords: z.map((p) => [p[0] / scale, p[1] / scale]),
    share: svd.values.map((l) => l / svd.total),
    values: svd.values,
  };
}

/* ------------------------------------------------------------------ fit statistics */

/**
 * How well a model's predictions reproduce the votes: correct share and APRE, the aggregate proportional reduction
 * in error against always predicting each vote's majority: sum(minority - errors) / sum(minority).
 * predict(i, k) returns true for a predicted yes.
 */
export function classify(M, predict) {
  const { n, m, X, obs } = M;
  let right = 0, total = 0, minority = 0, errors = 0;
  for (let k = 0; k < m; k++) {
    let y = 0, no = 0, wrong = 0;
    for (let i = 0; i < n; i++) {
      if (!obs[i * m + k]) continue;
      const yes = X[i * m + k] > 0;
      yes ? y++ : no++;
      if (predict(i, k) !== yes) wrong++;
    }
    total += y + no; right += y + no - wrong; errors += wrong; minority += Math.min(y, no);
  }
  return { correct: total ? right / total : NaN, apre: minority ? (minority - errors) / minority : NaN, errors, minority, total };
}

/** The decomposition's own prediction with the first `dims` dimensions: yes when mean + z . v > 0. */
export const svdClassify = (fit, dims) => classify(fit.M, (i, k) => {
  let s = fit.M.mean[k];
  for (let d = 0; d < dims; d++) s += fit.raw[i][d] * fit.V[d][k];
  return s > 0;
});

/* ------------------------------------------------------------------ method 2: probabilistic spatial model */

const sigma = (t) => (t >= 0 ? 1 / (1 + Math.exp(-t)) : Math.exp(t) / (1 + Math.exp(t)));
/** log(1 + e^t) without overflow. */
const softplus = (t) => (t > 0 ? t + Math.log1p(Math.exp(-t)) : Math.log1p(Math.exp(t)));

/** The observed votes in compressed form, by member (rows) and by vote (columns): index and 1 for yes, 0 for no. */
export function observations(M) {
  const { n, m, X, obs } = M;
  let nnz = 0;
  for (let k = 0; k < n * m; k++) nnz += obs[k];
  const rowStart = new Int32Array(n + 1), rowIdx = new Int32Array(nnz), rowY = new Uint8Array(nnz);
  const colStart = new Int32Array(m + 1), colIdx = new Int32Array(nnz), colY = new Uint8Array(nnz);
  for (let i = 0, t = 0; i < n; i++) {
    rowStart[i] = t;
    for (let k = 0; k < m; k++) if (obs[i * m + k]) { rowIdx[t] = k; rowY[t++] = X[i * m + k] > 0 ? 1 : 0; colStart[k + 1]++; }
    rowStart[i + 1] = t;
  }
  for (let k = 0; k < m; k++) colStart[k + 1] += colStart[k];
  const fill = colStart.slice(0, m);
  for (let i = 0; i < n; i++) for (let t = rowStart[i]; t < rowStart[i + 1]; t++) { const k = rowIdx[t], u = fill[k]++; colIdx[u] = i; colY[u] = rowY[t]; }
  return { n, m, nnz, rowStart, rowIdx, rowY, colStart, colIdx, colY };
}

/**
 * The log posterior, up to a constant, of P(yes) = logistic(a_k + b_k x_i) with priors x ~ N(0, 1) and
 * a, b ~ N(0, ITEM_SD^2): the penalised log-likelihood that the fit maximises.
 */
export function objective(O, x, a, b) {
  let f = 0;
  for (let k = 0; k < O.m; k++) {
    for (let t = O.colStart[k]; t < O.colStart[k + 1]; t++) { const eta = a[k] + b[k] * x[O.colIdx[t]]; f -= O.colY[t] ? softplus(-eta) : softplus(eta); }
    f -= (a[k] * a[k] + b[k] * b[k]) / (2 * ITEM_SD * ITEM_SD);
  }
  for (let i = 0; i < O.n; i++) f -= (x[i] * x[i]) / 2;
  return f;
}

/**
 * Fit the model by block coordinate ascent. Each round takes one Newton step for every vote's (a, b) with the
 * positions fixed, then one for every position with the votes fixed. Each step is first tried at `relax` times the
 * Newton step (over-relaxation, which roughly halves the number of rounds here) and halved until it does not lower
 * that block's term of the objective; every block's term is strictly concave, so a round never lowers the total. It then moves along the two
 * directions that leave every probability unchanged, x -> c (x + d) with a -> a - b d and b -> b / c, to the point
 * the priors prefer; both moves have closed forms. Stops when no position moved by more than tol in a round, or
 * after maxRounds. Yields { round } after every 40,000 or so votes' worth of work, so a slice never runs long; returns
 * { x, a, b, f, rounds, converged }.
 */
export function* irtSteps(O, start, { tol = 1e-5, maxRounds = 1000, relax = 1.5 } = {}) {
  const { n, m, rowStart, rowIdx, rowY, colStart, colIdx, colY } = O;
  const x = Float64Array.from(start);
  const a = new Float64Array(m), b = new Float64Array(m);
  const prec = 1 / (ITEM_SD * ITEM_SD);
  // Yield after about 40,000 votes' worth of work, whatever the shape of the matrix.
  const colChunk = Math.max(1, Math.floor(40000 / Math.max(1, O.nnz / m))), rowChunk = Math.max(1, Math.floor(40000 / Math.max(1, O.nnz / n)));
  for (let round = 1; ; round++) {
    for (let k = 0; k < m; k++) {
      let g0 = -a[k] * prec, g1 = -b[k] * prec, h00 = prec, h01 = 0, h11 = prec, before = -(a[k] * a[k] + b[k] * b[k]) * prec / 2;
      for (let t = colStart[k]; t < colStart[k + 1]; t++) {
        const xi = x[colIdx[t]], eta = a[k] + b[k] * xi, p = sigma(eta), e = colY[t] - p, w = p * (1 - p);
        g0 += e; g1 += e * xi; h00 += w; h01 += w * xi; h11 += w * xi * xi;
        before -= colY[t] ? softplus(-eta) : softplus(eta);
      }
      const det = h00 * h11 - h01 * h01;
      let da = relax * (h11 * g0 - h01 * g1) / det, db = relax * (h00 * g1 - h01 * g0) / det;
      for (let half = 0; half < 40; half++) {
        const na = a[k] + da, nb = b[k] + db;
        let after = -(na * na + nb * nb) * prec / 2;
        for (let t = colStart[k]; t < colStart[k + 1]; t++) { const eta = na + nb * x[colIdx[t]]; after -= colY[t] ? softplus(-eta) : softplus(eta); }
        if (after >= before) { a[k] = na; b[k] = nb; break; }
        da /= 2; db /= 2;
      }
      if (k % colChunk === colChunk - 1) yield { round };
    }
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const xi = x[i];
      let g = -xi, h = 1, before = -xi * xi / 2;
      for (let t = rowStart[i]; t < rowStart[i + 1]; t++) {
        const k = rowIdx[t], eta = a[k] + b[k] * xi, p = sigma(eta);
        g += b[k] * (rowY[t] - p); h += b[k] * b[k] * p * (1 - p);
        before -= rowY[t] ? softplus(-eta) : softplus(eta);
      }
      let dx = relax * g / h;
      for (let half = 0; half < 40; half++) {
        const nx = xi + dx;
        let after = -nx * nx / 2;
        for (let t = rowStart[i]; t < rowStart[i + 1]; t++) { const k = rowIdx[t], eta = a[k] + b[k] * nx; after -= rowY[t] ? softplus(-eta) : softplus(eta); }
        if (after >= before) { x[i] = nx; moved = Math.max(moved, Math.abs(dx)); break; }
        dx /= 2;
      }
      if (i % rowChunk === rowChunk - 1) yield { round };
    }
    // The likelihood depends on x only through a + b x. Shift: x + d, a - b d. Then scale: c x, b / c.
    let sx = 0, sab = 0, sbb = 0;
    for (let i = 0; i < n; i++) sx += x[i];
    for (let k = 0; k < m; k++) { sab += a[k] * b[k]; sbb += b[k] * b[k]; }
    const d = (sab * prec - sx) / (n + sbb * prec);
    for (let i = 0; i < n; i++) x[i] += d;
    for (let k = 0; k < m; k++) a[k] -= b[k] * d;
    let sxx = 0;
    for (let i = 0; i < n; i++) sxx += x[i] * x[i];
    const c = sxx > 0 && sbb > 0 ? Math.pow((sbb * prec) / sxx, 0.25) : 1;
    for (let i = 0; i < n; i++) x[i] *= c;
    for (let k = 0; k < m; k++) b[k] /= c;
    moved = Math.max(moved, Math.abs(d) + Math.abs(c - 1) * Math.max(...x.map(Math.abs)));
    if (moved < tol || round >= maxRounds) return { x, a, b, f: objective(O, x, a, b), rounds: round, converged: moved < tol };
    yield { round, moved };
  }
}

/** Standardise to mean 0 and standard deviation 1. */
export const standardise = (v) => {
  const k = v.length, mu = v.reduce((s, x) => s + x, 0) / k;
  const sd = Math.sqrt(v.reduce((s, x) => s + (x - mu) ** 2, 0) / k) || 1;
  return Array.from(v, (x) => (x - mu) / sd);
};

/** Starting positions: the decomposition's dimension 1, standardised, or seeded random draws from N(0, 1). */
export function starts(fit, seeds = [1]) {
  return [
    { label: "from the decomposition's dimension 1", x: standardise(fit.raw.map((p) => p[0])) },
    ...seeds.map((s) => { const r = rng(s); return { label: `from random positions (seed ${s})`, x: fit.raw.map(() => r.normal()) }; }),
  ];
}

/** Turn a finished fit to the sign convention and add each position's standard error given the vote parameters. */
export function finishIrt(O, rows, res) {
  const [sign] = orientation(rows, Array.from(res.x, (v) => [v]));
  const se = Array.from(res.x, (xi, i) => {
    let h = 1;
    for (let t = O.rowStart[i]; t < O.rowStart[i + 1]; t++) { const k = O.rowIdx[t], p = sigma(res.a[k] + res.b[k] * xi); h += res.b[k] ** 2 * p * (1 - p); }
    return 1 / Math.sqrt(h);
  });
  return { ...res, sign, x: Array.from(res.x, (v) => v * sign), b: Array.from(res.b, (v) => v * sign), a: Array.from(res.a), se };
}

/** The probabilistic model's own prediction: yes when P(yes) > 0.5. */
export const irtClassify = (M, fit) => classify(M, (i, k) => fit.a[k] + fit.b[k] * fit.x[i] > 0);

/* ------------------------------------------------------------------ comparing the two */

export function pearson(x, y) {
  const n = x.length;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += x[i]; my += y[i]; }
  mx /= n; my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
}

/** Ranks from 1, ties sharing their average rank. */
export function ranks(v) {
  const idx = Array.from(v, (_, i) => i).sort((a, b) => v[a] - v[b]);
  const r = new Array(v.length);
  for (let s = 0; s < idx.length;) {
    let e = s;
    while (e + 1 < idx.length && v[idx[e + 1]] === v[idx[s]]) e++;
    for (let t = s; t <= e; t++) r[idx[t]] = (s + e) / 2 + 1;
    s = e + 1;
  }
  return r;
}
export const spearman = (x, y) => pearson(ranks(x), ranks(y));

/** The members whose rank differs most between the two methods. */
export function disagreements(rows, a, b, k = 5) {
  const ra = ranks(a), rb = ranks(b);
  return rows.map((r, i) => ({ i, name: r.name, party: r.party, rankA: ra[i], rankB: rb[i], gap: Math.abs(ra[i] - rb[i]) }))
    .sort((p, q) => q.gap - p.gap || p.name.localeCompare(q.name)).slice(0, k);
}

/* ------------------------------------------------------------------ reading the dimensions */

/**
 * The votes most strongly correlated with a dimension: Pearson correlation between the yes (1) / no (0) votes cast and
 * the voters' scores. Each comes with its split by party: { k, r, yes, no, parties: [{ party, yes, no }] }.
 */
export function dimensionVotes(sel, fit, d, k = 5) {
  const { n, m, X, obs } = fit.M;
  const out = [];
  for (let c = 0; c < m; c++) {
    const xs = [], ys = [];
    for (let i = 0; i < n; i++) if (obs[i * m + c]) { xs.push(fit.raw[i][d]); ys.push(X[i * m + c] > 0 ? 1 : 0); }
    const r = pearson(xs, ys);
    if (Number.isFinite(r)) out.push({ k: c, r });
  }
  out.sort((p, q) => Math.abs(q.r) - Math.abs(p.r) || p.k - q.k);
  return out.slice(0, k).map((o) => {
    const split = new Map();
    for (let i = 0; i < n; i++) {
      if (!obs[i * m + o.k]) continue;
      const p = sel.rows[i].party;
      if (!split.has(p)) split.set(p, { party: p, yes: 0, no: 0 });
      X[i * m + o.k] > 0 ? split.get(p).yes++ : split.get(p).no++;
    }
    return { ...o, yes: fit.M.yes[o.k], no: fit.M.no[o.k], parties: [...split.values()].sort((p, q) => q.yes + q.no - (p.yes + p.no)) };
  });
}

/** Median and interquartile range of each party's coordinates on one dimension. */
export function partySummary(rows, coords, d) {
  return partySizes(rows).map(({ party, n }) => {
    const v = rows.map((r, i) => (r.party === party ? coords[i][d] : null)).filter((x) => x != null).sort((a, b) => a - b);
    const q = (p) => { const pos = (v.length - 1) * p, lo = Math.floor(pos), hi = Math.ceil(pos); return v[lo] + (v[hi] - v[lo]) * (pos - lo); };
    return { party, n, median: q(0.5), q1: q(0.25), q3: q(0.75), min: v[0], max: v.at(-1) };
  });
}

/* ------------------------------------------------------------------ search */

const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Find members by name or constituency. An exact name wins; otherwise every member whose folded name or place
 * contains every word of the query. Returns { matches, error }.
 */
export function findMember(rows, query) {
  const q = fold(String(query || ""));
  if (!q) return { matches: [], error: "Type part of a name or a constituency." };
  if (String(query).length > 80) return { matches: [], error: "That is longer than any name here: 80 characters at most." };
  // An exact name, or an exact constituency or district ("NY-3" is not "NY-13"), wins.
  const exact = rows.filter((r) => fold(r.name) === q || fold(r.from) === q);
  if (exact.length) return { matches: exact, error: null };
  const words = q.split(" ");
  // Matches on the name come before matches on the place, then alphabetical.
  const matches = rows.filter((r) => { const h = `${fold(r.name)} ${fold(r.from)}`; return words.every((w) => h.includes(w)); })
    .map((r) => ({ r, byName: words.every((w) => fold(r.name).includes(w)) ? 0 : 1 }))
    .sort((a, b) => a.byName - b.byName || a.r.name.localeCompare(b.r.name)).map((x) => x.r);
  return { matches, error: matches.length ? null : "Nobody of that name or place cast enough votes in this period to be placed." };
}

/** Whether fits from several starting points reached the same maximum of the log posterior (to within 0.01). */
export const sameMaximum = (fs) => fs.length > 0 && Math.max(...fs) - Math.min(...fs) <= 0.01;
