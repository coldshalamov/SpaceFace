# fh2-engine-render-resident-actor-templates: Bosses, the player's hull and the verb props are made once and cloned, never built in flight

- **Player gets:** A boss, a captured ship or a thrown charge appears in the frame it spawns, whole, with no hitch.
- **Feel / skill / environment:** Feel: the big things arrive with weight. Skill: a taken-over hull is flyable at once. Environment: none.
- **Design call:**
- Rebuild.E critic 9: do not delete `readyPackagedBodies.js` and build resident actors again; grow it into the resident-actor cache (it already keeps 32 templates that live bodies clone, `visualFactory.js` 8031 and 8131). Capture at load, share geometry and materials, no per-body material clones.
- Critic 10: the player rig can change in flight (`shipControlTransfer.js` recomputes the hull; `ships.js` emits `ship:appearanceChanged`). Build templates for every hull the player can take in the sector, and swap at the transfer.
- The closed list that stays a model by design (TARGET: per-entity Object3D only for these): the player rig and takeover hulls, skinned bosses, stations in Adventure, planets, fauna, machines, non-rigid props, `charge`, `bomb`, `massSeed`, `masslineSnareAnchor`, menus. Everything else is an instance (the flip job enforces it).
- Lane purity: the `loadSession.js` step wiring is `fh2-engine-render-load-step-hooks` (sim); this job supplies the resident set the `bodies` step awaits.
- **Build:**
1. `readyPackagedBodies.js`: `captureResidentActor(kind, key)` at the load step; `cloneResidentActor(kind, key)` for live spawns; shared materials.
2. The load step of `fh2-engine-render-archetype-load-step` calls capture for the closed list per level, plus takeover hulls for the sector's traffic.
3. `visualFactory.js`: the closed-list types resolve through the cache; a miss counts `lateBuild` and builds through the same code.
- **Files:** src/render/readyPackagedBodies.js, src/render/visualFactory.js, src/render/sectorArchetypeBank.js, test/ready-packaged-bodies.test.mjs. **Lane:** render
- **Deletes:** Per-body material clones for the closed list.
- **Done means on:** Every spawn of these kinds goes through it.
- **Check:** `node --test test/ready-packaged-bodies.test.mjs test/archetype-closure.test.mjs`.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-archetype-load-step, fh2-perf-frame-bench
- **Wave:** 1

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
