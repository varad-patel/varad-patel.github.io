// Builds the pages of the site itself: the home page, the catalogue of 365 and a page for each other work that needs one.
//
//   node scripts/build.mjs            write index.html, 365projects/index.html, work/<slug>/index.html, sitemap.xml
//   node scripts/build.mjs --check    change nothing, exit 1 if a written page is out of date
//   node scripts/build.mjs --drafts   also build .drafts/ (git-ignored) into .smoke/drafts/, to look at before publishing
//
// Inputs:
//   data/list/NN-part.txt      the 365 in thirteen parts, one line each: number | name | what it does | the idea | the methods
//   365projects/N/meta.json    a page that exists. "edition": 2 marks one rebuilt to its description; without it, it is a first version.
//   data/work/*.json           everything else worth showing: games, sites, writing. See docs/ADDING_WORK.md.
//   _src/*.html                the page templates; _src/fronts/N.html is a project's front on the home page.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { town } from "../_src/town.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://varad-patel.github.io";
const args = process.argv.slice(2), check = args.includes("--check");
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8").replaceAll("\r\n", "\n");
const json = (...p) => JSON.parse(read(...p));
const list = (dir, end) => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(end)).sort() : []);

export const PARTS = [
  { key: "philosophy", name: "Philosophy × Data", first: 1, last: 30 },
  { key: "economics", name: "Economics × Data Science", first: 31, last: 60 },
  { key: "finance", name: "Economics × Finance", first: 61, last: 85 },
  { key: "politics", name: "Politics × Data", first: 86, last: 115 },
  { key: "knowledge", name: "Knowledge, Logic and Uncertainty", first: 116, last: 145 },
  { key: "behaviour", name: "Behaviour and Experiments", first: 146, last: 170 },
  { key: "mind", name: "Mind, Self, Time and Meaning", first: 171, last: 200 },
  { key: "justice", name: "Ethics, Justice and Inequality", first: 201, last: 225 },
  { key: "games", name: "Games, Cooperation and Institutions", first: 226, last: 250 },
  { key: "networks", name: "Networks, Society and International Relations", first: 251, last: 275 },
  { key: "technology", name: "AI, Technology and the Future", first: 276, last: 300 },
  { key: "public", name: "Public Products and Games", first: 301, last: 330 },
  { key: "research", name: "Research-Level Capstones", first: 331, last: 365 },
];

const esc = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
/** Straight quotes in the inputs become proper ones on the page. */
const curl = (s) => s.replace(/(^|[\s([])"/g, "$1\u201c").replaceAll('"', "\u201d").replace(/(^|[\s([])'/g, "$1\u2018").replaceAll("'", "\u2019");
const text = (s) => esc(curl(s));

/** The list, each entry with the state of its page: "rebuilt", "first" (a first version is up) or "planned". */
export function catalogue() {
  const files = list("data/list", ".txt");
  if (files.length !== PARTS.length) throw new Error(`data/list needs ${PARTS.length} files`);
  const all = files.flatMap((file, i) => read("data/list", file).split("\n").filter((l) => l.trim()).map((line, n) => {
    const [id, name, what, idea, methods, extra] = line.split(" | ").map((s) => s.trim());
    if (!methods || extra) throw new Error(`${file} line ${n + 1}: needs five parts`);
    if (+id < PARTS[i].first || +id > PARTS[i].last) throw new Error(`${file} line ${n + 1}: ${id} belongs to another part`);
    return { id: +id, part: PARTS[i].key, name, what, idea, methods };
  }));
  if (all.length !== 365 || all.some((p, i) => p.id !== i + 1)) throw new Error("the list must run from 1 to 365 in order");
  if (new Set(all.map((p) => p.name)).size !== 365) throw new Error("two projects share a name");
  for (const p of all) {
    const file = `365projects/${p.id}/meta.json`;
    p.meta = existsSync(join(ROOT, file)) ? json(file) : null;
    p.state = !p.meta ? "planned" : p.meta.edition === 2 ? "rebuilt" : "first";
  }
  return all;
}

const fill = (template, values) => template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
  if (!(key in values)) throw new Error(`the template wants {{${key}}}`);
  return values[key];
});

const page = (body, { title, description, path, root, image = "assets/card.jpg", current = "", script = "" }) => fill(read("_src/page.html"), {
  title: text(title), description: text(description), script: script ? `<script type="module" src="${root}assets/${script}"></script>` : "", url: `${SITE}/${path}`, image: `${SITE}/${image}`, root, body,
  mark: path === "" ? "" : `<a class="mark" href="${root || "./"}">Varad Patel</a>`,
  navWork: current === "home" ? ' aria-current="page"' : "", navAll: current === "all" ? ' aria-current="page"' : "",
});

/** Fronts stand wall to wall: one across the street, then two, then two the other way round. The last row is always full. */
function spans(n) {
  const out = [];
  for (let row = 0; out.length < n; row++) out.push(...(n - out.length === 1 || row % 3 === 0 ? [12] : row % 3 === 1 ? [7, 5] : [5, 7]));
  return out;
}

function front(p, span) {
  const custom = existsSync(join(ROOT, "_src/fronts", `${p.id}.html`));
  const inner = custom ? read("_src/fronts", `${p.id}.html`) : `<img class="front-shot" src="365projects/${p.id}/shot.jpg" alt="" width="2160" height="1350" loading="lazy">`;
  return `<article class="front" id="front-${p.id}" style="--bg:${p.meta.colour.bg};--fg:${p.meta.colour.ink};--span:${span}">
<div class="front-stage">${inner.trim()}</div>
<a class="front-label" href="365projects/${p.id}/"><strong>${text(p.name)}</strong> <span>${text(p.meta.tagline)}</span></a>
</article>`;
}

const LINK = { rebuilt: "Open it", first: "Open the first version" };
const row = (p) => `<li class="entry is-${p.state}" id="n${p.id}" data-part="${p.part}">
<span class="no">${p.id}</span><h3>${text(p.name)}</h3><div><p>${text(p.what)}</p>${p.meta ? `<p class="open"><a class="go" href="${p.id}/" aria-label="${LINK[p.state]}: ${text(p.name)}">${LINK[p.state]}</a></p>` : ""}</div><p class="how"><b>${text(p.idea)}</b> ${text(p.methods)}</p>
</li>`;

/** A few lines of Markdown, enough for a project page: paragraphs, ## headings, - lists, **bold**, [links](url). */
const prose = (md) => md.trim().split(/\n{2,}/).map((block) => {
  const inline = (s) => text(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>');
  if (block.startsWith("## ")) return `<h2>${inline(block.slice(3))}</h2>`;
  if (block.startsWith("- ")) return `<ul>${block.split("\n").map((l) => `<li>${inline(l.slice(2))}</li>`).join("")}</ul>`;
  return `<p>${inline(block.replaceAll("\n", " "))}</p>`;
}).join("\n");

function works(dir) {
  return list(dir, ".json").map((f) => ({ slug: f.slice(0, -5), ...json(dir, f) })).sort((a, b) => (b.year || 0) - (a.year || 0) || (a.order || 0) - (b.order || 0));
}
const workRow = (w) => `<li><a href="${esc(w.href || `work/${w.slug}/`)}">
${w.image ? `<img src="${esc(w.image)}" alt="" loading="lazy">` : ""}<h3>${text(w.title)}</h3><p>${text(w.summary)}</p><span>${text(w.kind)}${w.year ? `, ${w.year}` : ""}</span></a></li>`;

function workPage(w, root = "../../") {
  const pictures = (w.pictures || []).map((p) => `<figure><img src="${esc(p.src)}" alt="${text(p.alt)}" loading="lazy">${p.caption ? `<figcaption>${text(p.caption)}</figcaption>` : ""}</figure>`).join("\n");
  const facts = Object.entries(w.facts || {}).map(([k, v]) => `<div><dt>${text(k)}</dt><dd>${text(v)}</dd></div>`).join("");
  const links = (w.links || []).map((l) => `<a class="go" href="${esc(l.href)}">${text(l.label)}</a>`).join(" ");
  const body = `<main class="work-page wrap"><header><p>${text(w.kind)}${w.year ? `, ${w.year}` : ""}</p><h1>${text(w.title)}</h1><p class="lede">${text(w.summary)}</p>${links ? `<p>${links}</p>` : ""}</header>
<div class="pictures">${pictures}</div><div class="work-body"><div class="prose">${prose((Array.isArray(w.body) ? w.body.join("\n\n") : w.body) || "")}</div>${facts ? `<dl>${facts}</dl>` : ""}</div></main>`;
  return page(body, { title: `${w.title}, by Varad Patel`, description: w.summary, path: `work/${w.slug}/`, root, image: w.image || undefined });
}

export function build() {
  const all = catalogue(), other = works("data/work"), of = (state) => all.filter((p) => p.state === state);
  const rebuilt = of("rebuilt"), first = of("first"), up = rebuilt.length + first.length;
  const order = json("data/site.json").fronts || [];
  const rank = (p) => (order.includes(p.id) ? order.indexOf(p.id) : 1000 + p.id);
  const out = {}, n = rebuilt.length;
  const fronts = [...rebuilt].sort((a, b) => rank(a) - rank(b)).map((p, i) => front(p, spans(n)[i])).join("\n");
  const progress = `${up} of them are up.`;
  const rework = !first.length ? "" : n ? ` ${n} ${n === 1 ? "has" : "have"} been rebuilt so far, and I'm working through the other ${first.length}.` : " They're first versions and I'm rebuilding them one at a time.";
  out["index.html"] = page(fill(read("_src/home.html"), {
    town: town(json("assets/town/cut.json")), progress,
    street: n ? `<section id="work" class="street" aria-label="Rebuilt projects">\n${fronts}\n</section>` : "",
    key: `Red ones open.${rework}`,
    names: all.map((p) => `<li class="${p.part}">${p.meta ? `<a href="365projects/${p.id}/">${text(p.name)}</a>` : text(p.name)}</li>`).join(""),
    work: other.map(workRow).join("\n"),
  }), { title: "Varad Patel", description: json("data/site.json").description, path: "", root: "", current: "home", script: "home.js" });
  out["365projects/index.html"] = page(fill(read("_src/catalogue.html"), {
    parts: PARTS.map((d) => `<section class="part" id="${d.key}"><h2>${text(d.name)}</h2>\n<ol class="entries">\n${all.filter((p) => p.part === d.key).map(row).join("\n")}\n</ol></section>`).join("\n"),
    progress: `${progress}${rework} What's written here is what each one is meant to be when it's finished, so a first version won't do all of it yet.`,
    options: PARTS.map((d) => `<option value="${d.key}">${text(d.name)}</option>`).join(""),
  }), { title: "All 365, by Varad Patel", description: "365 projects in philosophy, politics, economics, maths and AI, with what each one does and how it works.", path: "365projects/", root: "../", current: "all", script: "list.js" });
  const credit = (c) => `<li><a href="${esc(c.page)}">${text(c.title.replace(/^File:/, "").replace(/\.(jpe?g|png|tiff?)$/i, ""))}</a>${c.creator ? `, ${text(c.creator)}` : ""} (${text(c.license.toUpperCase() === "PDM" ? "public domain" : c.license.replace(/^cc0$/i, "CC0"))})</li>`;
  out["credits/index.html"] = page(`<main id="main" class="work-page wrap"><h1>Credits</h1><p class="lede">I didn't take the photos on the home page or paint the sky. They're all public domain or CC0, and these are the people who did. The typefaces are Shrikhand by Jonny Pinhorn and Anek by Ek Type, and the moving parts use GSAP.</p><ul class="credits">${json("assets/town/credits.json").map(credit).join("")}</ul></main>`, { title: "Credits, Varad Patel", description: "Who took the photographs and painted the skies on this site.", path: "credits/", root: "../" });
  for (const w of other.filter((x) => !x.href)) out[`work/${w.slug}/index.html`] = workPage(w);
  out["sitemap.xml"] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${["", "365projects/", ...all.filter((p) => p.meta).map((p) => `365projects/${p.id}/`), ...other.filter((w) => !w.href).map((w) => `work/${w.slug}/`)].map((p) => `  <url><loc>${SITE}/${p}</loc></url>`).join("\n")}\n</urlset>\n`;
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let stale = 0;
  for (const [path, body] of Object.entries(build())) {
    const file = join(ROOT, path);
    if (existsSync(file) && read(path) === body) continue;
    stale++;
    if (check) console.log(`out of date: ${path}`); else { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, body); console.log(`wrote ${path}`); }
  }
  if (args.includes("--drafts")) for (const w of works(".drafts")) {
    const file = join(ROOT, ".smoke/drafts", w.slug, "index.html");
    mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, workPage(w, "../../../")); console.log(`draft: .smoke/drafts/${w.slug}/`);
  }
  if (!stale) console.log("up to date");
  if (check && stale) process.exit(1);
}
