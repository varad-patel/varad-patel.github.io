// Shared plumbing for the rebuilt projects. Nothing here draws anything: each project has its own look.
//
//   openStore(slug, options)  a versioned document kept in this browser, with export, import and erase
//   openFiles(slug)           a key-value store in IndexedDB for files and other large things
//   download, pickFile, onDrop, readText   files in and out
//   packLink, unpackLink      put a small document in a link (the part after #, which is never sent to a server)
//   calendarFile              an .ics file for reminders
//   h                         create an element

/** Create an element. h("button", { class: "go", onclick }, "Go"). Empty children are skipped. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "style" && typeof value === "object") for (const [k, v] of Object.entries(value)) node.style.setProperty(k, v);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== "string" && key !== "list") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat(Infinity).filter((c) => c != null && c !== false && c !== ""));
  return node;
}

/**
 * One JSON document in this browser's localStorage under "app:<slug>".
 *   const store = openStore("dais", { version: 1, initial: () => ({ ... }), migrate: (data, from) => data, check: (data) => true });
 *   store.data             the document (change it, then call store.save())
 *   store.save()           write it, soon (writes are grouped); store.flush() writes at once and returns true if it worked
 *   store.onChange(fn)     another tab changed the document
 *   store.onError(fn)      it could not be read or written; fn receives a sentence for the person
 *   store.exportFile()     download it; store.importFile(file) replaces it (rejects with a readable Error)
 *   store.erase()          back to initial()
 * Data written by a newer version of the app, or damaged data, is never overwritten: it is kept under "app:<slug>:kept".
 */
export function openStore(slug, { version = 1, initial = () => ({}), migrate = (d) => d, check = () => true } = {}) {
  const key = `app:${slug}`;
  const errors = new Set(), changes = new Set();
  let pending = 0, trouble = null;
  const complain = (message) => { trouble = message; errors.forEach((fn) => fn(message)); };
  const open = (text) => {
    let box;
    try { box = JSON.parse(text); } catch { throw new Error("That file is not one of this app's saved files."); }
    if (!box || typeof box !== "object" || box.app !== slug || !("data" in box)) throw new Error("That file is not one of this app's saved files.");
    if (box.version > version) throw new Error("This was saved by a newer version of the app. Reload the page and try again.");
    const data = box.version < version ? migrate(box.data, box.version) : box.data;
    if (!check(data)) throw new Error("The file is damaged: part of it is missing or has the wrong type.");
    return data;
  };
  const wrap = (data) => ({ app: slug, version, saved: new Date().toISOString(), data });
  const read = () => {
    let text = null;
    try { text = localStorage.getItem(key); } catch { complain("This browser is not letting the app save. Your work will be lost when the tab closes, so export it first."); }
    if (text == null) return initial();
    try { return open(text); } catch (e) {
      try { localStorage.setItem(`${key}:kept`, text); } catch { /* nothing more can be done */ }
      complain(`${e.message} The old data has been set aside and the app has started fresh.`);
      return initial();
    }
  };
  const store = {
    data: read(),
    flush() {
      clearTimeout(pending); pending = 0;
      try { localStorage.setItem(key, JSON.stringify(wrap(store.data))); trouble = null; return true; } catch {
        complain("This browser's storage is full or switched off, so the last change was not saved. Export your data to keep it.");
        return false;
      }
    },
    save() { if (!pending) pending = setTimeout(store.flush, 250); },
    onChange(fn) { changes.add(fn); },
    onError(fn) { errors.add(fn); if (trouble) fn(trouble); },
    exportText: () => JSON.stringify(wrap(store.data), null, 1),
    exportFile(name = `${slug}-${new Date().toISOString().slice(0, 10)}.json`) { download(name, store.exportText(), "application/json"); },
    async importFile(file) {
      if (file.size > 50e6) throw new Error("That file is larger than 50 MB, so it is not one of this app's saved files.");
      store.data = open(await readText(file)); store.flush(); return store.data;
    },
    erase() { clearTimeout(pending); pending = 0; store.data = initial(); try { localStorage.removeItem(key); } catch { /* storage is off */ } return store.data; },
  };
  addEventListener("pagehide", () => { if (pending) store.flush(); });
  addEventListener("storage", (e) => {
    if (e.key !== key || e.newValue == null) return;
    try { store.data = open(e.newValue); changes.forEach((fn) => fn(store.data)); } catch { /* the other tab runs a newer version */ }
  });
  return store;
}

/** Files and other large values, in IndexedDB. Every method returns a promise. */
export function openFiles(slug) {
  const db = new Promise((ok, no) => {
    const r = indexedDB.open(`app:${slug}`, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(new Error("This browser is not letting the app store files."));
  });
  const run = async (mode, act) => {
    const store = (await db).transaction("files", mode).objectStore("files");
    return new Promise((ok, no) => { const r = act(store); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  };
  return {
    get: (k) => run("readonly", (s) => s.get(k)),
    set: (k, v) => run("readwrite", (s) => s.put(v, k)),
    remove: (k) => run("readwrite", (s) => s.delete(k)),
    keys: () => run("readonly", (s) => s.getAllKeys()),
    clear: () => run("readwrite", (s) => s.clear()),
  };
}

/** Save something to the person's disk. `body` is text, a Blob or bytes. */
export function download(name, body, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(body instanceof Blob ? body : new Blob([body], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** Ask for a file. Resolves to an array of files, empty if the person cancels. */
export function pickFile({ accept = "", multiple = false } = {}) {
  return new Promise((ok) => {
    const input = h("input", { type: "file", accept, multiple });
    input.hidden = true; document.body.append(input);
    const done = () => { ok([...(input.files || [])]); input.remove(); };
    input.addEventListener("change", done); input.addEventListener("cancel", done);
    input.click();
  });
}

/** Call fn(files) when files are dropped on `target`. The class "dropping" is on it while files hover. */
export function onDrop(target, fn) {
  let depth = 0;
  const files = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  target.addEventListener("dragenter", (e) => { if (files(e)) { e.preventDefault(); depth++; target.classList.add("dropping"); } });
  target.addEventListener("dragover", (e) => { if (files(e)) e.preventDefault(); });
  target.addEventListener("dragleave", (e) => { if (files(e) && --depth <= 0) { depth = 0; target.classList.remove("dropping"); } });
  target.addEventListener("drop", (e) => { if (!files(e)) return; e.preventDefault(); depth = 0; target.classList.remove("dropping"); fn([...e.dataTransfer.files]); });
}

/** Text of a file, whatever its encoding is likely to be: UTF-8, UTF-16 with a mark, or Windows-1252. */
export async function readText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }
}

const squeeze = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** A small document as text that is safe in a link. */
export async function packLink(value) {
  const bytes = await squeeze(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream("deflate-raw"));
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** The document packLink made. Throws if the text is damaged. */
export async function unpackLink(text) {
  const raw = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = await squeeze(Uint8Array.from(raw, (c) => c.charCodeAt(0)), new DecompressionStream("deflate-raw"));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** An iCalendar file. events: [{ id, title, start: Date, minutes = 15, notes, url, allDay }]. */
export function calendarFile(events, name = "Reminders") {
  const stamp = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const esc = (s = "") => String(s).replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n");
  const bytes = new TextEncoder();
  const fold = (line) => { // RFC 5545: a line holds at most 75 bytes, and the rest continues after a space
    const out = []; let cur = "", size = 0;
    for (const c of line) { const n = bytes.encode(c).length; if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; size = 0; } cur += c; size += n; }
    return [...out, cur].join("\r\n ");
  };
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//varad-patel.github.io//apps//EN", `X-WR-CALNAME:${esc(name)}`];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.id}@varad-patel.github.io`, `DTSTAMP:${stamp(new Date())}`);
    if (e.allDay) lines.push(`DTSTART;VALUE=DATE:${day(e.start)}`);
    else lines.push(`DTSTART:${stamp(e.start)}`, `DTEND:${stamp(new Date(+e.start + (e.minutes ?? 15) * 60000))}`);
    lines.push(`SUMMARY:${esc(e.title)}`);
    if (e.notes) lines.push(`DESCRIPTION:${esc(e.notes)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(e.title)}`, e.allDay ? "TRIGGER:PT9H" : "TRIGGER:PT0M", "END:VALARM", "END:VEVENT");
  }
  return [...lines, "END:VCALENDAR", ""].map(fold).join("\r\n");
}
