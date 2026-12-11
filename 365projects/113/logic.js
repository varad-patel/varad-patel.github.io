// Day 113: Policy Diffusion Curves. The model, with no DOM code.
// S-curves fitted to the cumulative number of adopting states, a permutation test of whether adopters had more
// earlier-adopting neighbours than chance, and a discrete-time event-history logit (Berry and Berry 1990).

import { stats, rng, linalg } from "../kit/kit.js";

/* ------------------------------------------------------------------ data */

/** Unpack the bundled module into states, sources and policies with their adoptions. */
export function decode(data) {
  const states = data.states.map(([code, name], i) => ({ i, code, name, neighbours: data.neighbours[i] }));
  const sources = data.sources.map(([name, ref, noAKHI]) => ({ name, ref, noAKHI: Boolean(noAKHI) }));
  const policies = data.policies.map(([id, description, s, t, flat]) => {
    const adoptions = [];
    for (let k = 0; k < flat.length; k += 2) adoptions.push({ state: flat[k], year: flat[k + 1] });
    return { id, description, source: sources[s], topic: data.topics[t], adoptions };
  });
  return { states, sources, policies, topics: data.topics };
}

/** The states a policy could have been adopted by: all 50, less Alaska and Hawaii when the source left them out. */
export function eligible(policy, states) {
  const skip = new Set(policy.source.noAKHI ? ["AK", "HI"] : []);
  return states.filter((s) => !skip.has(s.code)).map((s) => s.i);
}

/** Year of adoption per state index, or null. */
export function yearsByState(policy, nStates) {
  const out = new Array(nStates).fill(null);
  for (const a of policy.adoptions) out[a.state] = a.year;
  return out;
}

/** Cumulative adopters at the end of each year from `from` to `to`, with the number adopting that year. */
export function cumulative(policy, from, to) {
  const perYear = new Map();
  for (const a of policy.adoptions) perYear.set(a.year, (perYear.get(a.year) || 0) + 1);
  let count = policy.adoptions.filter((a) => a.year < from).length;
  const out = [];
  for (let y = from; y <= to; y++) {
    const fresh = perYear.get(y) || 0;
    count += fresh;
    out.push({ year: y, count, fresh });
  }
  return out;
}

export function span(policy) {
  const ys = policy.adoptions.map((a) => a.year);
  return { first: Math.min(...ys), last: Math.max(...ys) };
}

/* ------------------------------------------------------------- S-curves */

export const logisticShape = (t, r, t0) => 1 / (1 + Math.exp(-r * (t - t0)));
export const normalShape = (t, mu, sigma) => stats.normalCdf(t, mu, sigma);
export const LN81 = Math.log(81); // a logistic goes from 10% to 90% of its ceiling in ln(81)/r years

/**
 * Least squares for N(t) = K * shape(t; a, b) at fixed (a, b): K has a closed form, and because the error is a convex
 * quadratic in K, the best K inside [kMin, kMax] is the unconstrained best clipped to that range.
 */
export function profile(points, shape, a, b, kMin, kMax) {
  let sgy = 0, sgg = 0;
  const g = points.map((p) => shape(p.t, a, b));
  for (let i = 0; i < points.length; i++) { sgy += g[i] * points[i].y; sgg += g[i] * g[i]; }
  let K = sgg > 0 ? sgy / sgg : kMax;
  K = Math.min(kMax, Math.max(kMin, K));
  let sse = 0;
  for (let i = 0; i < points.length; i++) sse += (points[i].y - K * g[i]) ** 2;
  return { K, sse };
}

/** Nelder-Mead on a function of two variables. */
export function nelderMead(f, start, step, opts = {}) {
  return run(nelderMeadSteps(f, start, step, opts));
}

export function* nelderMeadSteps(f, start, step, { iters = 400, tol = 1e-10 } = {}) {
  let simplex = [start, [start[0] + step[0], start[1]], [start[0], start[1] + step[1]]].map((x) => ({ x, v: f(x) }));
  for (let k = 0; k < iters; k++) {
    if (k % 20 === 19) yield k;
    simplex.sort((p, q) => p.v - q.v);
    const [best, mid, worst] = simplex;
    if (Math.abs(worst.v - best.v) <= tol * (Math.abs(best.v) + 1e-12) && Math.hypot(worst.x[0] - best.x[0], worst.x[1] - best.x[1]) < 1e-7) break;
    const c = [(best.x[0] + mid.x[0]) / 2, (best.x[1] + mid.x[1]) / 2];
    const at = (t) => { const x = [c[0] + t * (worst.x[0] - c[0]), c[1] + t * (worst.x[1] - c[1])]; return { x, v: f(x) }; };
    const r = at(-1);
    if (r.v < best.v) { const e = at(-2); simplex[2] = e.v < r.v ? e : r; }
    else if (r.v < mid.v) simplex[2] = r;
    else {
      const cc = r.v < worst.v ? at(-0.5) : at(0.5);
      if (cc.v < Math.min(worst.v, r.v)) simplex[2] = cc;
      else simplex = [best, ...[mid, worst].map((p) => { const x = [best.x[0] + (p.x[0] - best.x[0]) / 2, best.x[1] + (p.x[1] - best.x[1]) / 2]; return { x, v: f(x) }; })];
    }
  }
  simplex.sort((p, q) => p.v - q.v);
  return simplex[0];
}

export const R_MIN = 0.01, R_MAX = 5; // per year: a 10-to-90 span from 439 years down to 0.9 years

/**
 * Fit a logistic or a cumulative normal curve to points [{ t, y }] by least squares.
 * kind: "logistic" (parameters r, t0) or "normal" (parameters mu, sigma). The ceiling K is fitted inside
 * [kMin, kMax], or fixed when kMin === kMax. The search: a grid over the steepness (log scale) and the midpoint, then
 * Nelder-Mead from the five best separated grid cells; the best of those is kept and the number of starts that reach
 * it is reported.
 */
export function fitCurve(points, kind, opts = {}) {
  return run(fitCurveSteps(points, kind, opts));
}

/** Drive a generator to its end and return its value. */
export function run(gen) {
  for (;;) { const s = gen.next(); if (s.done) return s.value; }
}

/** fitCurve as a generator that yields after each row of the grid and each refinement, so it can run in slices. */
export function* fitCurveSteps(points, kind, { kMin, kMax, tMin, tMax } = {}) {
  if (!points.length) return { error: "No years to fit." };
  const ts = points.map((p) => p.t);
  tMin ??= Math.min(...ts) - 20;
  tMax ??= Math.max(...ts) + 60;
  kMin ??= Math.max(...points.map((p) => p.y));
  kMax ??= kMin;
  // Steepness as log r, and sigma as log(pi / (r sqrt 3)) so both kinds search the same range of widths.
  const toShape = kind === "normal"
    ? (lr, m) => [(t) => normalShape(t, m, Math.PI / (Math.exp(lr) * Math.sqrt(3)))]
    : (lr, m) => [(t) => logisticShape(t, Math.exp(lr), m)];
  const lo = Math.log(R_MIN), hi = Math.log(R_MAX);
  const clampX = (x) => [Math.min(hi, Math.max(lo, x[0])), Math.min(tMax, Math.max(tMin, x[1]))];
  const evalAt = (x) => {
    const [lr, m] = clampX(x);
    const [shape] = toShape(lr, m);
    return profile(points, (t) => shape(t), 0, 0, kMin, kMax);
  };
  const f = (x) => evalAt(x).sse;

  const NR = 40, NM = Math.min(160, Math.max(60, Math.round(tMax - tMin)));
  const grid = [];
  for (let i = 0; i < NR; i++) {
    for (let j = 0; j < NM; j++) {
      const x = [lo + ((hi - lo) * i) / (NR - 1), tMin + ((tMax - tMin) * j) / (NM - 1)];
      grid.push({ x, v: f(x), i, j });
    }
    yield "grid";
  }
  grid.sort((a, b) => a.v - b.v);
  const starts = [];
  for (const g of grid) {
    if (starts.every((s) => Math.abs(s.i - g.i) > 3 || Math.abs(s.j - g.j) > 6)) starts.push(g);
    if (starts.length === 5) break;
  }
  const step = [(hi - lo) / (NR - 1), (tMax - tMin) / (NM - 1)];
  const runs = [];
  for (const st of starts) {
    const r = yield* nelderMeadSteps(f, st.x, step);
    runs.push({ x: clampX(r.x), v: r.v });
    yield "refine";
  }
  runs.sort((a, b) => a.v - b.v);
  const best = runs[0].v <= grid[0].v ? runs[0] : { x: grid[0].x, v: grid[0].v };
  const { K, sse } = evalAt(best.x);
  const r = Math.exp(best.x[0]);
  const my = stats.mean(points.map((p) => p.y));
  const sst = points.reduce((s, p) => s + (p.y - my) ** 2, 0);
  const agree = runs.filter((x) => x.v <= best.v * (1 + 1e-6) + 1e-9).length;
  const out = {
    kind, K, sse, n: points.length, r2: sst > 0 ? 1 - sse / sst : NaN, rmse: Math.sqrt(sse / points.length),
    r, mid: best.x[1], width: LN81 / r, starts: runs.length, agree,
    steepCap: best.x[0] >= hi - 1e-6, flatCap: best.x[0] <= lo + 1e-6,
    midAtEdge: best.x[1] <= tMin + 1e-6 || best.x[1] >= tMax - 1e-6,
    kAt: kMin === kMax ? "fixed" : K >= kMax - 1e-9 ? "max" : K <= kMin + 1e-9 ? "min" : null,
  };
  if (kind === "normal") { out.sigma = Math.PI / (r * Math.sqrt(3)); out.mu = best.x[1]; out.width = 2 * 1.2815515655446004 * out.sigma; }
  else out.t0 = best.x[1];
  out.at = (t) => K * (kind === "normal" ? normalShape(t, out.mu, out.sigma) : logisticShape(t, r, out.t0));
  return out;
}

/** Fit both curves to a policy over its first-to-last adoption years (plus the year before the first, at zero). */
export function fitPolicy(policy, states, opts = {}) {
  return run(fitPolicySteps(policy, states, opts));
}

export function* fitPolicySteps(policy, states, { ceiling = "free" } = {}) {
  const pool = eligible(policy, states);
  const { first, last } = span(policy);
  const series = cumulative(policy, first - 1, last);
  const points = series.map((s) => ({ t: s.year, y: s.count }));
  const n = policy.adoptions.length;
  const kMax = pool.length;
  const kMin = ceiling === "all" ? kMax : n;
  if (n < 4 || last - first < 2) {
    return { error: n < 4 ? `Only ${n} ${n === 1 ? "state has" : "states have"} adopted this policy; at least 4 are needed to fit a curve.` : "Every adoption falls within two years, so there is no curve to fit: the policy arrived almost at once.", series, pool, first, last };
  }
  const logistic = yield* fitCurveSteps(points, "logistic", { kMin, kMax });
  const normal = yield* fitCurveSteps(points, "normal", { kMin, kMax });
  return { series, pool, first, last, logistic, normal };
}

/* ------------------------------------------------------------- neighbours */

/**
 * The neighbour gap. For every adoption, take the share of the adopting state's neighbours that had adopted by the end
 * of the year before, and subtract the average of the same share over every state still at risk that year (not yet
 * adopted, adopters included). The gap is the mean of those differences over all adoptions. Years with no adoption add
 * nothing. Only states in the pool count, as adopters, as states at risk and as neighbours.
 */
export function neighbourGap(years, pool, neighbours) {
  return gapWith(years, prepareGap(pool, neighbours));
}

/** The pool's states that have a neighbour in the pool, with those neighbours, worked out once per policy. */
export function prepareGap(pool, neighbours) {
  const inPool = new Set(pool);
  const users = [], nbs = [];
  for (const s of pool) {
    const list = neighbours[s].filter((j) => inPool.has(j));
    if (list.length) { users.push(s); nbs.push(Int32Array.from(list)); }
  }
  return { users, nbs };
}

export function gapWith(years, { users, nbs }) {
  const adoptYears = [...new Set(users.map((s) => years[s]).filter((y) => y != null))].sort((a, b) => a - b);
  let sumAdopt = 0, sumRisk = 0, events = 0;
  for (const t of adoptYears) {
    let riskSum = 0, riskN = 0, adoptSum = 0, adoptN = 0;
    for (let u = 0; u < users.length; u++) {
      const ys = years[users[u]];
      if (ys != null && ys < t) continue; // already adopted
      const list = nbs[u];
      let k = 0;
      for (let q = 0; q < list.length; q++) { const yj = years[list[q]]; if (yj != null && yj <= t - 1) k++; }
      const x = k / list.length;
      riskSum += x; riskN++;
      if (ys === t) { adoptSum += x; adoptN++; }
    }
    sumAdopt += adoptSum; sumRisk += adoptN * (riskSum / riskN); events += adoptN;
  }
  return events ? { adopters: sumAdopt / events, atRisk: sumRisk / events, gap: (sumAdopt - sumRisk) / events, events } : null;
}

/**
 * Permutation test of the neighbour gap: shuffle the states' outcomes (adoption year or none) among the pool, keeping
 * the number of adopters and every adoption year, and count how often the gap is at least as large as observed.
 * The pool is the eligible states that have a neighbour (Alaska and Hawaii have none).
 */
export function neighbourTest(policy, states, opts = {}) {
  return run(neighbourTestSteps(policy, states, opts));
}

export function* neighbourTestSteps(policy, states, { perms = 1999, seed = 113 } = {}) {
  const pool = eligible(policy, states).filter((s) => states[s].neighbours.length);
  const years = yearsByState(policy, states.length);
  const neighbours = states.map((s) => s.neighbours);
  const prep = prepareGap(pool, neighbours);
  const obs = gapWith(years, prep);
  if (!obs || obs.events < 3) return { error: "Fewer than three adopting states have a neighbour, so there is nothing to test." };
  const values = pool.map((s) => years[s]);
  const r = rng(seed);
  const sim = new Array(perms);
  let atLeast = 0;
  const shuffled = years.slice();
  for (let k = 0; k < perms; k++) {
    const v = r.shuffle(values);
    pool.forEach((s, i) => { shuffled[s] = v[i]; });
    sim[k] = gapWith(shuffled, prep).gap;
    if (sim[k] >= obs.gap - 1e-12) atLeast++;
    if (k % 10 === 9) yield k + 1;
  }
  const sorted = [...sim].sort((a, b) => a - b);
  return { ...obs, p: (1 + atLeast) / (perms + 1), perms, sim, pool, nullMean: stats.mean(sim), null95: sorted[Math.floor(0.95 * (perms - 1))] };
}

/* --------------------------------------------------------- event history */

/** State-years at risk: from the first adoption anywhere to the last, each eligible state with a neighbour until it adopts. */
export function riskSet(policy, states) {
  const pool = eligible(policy, states).filter((s) => states[s].neighbours.length);
  const years = yearsByState(policy, states.length);
  const { first, last } = span(policy);
  const rows = [];
  for (const s of pool) {
    const nb = states[s].neighbours;
    for (let t = first; t <= last; t++) {
      if (years[s] != null && years[s] < t) break;
      const prior = nb.filter((j) => years[j] != null && years[j] <= t - 1).length;
      rows.push({ state: s, year: t, y: years[s] === t ? 1 : 0, x: prior / nb.length });
    }
  }
  return { rows, first, last, pool };
}

const sigmoid = (z) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/** Logistic regression by Newton-Raphson with step halving. X rows include the intercept column if wanted. */
export function logit(X, y, opts = {}) {
  return run(logitSteps(X, y, opts));
}

export function* logitSteps(X, y, { maxIter = 100, tol = 1e-9 } = {}) {
  const p = X[0].length, n = y.length;
  const Xf = new Float64Array(n * p);
  for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) Xf[i * p + j] = X[i][j];
  const lin = (b, i) => { let z = 0; for (let j = 0; j < p; j++) z += Xf[i * p + j] * b[j]; return z; };
  const ll = (b) => {
    let s = 0;
    for (let i = 0; i < n; i++) { const z = lin(b, i); s += y[i] * z - (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z))); }
    return s;
  };
  const hessian = (b) => {
    const g = new Array(p).fill(0);
    const H = Array.from({ length: p }, () => new Array(p).fill(0));
    for (let i = 0; i < n; i++) {
      const mu = sigmoid(lin(b, i)), w = mu * (1 - mu), r = y[i] - mu;
      for (let a = 0; a < p; a++) {
        const xa = Xf[i * p + a];
        g[a] += r * xa;
        for (let c = 0; c <= a; c++) H[a][c] += w * xa * Xf[i * p + c];
      }
    }
    for (let a = 0; a < p; a++) for (let c = a + 1; c < p; c++) H[a][c] = H[c][a];
    return { g, H };
  };
  let beta = new Array(p).fill(0);
  let cur = ll(beta), converged = false, iter = 0;
  for (; iter < maxIter; iter++) {
    const { g, H } = hessian(beta);
    let step;
    try { step = linalg.solve(H, g); } catch { return { error: "singular" }; }
    let t = 1, next = beta, val = cur, improved = false;
    for (let h = 0; h < 30; h++) {
      next = beta.map((b, j) => b + t * step[j]);
      val = ll(next);
      if (val >= cur - 1e-12) { improved = true; break; }
      t /= 2;
    }
    if (!improved) break; // no step improves the fit: stop, and let the caller see whether it converged
    yield iter;
    const moved = Math.max(...step.map((v) => Math.abs(v * t)));
    beta = next; cur = val;
    if (moved < tol) { converged = true; iter++; break; }
  }
  const { H } = hessian(beta);
  let cov;
  try { cov = linalg.inverse(H); } catch { return { error: "singular", beta, converged }; }
  return { beta, se: cov.map((r, j) => Math.sqrt(r[j])), ll: cur, converged, iter };
}

/**
 * Logit with one intercept per year (year effects) and one covariate x, by Newton-Raphson. The Hessian is a diagonal
 * block for the years bordered by the covariate, so each Newton step is solved through the Schur complement:
 * dBeta = (gB - sum c_t gA_t / d_t) / (h - sum c_t^2 / d_t), dA_t = (gA_t - c_t dBeta) / d_t.
 * Years in which no state, or every state, adopted carry no information about beta (their intercept runs off to
 * minus or plus infinity) and are dropped first.
 */
export function logitYearEffects(rows, opts = {}) {
  return run(logitYearEffectsSteps(rows, opts));
}

export function* logitYearEffectsSteps(rows, { maxIter = 200, tol = 1e-10 } = {}) {
  const byYear = new Map();
  for (const r of rows) { if (!byYear.has(r.year)) byYear.set(r.year, []); byYear.get(r.year).push(r); }
  const years = [...byYear.keys()].filter((t) => { const g = byYear.get(t); const e = g.reduce((s, r) => s + r.y, 0); return e > 0 && e < g.length; }).sort((a, b) => a - b);
  const groups = years.map((t) => byYear.get(t));
  const used = groups.flat();
  if (!groups.length) return { error: "no year has both adopters and non-adopters", used: 0, years: 0, events: 0 };
  const alpha = groups.map((g) => { const e = g.reduce((s, r) => s + r.y, 0) / g.length; return Math.log(e / (1 - e)); });
  let beta = 0;
  const ll = (a, b) => {
    let s = 0;
    groups.forEach((g, k) => { for (const r of g) { const z = a[k] + b * r.x; s += r.y * z - (z > 0 ? z + Math.log1p(Math.exp(-z)) : Math.log1p(Math.exp(z))); } });
    return s;
  };
  let cur = ll(alpha, beta), converged = false, info = 0;
  for (let iter = 0; iter < maxIter; iter++) {
    let gB = 0, h = 0;
    const gA = [], d = [], c = [];
    groups.forEach((g, k) => {
      let ga = 0, dk = 0, ck = 0;
      for (const r of g) { const mu = sigmoid(alpha[k] + beta * r.x), w = mu * (1 - mu); ga += r.y - mu; dk += w; ck += w * r.x; gB += (r.y - mu) * r.x; h += w * r.x * r.x; }
      gA.push(ga); d.push(dk); c.push(ck);
    });
    let schur = h, num = gB;
    for (let k = 0; k < groups.length; k++) { schur -= (c[k] * c[k]) / d[k]; num -= (c[k] * gA[k]) / d[k]; }
    info = schur;
    if (!(schur > 1e-12)) return { error: "the neighbour share does not vary within the years that have adoptions", used: used.length, years: groups.length, events: used.reduce((s, r) => s + r.y, 0) };
    const dB = num / schur;
    const dA = gA.map((ga, k) => (ga - c[k] * dB) / d[k]);
    let t = 1, nextA, nextB, val;
    for (let hlf = 0; hlf < 40; hlf++) {
      nextA = alpha.map((a, k) => a + t * dA[k]); nextB = beta + t * dB;
      val = ll(nextA, nextB);
      if (val >= cur - 1e-12) break;
      t /= 2;
    }
    const moved = Math.max(Math.abs(dB * t), ...dA.map((x) => Math.abs(x * t)));
    for (let k = 0; k < alpha.length; k++) alpha[k] = nextA[k];
    beta = nextB; cur = val;
    if (moved < tol) { converged = true; break; }
    yield iter;
  }
  // Variance of beta at the estimate: the inverse of the Schur complement.
  let h = 0, schur;
  const d = [], c = [];
  groups.forEach((g, k) => { let dk = 0, ck = 0; for (const r of g) { const mu = sigmoid(alpha[k] + beta * r.x), w = mu * (1 - mu); dk += w; ck += w * r.x; h += w * r.x * r.x; } d.push(dk); c.push(ck); });
  schur = h; for (let k = 0; k < groups.length; k++) schur -= (c[k] * c[k]) / d[k];
  return { beta, se: Math.sqrt(1 / schur), alpha, years: groups.length, used: used.length, events: used.reduce((s, r) => s + r.y, 0), ll: cur, converged, info };
}

const twoSided = (z) => 2 * (1 - stats.normalCdf(Math.abs(z)));

/**
 * Discrete-time event-history model of adoption: logit P(adopt in year t | not yet) = time terms + b * (share of
 * neighbours that had adopted by the end of year t - 1). time: "trend" (a quadratic in years since the first
 * adoption) or "year" (a separate intercept for each year, which absorbs anything that hit every state in that year).
 */
export function eventHistory(policy, states, opts = {}) {
  return run(eventHistorySteps(policy, states, opts));
}

export function* eventHistorySteps(policy, states, { time = "trend" } = {}) {
  const { rows, first, last } = riskSet(policy, states);
  yield "risk set";
  const events = rows.reduce((s, r) => s + r.y, 0);
  const base = { stateYears: rows.length, events, time };
  if (events < 5) return { ...base, error: `Only ${events} adoption${events === 1 ? "" : "s"} by states with neighbours; at least 5 are needed.` };
  const xs = rows.map((r) => r.x);
  if (Math.max(...xs) - Math.min(...xs) < 1e-12) return { ...base, error: "The share of neighbours that had adopted never varies, so its effect cannot be estimated." };
  let beta, se, used = rows.length, usedEvents = events, years = null, converged;
  if (time === "year") {
    const f = yield* logitYearEffectsSteps(rows);
    if (f.error) return { ...base, error: `With a separate rate for each year the effect cannot be estimated: ${f.error}.` };
    ({ beta, se, used, years, converged } = f);
    usedEvents = f.events;
  } else {
    const L = Math.max(1, last - first);
    const X = rows.map((r) => { const tau = (r.year - first) / L; return [1, tau, tau * tau, r.x]; });
    const f = yield* logitSteps(X, rows.map((r) => r.y));
    if (f.error) return { ...base, error: "The model cannot be estimated for this policy (the time terms and the neighbour share are not separable)." };
    beta = f.beta[3]; se = f.se[3]; converged = f.converged;
  }
  if (!converged || !Number.isFinite(beta) || !Number.isFinite(se) || Math.abs(beta) > 25 || se > 100) {
    return { ...base, error: "The estimate does not settle (the adoptions are almost perfectly predicted), so no coefficient is reported." };
  }
  const z = beta / se;
  return { ...base, beta, se, z, p: twoSided(z), or: Math.exp(beta), orLo: Math.exp(beta - 1.959963984540054 * se), orHi: Math.exp(beta + 1.959963984540054 * se), used, usedEvents, years };
}
