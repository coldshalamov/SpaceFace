# fh2-engine-render-shadows-freeze: Shadow decisions are made once per quality preset, not every frame

- **Player gets:** Shadows hold steady and no frame hitches when the first big thing casts one.
- **Feel / skill / environment:** Feel: stable lit place. Skill: none. Environment: the Foundry hall's lights stay put.
- **Design call:**
- Absorbs `render-frame.shadows-freeze-delete` and `overhaul-engine.shadow-freeze-per-preset`: freeze the shadow caster set, map size and cadence per preset at load (`shadowCasterPolicy.js`, `shadowPresentCadence.js`, `shadowReceiverTally.js`); delete per-frame shadow decisions and staging. Owner rule: no runtime adaptive quality; preset once.
- Before/after pair: shoot the Foundry hall still (shadow cadence must not pop) and one asteroid-field still at the same seed before and after; the builder opens both PNGs and says in the commit message what changed.
- **Build:**
1. Resolve the shadow plan from the preset at load; store it; readers use it.
2. Delete the per-frame staging hunks in `renderer.js` and the decision code in the three shadow modules.
- **Files:** src/render/shadowCasterPolicy.js, src/render/shadowPresentCadence.js, src/render/shadowReceiverTally.js, src/render/shadowDepthAdmission.js, src/render/renderer.js, test/shadow-present-cadence.test.mjs. **Lane:** render
- **Deletes:** Per-frame shadow decisions and staging.
- **Done means on:** Always.
- **Check:** `node --test test/shadow-present-cadence.test.mjs`; one Foundry still opened by eye.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-post-graph-default
- **Wave:** 3
