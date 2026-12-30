# Rebuilding a project

The first edition is 120 pages with sound models, real data, tests and careful write-ups, all wearing one template: a form on
the left, four numbers, line charts, an essay. The rebuild keeps what is under the bonnet and replaces everything a visitor
sees and does. It is a reform of the page that exists. Nothing starts from an empty folder if a first version is there.

The description in `data/list/` is the contract. When a project is marked `"edition": 2`, every claim in it is true.

## 1. Keep

* The number, the name, the address `365projects/N/`, the engine in `logic.js`, its tests, the data and its licence, the
  finding, the limits and the references. Extend `logic.js`; never drop a tested case to make room.
* The knowledge in the write-up. Re-edit it for length and voice and put it where it belongs in the project.

## 2. Deepen

The bar is somebody who knows the field opening it and finding something they can use, and somebody who doesn't being able to
start within ten seconds.

* Everything the description promises, done properly: the actual method from the literature, checked against a published
  number or a hand-worked case. A simplified stand-in with the famous name on it does not count.
* It takes the visitor's own material (their file, their numbers, their argument, their choices) and gives something back they
  can keep: a file, a printout, a citation, a decision, a finished run.
* It says how sure it is. Intervals, out-of-sample scores, the assumption that would flip the answer.
* It remembers, exports and imports. `365projects/_lib/app.js` has storage, files and links. It has no look.

## 3. Give it a life of its own

Someone sent the link should think this is the one thing its maker spent months on, and should never guess it is one of a series.

* **An entrance.** The first screen is already alive and has one obvious thing to do. No hero with a slogan and two buttons.
* **Places, people and things**, each with a reason to be there. The visitor's hands do something that belongs to the subject:
  pin, stamp, pull, deal, tear, weigh. The model answers through those things. A chart appears where a person in that place
  would have one, drawn the way they would draw it.
* **Content written for it.** Enough that a tenth visit still shows something new.
* **An arc.** A session goes somewhere and ends. Something builds up over weeks.

If you could swap the subject and keep the design, the design isn't finished.

## 4. The look

Flat boxes and simple vector figures drawn in code look lifeless. Build from things people made and things that are real:

* Photographs, paintings, engravings, maps and lettering in the public domain or CC0 (The Met, Rijksmuseum, Smithsonian,
  Library of Congress, Cleveland, NASA, Wikimedia Commons). Crop hard, cut out, print in halftone. Every one goes in the credits.
* 3D with real materials and light: three.js and CC0 models, textures and HDRIs (Poly Haven, ambientCG, Kenney, Quaternius).
* Recorded CC0 sounds. Off until asked for, and the choice is remembered.
* Libraries: Vite or esbuild; React, Preact, Svelte or Solid; three.js, PixiJS, regl; GSAP; Rapier, Matter; Radix, Ark, React
  Aria; D3 for geometry; Tiptap; Howler. Bundled, never from a CDN, licences kept.
* Type with character, used with nerve. Two families at most, self-hosted, licence beside them.
* Movement with weight: springs, friction, inertia, things that knock into each other.
* Never: the first edition's kit or its green graph paper; stat tiles in a row; three equal cards; a form beside a chart;
  near-black with one neon accent; cream with a serif and terracotta; purple gradients; glass; blobs; pill badges; emoji.

Put a screenshot beside three things you admire in the same field. If yours looks like a wireframe next to them, carry on.

## 5. The words

Plain speech from someone who knows the subject. Contractions, uneven sentence lengths, exact terms where they're the right word
and explained once. Cut: "X, not Y"; "not just X but Y"; lists of three; aphorisms; a neat closing line; anything that sounds like
a tagline; quietly, gently, honest, simply, craft, world, moment, exactly; long dashes; explaining the design to the visitor.
Characters each talk differently. Read it aloud.

## 6. True and safe

* Every fact, date, quotation and reference is checked against a source that was opened. If it can't be confirmed it goes.
* Simulated things are labelled. Nothing is presented as advice.
* What the visitor types stays on their device unless the page says otherwise at the place they type it.
* Bad input, empty input, huge input, the back button, a second tab, a reload halfway: all handled. Never NaN, never a blank.

## 7. Files

```
365projects/N/index.html     title, description, canonical, Open Graph tags, a link home ("by Varad Patel")
365projects/N/logic.js       everything that can be right or wrong, no DOM. logic.test.mjs beside it
365projects/N/src/           interface source, package.json and lock file. One command builds it into 365projects/N/
365projects/N/assets/        pictures, models, sound, fonts, with CREDITS.md (what, who, where from, licence)
365projects/N/e2e.mjs        a real session in a real browser; scene(page) leaves it looking its best for shot.jpg
365projects/N/NOTES.md       what it is, how to build it, decisions, sources checked, known limits
365projects/N/meta.json      question, finding, limit, sources, built; and edition 2, tagline, rebuilt, colour {bg, ink}, hosts
```

Static files only, relative paths, `node_modules` never committed. First load under about 3 MB, the rest when needed. Usable at 320 px
and at 2560 px, with a keyboard, a screen reader and reduced motion: text 4.5 to 1, visible focus, 44 px targets, and an equivalent in
words or a table for anything drawn on a canvas. 60 frames a second on an ordinary laptop with integrated graphics, a decent
fallback without WebGL, and heavy work in a worker with progress and a stop.

## 8. Done

```bash
node --test 365projects/N/
node scripts/check.mjs N --all          # three engines, four widths, the session, accessibility
node scripts/check.mjs N --shoot        # its picture for the home page
npm run build && npm test
```

Then somebody who didn't build it reviews it against `docs/first-edition/REVIEW_CHECKLIST.md` sections 2 to 7 and the description, line
by line. It gets `"edition": 2` and goes live when they have nothing left to fix.
