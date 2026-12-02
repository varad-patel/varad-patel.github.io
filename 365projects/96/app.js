// Day 96: Gerrymandering Metrics. Interface.
import { $, el, svgEl, fmt, mount, select, segmented, slider, checkbox, stat, note, chart, palette, nextFrame } from "../kit/kit.js";
import { DISTRICTS } from "./data.js";
import { decode, compactness, shares, measures, seatsVotes, favours } from "./logic.js";

mount();

const INK = "#16233b";
const BLUE = palette[0], RED = palette[7];
const PARTY = { D: "Democratic", R: "Republican", O: "Other" };
const states = DISTRICTS.states;
const ordinal = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const pct = (x, d = 1) => `${fmt.num(100 * x, d)}%`;

const state = { abbr: "MD", cd: 1, colour: "pp", unc: "impute", imputed: 0.75, shapes: true };

/* =============================================================== controls */

const statePick = select({
  label: "State", value: "MD",
  options: states.map((s) => ({ value: s.abbr, label: `${s.name} (${s.districts.length} districts)` })),
  onChange: (v) => { state.abbr = v; state.cd = 1; render(); },
});
const districtPick = select({ label: "District", options: [], onChange: (v) => selectDistrict(Number(v)) });
const colourSeg = segmented({ label: "Colour districts by", value: "pp", options: [{ value: "pp", label: "Polsby-Popper" }, { value: "vote", label: "Two-party vote" }], onChange: (v) => { state.colour = v; drawMap(); } });
const shapesBox = checkbox({ label: "Draw the selected district's convex hull and smallest circle", checked: true, onChange: (on) => { state.shapes = on; drawMap(); } });
const uncSeg = segmented({
  label: "Districts one party left uncontested", value: "impute",
  options: [{ value: "impute", label: "Impute a share" }, { value: "recorded", label: "Count as recorded (100%)" }],
  onChange: (v) => { state.unc = v; impSlider.el.hidden = v !== "impute"; renderPartisan(); renderTable(); drawMap(); },
});
const impSlider = slider({ label: "Share imputed to the party that ran", min: 0.55, max: 0.95, step: 0.01, value: 0.75, format: (v) => pct(v, 0), onInput: (v) => { state.imputed = v; renderPartisan(); renderTable(); drawMap(); } });

const controls = el("div", { class: "controls" },
  el("nav", { class: "row d96-jump", "aria-label": "Jump to the results" }, el("a", { href: "#d96-map", text: "Go to the map" }), el("a", { href: "#d96-partisan", text: "Go to the partisan measures" }), el("a", { href: "#d96-table", text: "Go to the table" })),
  statePick.el, districtPick.el, colourSeg.el, shapesBox.el,
  el("h2", { class: "d96-h", text: "Votes" }),
  uncSeg.el, impSlider.el,
  el("p", { class: "hint", text: "With a share imputed, a district the Democrats won unopposed counts as if they had taken that share of a two-party vote, and likewise for the Republicans. Counting as recorded gives the party that ran 100%." }));

/* ================================================================ outputs */

const mapTitle = el("h2", { class: "d96-h", id: "d96-map" });
const mapBox = el("div", { class: "d96-mapbox" });
const legend = el("div", { class: "d96-legend" });
const districtBox = el("div", { class: "d96-district" });
const partisanHead = el("h2", { class: "d96-h", id: "d96-partisan" });
const tiles = { seats: stat("Seats"), mean: stat("Mean Democratic share"), eg: stat("Efficiency gap"), mm: stat("Mean-median difference"), bias: stat("Partisan bias"), dec: stat("Declination") };
const partisanNote = el("div");
const distChartBox = el("div"), svChartBox = el("div");
const tableBox = el("div", { class: "d96-tablebox", id: "d96-table" });
const status = el("p", { class: "sr-only", role: "status" });
const out = el("div", { class: "out" },
  mapTitle, mapBox, legend, districtBox,
  partisanHead, el("div", { class: "stats d96-stats" }, Object.values(tiles).map((t) => t.el)), partisanNote,
  distChartBox, svChartBox, tableBox, status);
$("#app").append(el("div", { class: "tool-grid" }, controls, out));
const distChart = chart(distChartBox, { series: [], height: 300 });
const svChart = chart(svChartBox, { series: [], height: 300 });

/* ================================================================== map */

const svg = svgEl("svg", { class: "d96-svg", role: "img" });
mapBox.append(svg);
let geo = null; // { abbr, rings: decoded rings per district, scores per district, bbox }
function prepare() {
  const s = states.find((x) => x.abbr === state.abbr);
  if (geo?.abbr === s.abbr) return geo;
  const rings = s.districts.map((d) => decode(d.rings));
  const scores = rings.map((r) => compactness(r));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings.flat()) for (const [x, y] of r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  geo = { abbr: s.abbr, state: s, rings, scores, box: { x0, y0, x1, y1 } };
  return geo;
}
const ppColour = (v) => { // light to dark green over 0 to 0.7
  const t = Math.max(0, Math.min(1, v / 0.7));
  const a = [236, 246, 240], b = [16, 112, 76];
  return `rgb(${a.map((c, i) => Math.round(c + (b[i] - c) * t)).join(",")})`;
};
const voteColour = (p) => { // red at 25% or less, pale at 50%, blue at 75% or more
  const t = Math.max(-1, Math.min(1, (p - 0.5) / 0.25));
  const mid = [244, 244, 244], end = t >= 0 ? [42, 120, 214] : [227, 73, 72];
  return `rgb(${mid.map((c, i) => Math.round(c + (end[i] - c) * Math.abs(t))).join(",")})`;
};
// A point well inside a district for its label: the middle of the widest stretch across its largest ring.
function labelPoint(rings) {
  let best = null, area = -1;
  for (const r of rings) { let a = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; } if (a / 2 > area) { area = a / 2; best = r; } }
  let ys = best.map((p) => p[1]); const lo = Math.min(...ys), hi = Math.max(...ys);
  let pick = null;
  for (const f of [0.5, 0.4, 0.6, 0.3, 0.7]) {
    const y = lo + (hi - lo) * f, xs = [];
    for (const r of rings) for (let i = 0; i < r.length; i++) { const [xa, ya] = r[i], [xb, yb] = r[(i + 1) % r.length]; if ((ya <= y) !== (yb <= y)) xs.push(xa + ((y - ya) / (yb - ya)) * (xb - xa)); }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (!pick || xs[i + 1] - xs[i] > pick.w) pick = { x: (xs[i] + xs[i + 1]) / 2, y, w: xs[i + 1] - xs[i] };
  }
  return pick;
}

function drawMap() {
  const g = prepare();
  const s = g.state;
  const p = currentShares();
  const W = Math.max(280, Math.min(mapBox.clientWidth || 600, 720));
  // The view takes in the selected district's smallest circle when that is drawn.
  let { x0, y0, x1, y1 } = g.box;
  const pad = 8;
  const selIndex = s.districts.findIndex((d) => d.cd === state.cd);
  if (state.shapes && selIndex >= 0) {
    const c = g.scores[selIndex].circle;
    x0 = Math.min(x0, c.x - c.r); x1 = Math.max(x1, c.x + c.r); y0 = Math.min(y0, c.y - c.r); y1 = Math.max(y1, c.y + c.r);
  }
  const scale = Math.min((W - 2 * pad) / (x1 - x0), (Math.min(W, 560) - 2 * pad) / (y1 - y0));
  const H = Math.ceil((y1 - y0) * scale + 2 * pad);
  const X = (x) => pad + (x - x0) * scale, Y = (y) => H - pad - (y - y0) * scale;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("height", H);
  const path = (rings) => rings.map((r) => `M${r.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join("L")}Z`).join("");
  const nodes = s.districts.map((d, i) => {
    const fill = state.colour === "pp" ? ppColour(d.ref[2]) : voteColour(p[i]);
    const node = svgEl("path", { d: path(g.rings[i]), fill, "fill-rule": "evenodd", stroke: "#fff", "stroke-width": 0.8, class: "d96-district-path" });
    node.addEventListener("click", () => { selectDistrict(d.cd); status.textContent = `Selected the ${ordinal(d.cd)} district.`; });
    return node;
  });
  const sel = s.districts.findIndex((d) => d.cd === state.cd);
  const extras = [];
  if (sel >= 0) {
    extras.push(svgEl("path", { d: path(g.rings[sel]), fill: "none", stroke: INK, "stroke-width": 2.2, "pointer-events": "none" }));
    if (state.shapes) {
      const c = g.scores[sel];
      extras.push(svgEl("path", { d: `M${c.hullPts.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join("L")}Z`, fill: "none", stroke: INK, "stroke-width": 1.2, "stroke-dasharray": "5 3", "pointer-events": "none" }));
      extras.push(svgEl("circle", { cx: X(c.circle.x), cy: Y(c.circle.y), r: c.circle.r * scale, fill: "none", stroke: INK, "stroke-width": 1.2, "stroke-dasharray": "2 3", "pointer-events": "none" }));
    }
  }
  const labels = [];
  s.districts.forEach((d, i) => {
    const lp = labelPoint(g.rings[i]);
    if (lp && lp.w * scale >= 22) labels.push(svgEl("text", { class: "d96-label", x: X(lp.x), y: Y(lp.y), dy: "0.35em", "text-anchor": "middle" }, String(d.cd)));
  });
  svg.replaceChildren(...nodes, ...extras, ...labels);
  const word = state.colour === "pp" ? "Polsby-Popper score on the full TIGER/Line boundary" : "Democratic share of the two-party vote";
  svg.setAttribute("aria-label", `Map of ${s.name}'s ${s.districts.length} congressional districts, coloured by ${word}. The ${ordinal(state.cd)} district is outlined. The same figures are in the table below.`);
  legend.replaceChildren(state.colour === "pp"
    ? el("div", { class: "d96-key" }, el("span", { text: "Polsby-Popper 0" }), el("i", { style: { background: `linear-gradient(90deg, ${ppColour(0)}, ${ppColour(0.7)})` } }), el("span", { text: "0.7 or more (more compact)" }))
    : el("div", { class: "d96-key" }, el("span", { text: "Republican 75%+" }), el("i", { style: { background: `linear-gradient(90deg, ${voteColour(0.25)}, ${voteColour(0.5)}, ${voteColour(0.75)})` } }), el("span", { text: "Democratic 75%+" })),
    state.shapes ? el("p", { class: "small muted", text: "Dashed outline: the convex hull of the selected district. Dotted circle: the smallest circle containing it. Both are drawn from the simplified outline shown." }) : null);
}

/* ================================================================ district */

function currentShares() {
  const s = states.find((x) => x.abbr === state.abbr);
  return shares(s.districts, { imputed: state.unc === "impute" ? state.imputed : null });
}

function renderDistrict() {
  const g = prepare();
  const s = g.state, i = s.districts.findIndex((d) => d.cd === state.cd);
  const d = s.districts[i], c = g.scores[i];
  const rows = [
    { src: "TIGER/Line, full detail: the legal boundary, including coastal and lake water", v: d.ref },
    { src: "The simplified outline drawn here (computed in your browser)", v: [c.area / 1e6, c.perim / 1e3, c.pp, c.reock, c.hull] },
    { src: "Cartographic file, 1:500,000, clipped to the shoreline", v: d.cb[0] },
    { src: "Cartographic file, 1:5,000,000", v: d.cb[1] },
    { src: "Cartographic file, 1:20,000,000", v: d.cb[2] },
  ];
  const [D, R] = d.votes;
  const voteLine = d.unc
    ? `${PARTY[d.unc]} candidate unopposed by the other major party${D + R ? ` (${fmt.int(d.unc === "D" ? D : R)} votes recorded)` : " (no count published)"}; won by the ${PARTY[d.win]} candidate.`
    : `Democratic ${fmt.int(D)}, Republican ${fmt.int(R)}: ${pct(D / (D + R))} Democratic of the two-party vote${d.note === "rcv" ? ", from the last ranked-choice round" : ""}; won by the ${PARTY[d.win]} candidate.`;
  const pps = rows.map((r) => r.v[2]);
  districtBox.replaceChildren(
    el("h3", { text: `${s.name}'s ${ordinal(d.cd)} district` }),
    el("p", { class: "small", text: `2022 House election: ${voteLine}` }),
    el("div", { class: "tbl-wrap d96-cmp-box" }, el("table", { class: "tbl d96-cmp" },
      el("caption", { text: "How the scores depend on the boundary used" }),
      el("thead", {}, el("tr", {}, ["Boundary", "Area (km²)", "Perimeter (km)", "Polsby-Popper", "Reock", "Convex hull"].map((h, k) => el("th", { scope: "col", class: k ? "num" : null, text: h })))),
      el("tbody", {}, rows.map((r) => el("tr", {},
        el("th", { scope: "row", text: r.src }),
        el("td", { class: "num", "data-label": "Area (km²)", text: fmt.num(r.v[0], 0) }),
        el("td", { class: "num", "data-label": "Perimeter (km)", text: fmt.num(r.v[1], 0) }),
        ...r.v.slice(2).map((v, k) => el("td", { class: "num", "data-label": ["Polsby-Popper", "Reock", "Convex hull"][k], text: fmt.num(v, 3) }))))))),
    note("", `Polsby-Popper runs from ${fmt.num(Math.min(...pps), 2)} to ${fmt.num(Math.max(...pps), 2)} across these five versions of one district, ${fmt.num(Math.max(...pps) / Math.min(...pps), 1)} times over. Reock runs from ${fmt.num(Math.min(...rows.map((r) => r.v[3])), 2)} to ${fmt.num(Math.max(...rows.map((r) => r.v[3])), 2)}. The perimeter grows as the boundary is drawn in finer detail, and a legal boundary across open water is smoother than a shoreline.`));
}

/* ================================================================ partisan */

function renderPartisan() {
  const s = states.find((x) => x.abbr === state.abbr);
  const p = currentShares();
  const m = measures(p);
  const N = m.N;
  const unc = s.districts.filter((d) => d.unc).length;
  partisanHead.textContent = `Partisan measures for ${s.name}, 2022`;
  const [sd, sr] = s.districts.reduce((a, d) => [a[0] + d.votes[0], a[1] + d.votes[1]], [0, 0]);
  tiles.seats.set(`${m.dSeats} D, ${m.rSeats} R`, `of ${N}; Democrats won ${pct(sd / (sd + sr))} of the two-party votes counted`);
  tiles.mean.set(pct(m.mean), `median ${pct(m.median)}; ${unc ? `${unc} uncontested ${unc === 1 ? "district" : "districts"} ${state.unc === "impute" ? `at ${pct(state.imputed, 0)}` : "at 100%"}` : "every district contested"}`);
  const side = (x) => { const f = favours(x); return f === "neither party" ? "favours neither party" : `favours the ${f}`; };
  tiles.eg.set(`${fmt.num(Math.abs(100 * m.eg), 1)} points`, `${side(m.eg)} by this measure`);
  tiles.mm.set(`${fmt.num(Math.abs(100 * m.mm), 1)} points`, `${side(m.mm)} by this measure`);
  tiles.bias.set(`${fmt.num(Math.abs(100 * m.bias), 1)}% of seats`, `${side(m.bias)}: at a 50-50 vote the Democrats would win ${fmt.int(N * (0.5 - m.bias))} of ${N}`);
  if (m.dec == null) tiles.dec.set("Not defined", `one party won all ${N} seats`);
  else tiles.dec.set(fmt.num(Math.abs(m.dec), 3), `${side(m.dec)}; about ${fmt.num(Math.abs((m.dec * N) / 2), 1)} seats (Warrington's δN/2)`);
  const signs = [["efficiency gap", m.eg], ["mean-median difference", m.mm], ["partisan bias", m.bias], ["declination", m.dec]].filter(([, v]) => v != null && Math.abs(v) > 1e-12);
  const toR = signs.filter(([, v]) => v > 0).map(([k]) => k), toD = signs.filter(([, v]) => v < 0).map(([k]) => k);
  const list = (a) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a.at(-1)}` : a[0]);
  partisanNote.replaceChildren(note(toR.length && toD.length ? "warn" : "", toR.length && toD.length
    ? `The measures disagree: the ${list(toR)} ${toR.length > 1 ? "read" : "reads"} as favouring the Republicans, the ${list(toD)} as favouring the Democrats. Each measures a different kind of asymmetry; none of them, alone, shows intent.`
    : signs.length ? `All the measures that are defined lean the same way, towards the ${toR.length ? "Republicans" : "Democrats"}. A lean can come from where voters live as well as from where lines are drawn.` : "Every measure is zero here."));

  // Districts sorted by Democratic share.
  const order = s.districts.map((d, i) => ({ d, p: p[i] })).sort((a, b) => a.p - b.p);
  const series = [
    { name: "Won by the Democrat", type: "scatter", color: 0, data: order.map((o, k) => (o.d.unc || o.p <= 0.5 ? null : { x: k + 1, y: 100 * o.p, label: `District ${o.d.cd}` })).filter(Boolean) },
    { name: "Won by the Republican", type: "scatter", color: 7, data: order.map((o, k) => (o.d.unc || o.p > 0.5 ? null : { x: k + 1, y: 100 * o.p, label: `District ${o.d.cd}` })).filter(Boolean) },
  ];
  if (unc) series.push({ name: "Uncontested (share as chosen)", type: "scatter", color: "#8a94a3", data: order.map((o, k) => (o.d.unc ? { x: k + 1, y: 100 * o.p, label: `District ${o.d.cd}` } : null)).filter(Boolean) });
  distChart.update({
    title: "Democratic share in each district, from lowest to highest",
    subtitle: "The declination compares the slope of the Republican-won points (left of 50%) with the Democratic-won ones.",
    label: "Scatter chart of each district's Democratic share of the two-party vote, sorted",
    x: { label: "Districts, sorted", domain: [0.5, N + 0.5], format: (v) => (Number.isInteger(v) ? String(v) : "") },
    y: { label: "Democratic share (%)", domain: [0, 100], format: (v) => fmt.int(v) },
    series,
    marks: [{ type: "hline", y: 50, text: "50%" }, { type: "hline", y: 100 * m.mean, text: `mean ${pct(m.mean)}` }],
    hover: "point",
  });
  const sv = seatsVotes(p);
  const mirror = sv.map(([v, q]) => [1 - v, 1 - q]).reverse();
  svChart.update({
    title: "Seats and votes under a uniform swing",
    subtitle: "Every district's Democratic share moves by the same amount. Partisan bias is how far the curve is from half the seats at a 50-50 vote.",
    label: "Step chart of the Democratic seat share against the mean Democratic vote share under uniform swing, with its mirror image",
    x: { label: "Mean Democratic share (%)", domain: [0, 100], format: (v) => fmt.int(v) },
    y: { label: "Democratic seats (%)", domain: [0, 100], format: (v) => fmt.int(v) },
    series: [
      { name: "Democratic seats", type: "step", color: 0, data: sv.map(([v, q]) => [100 * v, 100 * q]) },
      { name: "Republican seats at the mirrored vote", type: "step", color: 7, dash: true, data: mirror.map(([v, q]) => [100 * v, 100 * q]) },
      { name: "This election", type: "scatter", color: INK, r: 5, data: [{ x: 100 * m.mean, y: (100 * m.dSeats) / N, label: "2022" }] },
    ],
    marks: [{ type: "vline", x: 50, text: "50-50" }, { type: "hline", y: 50 }],
  });
}

/* ================================================================== table */

function renderTable() {
  const g = prepare();
  const s = g.state, p = currentShares();
  tableBox.replaceChildren(el("div", { class: "tbl-wrap" }, el("table", { class: "tbl d96-rt" },
    el("caption", { text: `${s.name}: every district (compactness on the full TIGER/Line boundary)` }),
    el("thead", {}, el("tr", {}, ["District", "Winner", "Democratic share used", "Polsby-Popper", "Reock", "Convex hull"].map((h, k) => el("th", { scope: "col", class: k > 1 ? "num" : null, text: h })))),
    el("tbody", {}, s.districts.map((d, i) => el("tr", { class: d.cd === state.cd ? "d96-sel" : null },
      el("th", { scope: "row", text: `${d.cd}${d.cd === state.cd ? " (selected)" : ""}` }),
      el("td", { "data-label": "Winner", text: PARTY[d.win] }),
      el("td", { class: "num", "data-label": "Democratic share used", text: `${pct(p[i])}${d.unc ? " (uncontested)" : ""}` }),
      ...d.ref.slice(2).map((v, k) => el("td", { class: "num", "data-label": ["Polsby-Popper", "Reock", "Convex hull"][k], text: fmt.num(v, 3) }))))))));
}

/* ================================================================= layout */

function render() {
  geo = null;
  const s = states.find((x) => x.abbr === state.abbr);
  districtPick.input.replaceChildren(...s.districts.map((d) => el("option", { value: d.cd, text: `District ${d.cd} (${PARTY[d.win]})` })));
  districtPick.value = state.cd;
  mapTitle.textContent = `${s.name}'s districts at the 2022 election`;
  drawMap();
  renderDistrict();
  renderPartisan();
  renderTable();
}
function selectDistrict(cd) {
  state.cd = cd;
  districtPick.value = cd;
  renderDistrict();
  drawMap();
  renderTable();
}
new ResizeObserver(nextFrame(drawMap)).observe(mapBox);
render();
