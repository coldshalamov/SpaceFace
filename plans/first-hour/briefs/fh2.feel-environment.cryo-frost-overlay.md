# fh2-feel-environment-cryo-frost-overlay: Frost builds on your hull as the cold takes your helm

- **Player gets:** Frost creeps over the player's hull the longer they sit in a Cryo freeze channel and melts in the warm lee of a wreck: the cold is readable on the ship without a HUD bar. Follow-up to fh2-feel-environment-cryo-warmth-read (98e7dcfdc15), which landed only the warm-island shimmer and a plume light.
- **Design call:** The render reads the existing cold status/control scale from applyCryoDrift off the presentation record (no new sim state). Frost is a per-hull overlay value 0..1 rising over 4 s of cold and falling over 2 s in a warm zone, applied through the existing hull overlay slot (the one wear and damage use) as a mask on the hull detail map; never a ring or halo; must read at 30 px hull size. The plume's warm light moves from the stationary stage light to the event-light pool. Shoot stills of a ship at 0, 2 and 4 s in a channel and at a warm lip with scripts/engine/world-stills.mjs (frame a view that shows them) and judge each.
- **Files:** the hull overlay driver in the entity presentation path (find it via the wear/damage overlay slot), src/render/arenaSets/spaceStageSet.js, src/render/arenaSets/cryoSet.js, a focused test driving the real cryo status through the presentation record. **Lane:** render
- **Budget:** 90 minutes. **Seat:** terra. **Depends on:** fh2-feel-environment-cryo-warmth-read

Tier 2. Done when: frost visible in the 2 s and 4 s stills, gone at the warm lip, test green.

## Changed approach (12-11 04:10)

Terra stopped because the job's file list was too narrow. Files widened to the real owners: src/render/illustratedSurface.js (hull wear/overlay shader slot), src/render/vfx.js (event-light pool), src/render/renderer.js (passes the cryo status from the presentation record), the arena set files, and new test/cryo-frost-overlay.test.mjs. The hull overlay is the existing wear/damage slot in illustratedSurface.js; extend it, add no second path.
