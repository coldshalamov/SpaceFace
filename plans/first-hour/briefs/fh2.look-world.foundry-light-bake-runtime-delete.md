# fh2-look-world-foundry-light-bake-runtime-delete: One light-bake system: the runtime bake worker and its fallback leave the game

- **Player gets:** No visible change; the hall can no longer start dark because a background bake missed its window, and one less worker runs.
- **Feel / skill / environment:** Feel: the hall is always lit. Skill: none. Environment: the light the player reads is the shipped light.
- **Design call:**
  - Professional test: one bake path. The shipped bake plus the `--check` build gate replaces the runtime bake, its IndexedDB cache ("spaceface-foundry-light") and its worker. If the shipped bake fails to load, that is a visible error, never a silent runtime bake.
  - Order: lands after the last Foundry hall geometry edit of the first-hour wave (masking, wall-dark-steel), then rebakes once as its last step; it rewrites a client and a worker allowlist and keeps bake judgement, so it goes to the render lane seat, not deepseek.
- **Build:**
  1. Delete `src/render/arenaSets/foundryLightBakeWorker.js` and the worker spawn, IndexedDB cache and runtime-bake fallback in `foundryLightBakeClient.js`; the client only loads the shipped `.bin` and `.json`.
  2. Keep `foundryLightBake.js` (the bake algorithm) because `scripts/bake-foundry-light.mjs` uses it.
  3. Remove the worker from `scripts/check-worker-allowlist.mjs` and rewrite or delete `test/foundry-light-bake-worker.test.mjs` (it pins the old rule).
  4. Rebake once (`npm run bake:foundry-light`) and run the bake tests.
- **Files:** `assets/background/foundry-light-bake.bin`, `assets/background/foundry-light-bake.json`, `src/render/arenaSets/foundryLightBakeClient.js`, `src/render/arenaSets/foundryLightBakeWorker.js` (delete), `src/render/arenaSets/foundrySet.js` (the one call site), `scripts/check-worker-allowlist.mjs`, `test/foundry-light-bake-worker.test.mjs`, `test/foundry-light-bake-shipped.test.mjs`. **Lane:** render
- **Deletes:** The runtime bake worker, its cache and the silent fallback.
- **Done means on:** Every Foundry round loads the shipped bake only.
- **Check:** `node --test test/foundry-light-bake-shipped.test.mjs test/foundry-render-set.test.mjs`; `node scripts/bake-foundry-light.mjs --check`. Never a game boot.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-foundry-light-bake-ship, fh2-look-world-foundry-light-splat-sources, fh2-look-world-foundry-light-splat-masking, fh2-look-bodies-foundry-wall-dark-steel
- **Wave:** 2
