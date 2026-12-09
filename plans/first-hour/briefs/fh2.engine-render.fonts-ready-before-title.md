# fh2-engine-render-fonts-ready-before-title — the title and HUD draw in the game's own type from the first frame

**Lane:** render. **Seat:** zcode. **Budget:** 30 minutes. **Wave:** 2.

## What the player gets

No flash of a system font on the title, loading card and first HUD frame. The five shipped faces are fetched at the top of the
page, and the loading card does not hand over until they are usable (capped at 1.5 seconds so a slow disk never holds the game).
Canvas-drawn labels (radar, markers) stop re-drawing after the fonts land.

## Verified in the code

- `styles/fonts.css:12-34` declares Instrument Sans, Spline Sans Mono, Archivo (two ranges) and Bricolage Grotesque, all `font-display:swap`.
- `index.html:145-147,151` **already preloads** the four title-critical faces (comment :148-150 deliberately excludes
  latin-ext, W140-B3 ~86KB) — lead correction 12-09: the preload step this brief originally asked for has landed; do not re-add it.
  `git grep -n "document.fonts" -- src` shows nothing in boot awaiting `document.fonts.ready` or `load`; `src/ui/kit/lab.js:188`
  awaits readiness in a lab, and `src/ui/canvasFonts.js:89` invalidates canvas labels on `loadingdone`.
- `src/ui/bootEntry.js:101-165` has no font wait; its existing proofs (:127-131) are non-gating before `mountTitle` (:136).

## Lead's design call

1. In `src/ui/bootEntry.js` add `awaitBootFonts({ doc, timeoutMs: 1500 })`: `Promise.race` of `doc.fonts.load()` for each family and a timer; it resolves
   either way and never throws. Await it before `mountTitle`, alongside the existing ready gates.
2. Keep `font-display:swap` (a missing file must still show text). Do not add a second font loader, and do not touch `index.html`.

**Files:** `src/ui/bootEntry.js`, `test/boot-fonts-ready.test.mjs` (new).

## Risk tier and checks

Tier 1 (boot copy of two small pieces, own tests). Tests: `test/boot-fonts-ready.test.mjs` (fake `doc.fonts` that resolves, rejects, hangs; the preload list in `index.html` equals the `src:` files in `fonts.css` **minus latin-ext**, paths normalised). `node --check src/ui/bootEntry.js`. `check:sim` does not run. No still.

## Done when

- The title's first painted frame is already in the shipped type on a cold load.
- A hung or missing font file adds at most 1.5 seconds and the game still starts.

## Stop rules

- Budget 30 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer, never by setting the field by hand.
