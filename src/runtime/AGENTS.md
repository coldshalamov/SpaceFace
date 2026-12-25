# src/runtime/

`src/runtime/authoritativeSystemManifest.js` owns initialization and profile selection: it re-exports the schedule's orders and tables, and `bindSystemEntries` validates and binds lane entries. `src/runtime/presentationRegistry.js` assembles the browser UI and renderer (presentation lane).

- Every system is declared once in `src/sim/schedule.js` (`SYSTEM_DECLARATIONS`: id, init rank, update slot, mode scope, clock/cadence, lane, capability, binding module/export/factory, registryName/aliases). Keep `src/sim/schedule.js` free of imports, render, UI and DOM factories; manifest metadata lives alongside the declarations.
- `src/runtime/nodeSystemFactoryTable.js` (worker/Node lane) and `src/runtime/presentationRegistry.js` (presentation lane) hold generated binding blocks written from `src/sim/schedule.js` by `scripts/generate-system-bindings.mjs`. They are checked and run through `scripts/fresh.mjs` / `npm run generate`, and checked by `test/authoritative-manifest.test.mjs`. The generated block is never hand-edited; `src/sim/schedule.js` is its source.
- Hosts partition with `system.name`. That string must match the declared registry name, or an alias resolved by `canonicalSystemId` (for example id `aiSlot` has registry name `tacticalAI` and alias `ai`; id `flightSlot` has registry name `flight` and alias `flightV3`; id `moralTrapSystem` has registry name `moralTrap`). Binding a declared system under an unexpected name throws (`claimSystemName` / `validateSystemBindings`); only non-manifest test names fall back to the table clock in `getSystemClock`.
- Browser, worker and headless hosts use the same `production` rules. A focused test can select systems explicitly; a full flight uses the production manifest.
- In `representativeCombatActors.js`, `rosterRevision` tracks ordered actor identity, including recycled IDs. Renderer membership can be reused while that revision holds. Keep mesh readiness and transforms live every frame. `projectileDrawFrames.js` samples on the presentation clock and reuses a drawn pose only when a newer commit extends its retained path.
- `render`, `vfx`, `feel`, `audio`, and `ui` are browser-only lanes. A DOM prompt that cannot load under Node sets `nodeSafe: false`.
- Focused tests: `test/authoritative-manifest.test.mjs`, `test/runtime-profiles.test.mjs`, `test/sim-clock-catchup.test.mjs`.

See `docs/systems/platforms.md` and `docs/systems/architecture-guard.md`.
