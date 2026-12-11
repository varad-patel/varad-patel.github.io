// Day 106: Democracy Indices Disagree. The model, with no DOM code.
// Eight indices are put on one scale (percentile rank within the year, with ties kept as a range), the gaps
// between them are measured, and a gap is traced to V-Dem components with a Shapley decomposition.

/* ------------------------------------------------------------------ the indices and V-Dem's components */

/** The eight indices compared. "vdem" marks the five whose aggregation formula is published in the V-Dem codebook. */
export const INDICES = [
  { key: "edi", label: "Electoral democracy index", short: "V-Dem electoral", tag: "v2x_polyarchy", by: "V-Dem", range: "0 to 1", vdem: true },
  { key: "ldi", label: "Liberal democracy index", short: "V-Dem liberal", tag: "v2x_libdem", by: "V-Dem", range: "0 to 1", vdem: true, comp: "liberal" },
  { key: "pdi", label: "Participatory democracy index", short: "V-Dem participatory", tag: "v2x_partipdem", by: "V-Dem", range: "0 to 1", vdem: true, comp: "partip" },
  { key: "ddi", label: "Deliberative democracy index", short: "V-Dem deliberative", tag: "v2x_delibdem", by: "V-Dem", range: "0 to 1", vdem: true, comp: "delib" },
  { key: "gdi", label: "Egalitarian democracy index", short: "V-Dem egalitarian", tag: "v2x_egaldem", by: "V-Dem", range: "0 to 1", vdem: true, comp: "egal" },
  { key: "lied", label: "Lexical Index of Electoral Democracy", short: "Lexical index (LIED)", tag: "e_lexical_index", by: "Skaaning", range: "levels 0 to 6" },
  { key: "bmr", label: "Boix-Miller-Rosato democracy", short: "Boix-Miller-Rosato", tag: "e_boix_regime", by: "Boix, Miller and Rosato", range: "0 or 1" },
  { key: "wgi", label: "Voice and Accountability (WGI)", short: "WGI voice", tag: "GOV_WGI_VA.EST", by: "World Bank", range: "about -2.5 to 2.5" },
];
export const indexOf = (key) => INDICES.find((i) => i.key === key);

/** V-Dem components and subcomponents, named as in the V-Dem Codebook v16 (sections 2.1 and 2.2). */
export const PARTS = {
  elecoff: { label: "Elected officials index", tag: "v2x_elecoff", group: "electoral" },
  frefair: { label: "Clean elections index", tag: "v2xel_frefair", group: "electoral" },
  frassoc: { label: "Freedom of association thick index", tag: "v2x_frassoc_thick", group: "electoral" },
  suffr: { label: "Share of population with suffrage", tag: "v2x_suffr", group: "electoral" },
  freexp: { label: "Freedom of expression and alternative sources of information index", tag: "v2x_freexp_altinf", group: "electoral" },
  liberal: { label: "Liberal component index", tag: "v2x_liberal", group: "liberal", component: true },
  rol: { label: "Equality before the law and individual liberty index", tag: "v2xcl_rol", group: "liberal" },
  jucon: { label: "Judicial constraints on the executive index", tag: "v2x_jucon", group: "liberal" },
  legcon: { label: "Legislative constraints on the executive index", tag: "v2xlg_legcon", group: "liberal" },
  partip: { label: "Participatory component index", tag: "v2x_partip", group: "partip", component: true },
  cspart: { label: "Civil society participation index", tag: "v2x_cspart", group: "partip" },
  dd: { label: "Direct popular vote index", tag: "v2xdd_dd", group: "partip" },
  locelec: { label: "Local government index", tag: "v2xel_locelec", group: "partip" },
  regelec: { label: "Regional government index", tag: "v2xel_regelec", group: "partip" },
  delib: { label: "Deliberative component index", tag: "v2xdl_delib", group: "delib", component: true },
  egal: { label: "Egalitarian component index", tag: "v2x_egal", group: "egal", component: true },
  eqprotec: { label: "Equal protection index", tag: "v2xeg_eqprotec", group: "egal" },
  eqaccess: { label: "Equal access index", tag: "v2xeg_eqaccess", group: "egal" },
  eqdr: { label: "Equal distribution of resources index", tag: "v2xeg_eqdr", group: "egal" },
};
const ELECTORAL = ["elecoff", "frefair", "frassoc", "suffr", "freexp"];
const COMPONENT_LEAVES = { liberal: ["rol", "jucon", "legcon"], partip: ["cspart", "dd", "locelec", "regelec"], delib: ["delib"], egal: ["eqprotec", "eqaccess", "eqdr"] };

/** The lowest-level parts (leaves) whose values feed an index through V-Dem's formulas. */
export function leavesOf(key) {
  const idx = indexOf(key);
  if (!idx?.vdem) return [];
  return idx.comp ? [...ELECTORAL, ...COMPONENT_LEAVES[idx.comp]] : [...ELECTORAL];
}

/** V-Dem codebook 2.1.1: v2x_polyarchy = .5 MPI + .5 API. */
export function electoralFormula(p) {
  const mpi = p.elecoff * p.frefair * p.frassoc * p.suffr * p.freexp;
  const api = p.elecoff / 8 + p.frefair / 4 + p.frassoc / 4 + p.suffr / 8 + p.freexp / 4;
  return 0.5 * mpi + 0.5 * api;
}
/** Codebook 2.2.8, 2.2.12, 2.2.17 and 2.2.18: each component from its subcomponents. */
export function componentFormula(comp, p) {
  if (comp === "liberal") return (p.rol + p.jucon + p.legcon) / 3;
  if (comp === "partip") return (p.cspart + Math.max(p.locelec, p.regelec) + p.dd) / 3;
  if (comp === "delib") return p.delib; // built from five indicators by Bayesian factor analysis: no formula to open
  if (comp === "egal") return (p.eqprotec + p.eqaccess + p.eqdr) / 3;
  throw new Error(`unknown component ${comp}`);
}
/** Codebook 2.1.2 to 2.1.5: .25 EDI^1.585 + .25 C + .5 EDI^1.585 C. */
export const highLevel = (edi, c) => 0.25 * edi ** 1.585 + 0.25 * c + 0.5 * edi ** 1.585 * c;

/** The index's value computed from its leaves by V-Dem's published formulas. */
export function formula(key, p) {
  const edi = electoralFormula(p);
  const idx = indexOf(key);
  return idx.comp ? highLevel(edi, componentFormula(idx.comp, p)) : edi;
}

/* ------------------------------------------------------------------ unpacking the data module */

/** Decode one packed value (two characters) or return null for "!!". */
export function decodePair(s, i, alphabet) {
  const a = s[i], b = s[i + 1];
  if (a === "!" && b === "!") return null;
  const ia = alphabet.indexOf(a), ib = alphabet.indexOf(b);
  if (ia < 0 || ib < 0) throw new Error(`bad packed value at ${i}`);
  return ia * 91 + ib;
}

/** Turn the packed module into { years, countries: [{ name, id, v: { key: [value or null per year] } }] }. */
export function unpack(data) {
  const Y = data.years.length;
  const code = new Int16Array(128).fill(-1);
  for (let i = 0; i < data.alphabet.length; i++) code[data.alphabet.charCodeAt(i)] = i;
  const BANG = 33; // "!": the first character of the missing-value marker "!!"
  const countries = data.countries.map((c) => {
    const v = {};
    // Each variable is decoded the first time it is read, so the page only pays for what it shows.
    data.vars.forEach((spec, k) => {
      Object.defineProperty(v, spec.key, {
        enumerable: true, configurable: true,
        get() {
          const shift = spec.offset * spec.scale; // a whole number, so (raw - shift) / scale is exact to the stored digits
          const out = new Array(Y);
          for (let y = 0; y < Y; y++) {
            const i = (k * Y + y) * 2, a = c.d.charCodeAt(i), b = c.d.charCodeAt(i + 1);
            if (a === BANG && b === BANG) { out[y] = null; continue; }
            const ia = code[a], ib = code[b];
            if (ia < 0 || ib < 0) throw new Error(`bad packed value for ${c.name}`);
            out[y] = (ia * 91 + ib - shift) / spec.scale;
          }
          Object.defineProperty(v, spec.key, { value: out, enumerable: true, writable: true, configurable: true });
          return out;
        },
        set(value) { Object.defineProperty(v, spec.key, { value, enumerable: true, writable: true, configurable: true }); },
      });
    });
    return { name: c.name, id: c.id, v };
  });
  return { years: data.years, countries };
}

/* ------------------------------------------------------------------ the common scale */

const lowerBound = (arr, x) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < x) lo = m + 1; else hi = m; } return lo; };
const upperBound = (arr, x) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= x) lo = m + 1; else hi = m; } return lo; };
const EPS = 1e-9;

/**
 * Percentile rank of x within the sorted values, with ties kept as a range: countries below take up
 * [0, lo], countries with the same value [lo, hi]. With self = true, x is one of the values (its own
 * country); otherwise x replaces the country's value and is ranked against the others (pass others sorted).
 */
export function rankRange(sorted, x) {
  const n = sorted.length;
  const below = lowerBound(sorted, x - EPS);
  const tie = upperBound(sorted, x + EPS) - below;
  return { lo: (100 * below) / n, hi: (100 * (below + tie)) / n, mid: (100 * (below + tie / 2)) / n };
}

/**
 * The common scale for one year. sample: countries with a value on every chosen index that has data this
 * year. Returns { year, keys, sample, sorted: { key: values }, rank(country, key) }.
 */
export function scaleYear(world, yearIndex, keys) {
  const withData = keys.filter((k) => world.countries.some((c) => c.v[k][yearIndex] != null));
  const sample = world.countries.filter((c) => withData.every((k) => c.v[k][yearIndex] != null));
  const sorted = {};
  for (const k of withData) sorted[k] = sample.map((c) => c.v[k][yearIndex]).sort((a, b) => a - b);
  // The parts' distributions are needed only to explain a gap, so each is sorted the first time it is asked for.
  const leafCache = {};
  const leafSorted = new Proxy(leafCache, {
    get(target, key) {
      if (typeof key !== "string" || !PARTS[key]) return undefined;
      if (!target[key]) target[key] = sample.map((c) => c.v[key]?.[yearIndex]).filter((v) => v != null).sort((a, b) => a - b);
      return target[key];
    },
  });
  return {
    year: world.years[yearIndex], yearIndex, keys: withData, missing: keys.filter((k) => !withData.includes(k)),
    sample, sorted, leafSorted,
    rank: (c, k) => rankRange(sorted[k], c.v[k][yearIndex]),
  };
}

/** Signed distance between two rank ranges: positive when a sits above b, zero when they overlap. */
export function rangeGap(a, b) {
  if (a.lo > b.hi + EPS) return a.lo - b.hi;
  if (b.lo > a.hi + EPS) return -(b.lo - a.hi);
  return 0;
}

/** Every pair of chosen indices for one country in one year, largest gap first. */
export function pairGaps(scale, country) {
  const ranks = Object.fromEntries(scale.keys.map((k) => [k, scale.rank(country, k)]));
  const pairs = [];
  for (let i = 0; i < scale.keys.length; i++) for (let j = i + 1; j < scale.keys.length; j++) {
    const a = scale.keys[i], b = scale.keys[j];
    const g = rangeGap(ranks[a], ranks[b]);
    pairs.push(g >= 0 ? { high: a, low: b, gap: g } : { high: b, low: a, gap: -g });
  }
  pairs.sort((p, q) => q.gap - p.gap || INDICES.findIndex((x) => x.key === p.high) - INDICES.findIndex((x) => x.key === q.high));
  return { ranks, pairs };
}

/** Countries ordered by how far apart their highest and lowest ranks are (the largest pair gap). */
export function disagreement(scale) {
  return scale.sample.map((c) => {
    const { pairs } = pairGaps(scale, c);
    const top = pairs[0] || { gap: 0 };
    return { name: c.name, id: c.id, gap: top.gap, high: top.high, low: top.low };
  }).sort((a, b) => b.gap - a.gap || a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------ explaining a gap */

/**
 * The value at percentile p of a sorted list, by linear interpolation between the values' own mid-rank
 * percentiles (value i of n sits at 100 (i - 0.5) / n), held to the observed range.
 */
export function valueAtPercentile(sorted, p) {
  const n = sorted.length;
  if (!n) return null;
  const r = (p / 100) * n + 0.5; // 1-based position
  if (r <= 1) return sorted[0];
  if (r >= n) return sorted[n - 1];
  const i = Math.floor(r);
  return sorted[i - 1] + (sorted[i] - sorted[i - 1]) * (r - i);
}

/** Which index of the pair to open up: the V-Dem one; of two V-Dem indices, the one that is not the electoral index, else the second. */
export function sideToExplain(a, b) {
  const A = indexOf(a), B = indexOf(b);
  if (A.vdem && !B.vdem) return a;
  if (B.vdem && !A.vdem) return b;
  if (!A.vdem && !B.vdem) return null;
  if (b === "edi") return a;
  return b;
}

const factorial = (n) => (n <= 1 ? 1 : n * factorial(n - 1));

/**
 * Why does index `explain` rank the country away from index `other`? Each leaf (subcomponent) of the explained
 * index is moved to the value it would have at the other index's rank (the nearest edge of its tie range),
 * the index is recomputed with V-Dem's formulas, and the gap closed is shared out by Shapley values:
 *   phi_k = sum over S not containing k of |S|! (n - |S| - 1)! / n! [v(S + k) - v(S)],
 * where v(S) is the gap closed (percentile points) when the leaves in S are moved: the original gap minus the new
 * one, the new gap counted as negative if the index has moved past the other index's range. They add up to v(all).
 * The counterfactual index = published value + formula(moved leaves) - formula(actual leaves), so the published
 * score stays the anchor even where V-Dem's own score (computed from posterior draws) differs from the formula.
 */
export function explainGap(scale, country, other, explain) {
  const y = scale.yearIndex;
  const leaves = leavesOf(explain);
  const rOther = scale.rank(country, other);
  const rExplain = scale.rank(country, explain);
  const gap = rangeGap(rOther, rExplain); // > 0: the other index ranks the country higher
  const base = { other, explain, gap, rOther, rExplain, leaves: [] };
  if (Math.abs(gap) < EPS) return { ...base, status: "agree" };
  const actual = {};
  for (const k of leaves) {
    const v = country.v[k][y];
    if (v == null) return { ...base, status: "missing", missing: k };
    actual[k] = v;
  }
  const target = gap > 0 ? rOther.lo : rOther.hi; // the nearest edge of the other index's range
  const moved = {};
  const leafRank = {};
  for (const k of leaves) {
    moved[k] = valueAtPercentile(scale.leafSorted[k], target);
    leafRank[k] = rankRange(scale.leafSorted[k], actual[k]);
  }
  const published = country.v[explain][y];
  const fActual = formula(explain, actual);
  const others = scale.sorted[explain].slice();
  others.splice(lowerBound(others, published - EPS), 1); // rank a moved value against the other countries
  const rankOf = (x) => {
    const below = lowerBound(others, x - EPS), tie = upperBound(others, x + EPS) - below, n = others.length + 1;
    return { lo: (100 * below) / n, hi: (100 * (below + tie + 1)) / n, mid: (100 * (below + (tie + 1) / 2)) / n };
  };
  const n = leaves.length;
  const memo = new Map();
  const closed = (mask) => {
    if (memo.has(mask)) return memo.get(mask);
    const p = { ...actual };
    leaves.forEach((k, i) => { if (mask & (1 << i)) p[k] = moved[k]; });
    const score = Math.min(1, Math.max(0, published + formula(explain, p) - fActual));
    const g = rangeGap(rOther, rankOf(score));
    const v = Math.sign(gap) * (gap - g);
    memo.set(mask, v);
    return v;
  };
  const phi = leaves.map((_, i) => {
    let s = 0;
    for (let mask = 0; mask < 1 << n; mask++) {
      if (mask & (1 << i)) continue;
      const size = popcount(mask);
      s += (factorial(size) * factorial(n - size - 1) / factorial(n)) * (closed(mask | (1 << i)) - closed(mask));
    }
    return s;
  });
  const all = closed((1 << n) - 1);
  const pAll = { ...actual };
  for (const k of leaves) pAll[k] = moved[k];
  const scoreAll = Math.min(1, Math.max(0, published + formula(explain, pAll) - fActual));
  return {
    ...base, status: "ok", target, published, formulaValue: fActual,
    closedAll: all, remaining: Math.abs(gap) - all, movedScore: scoreAll, movedRank: rankOf(scoreAll),
    leaves: leaves.map((k, i) => ({ key: k, actual: actual[k], moved: moved[k], rank: leafRank[k], share: phi[i] }))
      .sort((p, q) => q.share - p.share),
  };
}
function popcount(x) { let c = 0; while (x) { c += x & 1; x >>= 1; } return c; }
