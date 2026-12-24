# src/world/

Records, catch-up, and activity class for the sim. Not Three.js.

- `activityRuntime.js` publishes simulation and presentation tiers through `changeMembership`. The worker maintains ordered body arrays. The renderer collects sets and publishes changed lists once per pass. Preserve iteration order on retirement and ID reuse. `test/lean-presentation-activity.test.mjs` compares both paths on the same flight.
- The registered owner is `src/systems/world.js` (sectors, fuel, jump, discovery).
- This folder does not write credits, cargo, or reputation.
- `src/systems/factions.js` may set `state.world.sectors[id].owner` on a war flip. Do not also write it here.
- `stableRecordId` and schema ids are save keys. Bump `schemaVersion` and normalize; do not recycle an id.
- `src/world/worldCatchup.js` never resolves a fight. Pass `simTime` in. No `Math.random`, no `Date`.
- Far-row and per-sector caps evict reclaimable rows only. Durable, mission, and player rows stay.
- `src/world/presentationSources.js` may choose meshes. It must not change outcomes.
- `src/world/explorationJournal.js` only reads `state.world.discovery`.

See `docs/systems/world.md`, `docs/systems/exploration.md`, and `docs/systems/living-world.md`.
