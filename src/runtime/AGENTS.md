# Runtime bindings

[authoritativeSystemManifest.js](authoritativeSystemManifest.js) selects profiles and binds the
[simulation schedule](../sim/AGENTS.md). Browser, worker and headless flights use `production`.
Focused tests can select a subset.

- Match `system.name` to the registry name or a declared alias. For example, `flightSlot` binds
  as `flight` with alias `flightV3`. An unexpected name fails binding. Only undeclared test
  names fall back to the table clock.
- `node scripts/generate-system-bindings.mjs` writes the generated blocks in
  `workerSystemFactoryTable.js` (browser worker), `nodeSystemFactoryTable.js` (Node) and
  `presentationRegistry.js` (page), plus per-mode modules. Edit the declarations and regenerate.
  Add `--check` to compare without writing.
- `node scripts/sf.mjs where flight` distinguishes construction (`boot`, with Adventure and
  Continue sharing `flight`), update dispatch (`modes`) and init-time hot event filters
  (`eventModes` in `src/core/eventBus.js`). Page systems gate their own updates on `state.mode`.
  Keep DOM prompts that cannot load under Node marked `nodeSafe: false`.

## Presentation reuse

In `representativeCombatActors.js`, `rosterRevision` tracks ordered identity including recycled IDs.
Reuse membership while it holds. Refresh transforms and mesh readiness each frame.
`projectileDrawFrames.js` samples on the presentation clock. Reuse a drawn pose only when
a newer commit extends its retained path.

Binding and profile examples live in `test/authoritative-manifest.test.mjs` and `test/runtime-profiles.test.mjs`.
