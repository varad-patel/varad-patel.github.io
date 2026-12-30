// Browser test for the rebuilt projects. Dev tooling only. (First versions are tested by scripts/smoke.mjs.)
//
//   node scripts/check.mjs 64 50                  test these projects in Chromium
//   node scripts/check.mjs                        test every rebuilt project
//   node scripts/check.mjs 64 --all               Chromium, Firefox and WebKit (Safari's engine)
//   node scripts/check.mjs 64 --shoot             also write shot.jpg, the picture used on the home page
//   node scripts/check.mjs 64 --base https://varad-patel.github.io     test the published site
//
// For each project and engine it opens the page at 1440, 768, 390 and 320 px and fails on console errors, uncaught
// exceptions, failed or outside requests (unless meta.json lists the host) and sideways scrolling. Then it runs the
// project's own script, 365projects/N/e2e.mjs, which uses the project from start to finish:
//
//   export default async function (page, { expect, shot, width, engine }) { ... }     runs at 1440 and at 390 px
//   export async function scene(page) { ... }       puts the page in the state worth photographing
//
// In Chromium it also runs the axe accessibility audit on load and after the script. Pictures go to .smoke/projects/.
import { createServer } from "node:http";
import { readFile, mkdir, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, firefox, webkit } from "playwright-core";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, ".smoke", "projects");
const AXE = join(ROOT, "node_modules", "axe-core", "axe.min.js");
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".jpg": "image/jpeg", ".webp": "image/webp", ".glb": "model/gltf-binary", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".png": "image/png",
  ".svg": "image/svg+xml", ".woff2": "font/woff2", ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8",
};

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const remote = opt("--base");
const engines = flag("--all") ? { chromium, firefox, webkit } : { chromium };
const shoot = flag("--shoot");
const metaOf = async (n) => JSON.parse(await readFile(join(ROOT, "365projects", n, "meta.json"), "utf8"));
const slugs = args.length ? args : (await Promise.all((await readdir(join(ROOT, "365projects"))).filter((d) => /^\d+$/.test(d) && existsSync(join(ROOT, "365projects", d, "meta.json"))).map(async (d) => (await metaOf(d)).edition === 2 && d))).filter(Boolean).sort((a, b) => a - b);

const server = createServer(async (req, res) => {
  try {
    let file = join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file.startsWith(ROOT)) throw 0;
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    const body = await readFile(file);
    res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "cache-control": "no-store" }).end(body);
  } catch { res.writeHead(404).end("not found"); }
});
if (!remote) await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = remote ? remote.replace(/\/$/, "") : `http://127.0.0.1:${server.address().port}`;
await mkdir(OUT, { recursive: true });

let failed = 0;
for (const slug of slugs) {
  const meta = await metaOf(slug);
  const script = await import(pathToFileURL(join(ROOT, "365projects", slug, "e2e.mjs")));
  const url = `${base}/365projects/${slug}/`;
  for (const [engine, kind] of Object.entries(engines)) {
    const problems = [], notes = [];
    const browser = await kind.launch(engine === "chromium" ? { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } : {});
    const visit = async (width, height, extra = {}) => {
      const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, hasTouch: width < 700, ...extra });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const say = (t) => problems.push(`[${width}] ${t}`);
      const watch = (p) => {
        p.on("console", (m) => { if (m.type() === "error") say(`console error: ${m.text()}`); });
        p.on("pageerror", (e) => say(`uncaught: ${e.message}`));
        p.on("requestfailed", (r) => { if (!/^(blob|data):/.test(r.url()) && !/abort/i.test(r.failure()?.errorText || "")) say(`request failed: ${r.url()}`); });
        p.on("response", (r) => { if (r.status() >= 400) say(`HTTP ${r.status()}: ${r.url()}`); });
        p.on("request", (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && !r.url().startsWith(base) && !(meta.hosts || []).includes(u.hostname)) say(`outside request not listed in meta.json: ${u.origin}`); });
      };
      watch(page); context.on("page", (p) => p !== page && watch(p));
      await page.goto(url, { waitUntil: "load" });
      await page.waitForTimeout(500);
      return { context, page, say };
    };
    const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const audit = async (page, say, when) => {
      if (engine !== "chromium") return;
      await page.addScriptTag({ path: AXE });
      const found = await page.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
      for (const v of found.violations) say(`accessibility, ${when}: ${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
    };
    try {
      for (const [width, height] of [[1440, 900], [768, 1024], [390, 844], [320, 640]]) {
        const { context, page, say } = await visit(width, height);
        const over = await wide(page);
        if (over > 0) say(`the page scrolls sideways by ${over} px on load`);
        await page.screenshot({ path: join(OUT, `${slug}-${engine}-${width}.png`) });
        if (width === 1440 || width === 390) {
          await audit(page, say, "on load");
          let step = 0;
          const expect = (ok, what) => { if (!ok) say(`expected: ${what}`); };
          const shot = (name) => page.screenshot({ path: join(OUT, `${slug}-${engine}-${width}-${String(++step).padStart(2, "0")}-${name}.png`) });
          try { await script.default(page, { expect, shot, width, engine, url }); } catch (e) { say(`e2e stopped: ${String(e.message).split("\n").slice(0, 3).join(" ")}`); }
          const later = await wide(page);
          if (later > 0) say(`the page scrolls sideways by ${later} px after the script`);
          await page.screenshot({ path: join(OUT, `${slug}-${engine}-${width}-end.png`), fullPage: true }).catch(() => {});
          await audit(page, say, "after the script");
        }
        await context.close();
      }
      if (shoot && engine === "chromium") {
        const { context, page } = await visit(1440, 900, { deviceScaleFactor: 1.5 });
        if (script.scene) await script.scene(page);
        await page.waitForTimeout(400);
        await page.screenshot({ path: join(ROOT, "365projects", slug, "shot.jpg"), type: "jpeg", quality: 82 });
        await context.close(); notes.push("picture written");
      }
    } catch (e) { problems.push(`stopped: ${String(e.message).split("\n")[0]}`); }
    await browser.close();
    const seen = [...new Set(problems)];
    console.log(`${seen.length ? "FAIL" : "ok  "} ${slug} in ${engine}${notes.length ? ` (${notes.join(", ")})` : ""}`);
    seen.slice(0, 30).forEach((p) => console.log(`       ${p}`));
    failed += seen.length;
  }
}
server.close();
console.log(failed ? `${failed} problem(s)` : "all good");
process.exit(failed ? 1 : 0);
