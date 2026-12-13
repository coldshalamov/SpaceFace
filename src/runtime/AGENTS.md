# src/runtime/

`authoritativeSystemManifest.js` owns initialization and profile selection. `presentationRegistry.js` assembles the browser UI and renderer.

- For a simulation owner, register the factory in `nodeSystemFactoryTable.js` and its initialization ID in the manifest. Check `src/core/registry.js` for callers that use the fixture registry.
- Add one row in `src/sim/schedule.js` for each ticking owner. The manifest re-exports the projections. Keep both files free of render, UI, audio and DOM factories.
- Hosts partition with `system.name`. That string must equal the manifest id, or `getDeclaredSystemClock` must alias it (`ai` / `tacticalAI` → `aiSlot`, `moralTrap` → `moralTrapSystem`). A mismatched name falls through to the table clock and does not throw.
- Browser, worker and headless hosts use the same `production` rules. A focused test can select systems explicitly. Use the production manifest for a full flight.
- `render`, `vfx`, `feel`, `audio`, and `ui` are browser-only. A DOM prompt that cannot load under Node sets `nodeSafe: false`.
- Proof: `node --test test/authoritative-manifest.test.mjs test/runtime-profiles.test.mjs test/sim-clock-catchup.test.mjs`.
