# fh2-engine-render-instance-ships-crowd: Crowd ships, drones and freighters draw as instances with their moving parts

- **Player gets:** A wall of fighters draws with their turrets turning, engines burning and damage showing, at full frame rate.
- **Feel / skill / environment:** Feel: enemies are machines, not blobs. Skill: read each job's tell from its engine and plume. Environment: none.
- **Design call:**
- Absorbs `render-frame.bodies-ships-crowd` and `mine-engine-audits.pres-craft-on-instances`. Ships (non-player, non-boss), drones, freighters and missiles with a factory mesh go on the layer with part overrides (mount yaw, plume visibility from THROTTLE, BOOST, REVERSE; damage smoke from HULL via `visibleMask`).
- The player rig and bosses stay models (closed list); the fh2 look jobs (`fh2.look-bodies.*`) add wear and tell parts into the same archetypes, so this job leaves part roles open.
- Tint rides instanceColor: absorbs `mine-engine-audits.perf-g3-material-clone-per-spawn` (Bruiser/Trader/weapon-fin tints no longer clone materials).
- Look gate: before the change and after, shoot `node scripts/engine/world-stills.mjs` at the same seed with one hero ship (lit trim visible), one rock and one wreck; the builder opens both PNGs. Pass rule: silhouette and trim colour unchanged. Keep list: authored tints and lit identity trims stay; a shared hull archetype carries per-ship tint and trim as instance channels and is never flattened.
- **Build:**
1. Register crew archetypes with roles from the cooked table; map ship, drone, freighter rows.
2. Apply the pose-offset record (from the micro-motion job) as part locals via `setMemberParts`.
3. Delete per-entity ship mesh creation for these kinds in `visualFactory.js` and the material-clone sites for tints.
- **Files:** src/render/instanceLayer/tableFeed.js, src/render/instanceLayer/bodyArchetypes.js, src/render/visualFactory.js, src/render/partsLibrary.js, src/render/renderer.js, test/lean-bodies-archetypes.test.mjs. **Lane:** render
- **Deletes:** Per-entity ship Object3D build for crowd kinds; tint material clones.
- **Done means on:** Every Swarm and Adventure hostile.
- **Check:** `node --test test/lean-bodies-archetypes.test.mjs test/instance-layer.test.mjs`; `node scripts/engine/world-stills.mjs` Swarm round-6 still.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-rocks, fh2-engine-render-micro-motion-offsets, fh2-perf-frame-bench, fh2-perf-main-lane-bench
- **Wave:** 3

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Largest remaining per-entity population at swarm6 and swarm12.
- **Depends on:** fh2-engine-render-instance-rocks, fh2-engine-render-micro-motion-offsets, fh2-perf-frame-bench, fh2-perf-main-lane-bench

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/world-stills.mjs time --only=swarm-r1-t900`
- Before number (source): Scene object count and prepareFrame p50.
- Target: Scene objects fall by the number of moved ships; prepareFrame p50 down at least 1 ms.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
