# fh2-engine-render-title-plate: The title shows the punk smiley plate and a small live layer while the run prepares

- **Player gets:** The title opens at once with the X-eyed spray-smiley plate, a slow drifting star layer and one idling hull; the menu is live while the run prepares behind it.
- **Feel / skill / environment:** Feel: a game with attitude from the first second. Skill: none. Environment: the first screen already looks like the game.
- **Design call:**
- Dossier open decision 4: the title opens at once. Owner direction: the punk spray-smiley logo is the game icon and in-game tag. A 2D layer (CSS or 2D canvas, no GL, no module graph beyond the title chunk per `engine.boot-chunk-split`) draws the plate and a slow drift; it never stalls the menu. After Launch, a small line under the plate shows the current load stage.
- **Build:**
1. Add the plate and drift layer to the title doors layout.
2. Wire the stage label from `boot-stage-ledger` under the plate after Launch.
3. Bench still `--shot=title` and `--walk`; open the PNG.
- **Files:** src/ui/titleEntry.js, src/ui/orrery/titleDoorsLayouts.js, test/title-plate.test.mjs (new). **Lane:** screens
- **Deletes:** The plain title backdrop.
- **Done means on:** Every launch.
- **Check:** `node scripts/ui-bench.mjs --shot=title --walk` opened by eye; `node --test test/title-plate.test.mjs`.
- **Lead correction (12-09, verified at HEAD — overrides above where they differ):**
  1. **Asset is named:** `assets/brand/punk-smiley-spray-white.png` (exists at HEAD; the untracked `punk-smiley-stencil.webp` in the tree is another agent's — do not use or commit it). Reference the asset; do not edit asset files.
  2. **No live hull, no GL.** The "one idling hull" is dropped: the layer is the smiley plate plus slow star drift in 2D CSS/canvas inside the title chunk. The authored "Field at dusk" backdrop in `mainMenu.js:629-641` stays — "Deletes: plain title backdrop" means only the plain doors-layout backdrop under the new plate layer, not the mainMenu plate.
  3. **Stage label via titleEntry only.** The boot label already exists (`titleEntry.js:119`, consumed by `loadingPresenter.js:952`); wire its text into the plate layer from `titleEntry.js`. Do not edit `mainMenu.js` or `loadingPresenter.js` — if you conclude you must, stop and report instead.
  4. Dependency `fh2-engine-render-boot-stage-ledger` is functionally landed at HEAD (label/`bootLedger` in `loadSession.js:136-161`); the stale `src/ui/loadingScreen.js` reference is superseded by `loadingPresenter.js`.
  5. `titleDoorsLayouts.js` carries another agent's small dirty hunk — own-commit begin first, commit only yours.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-boot-stage-ledger
- **Wave:** 2
