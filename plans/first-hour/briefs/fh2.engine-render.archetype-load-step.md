# fh2-engine-render-archetype-load-step: Every look a level can show is made resident behind the veil, and a jump loads the next sector's during the charge

- **Player gets:** The first fight in Swarm and the first jump in Adventure show every ship, rock and wreck complete on its first frame; no body arrives as a plain shape that changes.
- **Feel / skill / environment:** Feel: the world is already there. Skill: a skilled player can fly at a body the instant it spawns. Environment: none.
- **Design call:**
- Rebuild.E critic, what to build instead (3): the single loader (`sectorArchetypeBank.js` with `residencyManager.js`) decodes each cooked record, registers it append-only in the instance layer, compiles through the one program cache and proves it with a fenced touch draw. At the doors that happens behind the loading screen; for sector travel during the jump charge and the tunnel. Leaving a sector releases its keys.
- Critic 3: `instanceLayer.js` throws on registration after `freeze()` today. Make append-only registration after freeze the first-class sector-load path (existing keys, slots and buffers untouched); a key the load did not build is a bug that is still drawn (built the same frame through the same code, counted in `state.render.drawMisses.lateBuild`), never invisible.
- Budget (critic 13): the step reports keys times measured ms per build plus the program count in the load card, so the boot owner sees the cost.
- Lane split: the `loadSession.js` step slot and the `frameTruth.js` draw-miss counters are built by `fh2-engine-render-load-step-hooks` (sim lane); this job fills the `bodies` step with the sector archetype closure and owns `contentManifest.js` (the cook script in assets only emits the data file).
- **Build:**
1. `sectorArchetypeBank.js`: `registerLevel(tierRecords)` reads `assets/cooked/archetypes.*.json`; `prefetchSector` runs it during the jump charge; `releaseSector` on leave.
2. `instanceLayer.js`: replace the post-freeze throw with `appendArchetype()`; dev build still throws on an unknown key, player build counts and draws.
3. `core/loadSession.js`: one blocking `bodies` step for both doors calling the bank, then the program-cache compile and one fenced touch draw.
4. Add `state.render.drawMisses = { popIn, overflow, lateBuild, lateCompile }` as a plain always-on object; `frameTruth.js` popIn reads it.
5. Test: a closure test enumerates the `visualFactory.js` type switch plus every spawn definition (including `charge`, `bomb`, `massSeed`, `masslineSnareAnchor`, which no census covers) and fails on a type with no archetype, resident template or documented exemption.
- **Files:** src/render/sectorArchetypeBank.js, src/render/instanceLayer/instanceLayer.js, src/render/instanceLayer/leanBodies.js, src/render/residencyManager.js, src/render/contentManifest.js, src/render/renderer.js, test/archetype-closure.test.mjs (new). **Lane:** render
- **Deletes:** The post-freeze registration throw; the stand-in/upgrade route for these bodies is deleted in `fh2-engine-render-in-flight-build-queue-delete`.
- **Done means on:** Both doors and every jump run it; there is no flag.
- **Check:** `node --test test/archetype-closure.test.mjs test/instance-layer.test.mjs`; `node scripts/engine/instance-layer-bench.mjs`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-archetype-table-cook, fh2-engine-render-load-step-hooks, fh2-perf-frame-bench
- **Wave:** 1

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
