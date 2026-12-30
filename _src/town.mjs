// The paste-up on the home page. Each tower is [left, width, height, in front of the name?, pieces from the top down].
// Lengths are in hundredths of the page's width; towers run past the bottom edge and are cut off there.
export const TOWERS = [
  [-3, 11.5, 50, 0, "s146c s028 c078 s169b c032 s021a"],
  [8, 8.6, 43, 0, "s053b c016 s169e s084a s053a"],
  [16, 10.6, 46, 0, "c068 s009b c067 s169c c030"],
  [26, 8, 41, 0, "s031d s002b c091 s053c c018a"],
  [33.4, 11.4, 40.5, 1, "c026 s031a c018b s040a c031 s147b"],
  [44.4, 8.2, 43.5, 1, "c087 s021c s169a c038 s056"],
  [52, 10.4, 38.5, 1, "c081 s032 c073 s086 s007"],
  [62, 8.6, 42, 1, "s169g s080a c090 s147a s031c"],
  [70, 11.2, 39.5, 1, "c082 s020 s081 c006 s009a"],
  [80.6, 8, 44, 0, "s084b c007 s169h c092 s080b"],
  [88, 10.6, 48, 0, "s037 s169d c025 c044 s146b s002a"],
  [98, 8.6, 53, 0, "s021b s169f c049 s031b c018c s040b s168"],
];
const lean = (name, k) => (((name.charCodeAt(1) * 7 + name.charCodeAt(2) * 13 + name.charCodeAt(3) * 29 + (name.charCodeAt(4) || 5) * 3) % 21) - 10) / 10 * k;
export function town(sizes) {
  const size = Object.fromEntries(sizes.map((s) => [s.n, s]));
  return TOWERS.map(([x, w, h, front, names]) => `<div class="tower${front ? " is-front" : ""}" style="--x:${x};--w:${w};--h:${h}">${names.split(" ").map((n) => {
    if (!size[n]) throw new Error(`no cut-out called ${n}`);
    return `<img src="assets/town/${n}-s.webp" srcset="assets/town/${n}-s.webp 302w, assets/town/${n}.webp 604w" sizes="max(${w}vw, ${Math.round(w * 8.8)}px)" width="${size[n].w}" height="${size[n].h}" alt="" draggable="false" style="--r:${lean(n, 1.1).toFixed(2)}deg;--dx:${lean(n + n, 2.2).toFixed(1)}%">`;
  }).join("")}</div>`).join("\n");
}
