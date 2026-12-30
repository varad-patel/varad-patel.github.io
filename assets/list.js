// Search and filters for the list of 365. Without this the whole list still shows.
const form = document.querySelector("[data-sift]"), rows = [...document.querySelectorAll(".entry")], parts = [...document.querySelectorAll(".part")];
const count = form.querySelector("[data-count]"), none = document.querySelector("[data-none]"), params = new URLSearchParams(location.search);
const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019]/g, "'");
const words = rows.map((r) => plain(r.textContent));
form.q.value = params.get("q") ?? ""; form.part.value = params.get("part") ?? ""; if (form.part.selectedIndex < 0) form.part.value = "";

function sift() {
  const wanted = plain(form.q.value).split(/\s+/).filter(Boolean), part = form.part.value; let shown = 0;
  rows.forEach((r, i) => { r.hidden = !((!part || r.dataset.part === part) && (!form.done.checked || !r.classList.contains("is-planned")) && wanted.every((w) => words[i].includes(w))); shown += !r.hidden; });
  parts.forEach((p) => { p.hidden = !p.querySelector(".entry:not([hidden])"); });
  count.textContent = shown === rows.length ? "" : `${shown} of ${rows.length}`; none.hidden = shown > 0;
  const p = new URLSearchParams(); if (form.q.value.trim()) p.set("q", form.q.value.trim()); if (part) p.set("part", part);
  history.replaceState(null, "", `${location.pathname}${p.size ? `?${p}` : ""}${location.hash}`);
}
form.addEventListener("input", sift);
form.addEventListener("submit", (e) => e.preventDefault());
document.querySelector("[data-clear]").addEventListener("click", () => { form.reset(); form.q.value = ""; form.part.value = ""; sift(); form.q.focus(); });
sift();
