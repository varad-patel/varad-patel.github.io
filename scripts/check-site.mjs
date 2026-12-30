// Browser test for the pages that are not apps: home, the list, the credits. Dev tooling only.
//   node scripts/check-site.mjs [--browser all] [--card] [--base https://varad-patel.github.io]
// Fails on console errors, failed or outside requests, sideways scroll, or an accessibility fault.
// --card also writes the sharing picture, assets/card.jpg.
import { chromium, firefox, webkit } from "playwright-core";
import { createServer } from "node:http";
import { readFile, stat, mkdir } from "node:fs/promises";
import { join, extname, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), ".."), args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
const engines = { chromium, firefox, webkit }, wanted = arg("--browser") === "all" ? Object.keys(engines) : [arg("--browser") ?? "chromium"];
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".webp": "image/webp", ".png": "image/png", ".json": "application/json" };
let server = null, base = arg("--base")?.replace(/\/$/, "");
if (!base) {
  server = createServer(async (q, r) => { try { let f = join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname)); if ((await stat(f)).isDirectory()) f = join(f, "index.html"); r.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream" }).end(await readFile(f)); } catch { r.writeHead(404).end(); } });
  await new Promise((o) => server.listen(0, "127.0.0.1", o)); base = `http://127.0.0.1:${server.address().port}`;
}
const axe = await readFile(join(ROOT, "node_modules/axe-core/axe.min.js"), "utf8"), faults = [];
await mkdir(join(ROOT, ".smoke/site"), { recursive: true });

for (const name of wanted) {
  const browser = await engines[name].launch();
  for (const path of ["", "365projects/", "credits/"]) for (const width of [1440, 768, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: width > 700 ? 900 : 780 } }), at = `${name} /${path} ${width}`, bad = (m) => faults.push(`${at}: ${m}`);
    page.on("console", (m) => m.type() === "error" && bad(m.text())); page.on("pageerror", (e) => bad(e.message)); page.on("requestfailed", (r) => bad(`failed ${r.url()}`));
    page.on("request", (r) => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) bad(`outside request ${r.url()}`); });
    page.on("response", (r) => r.status() >= 400 && bad(`${r.status()} ${r.url()}`));
    await page.goto(`${base}/${path}`, { waitUntil: "load" }); await page.waitForTimeout(path ? 300 : 2400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (over > 1) bad(`${over}px of sideways scroll`);
    await page.screenshot({ path: join(ROOT, `.smoke/site/${name}-${path.replace("/", "") || "home"}-${width}.png`) });
    if (path === "" && width === 1440) {
      const img = page.locator('.tower img[src*="s028"]'); let box = await img.boundingBox();
      for (let i = 0, still = 0; i < 60 && still < 3; i++) { await page.waitForTimeout(400); const b = await img.boundingBox(); still = Math.abs(b.y - box.y) < 0.2 ? still + 1 : 0; box = b; } // the opening has finished
      await page.mouse.move(box.x + box.width * 0.75, box.y + 60); await page.waitForTimeout(300); await page.mouse.down(); await page.waitForTimeout(300);
      for (let i = 1; i <= 8; i++) { await page.mouse.move(box.x + box.width * 0.75 + i * 24, box.y + 60 - i * 5); await page.waitForTimeout(60); }
      await page.mouse.up(); let far = 0;
      for (let i = 0; i < 12 && far < 80; i++) { await page.waitForTimeout(400); far = Math.abs((await img.boundingBox()).x - box.x); }
      if (far < 80) bad("a window could not be picked up and moved");
    }
    if (path === "365projects/" && width !== 768) {
      const shown = () => page.locator(".entry:visible").count();
      if (await shown() !== 365) bad("the list does not show 365 rows");
      await page.fill('[name="q"]', "gerrymandering"); const few = await shown(); if (few < 1 || few > 8) bad(`"gerrymandering" found ${few}`);
      await page.fill('[name="q"]', "zzzz"); if (!(await page.locator("[data-none]").isVisible())) bad("no message when nothing matches");
      await page.click("[data-clear]"); await page.selectOption('[name="part"]', "finance"); if (await shown() !== 25) bad("the part filter is wrong"); await page.selectOption('[name="part"]', "");
    }
    if (name === "chromium" && width !== 768) {
      for (const sky of path ? [null] : ["day", "dawn", "dusk", "night"]) {
        if (sky) { await page.evaluate((s) => { document.documentElement.dataset.sky = s; }, sky); await page.waitForTimeout(250); }
        await page.evaluate(axe); const res = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }));
        for (const v of res.violations) bad(`${sky ?? ""} ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
      }
    }
    await page.close();
  }
  if (name === "chromium" && args.includes("--card")) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } }); await page.goto(`${base}/`); await page.evaluate(() => { document.documentElement.dataset.sky = "day"; }); await page.addStyleTag({ content: ".bar,.hello{display:none!important}.hero{--top:44px!important}" }); await page.waitForTimeout(2600);
    await page.screenshot({ path: join(ROOT, "assets/card.jpg"), type: "jpeg", quality: 84 }); await page.close(); console.log("wrote assets/card.jpg");
  }
  await browser.close(); console.log(`${name}: looked at 12 pages`);
}
server?.close();
if (faults.length) { console.log([...new Set(faults)].join("\n")); process.exit(1); } console.log("no faults");
