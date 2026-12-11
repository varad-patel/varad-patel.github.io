// Day 108: Backsliding Detector. The model, with no DOM code.
// Change points in a V-Dem index by penalised weighted least squares, found exactly with PELT (and, for
// comparison, approximately with binary segmentation), using V-Dem's own standard deviations as the noise.

/* ------------------------------------------------------------------ unpacking the data module */

/** Decode one packed value (two characters) or null for "!!". */
export function decodePair(s, i, alphabet) {
  const a = s[i], b = s[i + 1];
  if (a === "!" && b === "!") return null;
  const ia = alphabet.indexOf(a), ib = alphabet.indexOf(b);
  if (ia < 0 || ib < 0) throw new Error(`bad packed value at ${i}`);
  return ia * 91 + ib;
}

/** The years and values of one index for one country: { years, y, lo, hi, sd } with missing years dropped. */
export function seriesOf(data, country, key) {
  const n = country.end - country.start + 1;
  const col = (k) => {
    const j = data.vars.findIndex((v) => v.key === k);
    return Array.from({ length: n }, (_, t) => {
      const raw = decodePair(country.d, (j * n + t) * 2, data.alphabet);
      return raw == null ? null : raw / data.vars[j].scale;
    });
  };
  const y = col(key), lo = col(`${key}Lo`), hi = col(`${key}Hi`), sd = col(`${key}Sd`);
  const out = { years: [], y: [], lo: [], hi: [], sd: [] };
  for (let t = 0; t < n; t++) {
    if (y[t] == null) continue;
    out.years.push(country.start + t);
    out.y.push(y[t]);
    out.lo.push(lo[t] ?? y[t]);
    out.hi.push(hi[t] ?? y[t]);
    out.sd.push(sd[t]);
  }
  return out;
}

/** Keep the years in [from, to]. */
export function clip(s, from, to) {
  const keep = s.years.map((yr, i) => (yr >= from && yr <= to ? i : -1)).filter((i) => i >= 0);
  const pick = (a) => keep.map((i) => a[i]);
  return { years: pick(s.years), y: pick(s.y), lo: pick(s.lo), hi: pick(s.hi), sd: pick(s.sd) };
}

/* ------------------------------------------------------------------ the noise */

/** Smallest standard deviation used, so that one very precise year cannot dominate the fit. */
export const SD_FLOOR = 0.005;

/**
 * Noise per year. "vdem": V-Dem's own posterior standard deviation (the *_sd variable), or half the 68% interval
 * where it is missing, never below SD_FLOOR. "series": one constant, estimated from the series itself as
 * 1.4826 MAD(first differences) / sqrt(2), a robust estimate that ignores the few large jumps.
 */
export function noise(s, kind = "vdem") {
  if (kind === "series") {
    const d = [];
    for (let i = 1; i < s.y.length; i++) d.push(s.y[i] - s.y[i - 1]);
    const sigma = Math.max(SD_FLOOR, (1.4826 * mad(d)) / Math.SQRT2);
    return s.y.map(() => sigma);
  }
  return s.y.map((_, i) => {
    const v = s.sd[i] != null && s.sd[i] > 0 ? s.sd[i] : (s.hi[i] - s.lo[i]) / 2;
    return Math.max(SD_FLOOR, Number.isFinite(v) ? v : SD_FLOOR);
  });
}
export function mad(a) {
  if (!a.length) return 0;
  const med = median(a);
  return median(a.map((x) => Math.abs(x - med)));
}
function median(a) {
  const s = [...a].sort((x, y) => x - y), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

/* ------------------------------------------------------------------ segment costs */

/** Parameters per segment: 1 for a level, 2 for a level and a trend. */
export const PARAMS = { level: 1, trend: 2 };

/**
 * Weighted least-squares cost of fitting one segment, from prefix sums, so each segment costs O(1).
 * cost(s, e) covers observations s .. e-1 and equals sum w_t (y_t - fit_t)^2 with w_t = 1 / sigma_t^2:
 * minus twice the Gaussian log-likelihood, up to a constant, when the noise is independent with sd sigma_t.
 */
export function makeCost(y, sigma, t, model = "level") {
  const n = y.length;
  const P = { w: [0], wt: [0], wtt: [0], wy: [0], wty: [0], wyy: [0] };
  for (let i = 0; i < n; i++) {
    const w = 1 / sigma[i] ** 2, x = t[i] - t[0];
    P.w.push(P.w[i] + w); P.wt.push(P.wt[i] + w * x); P.wtt.push(P.wtt[i] + w * x * x);
    P.wy.push(P.wy[i] + w * y[i]); P.wty.push(P.wty[i] + w * x * y[i]); P.wyy.push(P.wyy[i] + w * y[i] * y[i]);
  }
  const sum = (k, s, e) => P[k][e] - P[k][s];
  const levelCost = (s, e) => {
    const W = sum("w", s, e), Wy = sum("wy", s, e);
    return Math.max(0, sum("wyy", s, e) - (Wy * Wy) / W);
  };
  const trendCost = (s, e) => {
    if (e - s < 2) return 0;
    const W = sum("w", s, e), Wt = sum("wt", s, e), Wy = sum("wy", s, e);
    const Stt = sum("wtt", s, e) - (Wt * Wt) / W, Sty = sum("wty", s, e) - (Wt * Wy) / W, Syy = sum("wyy", s, e) - (Wy * Wy) / W;
    return Math.max(0, Stt > 1e-12 ? Syy - (Sty * Sty) / Stt : Syy);
  };
  const fit = (s, e) => {
    const W = sum("w", s, e), Wt = sum("wt", s, e), Wy = sum("wy", s, e);
    if (model === "level" || e - s < 2) return { a: Wy / W, b: 0, W };
    const Stt = sum("wtt", s, e) - (Wt * Wt) / W, Sty = sum("wty", s, e) - (Wt * Wy) / W;
    const b = Stt > 1e-12 ? Sty / Stt : 0;
    return { a: (Wy - b * Wt) / W, b, W }; // fitted value at x = a + b x, with x = t - t[0]
  };
  return { n, cost: model === "trend" ? trendCost : levelCost, fit, t0: t[0] };
}

/** The penalty per change point: m (k + 1) ln n, the Schwarz (BIC) penalty as in the changepoint R package, times m. */
export const penaltyFor = (model, n, mult = 1) => mult * (PARAMS[model] + 1) * Math.log(n);

/* ------------------------------------------------------------------ the search */

/**
 * PELT (Killick, Fearnhead and Eckley 2012): minimise sum of segment costs + beta * (number of changes) over all
 * segmentations whose segments have at least minSeg observations. F(t) is the best penalised cost of y[0..t-1];
 * F(t) = min over earlier change points s of F(s) + cost(s, t) + beta. A candidate s with
 * F(s) + cost(s, t) >= F(t) can never again be the best last change point once the new segment is at least minSeg
 * long, so it is dropped minSeg steps later (the pruning stays exact with a minimum segment length).
 * Returns { cps: indices where a new segment starts, penalised, evaluations }.
 */
export function pelt(cost, n, beta, minSeg = 1) {
  const F = new Array(n + 1).fill(Infinity), last = new Array(n + 1).fill(-1);
  F[0] = -beta;
  let R = [{ s: 0, dead: Infinity }];
  let evaluations = 0;
  for (let t = 1; t <= n; t++) {
    const vals = new Map();
    if (t >= minSeg) {
      let best = Infinity, arg = -1;
      for (const c of R) {
        if (t - c.s < minSeg) continue;
        const v = F[c.s] + cost(c.s, t);
        evaluations++;
        vals.set(c.s, v);
        if (v + beta < best - 1e-12) { best = v + beta; arg = c.s; }
      }
      F[t] = best; last[t] = arg;
    }
    R = R.filter((c) => {
      if (c.dead !== Infinity && t >= c.dead + minSeg) return false;
      if (c.dead === Infinity && vals.has(c.s) && vals.get(c.s) > F[t] + 1e-9) c.dead = t;
      return true;
    });
    if (Number.isFinite(F[t])) R.push({ s: t, dead: Infinity });
  }
  return { cps: backtrack(last, n), penalised: F[n], evaluations };
}
function backtrack(last, n) {
  const cps = [];
  for (let t = n; t > 0 && last[t] > 0; t = last[t]) cps.unshift(last[t]);
  return cps;
}

/** Optimal partitioning without pruning (Jackson et al. 2005): the same minimum by brute force over s, O(n^2). */
export function optimalPartitioning(cost, n, beta, minSeg = 1) {
  const F = new Array(n + 1).fill(Infinity), last = new Array(n + 1).fill(-1);
  F[0] = -beta;
  for (let t = minSeg; t <= n; t++) {
    for (let s = 0; s <= t - minSeg; s++) {
      if (s > 0 && s < minSeg) continue;
      if (!Number.isFinite(F[s])) continue;
      const v = F[s] + cost(s, t) + beta;
      if (v < F[t] - 1e-12) { F[t] = v; last[t] = s; }
    }
  }
  return { cps: backtrack(last, n), penalised: F[n] };
}

/**
 * Binary segmentation (Scott and Knott 1974): split the segment whose best split lowers the cost most, as long as
 * that saving is larger than beta. Fast and simple, but not guaranteed to find the minimum.
 */
export function binarySegmentation(cost, n, beta, minSeg = 1) {
  const bestSplit = (s, e) => {
    let gain = -Infinity, at = -1;
    const whole = cost(s, e);
    for (let k = s + minSeg; k <= e - minSeg; k++) {
      const g = whole - cost(s, k) - cost(k, e);
      if (g > gain) { gain = g; at = k; }
    }
    return { s, e, gain, at };
  };
  const cps = [];
  let open = [bestSplit(0, n)];
  for (;;) {
    open.sort((a, b) => b.gain - a.gain);
    const top = open[0];
    if (!top || top.at < 0 || !(top.gain > beta)) break;
    cps.push(top.at);
    open = [...open.slice(1), bestSplit(top.s, top.at), bestSplit(top.at, top.e)];
  }
  cps.sort((a, b) => a - b);
  return { cps, penalised: penalisedCost(cost, n, beta, cps) };
}

/** Total segment cost plus beta per change point, for a given set of change points. */
export function penalisedCost(cost, n, beta, cps) {
  const b = [0, ...cps, n];
  let total = 0;
  for (let i = 0; i < b.length - 1; i++) total += cost(b[i], b[i + 1]);
  return total + beta * cps.length;
}

/* ------------------------------------------------------------------ reading the result */

const Z = 1.959963984540054;

/**
 * The fit check. A segment fits when every year in it lies within FIT_LIMIT of its own standard deviations of the
 * segment's fitted level (or line): |y_t - fit_t| / sigma_t <= 3. Under the model (independent normal errors with
 * sd sigma_t) a year is that far out by chance about once in 370. A segment that fails is not level (or not
 * straight): the series moves inside it, so the mean level is not a fair summary, and the shifts into and out of it
 * are not read against the uncertainty.
 */
export const FIT_LIMIT = 3;

/**
 * Segments and breaks in words and numbers. For each break: the change in level, and two z-scores that use V-Dem's
 * uncertainty in two ways. zIndep treats the yearly errors as independent (the model's own assumption): the
 * segment means then have standard errors 1 / sqrt(sum of weights). zCorr is the cautious reading: if the errors
 * were perfectly correlated within a segment, a segment mean would be as uncertain as a single year, so the
 * standard error of the change is sqrt(sbar_before^2 + sbar_after^2), sbar being the weighted mean sd.
 * For the trend model the change is the step between the last fitted value before the break and the first after,
 * and both z-scores use the two years either side of the break.
 * Each segment also gets the fit check (FIT_LIMIT): its standardised residuals, the year furthest from the fit and the
 * years beyond the limit. A break next to a segment that fails has the verdict "misfit" whatever its z-scores; the
 * z-score verdict is kept as zVerdict.
 */
export function describe(s, sigma, cps, model) {
  const t = s.years;
  const C = makeCost(s.y, sigma, t, model);
  const bounds = [0, ...cps, s.y.length];
  const segments = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const a = bounds[i], b = bounds[i + 1];
    const f = C.fit(a, b);
    const at = (k) => f.a + f.b * (t[k] - C.t0);
    let wsum = 0, wsd = 0;
    for (let k = a; k < b; k++) { const w = 1 / sigma[k] ** 2; wsum += w; wsd += w * sigma[k]; }
    const resid = [];
    for (let k = a; k < b; k++) resid.push({ year: t[k], z: (s.y[k] - at(k)) / sigma[k] });
    const worst = resid.reduce((m, r) => (Math.abs(r.z) > Math.abs(m.z) ? r : m), resid[0]);
    const outside = resid.filter((r) => Math.abs(r.z) > FIT_LIMIT);
    segments.push({ from: t[a], to: t[b - 1], n: b - a, start: at(a), end: at(b - 1), slope: f.b, mean: model === "level" ? f.a : null, seIndep: 1 / Math.sqrt(wsum), sdBar: wsd / wsum, i0: a, i1: b,
      worst, outside, fits: outside.length === 0 });
  }
  const breaks = cps.map((cp, j) => {
    const before = segments[j], after = segments[j + 1];
    let delta, zIndep, zCorr;
    if (model === "level") {
      delta = after.mean - before.mean;
      zIndep = delta / Math.hypot(before.seIndep, after.seIndep);
      zCorr = delta / Math.hypot(before.sdBar, after.sdBar);
    } else {
      delta = after.start - before.end;
      const se = Math.hypot(sigma[cp - 1], sigma[cp]);
      zIndep = zCorr = delta / se;
    }
    const zVerdict = Math.abs(zCorr) >= Z ? "clear" : Math.abs(zIndep) >= Z ? "independent-only" : "within";
    const misfit = [before, after].filter((g) => !g.fits);
    return { year: t[cp], prevYear: t[cp - 1], index: cp, delta, zIndep, zCorr, verdict: misfit.length ? "misfit" : zVerdict, zVerdict, misfit, before, after };
  });
  return { segments, breaks };
}

/** Run the detector on a series with the chosen settings. */
export function detect(s, { model = "level", method = "pelt", mult = 1, minSeg = 1, noiseKind = "vdem" } = {}) {
  const n = s.y.length;
  if (n < 2 * minSeg) return { error: `This period has ${n} ${n === 1 ? "year" : "years"} of data; at least ${2 * minSeg} are needed to look for a change with segments of at least ${minSeg} ${minSeg === 1 ? "year" : "years"}.`, n };
  if (s.y.some((v) => !Number.isFinite(v))) return { error: "The series contains a value that is not a number.", n };
  const sigma = noise(s, noiseKind);
  const C = makeCost(s.y, sigma, s.years, model);
  const beta = penaltyFor(model, n, mult);
  const run = method === "binseg" ? binarySegmentation : pelt;
  const res = run(C.cost, n, beta, minSeg);
  const other = (method === "binseg" ? pelt : binarySegmentation)(C.cost, n, beta, minSeg);
  return { n, beta, sigma, ...res, ...describe(s, sigma, res.cps, model), other: { method: method === "binseg" ? "pelt" : "binseg", cps: other.cps, penalised: other.penalised } };
}

/* ------------------------------------------------------------------ testing the detector on series with known breaks */

/**
 * A simulated series: length n, noise sd sigma[t] (independent, or AR(1) with correlation rho and the same sd), and
 * a level that jumps by +-size at `breaks` random positions at least `gap` apart and `gap` from the ends.
 * rng is a seeded generator from the kit. Returns { y, truth: indices of the true breaks }.
 */
export function simulate(rng, { n, sigma, breaks = 1, size = 0.1, rho = 0, gap = 5, level = 0.5 }) {
  const truth = [];
  for (let tries = 0; truth.length < breaks && tries < 500; tries++) {
    const k = rng.int(gap, n - gap);
    if (truth.every((c) => Math.abs(c - k) >= gap)) truth.push(k);
  }
  truth.sort((a, b) => a - b);
  let mu = level, e = 0;
  const y = [];
  for (let t = 0; t < n; t++) {
    if (truth.includes(t)) mu += (rng() < 0.5 ? -1 : 1) * size;
    const z = rng.normal(0, 1);
    e = t === 0 ? z : rho * e + Math.sqrt(1 - rho * rho) * z;
    y.push(mu + sigma[t] * e);
  }
  return { y, truth };
}

/** Match found breaks to true ones within tol positions (each used once): { hits, misses, false }. */
export function score(truth, found, tol = 2) {
  const used = new Set();
  let hits = 0;
  for (const c of truth) {
    let best = -1, bd = Infinity;
    found.forEach((f, i) => { const d = Math.abs(f - c); if (!used.has(i) && d <= tol && d < bd) { bd = d; best = i; } });
    if (best >= 0) { used.add(best); hits++; }
  }
  return { hits, misses: truth.length - hits, false: found.length - used.size };
}

/**
 * One batch of the simulation check, so the interface can run it in slices. Half the series have no break and half
 * have `breaks` breaks. Adds to and returns the running totals.
 */
export function simulateBatch(rng, settings, count, totals = { series: 0, quiet: 0, quietAlarms: 0, falseBreaks: 0, trueBreaks: 0, hits: 0 }) {
  const { n, sigma, model, mult, minSeg, size, rho, breaks = 1, method = "pelt" } = settings;
  const beta = penaltyFor(model, n, mult);
  const t = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < count; i++) {
    const withBreaks = (totals.series + i) % 2 === 1;
    const sim = simulate(rng, { n, sigma, breaks: withBreaks ? breaks : 0, size, rho, gap: Math.max(5, minSeg + 2) });
    const C = makeCost(sim.y, sigma, t, model);
    const found = (method === "binseg" ? binarySegmentation : pelt)(C.cost, n, beta, minSeg).cps;
    const sc = score(sim.truth, found);
    if (!withBreaks) { totals.quiet++; if (found.length) totals.quietAlarms++; }
    totals.falseBreaks += sc.false;
    totals.trueBreaks += sim.truth.length;
    totals.hits += sc.hits;
  }
  totals.series += count;
  return totals;
}
