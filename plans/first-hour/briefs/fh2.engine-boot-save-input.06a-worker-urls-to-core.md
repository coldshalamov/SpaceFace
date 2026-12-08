# fh2-engine-boot-save-input-06a-worker-urls-to-core: The worker address table lives in the core, so the title can start the simulation without touching the renderer

- **Player gets:** Nothing new on screen; the title page can now reach the worker addresses without pulling any render code, which the next job needs to start the simulation on the first title frame.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Split out of 06 (critic: 06 crossed lanes). `runtimeWorkerUrl` and `RUNTIME_WORKERS` live in `src/render/runtimeWorkers.js`; `test/boot-chunk-split.test.mjs` bans src/render from the title closure, so the table moves to `src/core/runtimeWorkerUrls.js` (new, render-free). `runtimeWorkers.js` is deleted, not kept as a re-export: every importer is repointed in this change.
- Importers at HEAD (the full list): src/core/simLaneMain.js, src/render/arenaSets/foundryLightBakeClient.js, src/render/glbPrepass.js, src/ui/gameGraphModules.js (generated: regenerate with `node scripts/gen-game-graph-waves.mjs`, never by hand), scripts/check-committed-boot-dependencies.mjs, scripts/engine/inventory.mjs, scripts/lib/mobileWorkerContract.mjs, scripts/lib/retailRuntimeWorkers.mjs, test/mobile-runtime-workers.test.mjs, test/vercel-release-base.test.mjs.
- **Build:**
1. `git mv src/render/runtimeWorkers.js src/core/runtimeWorkerUrls.js`; repoint the ten importers above.
2. Regenerate the game graph waves table with the generator.
3. Add to `test/boot-chunk-split.test.mjs` an assertion that `src/core/runtimeWorkerUrls.js` imports nothing under src/render.
- **Files:** src/core/runtimeWorkerUrls.js (moved from src/render/runtimeWorkers.js), src/core/simLaneMain.js, src/render/arenaSets/foundryLightBakeClient.js, src/render/glbPrepass.js, src/ui/gameGraphModules.js, scripts/check-committed-boot-dependencies.mjs, scripts/engine/inventory.mjs, scripts/lib/mobileWorkerContract.mjs, scripts/lib/retailRuntimeWorkers.mjs, test/boot-chunk-split.test.mjs, test/mobile-runtime-workers.test.mjs, test/vercel-release-base.test.mjs. **Lane:** render
- **Deletes:** `src/render/runtimeWorkers.js` (moved, not copied).
- **Done means on:** Every launch (no visible change).
- **Check:** `node --test test/boot-chunk-split.test.mjs test/mobile-runtime-workers.test.mjs test/vercel-release-base.test.mjs`; `node scripts/gen-game-graph-waves.mjs --check`.
- **Budget:** 40 minutes. **Seat:** deepseek
- **Depends on:** fh2-look-screens-hud-delete-gyre-cloak-slots
- **Wave:** 2
