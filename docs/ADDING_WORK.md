# Adding something to the site

`npm run build` writes the home page, the list and the credits. Don't edit those by hand.

## A project from the 365

1. Its line is already in `data/list/*.txt`: `number | name | what it does | the idea | the methods`. Improve the description if the idea has improved.
2. Build or rebuild it in `365projects/N/` to `docs/REBUILDING.md`.
3. `node scripts/check.mjs N --all`, then `node scripts/check.mjs N --shoot`, then a review by somebody who didn't build it.
4. Set `"edition": 2` in its `meta.json`. It gets a front on the home page with its picture. For something livelier, write `_src/fronts/N.html`: a piece of
   the project in HTML with a `<style>` whose rules all start with `#front-N`. The order of the fronts is `fronts` in `data/site.json`, by number.
5. `npm run build`, `npm test`.

## Anything else: a game, a site, a paper, a film

Add one file, `data/work/<slug>.json`, and it appears under "Other stuff I made".

```json
{
  "title": "Name",
  "kind": "Game",
  "year": 2026,
  "summary": "One or two sentences.",
  "image": "assets/work/name.jpg",
  "href": "somewhere/"
}
```

With `href` the entry links straight there (a folder on this site or another address). Without it the build writes a page
for the work at `/work/<slug>/`, from these optional parts:

```json
{
  "links": [{ "label": "Play it", "href": "https://..." }],
  "pictures": [{ "src": "../../assets/work/name-1.jpg", "alt": "What it shows", "caption": "..." }],
  "facts": { "Made with": "Godot 4", "Status": "In progress" },
  "body": ["First paragraph.", "## A heading", "- a list\n- of things"]
}
```

To see a page before publishing it, put the same file in `.drafts/` (git ignores it) and run
`node scripts/build.mjs --drafts`. The page is written to `.smoke/drafts/<slug>/`.
