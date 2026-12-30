import { gsap } from "gsap";
import { Draggable } from "gsap/Draggable";
import { InertiaPlugin } from "gsap/InertiaPlugin";
gsap.registerPlugin(Draggable, InertiaPlugin);

const all = (s) => gsap.utils.toArray(s);
gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
  // The towers get slapped up from the middle outwards, then the name drops in behind and in front of them.
  gsap.from(".tower", { yPercent: 60, rotation: () => gsap.utils.random(-5, 5), duration: 1.15, ease: "back.out(1.15)", stagger: { each: 0.05, from: "center" } });
  gsap.from(".name span", { y: () => -innerHeight * 0.6, rotation: (i) => (i ? 14 : -12), duration: 1.1, delay: 0.3, stagger: 0.12, ease: "bounce.out" });
  gsap.to(".sky", { xPercent: -5, duration: 90, ease: "sine.inOut", yoyo: true, repeat: -1 });
  // A little depth: near towers move more than far ones.
  if (matchMedia("(pointer: fine)").matches) {
    const layers = [[".tower.is-front", 14], [".tower:not(.is-front)", 6], [".name", -7]].map(([s, k]) => [gsap.quickTo(s, "x", { duration: 0.9, ease: "power3" }), k]);
    const move = (e) => layers.forEach(([to, k]) => to((0.5 - e.clientX / innerWidth) * k));
    addEventListener("pointermove", move, { passive: true });
    return () => removeEventListener("pointermove", move);
  }
});

// Every window can be picked up and thrown. It lands where it lands.
if (matchMedia("(pointer: fine)").matches) {
  let top = 5;
  for (const img of all(".tower img")) {
    const lift = (on) => gsap.to(img, { scale: on ? 1.07 : 1, duration: 0.35, ease: on ? "back.out(2.5)" : "bounce.out" });
    Draggable.create(img, {
      type: "x,y", inertia: true, zIndexBoost: false, cursor: "grab", activeCursor: "grabbing",
      onPress() { img.style.zIndex = ++top; img.parentElement.style.zIndex = top; lift(true); },
      onDrag() { gsap.to(img, { rotation: gsap.utils.clamp(-14, 14, this.deltaX * 1.6), duration: 0.4, overwrite: "auto" }); },
      onRelease() { lift(false); },
    });
  }
}
