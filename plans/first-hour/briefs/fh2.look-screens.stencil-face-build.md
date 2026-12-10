# fh2-look-screens-stencil-face-build: One stencil display face ships for titles

- **Player gets:** Round titles, Run Over and station names can be set in a real stencil-cut face with the title wordmark's attitude.
- **Feel / skill / environment:** Feel: hand-cut, loud, a bit dangerous. Skill: none. Environment: signage in the world and the HUD speak the same stencil.
- **Design call:** Advisor call 3, UI ruling 6: "one stencil display face from one source". No download: derive "SpaceFace Stencil" from the vendored Archivo variable face (`styles/fonts/archivo-var-latin-standard-normal.woff2`, OFL). Deterministic, with a named fallback so the builder never stops. Step A: instantiate with `fontTools.varLib.instancer` at wght 800; set wdth 112 only if `fvar` has a `wdth` axis, otherwise wght only. Step B: cut bridges from a table committed in the script (glyph name to rectangles in font units) subtracted with `skia-pathops` through `fontTools.pens`; glyphs A B D O P Q R 0 4 6 8 9, bridge gap 0.06 em. FALLBACK, used without asking when `skia-pathops` will not import: ship Archivo wght 800 with no cuts and put the stencil in CSS: class `.sf-stencil` with `letter-spacing:.04em` and a `mask-image` of a 1 px horizontal gap pattern every 0.5 em. Step C: subset to Latin A-Z, a-z, 0-9 and `.,:;!?-+x/%`; rename name IDs 1, 4, 6, 16 to SpaceFace Stencil (the OFL reserved name is not reused); woff2 under 30 KB; write a 28 px specimen PNG. The face joins the font preload list and `document.fonts.load('800 28px "SpaceFace Stencil"')` is the readiness the round-title job waits on.
- **Build:**
1. Write `styles/fonts/vendor-stencil-face.py` (beside `vendor-kit-font.py`) with steps A-C and the fallback switch.
2. Add the `@font-face` in `styles/fonts.css` with `font-display:block` plus the preload; token `--dp-face-stencil` in `src/ui/deckplate/tokens.js` with fallback to the display face.
3. `test/stencil-face.test.mjs`: file exists, under 30 KB, token present, fonts.css references it.
4. Render the specimen and open the PNG: letters legible at 28 px.
- **Files:** `styles/fonts/vendor-stencil-face.py`, `styles/fonts/spaceface-stencil.woff2`, `styles/fonts.css`, `src/ui/deckplate/tokens.js`, `test/stencil-face.test.mjs`. **Lane:** assets
- **Deletes:** Nothing.
- **Done means on:** The face loads on the default launch; the next jobs set text in it.
- **Check:** `node --test test/stencil-face.test.mjs`; open one specimen PNG.
- **Lead correction (12-09, verified at HEAD):** Add `index.html` to Files (font preload block :145-151 — add spaceface-stencil preload there, latin-ext exclusion precedent stands). Specimen PNG path: `.devshots/stencil-specimen.png` (open + judge 28px legibility). Check fonttools+brotli import first (vendor-kit-font.py precedent); fallback branch only for missing skia-pathops per brief.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
