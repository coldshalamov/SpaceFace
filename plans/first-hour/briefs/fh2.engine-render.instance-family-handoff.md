# fh2-engine-render-instance-family-handoff: One map from visual keys to render-table archetype ids, and one "owned by the instance layer" flag

- **Player gets:** Nothing new alone; it unblocks the instance table feed (many ships and rocks drawn in few draws, steadier frames in every fight).
- **Design call:** The lean-body registry keys bodies by visual keys derived from exemplar build inputs; RTB2 publishes cooked archetype ids. Add ONE function in src/render/instanceLayer (e.g. archetypeIdForVisualKey) used by both sides, and ONE flag on a registered family ("instance layer owns this family") that the ordinary entity draw reads to skip its own mesh. Wire it for the families already registered in leanBodies today so behaviour is unchanged (the flag is set only when the feed draws them; today the feed does not, so nothing changes visibly). Delete any duplicated key derivation.
- **Files:** src/render/instanceLayer/leanBodies.js, src/render/instanceLayer/bodyArchetypes.js, src/render/entityMeshVisibility.js, test/instance-layer.test.mjs. **Lane:** render
- **Budget:** 60 minutes. **Seat:** terra
- **Wave:** 2 (performance stage 5)

## Risk tier and checks

Tier 3. Focused tests that drive the real registry and the real entity draw; no boot.

## Done when

- One key-to-id map and one ownership flag exist, each with a live caller in the entity draw path; instance-table-feed can then build on them.
