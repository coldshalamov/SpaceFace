# fh2-engine-boot-save-input-16-chunk-collapse-wave-bundles: Roughly a thousand script files become about a hundred and fifty, so the browser can compile and cache them well

- **Player gets:** The game starts faster on every launch after the first and downloads fewer, larger files.
- **Feel / skill / environment:** Feel: a quicker start. Skill: none. Environment: none.
- **Design call:**
- rebuild.D-boot "V8 code cache": about 1,078 files become 150 or fewer. The 1,610 modulepreloads (`engine.boot-chunk-split` section 2) starve the boot film on a six-socket origin.
- Design: esbuild already splits (`scripts/build-bundle.mjs` line 145). Set chunk names to content hashes so an unchanged chunk keeps its URL across releases (`chunkNames: 'c/[name]-[hash]'`). The grouping is fixed here: one title chunk (the render-free `titleEntry.js` closure), one `core` chunk (shared modules used by three or more waves, which rarely changes), one chunk per generated wave of `src/ui/gameGraphWaves.js` (about two dozen, listed by `scripts/gen-game-graph-waves.mjs`), the worker entry chunks, and the vendor chunks (three, rapier, addons). A one-line fix invalidates one wave chunk, not the whole game.
- `index.html` preloads only the title chunk and the core chunk; waves load in the existing idle-stream and burst order. The boot-diet test asserts the root JS file count is at most 150 and fails the build otherwise; `test/boot-chunk-split.test.mjs` asserts the title closure stays render-free and fails the build too. There is no revert rule: if a gate fails the builder fixes the grouping.
- **Build:**
1. Set hashed chunk names and the wave grouping in the bundler; regenerate preload lists with `scripts/sync-modulepreload.mjs`.
2. Add the file-count assertion to the boot-diet test.
3. Run the bundle build once and the static closure tests (no game boot).
- **Files:** scripts/build-bundle.mjs, scripts/sync-modulepreload.mjs, index.html, test/boot-chunk-split.test.mjs, test/boot-diet.test.mjs. **Lane:** assets
- **Deletes:** The per-module preload flood.
- **Done means on:** Every player build.
- **Check:** `node --test test/boot-chunk-split.test.mjs test/boot-diet.test.mjs`; one `node scripts/build-bundle.mjs` build.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-14-worker-closure-no-ui-render
- **Wave:** 4
