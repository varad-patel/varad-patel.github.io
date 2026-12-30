import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { build, catalogue, PARTS } from "../scripts/build.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8").replaceAll("\r\n", "\n");
const words = (s) => s.split(/\s+/).length;

test("the list holds 365 projects in thirteen parts, each properly described", () => {
  const all = catalogue();
  assert.equal(PARTS.at(-1).last, 365);
  PARTS.forEach((d, i) => assert.equal(d.first, i ? PARTS[i - 1].last + 1 : 1));
  for (const p of all) {
    assert.ok(words(p.what) >= 30 && words(p.what) <= 80, `${p.id} ${p.name}: ${words(p.what)} words`);
    assert.match(p.what, /[.?!]$/, `${p.id}: the description ends properly`);
    assert.doesNotMatch(p.what + p.idea + p.methods, /[\u2013\u2014]/, `${p.id}: no long dashes`);
  }
});

test("the 120 pages of the first edition kept their numbers", () => {
  const names = new Map(read("docs/first-edition/original-list.tsv").trim().split("\n").slice(1).map((l) => l.split("\t")).map((c) => [+c[0], c[2]]));
  for (const p of catalogue()) assert.equal(p.name, names.get(p.id), `${p.id} was renamed`);
});

test("every written page is up to date (run: npm run build)", () => {
  for (const [path, body] of Object.entries(build())) assert.ok(existsSync(join(ROOT, path)) && read(path) === body, path);
});

test("every rebuilt project is complete and looks like nothing else here", () => {
  const seen = new Map();
  for (const p of catalogue().filter((x) => x.state === "rebuilt")) {
    const dir = join(ROOT, "365projects", String(p.id)), html = read("365projects", String(p.id), "index.html");
    for (const f of ["e2e.mjs", "shot.jpg", "NOTES.md"]) assert.ok(existsSync(join(dir, f)), `${p.id} has no ${f}`);
    assert.ok(readdirSync(dir, { recursive: true }).some((f) => String(f).endsWith(".test.mjs")), `${p.id} has no tests`);
    for (const k of ["tagline", "finding", "limit", "built", "rebuilt"]) assert.ok(p.meta[k], `${p.id}/meta.json has no ${k}`);
    assert.match(p.meta.colour.bg, /^#[0-9a-f]{6}$/i); assert.match(p.meta.colour.ink, /^#[0-9a-f]{6}$/i);
    assert.match(html, /<html lang=/); assert.match(html, /<title>.+<\/title>/); assert.match(html, /name="description"/);
    assert.doesNotMatch(html, /kit\/kit\.css|assets\/site\.css/, `${p.id} still wears the shared look`);
    assert.doesNotMatch(html, /(src|href)="https?:\/\/[^"]+\.(js|css|woff2)/, `${p.id} loads code from another site`);
    const pair = `${p.meta.colour.bg} ${p.meta.colour.ink}`.toLowerCase();
    assert.ok(!seen.has(pair), `${p.id} wears the same colours as ${seen.get(pair)}`); seen.set(pair, p.id);
  }
});

test("no file is too big for GitHub Pages to serve", () => {
  const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return n === "node_modules" ? [] : statSync(p).isDirectory() ? walk(p) : [p]; });
  for (const p of walk(join(ROOT, "365projects"))) assert.ok(statSync(p).size < 95e6, p);
});
