# fh2-engine-render-instance-picking: You can still hover and pick a rock or ship that is an instance

- **Player gets:** Hover highlights, rope picks and Tab targets still find instanced rocks and ships.
- **Feel / skill / environment:** Feel: pick things as before. Skill: precision. Environment: none.
- **Design call:**
- Absorbs `mine-engine-audits.pres-picking-hover-instances`. `worldObjectPicking.js` raycasts against instanced members by member bounds and returns the entity id; `objectHoverFeedback.js` reads the same. Required before the flip job.
- Screens file `src/ui/worldObjectInteraction.js` moves to `fh2-engine-render-instance-ui-adapters` (screens lane).
- **Build:**
1. Add `layer.pickRay(ray) -> id` using member bounds and per-key bounds first.
2. Re-point `worldObjectPicking.js` and `objectHoverFeedback.js`.
3. Test with a synthetic layer of 300 members.
- **Files:** src/render/worldObjectPicking.js, src/render/objectHoverFeedback.js, src/render/instanceLayer/instanceLayer.js, test/world-object-picking.test.mjs. **Lane:** render
- **Deletes:** Per-mesh raycast over instanced bodies.
- **Done means on:** Always.
- **Check:** `node --test test/world-object-picking.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-rocks, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 3

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
