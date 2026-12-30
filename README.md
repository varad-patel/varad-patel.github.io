# varad-patel.github.io

My site, and 365 projects in philosophy, politics, economics, maths and AI.

* Site: https://varad-patel.github.io
* The list: https://varad-patel.github.io/365projects/

Everything is static files on GitHub Pages. The projects run in your browser and keep your data on your device. 120 have a first version
up, and I'm rebuilding those one at a time.

```bash
npm install
npm run build                          # writes the home page and the list
npm test                               # logic tests for every project, and site checks
node scripts/check-site.mjs --browser all
node scripts/smoke.mjs 50              # browser test for a first version
node scripts/check.mjs 64 --all        # browser test for a rebuilt one
```

How to rebuild one: [docs/REBUILDING.md](docs/REBUILDING.md). How to add other work: [docs/ADDING_WORK.md](docs/ADDING_WORK.md).
The window photos and painted skies are public domain: [credits](https://varad-patel.github.io/credits/).
