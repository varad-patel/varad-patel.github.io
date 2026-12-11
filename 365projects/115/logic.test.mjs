import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { linalg } from "../kit/kit.js";
import * as M from "./logic.js";

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b} (tolerance ${tol})`);
const { CES } = M;
const ALL = M.ITEMS.map((_, j) => j);
const full = M.fit(ALL);
const byCode = (code) => M.ITEMS.findIndex((it) => it.code === code);

/* ---------- the bundled data ---------- */

test("the bundle holds 28 questions, a correlation matrix and anonymous rows", () => {
  assert.equal(M.P, 28);
  assert.equal(CES.n.cases, 17000);
  assert.equal(CES.n.complete, 16304);
  assert.equal(CES.source.licence, "CC0 1.0");
  assert.deepEqual(CES.groups.flatMap((g) => g.items).sort(), M.ITEMS.map((it) => it.code).sort(), "every question in exactly one group");
  for (const it of M.ITEMS) {
    assert.ok(M.SHORT[it.code], `short name for ${it.code}`);
    assert.equal(it.options.length, it.values.length);
    if (it.code !== "CC25_324") assert.ok(it.mean > 0 && it.mean < 1 && it.sd > 0);
  }
  for (let i = 0; i < 28; i++) {
    assert.equal(CES.R[i][i], 1);
    for (let j = 0; j < 28; j++) assert.equal(CES.R[i][j], CES.R[j][i]);
  }
  assert.ok(M.jacobi(CES.R).values.every((v) => v > 0), "positive definite");
  // Only four fields per respondent: the answers, the weight, party identification and ideology.
  assert.deepEqual(CES.fields, ["answers", "weight", "pid3", "ideo5"]);
  assert.equal(CES.rows.length, 3000);
  for (const r of CES.rows) {
    assert.equal(r.length, 4);
    assert.match(r[0], /^[01]{9}[1-4][01]{18}$/);
    assert.ok(r[1] > 0 && [1, 2, 3, 4, 5].includes(r[2]) && r[3] >= 0 && r[3] <= 6);
  }
  close(M.SAMPLE.w.reduce((a, b) => a + b, 0) / 3000, 1, 0.001, "weights average 1");
});

test("the page stores nothing and sends nothing", () => {
  for (const f of ["app.js", "logic.js"]) {
    const src = fs.readFileSync(new URL(f, import.meta.url), "utf8");
    for (const word of ["localStorage", "sessionStorage", "indexedDB", "fetch(", "XMLHttpRequest", "sendBeacon", "document.cookie", "store("]) assert.ok(!src.includes(word), `${f} uses ${word}`);
  }
});

/* ---------- linear algebra ---------- */

test("Jacobi's method gives the eigen-decomposition", () => {
  const A = [[4, 1, 2], [1, 3, 0], [2, 0, 5]];
  const { values, V } = M.jacobi(A);
  for (let k = 0; k < 3; k++) {
    for (let i = 0; i < 3; i++) close(A[i].reduce((s, a, j) => s + a * V[j][k], 0), values[k] * V[i][k], 1e-10, "A v = lambda v");
    for (let l = 0; l < 3; l++) close(V.reduce((s, row) => s + row[k] * row[l], 0), k === l ? 1 : 0, 1e-12, "orthonormal");
  }
  close(values.reduce((a, b) => a + b, 0), 12, 1e-12, "trace");
  assert.ok(values[0] >= values[1] && values[1] >= values[2]);
  // numpy.linalg.eigvalsh of the same matrix.
  close(values[0], 6.66907909, 5e-9); close(values[1], 3.4760236, 5e-9); close(values[2], 1.85489731, 5e-9);
});

test("the browser's fit reproduces the data script's principal components", () => {
  for (let k = 0; k < 28; k++) close(full.eigen[k], CES.pca.eigen[k], 2e-4, `eigenvalue ${k + 1}`);
  full.loadings.forEach((r, j) => { close(r[0], CES.pca.loadings[j][0], 2e-4, `loading ${j} axis 1`); close(r[1], CES.pca.loadings[j][1], 2e-4, `loading ${j} axis 2`); });
  // Loadings are correlations: their squares add up to the eigenvalue, and each question's communality is at most 1.
  close(full.loadings.reduce((s, r) => s + r[0] * r[0], 0), full.eigen[0], 1e-9);
  assert.ok(full.loadings.every((r) => r[0] ** 2 + r[1] ** 2 < 1));
  // Scores in the sample are close to standardised (exactly so in the full survey).
  const W = M.SAMPLE.w, n = M.SAMPLE.n;
  let sw = 0, mx = 0, vx = 0;
  for (let i = 0; i < n; i++) { sw += W[i]; mx += W[i] * full.x[i]; }
  mx /= sw;
  for (let i = 0; i < n; i++) vx += W[i] * (full.x[i] - mx) ** 2;
  close(mx, 0, 0.06); close(vx / sw, 1, 0.08);
});

test("varimax matches the data script and only turns the plane", () => {
  const v = M.fit(ALL, { rotate: "varimax" });
  v.loadings.forEach((r, j) => {
    const s = CES.pca.varimax[j];
    const d = Math.min(...[[0, 1, 1, 1], [1, 0, 1, 1], [0, 1, -1, 1], [0, 1, 1, -1], [0, 1, -1, -1], [1, 0, -1, 1], [1, 0, 1, -1], [1, 0, -1, -1]].map(([a, b, sa, sb]) => Math.abs(r[0] - sa * s[a]) + Math.abs(r[1] - sb * s[b])));
    close(d, 0, 4e-4, `question ${j}`);
    // Communalities are unchanged by a rotation.
    close(r[0] ** 2 + r[1] ** 2, full.loadings[j][0] ** 2 + full.loadings[j][1] ** 2, 1e-12);
  });
  const T = v.T;
  close(T[0][0] * T[0][1] + T[1][0] * T[1][1], 0, 1e-12, "orthogonal"); close(T[0][0] ** 2 + T[1][0] ** 2, 1, 1e-12);
  // The varimax criterion (on normalised loadings) is higher after rotation.
  const crit = (L) => [0, 1].reduce((s, c) => { const q = L.map((r) => (r[c] ** 2) / (r[0] ** 2 + r[1] ** 2)); const m = q.reduce((a, b) => a + b, 0) / q.length; return s + q.reduce((a, b) => a + (b - m) ** 2, 0) / q.length; }, 0);
  assert.ok(crit(v.loadings) > crit(full.loadings) + 0.01);
  // The rotation reaches the best angle found by searching every 0.001 degree, on the survey and on a made-up case
  // turned by several angles.
  const rot = (L, t) => L.map(([a, b]) => [a * Math.cos(t) - b * Math.sin(t), a * Math.sin(t) + b * Math.cos(t)]);
  const brute = (L) => { let best = -1; for (let k = 0; k < 90000; k++) best = Math.max(best, crit(rot(L, (k / 90000) * Math.PI / 2))); return best; };
  close(crit(v.loadings), brute(full.loadings), 1e-9, "survey");
  const base = [[0.8, 0], [0.7, 0.1], [0.6, 0], [0.1, 0.75], [0, 0.65]];
  for (const deg of [10, 25, 40]) {
    const back = M.varimax(rot(base, (deg * Math.PI) / 180)).loadings;
    close(crit(back), brute(base), 1e-9, `turned by ${deg} degrees`);
  }
});

test("statistics helpers by hand", () => {
  close(M.wmedian([3, 1, 2], [1, 1, 1]), 2, 0); close(M.wmedian([1, 2, 3, 10], [1, 1, 1, 5]), 10, 0);
  close(M.shareBelow([1, 2, 3, 4], [1, 1, 1, 1], 3), 0.625, 1e-15, "ties count half");
  close(M.wcorr([1, 2, 3], [2, 4, 6], [1, 2, 3]), 1, 1e-15); close(M.wcorr([1, 2, 3], [3, 2, 1], [5, 1, 1]), -1, 1e-15);
  close(M.mpEdge(28, 8579.9), (1 + Math.sqrt(28 / 8579.9)) ** 2, 1e-15);
});

/* ---------- placing a visitor ---------- */

test("a respondent's answers place them at their own scores", () => {
  for (const rotate of ["none", "varimax"]) {
    const m = M.fit(ALL, { rotate });
    for (const i of [0, 17, 1234, 2999]) {
      const p = M.project(m, M.sampleAnswers(i));
      close(p.x, m.x[i], 1e-10, `x ${rotate} ${i}`); close(p.y, m.y[i], 1e-10, `y ${rotate} ${i}`);
      close(p.contrib.reduce((s, c) => s + c.x, 0), p.x, 1e-12); close(p.contrib.reduce((s, c) => s + c.y, 0), p.y, 1e-12);
    }
  }
});

test("skipped questions are left out by least squares, not filled in", () => {
  const ans = M.sampleAnswers(42);
  for (const j of [0, 5, 9, 14, 20]) ans[j] = null;
  const p = M.project(full, ans);
  assert.equal(p.used, 23);
  // Solve the normal equations directly with the kit's solver.
  const rows = full.items.filter((j) => ans[j] !== null);
  const La = rows.map((j) => full.loadings[j]), za = rows.map((j) => M.z(j, ans[j]));
  const AtA = [[0, 0], [0, 0]], Atz = [0, 0];
  La.forEach((l, r) => { for (let a = 0; a < 2; a++) { Atz[a] += l[a] * za[r]; for (let b = 0; b < 2; b++) AtA[a][b] += l[a] * l[b]; } });
  const f = linalg.solve(AtA, Atz);
  close(p.x, f[0], 1e-12); close(p.y, f[1], 1e-12);
});

test("answers are checked and too few are refused", () => {
  const none = new Array(28).fill(null);
  assert.match(M.project(full, none).error, /at least 8/);
  const seven = none.slice(); for (let j = 0; j < 7; j++) seven[j] = j === M.ABORTION ? 2 : 1;
  assert.match(M.project(full, seven).error, /at least 8 .*\(7 so far\)/);
  const bad = M.sampleAnswers(0); bad[0] = 3;
  assert.match(M.project(full, bad).error, /not one of the question's options/);
  const abortionBad = M.sampleAnswers(0); abortionBad[M.ABORTION] = 0;
  assert.ok(M.project(full, abortionBad).error);
  assert.ok(M.project(full, [1, 0]).error);
  assert.match(M.fit(M.itemsOf(["abortion"])).error, /at least 3/);
  assert.ok(!M.fit(M.itemsOf(["transgender"])).error, "three questions are enough");
  // With a small item set the minimum is the set's size.
  const m = M.fit(M.itemsOf(["transgender"]));
  const ans = none.slice(); for (const j of m.items) ans[j] = 1;
  assert.ok(!M.project(m, ans).error);
});

/* ---------- the numbers quoted on the page ---------- */

test("One finding: the main axis and the agreement axis", () => {
  assert.equal((CES.pca.eigen[0] / 28 * 100).toFixed(1), "30.9");
  assert.equal(CES.pca.cor.axis1Ideology.toFixed(2), "0.73");
  assert.equal((CES.pca.eigen[1] / 28 * 100).toFixed(1), "7.5");
  assert.equal(CES.pca.cor.axis2Support.toFixed(2), "0.88");
  assert.equal(M.axisEnds(full, 1).positive, 25);
  const v = M.fit(ALL, { rotate: "varimax" });
  assert.equal(v.cor.axis1Ideology.toFixed(2), "0.61");
  assert.equal(v.cor.axis2Ideology.toFixed(2), "-0.45");
});

test("figures in the write-up", () => {
  const L = CES.pca.loadings;
  const l1 = (code) => L[byCode(code)][0].toFixed(2);
  assert.deepEqual(["CC25_323c", "CC25_340g", "CC25_340f", "CC25_328e", "CC25_326b", "CC25_326c"].map(l1), ["0.76", "0.69", "0.66", "-0.66", "-0.65", "-0.64"]);
  const e = M.axisEnds(full, 0);
  assert.deepEqual(e.pos.map((r) => M.ITEMS[r.j].code), ["CC25_323c", "CC25_340g", "CC25_340f"]);
  assert.deepEqual(e.neg.map((r) => M.ITEMS[r.j].code), ["CC25_328e", "CC25_326b", "CC25_326c"]);
  assert.deepEqual(CES.pca.eigen.slice(0, 5).map((v) => v.toFixed(2)), ["8.66", "2.11", "1.29", "1.07", "1.02"]);
  assert.equal(CES.pca.eigen.filter((v) => v > 1).length, 5);
  assert.deepEqual(CES.parallel.slice(0, 3).map((v) => v.toFixed(2)), ["1.13", "1.11", "1.09"]);
  assert.equal(CES.pca.eigen.filter((v, k) => v > CES.parallel[k]).length, 3);
  assert.equal(CES.parallel[3].toFixed(2), "1.08");
  assert.equal(CES.mp.toFixed(2), "1.12"); assert.equal(Math.round(CES.n.effective), 8580);
  assert.equal(CES.pca.eigen.filter((v) => v > CES.mp).length, 3);
  assert.equal((CES.pca.eigen[2] / 28 * 100).toFixed(1), "4.6");
  const l3 = (code) => L[byCode(code)][2].toFixed(2);
  assert.deepEqual(["CC25_328a", "CC25_321e", "CC25_328b", "CC25_321b"].map(l3), ["0.61", "0.46", "0.42", "0.39"]);
  assert.deepEqual(CES.fa["2"].congruence.map((c) => c.toFixed(4)), ["0.9999", "0.9942"]);
  assert.equal(CES.fa["2"].starts, 8);
  assert.deepEqual(CES.parties.slice(0, 3).map((g) => g.median[0].toFixed(2)), ["-0.86", "0.98", "-0.07"]);
  assert.equal(l1("CC25_343c"), "-0.16"); assert.equal(l1("CC25_343a"), "0.59"); assert.equal(l1("CC25_343b"), "0.59");
  assert.equal(Math.round(M.ITEMS[byCode("CC25_321c")].mean * 100), 93);
  // The arch: moderates say "Support" more often than either end.
  const ideo = M.ideologyMeans(full);
  assert.deepEqual([3, 1, 5].map((c) => ideo.find((g) => g.code === c).y.toFixed(2)), ["0.13", "-0.41", "-0.14"]);
  // Item sets.
  assert.equal(full.cor.axis2Support.toFixed(2), "0.87");
  assert.equal(M.fit(M.itemsOf(CES.groups.map((g) => g.id).filter((id) => id !== "environment"))).cor.axis2Support.toFixed(2), "0.65");
  assert.equal(M.fit(M.itemsOf(["bills"])).cor.axis2Support.toFixed(2), "0.01");
});

test("refitting is quick", () => {
  M.fit(ALL); M.fit(ALL, { rotate: "varimax" });
  // The fastest of three rounds measures the fit itself; other programs on a shared machine can only slow a round down.
  const rounds = [];
  for (let r = 0; r < 3; r++) {
    const t0 = performance.now();
    for (let k = 0; k < 5; k++) M.fit(ALL, { rotate: "varimax" });
    rounds.push((performance.now() - t0) / 5);
  }
  assert.ok(Math.min(...rounds) < 30, `a rotated fit takes under 30 ms (${rounds.map((t) => t.toFixed(1)).join(", ")} ms)`);
});
