# REBUILD: the foundation build library (lead, 2026-12-05)

The order of work after the rows now in [PRIORITIES.md](PRIORITIES.md). There are 191 build jobs in 13 waves, run by four
serial writer lanes (SIM, RENDER, ASSETS, CONTENT) plus the two cloud machine lanes (VM1, VM2). Each job is a
build brief that names its lane, wave and size, whether it changes the simulation, whether it needs a GPU boot,
and what it depends on. It then gives what to build, the files, what it deletes, what a player gets, and the check.

PRIORITIES.md's "Foundation rebuild" section holds the lead's calls on this plan. Where they differ from a
line here, they win. Line numbers (`:123`) were read on 2026-12-05, so find them again before you edit. A job
is done when its check passes and the work is landed, not when a report is written.

**The elephants.** SpaceFace has most of a game, but it runs on seven structures that no studio would ship. Between them they cause the freezes, the pop-in, the random explosions and the badly filled levels.

1. **No presentation interface.** The sim's mutable state object serves as the interface. Moving the sim into a worker therefore grew a main-thread replica, an acknowledged reply protocol, four copies of every pose, three clocks, and render-side holds on the sim. That is the freeze-then-blip and the "many clocks" jank.
2. **No single owner of a tick.** About 300 Foundry walls are mortal 100,000-HP entities. Ids are recycled and patched by about 2,700 generation guards. Bodies live in five stores kept in three orders. Kills and impacts reach 120–180 listeners synchronously, and 13 of those listeners apply their own damage inside the contact stream. That is the random blow-ups.
3. **No single owner of a hull's intent.** About 28 files write orders, and up to eight writers per tick write controls. A second five-layer brain rebuilds a private copy of the world for every ship.
4. **A look is code that runs the first time a body is seen.** There is no look id. There are about 600 material construction sites and 41 onBeforeCompile files. Hulls have no LODs and draw 10–22 times each. About 24 readiness modules exist to hide stalls. All of it runs on a forked three.js r184.
5. **No level asset or lifecycle.** Swarm rounds are tables keyed on the wave number, and the Foundry hall anchors on the pilot. A sector is spread over about 24 tables plus about 60 global systems that check which sector the player is in. About 130 systems spawn bodies with no budget. Shelved bodies come back as lossy copies next to freshly minted twins.
6. **Continue regenerates the sector instead of restoring it.**
7. **No check stays green.** There are about 6,400 pin tests, and 0 of the last 100 CI runs passed.

The fix is the standard structure:
- a render table plus an event ring and one clock;
- one entity store with unique ids, a static level layer, one contact stage, one damage entry, and deferred deaths and blasts;
- one order inbox, one goal and one motor per hull, on one brain;
- a cooked content pipeline, a look table, a closed set of materials compiled at load, and stock three.js r186 WebGPU;
- level assets with round playlists, a population director with stable actor refs, and level-scoped scenes;
- full-snapshot saves;
- one green gate.

## Waves

### Rules and decisions
- **RULE-LANES** Each lane is one serial writer.
  - SIM: src/core, src/sim, src/ai, src/combat, engine/, src/save, src/runtime, and src/systems except the files CONTENT owns.
  - RENDER: src/render and index.html.
  - ASSETS: assets/, scripts/cook and the asset scripts.
  - CONTENT: src/data, src/world, src/features, src/missions, src/levels, src/systems/rounds and src/world/population. It also owns the round/composition systems (survivalWave, survivalWavePlanner, survivalRun, survivalRewards, survivalCircuit, survivalEndless, swarmBrood, swarmArena, swarmElites, swarmEvents, swarmCourseTwists, swarmJuice, swarmBank), the set-piece systems moved by LVL-15/16/17, and repo tooling (the lane is free in W0–W2).
- **RULE-LOCKS** The workflow locks every path in a job's files. A job that wants a file another lane holds waits.
  - [sweep] jobs run solo: any other lane writing under the same top-level src dir drains first.
  - package.json, src/save/migrations.js and src/data/saveVersion.js are append-only: each job takes the next version when it lands, and these files are merged, never rebased.
- **RULE-WAIT** A dependency on a job in another lane of the same wave waits for that job to land. This applies to W0 HEALTH-1→2→3, W9 DRAW-13d on DRAW-SWARM-CUT, and W11 ASSET-9A on DRAW-17.
- **RULE-UI** Mechanical src/ui import or data-source repoints ride in the moving job's commit. Changes to how a screen looks or behaves are U items. No job depends on a U item.
- **RULE-GPU** needsGpuBoot jobs run on VM1/VM2. All others finish on headless checks (node --test, check:sim, behaviour-lock, world-stills, ui-bench).
- **RULE-LEGACY** The default route must draw correctly after every wave.
  - Runtime deletions of anything the legacy renderer reads land only in DRAW-SWARM-CUT, DRAW-15a, DRAW-16 or DRAW-17.
  - The cook emits both v1 and v2 packages until DRAW-15a.
  - Bullets stay entities until SIM-9, which runs after DRAW-15a.
- **DEC-1** SIM-1 and AI-0 become one job, AI-0, because it has the fuller deletion list.
- **DEC-2** There is one static world table, built on src/world/dressingTable.js (PHYS-4), because it already feeds the SG-02 static layer and the projectile broadphase. SIM-5a's 'level' contract and SWARM-11's levelQuery and fixed origin go into it as STATIC-1/2/3. levelGeometry.js and staticLevel.js are not built.
- **DEC-3** The DMG path wins over SIM-10/11, because it also ends the rationed broadcast that delivers damage late.
  - contactStage replaces collisionConsequences.
  - SIM-11's combine rule becomes the rule for contactStage hooks: the strongest contribution per channel wins, and different channels add.
  - SIM-10's drained events fold into DMG-7.
- **DEC-4** Ids are never reused (SIM-3a), overriding POP-2a's recycling. Actor refs give identity across shelving, and saves keep their original ids.
- **DEC-5** SAVE-2a's entityRecord.js is the one serializer for both saves and shelving, overriding POP-2a's move of plainEntity.
- **DEC-6** SIM-6a's crowd-core worldGrid is the only grid. AI-3 reads it and does not promote the pack brain's JS grid.
- **DEC-7** POP-2b's actor refs absorb SIM-7b's owned id lists, because refs survive shelving.
- **DEC-8** Level-scoped scenes (LVL-13/15/16/17) supersede SIM-12, because they also make set pieces reusable.
- **DEC-9** LVL-2's format (JSON plus an ajv schema plus a generated index) wins over POP-1's JS files. POP-1's tables become sections of that schema. SWARM's RoundDef rows share the row schema and live in src/levels/playlists.
- **DEC-10** SWARM's row budgets win: every hostile body counts as one, and at most 24 are alive. LVL-6's per-level maxAlive of 38 is dropped, because "too many units" is the owner's complaint.
- **DEC-11** SWARM playlists replace LVL-7. A level selects a playlist.
- **DEC-12** LOAD-1's src/data/looks.js absorbs ASSET-7's lookTable. The archetype record, catalog.json and the VISUAL column are all keyed by look id.
- **DEC-13** Builders run at cook time (DRAW-3b/3c, ASSET-12). LOAD-2/3/4 make them pure functions of a look record, and LOAD-7 loads cooked packages. Nothing is built at runtime during load.
- **DEC-14** There is one material system: DRAW-2's TSL archetypes on stock r186. LOAD-15a–e are dropped. ASSET-9A's palette contract feeds the hullPbr and rockSurface archetypes.
- **DEC-15** No investment in the legacy renderer.
  - HAND-12 and LOAD-6/9b/10b/11/13/14 are dropped or folded into DRAW-16.
  - LVL-8 and the runtime halves of ASSET-6/9A/9B/11/12/14 fold into DRAW-6/15a/16/17 and LOAD-7.
- **DEC-16** RT-1 is the one change of the render table to v2. It covers HAND-4's player block, DRAW-0's VISUAL/appearance/aux columns, HAND-14's bullet writer and HAND-15a's line writer. The two-slot bullet lerp is built once, in DRAW-11.
- **DEC-17** Context steering in the motor wins, and DEFECT-1 (ORCA) is dropped. AI-4's test asserts no head-on contact.
- **DEC-18** LOAD-5 builds manifest v1 early, for the cook. LVL-18 rebases it on level assets with a closure test and absorbs POP-11.
- **DEC-19** POP-10's factions runtime absorbs SIM-7c's faction systems.
- **DEC-20** HEALTH-8 is split. The cook-time records and the GLB validator go to ASSET-2/3, and the deletion of GLB hash pins goes to HEALTH-12a.
- **DEC-21 File collisions resolved by sequencing:**
  - renderer.js: SIM in W2 (HAND-5, RT-1, HAND-7), then RENDER in W3–W5, then VM1 in W9–W10, then deleted.
  - survivalArena.js: SIM through W6 (STATIC-3, SIM-7a, SWARM-13, DMG-5), CONTENT from W7.
  - world.js: SIM in W6 (SAVE-2b, HEALTH-11), CONTENT from W7.
  - saveSystem.js: SIM through W6, then CONTENT in W7–W9 alongside AI-16, under file locks.
  - vfx.js: the SIM-6b sweep in W4, before DRAW-8a in W5.
  - tacticalAI.js and aiPorts.js: STATIC-2 and SIM-6, then AI-0 to AI-17, all in SIM.
  - behaviour-lock.mjs: LVL-1, then LOAD-1, then SAVE-2c, then LVL-19.
  - contentManifest.js and levelManifest.js: LOAD-5, then LVL-18.
  - coreSystem.js: SIM, then POP-6g after SIM-13, under a lock.
  - survivalWave: CONTENT only. AI-6 skips it, and SWARM-10 moves its order writes onto aiOrders.
- **DEC-22** HEALTH-7 moves to SIM, because SIM holds saveSystem.js in W3–W6.
- **DEC-23** AI-19 needs ship transforms inside the crowd core (TARGET §5 step 3). No plan builds that, so it is listed as an external prerequisite rather than invented here.
- **DEC-24** Void instructions to delete: the COMMON_BUGS §3 and §7.3 "never touch" orders (deleted in HEALTH-12b), and the ENGINE_PLAN Track A promises beyond A2.
- **DEC-25 Same-wave file collisions, resolved by lock order:**
  - W1: src/runtime/renderPath.js, HAND-1 then DRAW-1.
  - W5: assets/ships/cook/sources.js, DRAW-3c then ASSET-13.
  - W8: src/main.js, DRAW-14 then LVL-6.
  - W9: saveSystem.js, migrations.js, authoritativeSystemManifest.js, encounterDirector.js and ceresWorkfleet.js are shared by AI-15/16/17, SIM-3b, POP-3b, POP-4, POP-6a and LVL-9. SIM-3b's sweep runs solo; the others take each file in list order.
  - W9: src/render/renderer.js, LVL-9's origin repoint then DRAW-SWARM-CUT.
  - W10: coreSystem.js, SIM-13 then POP-6g.
  - W11: LOAD-12's sweep runs solo before LVL-17 (traffic, theBolus, asteroidSites, borrowedVoice) and before DRAW-17 (partsLibrary, visualFactory).
  - W12: frameRenderer.js and build-bundle.mjs, DRAW-18 then LVL-20.
  - Any path a job listed that an earlier job deletes was removed from its file list.

### Wave 0 — Repo hygiene barrier
- [ ] HEALTH-1 Delete the scratch files from the shared checkout — CONTENT, S: untracked scratch goes and its patterns are gitignored.
- [ ] HEALTH-2 Bowling kills, the press trap and the boss rout become the only path; every feel key is deleted — SIM, S: these three are finished gameplay and become the only behaviour.
- [ ] HEALTH-3 LF line endings everywhere (solo barrier) — CONTENT, S: one renormalize commit, landed with nothing else in flight.

### Wave 1 — The freeze and the blip; delete the duplicate engines
- [ ] HEALTH-5 The event bus reads an injected clock — SIM, S: tests drive drains with a fake clock.
- [ ] HAND-1 Finish A4; the lean transport is the only transport — SIM, L: no acknowledgement ever crosses the lane.
- [ ] HAND-2 Delete the legacy reply/ACK protocol and worker-pump mode — SIM, L: there is one worker clock.
- [ ] HAND-3 No "Loading…" plate over a stalled fight (sim side) — SIM, S: the last frame holds; a dead worker goes to recovery.
- [ ] AI-0 One 10 Hz AI schedule with the per-step motor; lean flags deleted — SIM, M: the lean schedule becomes the shipped schedule.
- [ ] AI-1 Delete the three attacker caps (R19) — SIM, S: everyone in range fights.
- [ ] PHYS-1 One physics engine: delete the JS resolver and the Rapier observer world [sweep: test/] — SIM, L: Rapier via SG-02 only.
- [ ] DRAW-1 Frame renderer shell on npm three r186 WebGPU with import isolation — RENDER, L: new renderer in src/render/frame behind SF_RENDER_PATH.
- [ ] ASSET-1 Asset class and budget table with a shrinking debt list — ASSETS, S: budgets are data and enforced by a test.
- [ ] ASSET-2 Physics records frozen from today's census; the sim census becomes physics-only — ASSETS, M: art re-cooks can never move the sim.
- [ ] LVL-1 A replay for every level and every live ruleset — CONTENT, M: safety net before anything moves.
- [ ] HEALTH-6 One test harness: real state, happy-dom, one live sim — CONTENT, M: tests build worlds only through test/helpers/world.mjs.

### Wave 2 — One sim lane, one epoch gate, one clock, render table v2, unique ids, one store
- [ ] SIM-2 Delete the sim flag switchboard — SIM, M: every flag keeps only its shipped branch.
- [ ] PHYS-2 Remove the physicsBackend setting everywhere [sweep: src/systems, src/world, src/testing] — SIM, M: there is no backend choice.
- [ ] HAND-5 One sim lane: worker plus SAB required; in-process runner deleted — SIM, M: no fallback lanes.
- [ ] HAND-6 One epoch run/hold gate replaces every render-to-sim hold — SIM, M: each epoch starts held and runs when its first frame is drawn.
- [ ] RT-1 Render table v2: player block, VISUAL/appearance/aux columns, bullet and line sections, growth, no legacy overflow — SIM, L: the table is the only per-step picture and the pose table folds into it.
- [ ] HAND-7 One presentation clock in worldFrame.js fed by grid-stamped slots — SIM, M: the fence servo is deleted.
- [ ] SIM-3a Entity ids are never reused — SIM, M: monotonic ids; a reserved id only for ledger promotion and restore.
- [ ] SIM-4 One entity order and one door for spawn, removal and reset — SIM, L: mark dead, then one stable compaction per step.
- [ ] PHYS-3 Collision layer table with collision and solver groups — SIM, M: one source of truth for what touches what.
- [ ] LOAD-1 Look table: every visual archetype has a data id — RENDER, L: lookIdFor(entity) is pure and total.
- [ ] DRAW-2 Closed TSL archetype library and program manifest — RENDER, L: about 10 archetypes and 30 or fewer programs, compiled at load.
- [ ] ASSET-3 One cook from the source registry (Forge ships, props, parts) with cook-time records and validation — ASSETS, L: the release builders are deleted.
- [ ] LVL-2 Level kit core: schema, registry, kind registries, index generator, check CLI — CONTENT, M: a level is a JSON file validated by ajv.
- [ ] HEALTH-4 One green gate on every push: npm run gate and one CI workflow — CONTENT, M: exactly one required check.
- [ ] HEALTH-4b package.json keeps only the scripts people run — CONTENT, S: the 702 check:* entries go.

### Wave 3 — Zero-allocation publication; walls leave the entity table; cook foundations
- [ ] HAND-8 Presented rows and a read-only, table-backed entity view on main — SIM, L: interpolate once per frame.
- [ ] HAND-10 Worker publishes straight to the ring from lifecycle hooks; journal and vitals walk deleted; zero allocation — SIM, L: the worker builds no reply object.
- [ ] STATIC-1 Static world table, fixed colliders, the 'level' impact contract and levelQuery — SIM, L: level solids are collision data, not actors.
- [ ] STATIC-2 Every level reader reads the static table — SIM, M: no reader of foundryHallBox or levelSolidBox remains.
- [ ] STATIC-3 The Foundry hall and space levels stop spawning walls as entities and load at a fixed origin — SIM, L: about 300 fake actors are gone.
- [ ] LOAD-5 Level manifest v1 (core, menu, level tiers) replaces contentManifest's guesses — RENDER, L: each level lists its looks, files and effect kinds.
- [ ] LOAD-2 Ship looks build from the look record — RENDER, L: builders read the record plus instance params only.
- [ ] LOAD-3 Small-body looks build from the look record — RENDER, L: the exemplar fake entities are deleted.
- [ ] ASSET-4 The cook absorbs places, incubator packs and the Foundry light bake; runtime re-bake deleted — ASSETS, L: the bake is a cook stage.
- [ ] HEALTH-6b Every DOM test on happy-dom; the three DOM fakes deleted [sweep: test/] — CONTENT, L: one standards DOM.
- [ ] LVL-3 Export the nine Swarm arenas into level files — CONTENT, L: arena data is edited only as JSON.
- [ ] SWARM-1 Round schema, compiler, validator and round-sheet tool — CONTENT, M: a round is one RoundDef row on the LVL-2 row schema.
- [ ] SWARM-2 Write the 30-round Swarm course as rows — CONTENT, M: bodies equal the budget; light bodies are packs inside it.
- [ ] SWARM-3 Endless rows past a playlist's end; boss rows as data — CONTENT, M: generated rows have the same shape.
- [ ] HEALTH-12a Architecture test; delete browser tests, source-text pin tests and GLB hash pins [sweep: test/] — CONTENT, M: invariants live in one test.

### Wave 4 — Simulation cost: one grid, no world scans, sliced passes (the Adventure spikes)
- [ ] SIM-6a One hashed world grid per step in the crowd core — SIM, L: Teschner-hashed counting sort; results come back in ascending id order.
- [ ] SIM-6b Spatial hash, combat table and physics near-test table deleted [sweep: src/systems, src/combat, src/core, src/render, src/ui, src/world, src/testing] — SIM, L: worldGrid is the only spatial index besides Rapier.
- [ ] SIM-6c spatialQuery.js callers move to worldGrid [sweep: same dirs plus src/audio, src/missions, src/data] — SIM, L: no entityList fallback.
- [ ] SIM-7a Swarm hot systems stop scanning the world — SIM, L: owned ids, lanes, tags or grid.
- [ ] SIM-7c Adventure region systems query instead of scanning — SIM, L: factions excluded (they go to POP-10).
- [ ] SIM-7d Big Adventure directors query instead of scanning — SIM, L: jobs, traffic, encounters, law.
- [ ] SIM-8 Heavy periodic passes spread across their period — SIM, L: ceil(n/N) items per tick with a saved cursor.
- [ ] HAND-11 UI view-models by subscription replace the always-on domain mirror — SIM, L: only subscribed views are projected.
- [ ] HAND-9 UI hint writes become a sim command (sim side) — SIM, S: ui:hintSeen reaches the save.
- [ ] HAND-16 Input as a shared state block plus an edge ring — SIM, L: no per-frame JSON envelopes.
- [ ] LOAD-4a Place looks from sector data — RENDER, L: stations, gates and planets build from their place record.
- [ ] LOAD-4b Scenario and boss looks from records; the build(e) if-chain deleted — RENDER, L: build = lookIdFor, then buildLook, then params.
- [ ] ASSET-5 Cook stage: one in-file LOD chain in every package, on budget — ASSETS, L: LOD0/1/2 in-file via meshoptimizer.
- [ ] ASSET-8 Cook stages: palette, surface library and static merge (Forge) — ASSETS, L: one palette material and two or fewer static draws per LOD.
- [ ] ASSET-7 Cooked archetype record keyed by look id — ASSETS, M: per-LOD parts, driven channels, sockets, bounds and switch distance.
- [ ] DRAW-3b Cook procedural ships and parts to GLB, including canvas textures — ASSETS, L: no ship or part geometry is built at runtime.
- [ ] LVL-10 Export the 25 Adventure sectors' geography into level files — CONTENT, L: a sector is one folder.
- [ ] SWARM-4 Build roundDirector, the Brood group API and requestSummon — CONTENT, L: one owner of hostile admission.
- [ ] HEALTH-9 Anvil Orchard: one feature test on the real system set — CONTENT, L: about 93 files become one.

### Wave 5 — Brain core, save foundations, the frame renderer's load path and instance layer
- [ ] HEALTH-7 Save time-slicing reads an injected clock — SIM, M: no millisecond asserts.
- [ ] SAVE-1 Save sections declared once, with their own restore order — SIM, M: one table.
- [ ] SAVE-2a Save v27 writes every live entity in the current sector — SIM, M: typed entityRecord field lists.
- [ ] AI-2 Move shared AI vocabulary out of brain files — SIM, S: data and combat modules.
- [ ] AI-3 Grow the pack brain into src/ai/brain, reading worldGrid — SIM, M: the one brain.
- [ ] AI-4 One writer per hull: the goal port with priority leases — SIM, L: one goal and one motor per hull.
- [ ] AI-5 The order inbox; the post-hoc shaper chain deleted — SIM, L: intent changes only through helpers.aiOrders.
- [ ] DRAW-8a GPU particle system in TSL plus the vfx.js spawn sink — RENDER, L: closed-form particles, pools allocated at load.
- [ ] LOAD-7 Frame load path: decode cooked packages, register archetypes, compile the program manifest, programGuard — RENDER, L: one promise behind one loading screen.
- [ ] DRAW-4 Body catalog plus instance layer fed from render table v2 and presented rows — RENDER, L: InstancedMesh for crowds, BatchedMesh for the long tail.
- [ ] DRAW-5 Per-instance appearance and motion channels as pure functions — RENDER, L: no per-frame Object3D mutation.
- [ ] DRAW-PICK Picking and hover read the render table and catalog — RENDER, M: no scene-tree walk.
- [ ] DRAW-3c Cook boss, creature, wreck, pickup and prop geometry to catalog GLBs — ASSETS, M: articulated parts declare aux channels.
- [ ] ASSET-11 Hull hardware baked into packages at cook time — VM2, M: thrusters and decals are package geometry.
- [ ] ASSET-13 Arena geometry cooked into place packages (sets, Foundry hall, light bake, clearance grid) — VM2, L: rooms are cooked assets.
- [ ] LVL-11 Export each sector's life, dressing, circuits and arena twins — CONTENT, L: per-sector tables become level life.json.
- [ ] POP-1 Population, cast, trigger and episode sections in the Adventure level files — CONTENT, L: a sector's population is authored by mood.
- [ ] DEFECT-3 Tow doors resolve against live hull ratings — CONTENT, S: content follows physics.

### Wave 6 — Blow-ups I: exact loads, spawn grace, one damage entry, instigator, contact stage
- [ ] SAVE-2b Continue loads the saved sector exactly — SIM, L: no regeneration, original ids, the Rapier snapshot always adopted.
- [ ] SAVE-2c A reload must be identical; known-gap deleted — SIM, M: a divergence fails the gate.
- [ ] SAVE-3 One save validator for slot cards and import — SIM, S: a save the menu calls loadable always loads.
- [ ] SAVE-4 Delete the stale generated save-schema doc — SIM, S: the saved-shape contract is the frozen corpus plus saveSections.js.
- [ ] HEALTH-11 Only the combat router lowers a live hull (world.js, stageKillers, paper-model duplicate) — SIM, S: the fallback hand-damage branches go.
- [ ] PHYS-5 Spawn grace through a Rapier contact-pair filter, plus clear-spawn placement — SIM, M: no concentric spawns.
- [ ] SWARM-13 Room machines become kinematic bodies with crush sensors — SIM, L: no servo, no jam, no velocity writes.
- [ ] DMG-1 One damage entry: submitDamage, a kind enum and a team damage matrix — SIM, L: damage enters only through submitDamage(state, ev).
- [ ] DMG-2 Every damage caller moves onto submitDamage [sweep: src/systems, src/response] — SIM, L: no file outside damagePipeline lowers hull or shield.
- [ ] DMG-3 Instigator record; provenance machinery deleted — SIM, L: last-touch credit with expiry.
- [ ] DMG-4 The contact stage: one impact law fed solver buffers after physics, no cap, no carry — SIM, XL: physics produces two sorted per-tick contact buffers.
- [ ] DMG-5 Special contact rules become impact profiles and hooks; listeners never deal damage — SIM, L: a contact consumer may count, bark, score or play sound only.
- [ ] HEALTH-10 A content-system fault never ends the session (sim side) — SIM, M: manifest rows carry a tier; content faults are isolated.
- [ ] DRAW-6 Static world on the frame renderer from level.set and level.look; cooked bake and clearance grid — RENDER, L: rooms and props become merged static chunks.
- [ ] DRAW-7 One real-time shadow and one decal ring — RENDER, M: one key-light shadow map fitted every frame to the camera footprint.
- [ ] DRAW-8b three.quarks families, sprite pools and lit fragments onto GPU particles — RENDER, L: every spall, shard and spark family is a GPU particle family.
- [ ] DRAW-9 One GPU ribbon system, reading the render-table line section — RENDER, L: every strip effect is one ribbon system.
- [ ] ASSET-10 The 108 legacy packages move onto the palette; budget debt deleted — VM2, L: modular parts and legacy places get palette rows.
- [ ] SWARM-5 Swarm runs on rows: one cutover of plan, director, Brood, summons and residency — CONTENT, L: survivalRoundPlan compiles rows for every swarm door.
- [ ] SWARM-6 Delete the old swarm composition path — CONTENT, L: the stream, ledger, opening lesson and Brood population law go.

### Wave 7 — Blow-ups II: deferred deaths, one blast queue, batched contacts; Swarm rounds finished
- [ ] DMG-6a Batched contacts for systems, features, render, audio and UI [sweep: src/systems excl. plants, src/features, src/render, src/audio, src/ui] — SIM, M: presentation reads one physics:contacts batch per tick.
- [ ] DMG-6b Convert the 68 plant listeners; delete physics:impact [sweep: src/systems/plants] — SIM, M: physics:contacts is the only contact event.
- [ ] DMG-7 Deferred deaths, one blast queue, boundary-drained gameplay events — SIM, L: damage apply never kills inline.
- [ ] DMG-8 Every detonation owner onto the blast queue; one fragility rule — SIM, L: a volatile body explodes only at hull 0 or on an instigated hit.
- [ ] AI-7 Group coordinator and shared hostility rows — SIM, M: coordinator.js runs at 5 Hz per group.
- [ ] AI-8 Swarm fighters onto the brain with pilot reflexes — SIM, L: the six fighter doctrines become brain modules.
- [ ] DRAW-10 Thrusters: instanced plume families plus the player plasma stream — RENDER, L: one instanced draw per plume family.
- [ ] DRAW-11 Bolts from the bullet section via a two-slot vertex lerp; shields and weapon effects — RENDER, M: bracketing bullet sections upload as two slots each frame.
- [ ] DRAW-13a Swarm bosses and creatures as visual recipes — RENDER, L: each boss or creature is a visualRecipe.
- [ ] DRAW-13c1 src/render/combat as recipes — RENDER, L: explosions, bursts and volumes are particle compositions.
- [ ] ASSET-18 Faction palette table applied by the cook — VM2, M: factionPalettes.js maps faction to hull, accent and emissive rows.
- [ ] HEALTH-12b The node suite is green; nightly test:all — CONTENT, L: any test still red pins a superseded value and is deleted.
- [ ] SWARM-7 Boss fights identified by the row — CONTENT, L: a round has a boss because its row names one.
- [ ] SWARM-8 Room, event card, twist and mass-gap wall come from the row — CONTENT, M: no modulo cycle and no random event cadence.
- [ ] SWARM-9 Circuit stages as playlists; objectives in their own system — CONTENT, L: a Circuit stage is a playlist whose rows carry objectives.
- [ ] SWARM-10 Gauntlet, Block, Boss Circuit and conveyor trial as playlists; planner and survivalWave deleted — CONTENT, L: every Crucible door runs on rows.
- [ ] POP-2a One actor store with stable refs, entityRecord shelving and fixed sim rings — CONTENT, L: one persistent representation keyed by ref.
- [ ] POP-2b Owners hold refs; census re-mint loops deleted — CONTENT, L: an owner never scans for its bodies or mints a missing one.

### Wave 8 — Level composition; AI specialists and Adventure AI; physics configured for the game's scale
- [ ] AI-6 Outside writers of order fields move onto helpers.aiOrders — SIM, L: no system outside src/ai/brain writes order fields.
- [ ] AI-9 Swarm specialists onto the brain — SIM, L: tether raider, field anchor, mine layer and shield breaker are doctrines.
- [ ] AI-10 Capitals, bosses, nemesis and the Choir singer onto the brain — SIM, L: the three capital_broadside variants are one module.
- [ ] AI-11 Adventure perception, activities and wingmen onto the brain — SIM, L: perception is the sensor radius over team targets.
- [ ] AI-12 Counterplay doctrines onto the brain — SIM, M: counterplay is one data-driven doctrine module.
- [ ] AI-13 Squad and cohort recipes on the coordinator — SIM, M: encounter recipes register on the coordinator.
- [ ] AI-14 One fire decision per hull per step — SIM, M: fire.js writes intent once per step.
- [ ] AI-18 NPC job, traffic and racing flight through the goal port — SIM, L: every non-player ship flies through the one motor.
- [ ] PHYS-6 Configure Rapier for the game's scale; two cheap safeguards replace the repair layer — SIM, M: lengthUnit = CRAFT_LENGTH_UNIT (10 WU).
- [ ] PHYS-7 Tether elasticity as Rapier spring and rope joints — SIM, L: a massline is two Rapier impulse joints.
- [ ] DRAW-13c2 Force language, rope, bolus, bombs and momentum sinks as recipes — RENDER, L: these presentations become recipes.
- [ ] DRAW-13c3 Remaining vfx modules as recipes — RENDER, L: vfx read and impact modules become particle, ribbon and decal compositions.
- [ ] DRAW-14 Hero ship, menus, hangar and previews on the frame renderer; labs deleted — RENDER, L: the player's hull is an instance member locked to LOD0.
- [ ] SWARM-12 Room presets built once and toggled per round — CONTENT, M: the round never spawns room furniture.
- [ ] LVL-4 Arena simulation runs the level's mechanics (hall, side rooms, debris, floor, freight) — CONTENT, L: survivalArena steps mechanicsOf(currentLevel).
- [ ] LVL-5 The six law arenas and the zero-g frame become mechanic kinds — CONTENT, L: each law is a mechanic kind parametrised by level data.
- [ ] LVL-6 Swarm cast and ladder come from the level and playlist; arena id constants deleted — CONTENT, L: cast.swarm.pool is the closed list a room can field.
- [ ] POP-3a World records fold into the actor store (ambient, traffic, NPC, wreck, rock) — CONTENT, L: leaving a sector shelves its actors as snapshots.

### Wave 9 — Swarm cutover; Adventure on the frame renderer; the population director
- [ ] AI-15 Delete the tactical stack; tacticalAI becomes the brain system — SIM, L: SG-06 stack, Enemy Mind, selector and planner go.
- [ ] AI-16 Brain save rows and migration off the 1 MB payload — SIM, M: saved AI state is the brain's per-hull row.
- [ ] AI-17 Delete aiPorts — SIM, L: nothing reads per-observer sensor frames.
- [ ] SIM-3b occupantGeneration deleted from the simulation directories [sweep: src/core, src/systems, src/combat, src/ai, src/world, src/features, src/missions, src/balance, src/save, src/runtime] — SIM, L: with unique ids the pair is just an id.
- [ ] PHYS-8 Split the SG-02 owner into core plus feature body adapters — SIM, L: sg02DynamicBodyOwner.js holds only generic machinery.
- [ ] DRAW-12 Adventure world on the frame renderer — RENDER, L: static chunks per sector region and archetype, like the Foundry.
- [ ] DRAW-13b Ceres, jobs, station operations and machinery as recipes — RENDER, L: the visualRecipe contract covers them all.
- [ ] DRAW-13d Feature views, presentation modules, racing and remaining visuals as recipes — RENDER, L: every remaining scene-content module uses visualRecipe.
- [ ] DRAW-SWARM-CUT Swarm runs only on the frame renderer; Swarm doors on the loader (absorbs LOAD-9a) — VM1, L: the Foundry and every Swarm round use the frame renderer.
- [ ] POP-3b Per-place record branches deleted — CONTENT, L: capital plate, starter buoy, Lantern Ward and the rest are ordinary records.
- [ ] POP-4 Population director and spawn gateway; ambient cast and traffic top-up on level tables — CONTENT, L: one owner admits world actors.
- [ ] POP-5 Neighbour sectors are store entries only — CONTENT, L: neighbour sectors are never materialized as entities.
- [ ] POP-6a Gateway port 1: pacing, law, traffic, missions, jobs [sweep: src/systems, src/missions] — CONTENT, L: every world-actor spawn goes through actors.spawn.
- [ ] POP-6b Gateway port 2: faction and named-content systems [sweep: src/systems] — CONTENT, L: same rule for factions and named content.
- [ ] POP-6c Gateway port 3: consequence spawners seat clear — CONTENT, M: wrecks, chunks and fracture pieces take a clear seat.
- [ ] POP-6d Gateway port 4: place owners, characters, features, scenarios [sweep: src/world, src/features, src/data/scenarios] — CONTENT, L: each crew and character is a cast-sheet entry.
- [ ] LVL-9 Swarm rooms are fixed places — CONTENT, L: a Swarm level is its own place at the world origin.

### Wave 10 — Adventure cutover; scenes, triggers and episodes
- [ ] SIM-13 Entity is one class with a declared schema — SIM, L: class Entity declares every field in its constructor.
- [ ] DRAW-15a The frame renderer is the only renderer; renderer.js deleted; Adventure doors on the loader (absorbs LOAD-10a) — VM1, L: one renderer for every mode.
- [ ] LVL-13 Level lifecycle host, trigger volumes, the exclusive beat slot; plants become level scenes [sweep: src/systems/plants] (absorbs POP-7a) — CONTENT, L: levelHost.js owns enter and exit for both modes.
- [ ] POP-7b Plant polling guards and literal anchors deleted [sweep: src/systems/plants] — CONTENT, L: a plant never measures its distance to the player.
- [ ] POP-6e Gateway port 5: plants pl0*/pl1* and mercies [sweep: src/systems/plants] — CONTENT, L: vignette bodies exist only while their trigger is live.
- [ ] POP-6f Gateway port 6: plants pl2*/pl3* and named plants [sweep: src/systems/plants] — CONTENT, L: same rule as POP-6e.
- [ ] POP-6g Gateway made hard in Adventure; spawnBudget deleted — CONTENT, M: spawning a world actor without a director grant throws.
- [ ] POP-8 One episode scheduler — CONTENT, L: encounterDirector is the one pacing director.
- [ ] POP-9 Static markers out of the entity table — CONTENT, M: anything that never moves is a dressing row.
- [ ] POP-10 One factions runtime gated by present factions — CONTENT, L: a faction runs only where its level lists it.
- [ ] LVL-14 world.js places level placements; per-sector spawners deleted — CONTENT, L: world.js has no per-sector code.

### Wave 11 — Delete legacy, stock engine, bullets in the core, finish the level kit
- [ ] HAND-13 Delete the presentation-world chain and the combat picture packet (absorbs HAND-15b) — SIM, L: nothing sits between the render table and the draw except presentedRows.
- [ ] LOAD-12 Gameplay stops asking the renderer whether a body is drawn [sweep: src/systems, src/features, src/world] — SIM, M: every body is drawable from its first frame.
- [ ] SIM-3c occupantGeneration deleted from render, UI and audio [sweep: src/render, src/ui, src/audio, src/observability, src/testing] — SIM, M: presentation keys by entity id alone.
- [ ] SIM-9a Bullets become crowd-core rows with a hit buffer — SIM, L: a fired bullet is a row in the crowd core's bullet table.
- [ ] SIM-9b Bullet readers move to the bullets API — SIM, M: point defence, perception, fields, shields and bombs read bullets.
- [ ] SIM-9c Projectile entity paths deleted — SIM, M: the projectile entity type is gone.
- [ ] HAND-17 Handover guards: one feed, one clock, no waits, no writes — SIM, S: the structure is kept by checks.
- [ ] AI-19 The motor moves into the crowd core (external prerequisite) — SIM, L: steering, separation, TTC braking and control law run in Rust.
- [ ] DRAW-16 Delete the legacy readiness, residency, batching, shadow, post, LOD and effects groups (absorbs LOAD-9b, LOAD-10b, LOAD-13a, LOAD-13b, LOAD-13c, LOAD-13d, LOAD-14) — RENDER, M: every file that existed to hide stalls goes.
- [ ] DRAW-17 Delete the forked three; builders move to the cook; architecture lint becomes blocking (absorbs ASSET-9B, ASSET-11, ASSET-12A, ASSET-12B; runtime halves of ASSET-11/12A/12B) — RENDER, M: the game runs pristine npm three r186.
- [ ] ASSET-6 Delete sibling LOD packages and the whole-ship LOD tables — ASSETS, S: ships switch level inside one package.
- [ ] ASSET-9A The cook writes v2 only; v1 material slots and images stripped — ASSETS, S: bodies and places draw with the palette material.
- [ ] LVL-15 Helios and Tethys set-piece systems become scene kinds — CONTENT, L: a system for one place is a scene kind its level instantiates.
- [ ] LVL-16 Ceres, Vesta and Pallas set-piece systems become scene kinds — CONTENT, L: same rule as LVL-15.
- [ ] LVL-17 Remaining set pieces become scenes; generic systems stop branching on sector literals [sweep: src/systems] — CONTENT, L: remaining place-bound systems become scene kinds.
- [ ] POP-13b Hard-coded sector ids and anchors leave missions, world and features [sweep: src/missions, src/world, src/features] — CONTENT, L: they read placements from level data.
- [ ] LVL-12 Callers read the level registry; legacy sector arrays deleted [sweep: sectors.js importers] — CONTENT, M: one way to ask about a sector: levelById.
- [ ] LVL-18 One manifest from the level, enforced by a closure test (absorbs POP-11) — CONTENT, L: levelManifest(level) is the only answer to what a level can draw.
- [ ] LVL-19 Level preview without booting; the content factory deleted — CONTENT, M: level.mjs plan <id> renders a level without the game.
- [ ] POP-14 New-level scaffold and headless census — CONTENT, M: a new level is a new package from a mood template.

### Wave 12 — Render thread, live level editing, asset packs by id
- [ ] DRAW-18 Render on its own thread over OffscreenCanvas — VM2, L: the frame renderer runs in a dedicated worker.
- [ ] LVL-20 Play any level directly and live-reload its file — VM1, M: dev only: ?level=<id>[&wave=N] boots straight into it.
- [ ] ASSET-15 Callers ask by look/asset id through per-scope pack indexes — ASSETS, L: assets are addressed by runtimeAssetId only.
- [ ] ASSET-16 Content-addressed files, no runtime hashing, retail ships exactly the packs — ASSETS, M: packages are render.<contentHash16>.glb.
- [ ] ASSET-17 Old asset checks and patch scripts removed — ASSETS, S: the cook's validate and budget stages are the checks.

### UI-NOT-OURS (listed, not assigned)
- U-1 Settings drops the physics-backend row (PHYS-2).
- U-2 The HUD shows a "simulation catching up" glyph after 1 s with no slot; delete focusPausePlate's world-hold half (HAND-3).
- U-3 hud.js, hudAttention.js and toasts.js send ui:hintSeen and keep a local seen set; then freeze the read model's domain roots (HAND-9).
- U-4 The loading screen is driven only by loader progress; delete the stage machine, programCensus, createRevealAdmission and veilSettle.js (LOAD-8).
- U-5 The recovery pane gains "Load last autosave" (HEALTH-10).
- U-6 Radar and minimap draw level solids from the static table (the repoint lands in STATIC-2).
- U-7 Crucible and arena select read playlists and level meta (LVL-6).
- U-8 The boss overlay and toasts key on the fight record's boss kind (SWARM-7).
- U-9 The hangar, orrery and asteroid screens adopt previewStage (DRAW-14 keeps adapters until then).
- U-10 The target-lock HUD drops the presentation-admission gate (LOAD-12 leaves a stub).
- U-11 An in-game level editor that writes level files (was LVL-23; needs LVL-20).

### ID ledger
- **Simulation:** SIM-1→AI-0; SIM-5a/5b/5c→STATIC-1/2/3; SIM-7b→POP-2b; SIM-7c factions→POP-10; SIM-10→DMG-7; SIM-11a→DMG-4/5; SIM-11b→DMG-5; SIM-12→LVL-13/15/16/17.
- **Physics:** PHYS-4→STATIC-1/3.
- **Handover:** HAND-4→RT-1; HAND-12 dropped; HAND-14→RT-1+DRAW-11; HAND-15a→RT-1+DRAW-9; HAND-15b→HAND-13; the UI halves of HAND-3/9→U-2/U-3.
- **Drawing:** DRAW-0→RT-1; DRAW-3a→ASSET-5/8.
- **Loading:** LOAD-6a/6b dropped (recipes allocate their pools at load); LOAD-8→U-4; LOAD-9a→DRAW-SWARM-CUT; LOAD-10a→DRAW-15a; LOAD-9b/10b/13a–d/14→DRAW-16; LOAD-11 dropped; LOAD-15a–e dropped.
- **Assets:** ASSET-7 look table→LOAD-1; ASSET-9A contract→DRAW-2/ASSET-8 (the v1 strip stays in W11); ASSET-9B→DRAW-17; ASSET-12A→DRAW-3b+DRAW-17; ASSET-12B→DRAW-3c+DRAW-16/17; ASSET-14→LOAD-7; ASSET-6 reduced to a deletion.
- **Swarm:** SWARM-11→STATIC-1/2/3; SWARM-12 reduced to room presets.
- **Population:** POP-7a→LVL-13; POP-11→LVL-18; POP-12→LVL-10/11/12; POP-13a→LVL-17.
- **Level kit:** LVL-7→SWARM-2/10; LVL-8→DRAW-6/12; LVL-21→ASSET-13; LVL-22→ASSET-4/13; LVL-23→U-11.
- **Health:** HEALTH-8→ASSET-2/3+HEALTH-12a; HEALTH-10 UI→U-5; DEFECT-1 dropped.
- **New:** RT-1, STATIC-1/2/3.
- Every other input ID is kept under its own ID.

## Job details

Line 1 reads: ID — lane, wave, size · sim (changesSim true) or nosim · gpu (needsGpuBoot) · deps. The designCall is the checklist line above. Fields: b build, f files, x deletes, g playerGets, c check. Paths in {a,b} share the prefix before the brace.

### W0
**HEALTH-1** — CONTENT W0 S · nosim · deps: none
b: Delete src/core/fields/fieldStepAccelerator.js (zero importers), facts.mjs, .devshots-cap1/look1/look2.log and the 24 render-packages/*/zlook-*.glb. Add their patterns to .gitignore, and commit .gitignore staged by exact path. | f: .gitignore | x: src/core/fields/fieldStepAccelerator.js; facts.mjs; .devshots-*.log; render-packages/*/zlook-*.glb | g: Nothing visible. The shared folder stops carrying dead code. | c: git status --porcelain shows no zlook, devshots-, facts.mjs or fieldStepAccelerator entries; check:src-syntax passes.

**HEALTH-2** — SIM W0 S · sim · deps: HEALTH-1
b: src/core/feelKeys.js DEFAULTS becomes {}; replace each read with its on-path (combat.js:883 and :1027, collisionConsequences.js:310…). | f: src/core/feelKeys.js, src/systems/combat.js, collisionConsequences.js, src/combat/impulseKernel.js, src/data/foundryArenaPlan.js, foundryMachineCycle.js, arenaModuleLibrary.js, src/systems/foundryGate.js, survivalArena.js, survivalWave.js, survivalRewards.js, src/audio/audioSystem.js, src/testing/bots/runner.js, test/thrown-hull-bowls-hull, foundry-press-trap, foundry-press-audio, survival-wave-boss-rout | x: feelKeys bowlingKills, pressTrap, bossRout, mawCredit, pressAudio, waspWarm, firstHaulCopy, and every feelKey() branch | g: A thrown hull smashes the hull it hits; the Foundry press traps. | c: node --test on the four tests; git grep "feelKey('" in src is empty.

**HEALTH-3** — CONTENT W0 S · nosim · deps: HEALTH-2
b: .gitattributes gets * text=auto eol=lf plus a binary line for glb, gltf, bin, png, jpg, webp, ktx2, basis, wasm, blend and media; one renormalize commit. | f: .gitattributes | x: the pin-only .gitattributes rules | g: Nothing visible. Every later fix is a small, readable diff. | c: git ls-files --eol over src, test and scripts shows no i/crlf or i/mixed.

### W1
**HEALTH-5** — SIM W1 S · nosim · deps: none
b: In src/core/eventBus.js: const now = opts?.now || (() => performance.now()). The deadline and drainStart reads in drainEmitSlice use it. | f: src/core/eventBus.js, test/event-bus-contract.test.mjs | x: direct performance.now() reads in eventBus.js | g: Nothing visible. The gate stops flaking under load. | c: event-bus-contract run as 8 parallel copies, all green.

**HAND-1** — SIM W1 L · nosim · deps: external (the lean-frame A4 agent's in-flight leanTransport.js; take it over if it is not committed)
b: Fix leanTransport's record-class ordering so entity:spawned emits before endSpawnedBatchWindow, which makes facade parity tests 1, 2 and 5 green. Commit the untracked file. | f: src/core/leanTransport.js, simLaneMain.js, wholeSimBrowserWorker.js, renderTable.js, src/runtime/renderPath.js, src/core/presentationRunner.js, test/lean-transport-facade/worker/ring/table.test.mjs | x: TRANSPORT_LEAN_DEFAULT; the track-A leanEnabled() branch | g: Spawns, deaths and hits reach the screen on the next frame. | c: node --test test/lean-transport-*.test.mjs (56/56); check:sim.

**HAND-2** — SIM W1 L · nosim · deps: HAND-1
b: In wholeSimBrowserWorker.js, delete publishLocalReply, localMergeReply, localBuildMergedPack and the localReply* maps. | f: src/core/wholeSimBrowserWorker.js, simLaneMain.js, presentationRunner.js, src/runtime/laneSimulationService.js, scripts/lib/simSabEnvelope.mjs, test/lean-transport-facade.test.mjs, test/ (lane tests) | x: the legacy reply/merge/ACK/backpressure code; the worker-pump mode; the SAB reply ring | g: Nothing in the game can wait on an acknowledgement, so the freeze cannot come back. | c: lean-transport tests plus the rewritten lane tests; check:sim.

**HAND-3** — SIM W1 S · nosim · deps: HAND-1
b: Delete createFlightPictureWatchdog and WORLD_HOLD_PLATE_MS (simLaneMain.js:65, :457, :1598, :1978). | f: src/core/simLaneMain.js, src/core/presentationRunner.js, test/presentation-runner tests | x: createFlightPictureWatchdog; the world-hold plate trigger | g: A slow step or a garbage-collection pause (87–400 ms) no longer flashes a loading plate. | c: node --test presentation-runner: a 400 ms synthetic slot gap mounts no plate.

**AI-0** — SIM W1 M · sim · deps: none
b: In src/ai/stack.js (:83, :92–124, :177, :312, :525, :550) and src/systems/tacticalAI.js (:432, :443, :540, :952–967), delete every simLean branch. | f: src/ai/stack.js, src/systems/tacticalAI.js, src/ai/maneuver.js, src/ai/contracts.js, src/systems/aiPorts.js, src/ai/steeringMotor.js, src/core/simCoreFlags.js, scripts/engine/lean-compare.mjs, test/ai-lean-schedule.test.mjs, test/ai-steering-motor.test.mjs | x: simLean, aiPhasedThink, aiRefreshCadence and SF_SIM_LEAN; replayLastManeuvers and the 3-tick path; lean-compare.mjs | g: Enemies steer from where they are every step. | c: node --test test/ai-lean-schedule.test.mjs and ai-steering-motor; behaviour-lock (re-record).

**AI-1** — SIM W1 S · sim · deps: none
b: squad.js: delete attackerCapacity (:717–720) and its uses (:689–705). Assignment is the top-priority target, sticky within priorityMargin. | f: src/ai/squad.js, src/ai/engagementAuthority.js, src/systems/tacticalAI.js, test/sg06-squad-fire-discipline.test.mjs, test/ai-engagement-authority.test.mjs | x: attackerCapacity; first-session ownership; applySquadTokenFireGate | g: Enemies stop queueing for a turn to shoot. | c: the two tests plus doctrine-fire-phases; behaviour-lock (re-record).

**PHYS-1** — SIM W1 L · nosim · deps: none
b: In physics.js, update() runs the SG-02 branch unconditionally. Delete the legacy branch (:428–445) and integrate, collide and resolvePair. | f: src/core/physics.js, src/core/rapierCollisionWorld.js, src/core/sg02DynamicBodyOwner.js, test/rapier-collision-world.test.mjs, the 35 custom-backend tests | x: rapierCollisionWorld.js and its test; the physics.js legacy branch and its helpers | g: Every later physics fix lands in the one engine the player uses. | c: the rewritten tests; check:sim; behaviour-lock, all exact.

**DRAW-1** — RENDER W1 L · nosim · deps: none
b: frame/frameRenderer.js: createFrameRenderer({canvas, table, bus, preset}), init, prepare(alpha), draw. Light rig, post, background and preset port, all importing npm three only. | f: src/render/frame/frameRenderer.js, lightRig.js, post.js, background.js, src/render/dynamicLightPool.js, nocturne/bridge.js, adaptiveQuality.js, bloom.js, precompile.js, startupGpuResidency.js, src/core/registry.js, src/runtime/presentationRegistry.js, src/runtime/renderPath.js, index.html, scripts/build-bundle.mjs, scripts/engine/world-stills.mjs, world-stills/host.mjs, test/frame-renderer-shell.test.mjs, test/frame-architecture.test.mjs | x: src/render/leanDrawProof.js and its tests | g: Nothing on the default route yet. This is the foundation of a renderer that never stalls. | c: node --test test/frame-renderer-shell.test.mjs and frame-architecture.

**ASSET-1** — ASSETS W1 S · nosim · deps: none
b: Write assetBudgets.js with classOf(runtimeAssetId); move SHIP_LOD_THRESHOLDS (lod.js:46) into it. | f: src/data/assetBudgets.js, src/render/lod.js, scripts/engine/asset-cost.mjs, test/asset-budgets.test.mjs, assets/ships/render-packages/budget-debt.json, package.json | x: scripts/check-lod.mjs, audit-asset-cost.mjs, asset-census.mjs, asset-material-census.mjs, measure-glb-images.mjs | g: A model heavy enough to drag the frame rate down can no longer land. | c: the test passes on today's tree; lowering one budget makes it fail.

**ASSET-2** — ASSETS W1 M · nosim · deps: none
b: physicsRecord.mjs (--seed or measure), using the model-truth-census libraries against the source GLB. | f: scripts/cook/physicsRecord.mjs, scripts/model-truth-census.mjs, scripts/lib/modelTruthPackagedConvex.mjs, modelTruthWorldSite.mjs, modelTruthAuthoredCompound.mjs, src/data/modelTruthCensus.json, modelTruth.js, wreckHulkCollision.js, lastShiftFairleadGeometry.js, test/last-shift-fairlead-census.test.mjs, assets/ships/physics/ | x: render.glb and release/parts reads in modelTruthPackagedConvex/WorldSite; render-only fields and status/reasons/tasteBudget in the census; release/parts URL keys (265 refs) | g: Art can be rebuilt without moving hit boxes, muzzles or sockets. | c: behaviour-lock (17 exact); check:sim; the fairlead tests.

**LVL-1** — CONTENT W1 M · nosim · deps: none
b: behaviour-lock.mjs bootRun (:209–219) gains boot.sectorId (Adventure start override) and boot.ruleset; record a replay for every level and live ruleset. | f: scripts/engine/behaviour-lock.mjs, design/program/engine/replays/manifest.json, design/program/engine/replays/<new>.expected.json | x: none | g: Every room and sector becomes safe to move. | c: behaviour-lock check, twice, all rows pass.

**HEALTH-6** — CONTENT W1 M · nosim · deps: none
b: Add happy-dom to devDependencies, write world.mjs, and move the 8 fixture-caused reds onto it. | f: test/helpers/world.mjs, package.json, test/mercies-chance, ceres-activity-runtime-lifecycle, save-restore-worker-seed-mirror, authored-batch-indexed-geometry, authored-admission-no-visible-fallback, al-story-1-rope-scale-4242, cinder-desk-ui, bar-authored-role-labels .test.mjs | x: hand-rolled DOM and entity stubs in those 8 files | g: A red test means a real game bug. | c: the 8 files are green.

### W2
**SIM-2** — SIM W2 M · nosim · deps: AI-0
b: Inline the shipped value at the 16 readers: perception, stack, attackHit, trace, entity, physics, sg02DynamicBodyOwner and the rest. | f: src/core/simCoreFlags.js, the 16 readers, src/data/arenaFloorLaw.js, scripts/bench-sim-fight.mjs | x: simCoreFlags.js; 21 off-branches; the telemetryDemand, nativeActiveReadback and s0BodySleep paths; the bench A/B arms | g: Nothing visible. Every later change edits one path. | c: check:sim and behaviour-lock exact; touched tests.

**PHYS-2** — SIM W2 M · nosim · deps: PHYS-1
b: Remove the key from gameState.js:69, simScenarioSchema, graphicsProfileBootstrap, registry.js:985, simSnapshot.js:298, encounter 357 and every reader. | f: src/core/gameState.js, src/contracts/simScenarioSchema.js, src/core/graphicsProfileBootstrap.js, registry.js, simSnapshot.js, src/save/saveSystem.js, physics.js, src/systems/flight.js, aiPorts.js, src/runtime/laneSimulationService.js, laneSystemFacades.js, presentationRegistry.js, src/features/* (3), src/systems/* (20 listed), src/world/* (4), src/testing/scenarios/*.scenario.json | x: settings.gameplay.physicsBackend; usesSg02DynamicAuthority ×3 | g: Old saves load straight onto the real engine. | c: git grep physicsBackend in src and test is empty apart from the migration.

**HAND-5** — SIM W2 M · nosim · deps: HAND-2
b: Delete ?simLane=main, sf.simLane and SPACEFACE_SIM_LANE=main in resolveSimLaneFlags (:370), and the Electron preload mapping. | f: src/core/simLaneMain.js, loop.js, presentationRunner.js, fixedStep.js, sim.js, timeEffects.js, src/main.js, src/render/renderer.js, src/response/mercyService/constants.js, src/core/wholeSimBrowserWorker.js, scripts/create-source-baseline.mjs, scripts/validation-manifests/performance-lifecycle-browser.mjs | x: simulationRunner.js; probe-catchup-cost.mjs; sf-sim-worker-spike.mjs; simLane=main; the transfer and non-isolated fallbacks; ?simStall | g: There is one way the game runs, so smoothness fixes cannot miss it. | c: lane and boot-failure tests; check-web-release-headers.mjs.

**HAND-6** — SIM W2 M · nosim · deps: HAND-2, HAND-5
b: Worker localClock.gate = {epoch, running}. runLocalClockTick accrues only while running and re-anchors on run. | f: src/core/wholeSimBrowserWorker.js, presentationRunner.js, simLaneMain.js, src/runtime/localCombatPublication.js, src/render/residencyManager.js, test/epoch-gate.test.mjs | x: continueAdmissionHeld and pendingContinue; the picture handshakes; the separate veil/graphics clock gating | g: After Continue, a jump or a load, the world starts exactly when it is first drawn. | c: node --test test/epoch-gate.test.mjs; check:sim; behaviour-lock.

**RT-1** — SIM W2 L · nosim · deps: HAND-2
b: renderTable.js: v2 layout, writePlayer/player(slot), growTo, writeBullets, writeLines and section readers. | f: src/core/renderTable.js, wholeSimBrowserWorker.js, simLaneMain.js, leanTransport.js, simEventRing.js, runtimeWitness.js, presentationJournal.js, src/render/renderer.js, instanceLayer/feedFromPoseTable.js, instanceLayer/feedFromRenderTable.js, poseAgeRecorder.js, presentedAnchor.js, webgpuPresent.js, test/render-table-v2.test.mjs, test/lean-transport-table.test.mjs | x: src/core/simPoseTable.js; feedFromPoseTable.js; the pose transfer channel; the legacy facade pose memory; the rowsOverflowed legacy-feed branch | g: HUD dials and the drawn ship come from the same step. | c: node --test test/render-table-v2.test.mjs and lean-transport-table.

**HAND-7** — SIM W2 M · nosim · deps: RT-1, HAND-6
b: Worker grid accumulator and per-step stamps; worldFrame.beginWorldFrame({wallNowMs, newestSlot, epoch}) and bracket(out). | f: src/render/worldFrame.js, src/core/wholeSimBrowserWorker.js, src/core/renderTable.js, src/render/snapshotFence.js, src/runtime/committedCombatFrame.js, src/render/renderer.js, src/render/instanceLayer/leanBodies.js, test/world-frame-clock.test.mjs | x: the fence playout clock (PLAYOUT_*, jitter rings, re-seats, BLEND_*); DRAWN_CLOCK_*; leadS as a separate input; completion-time stamps | g: Everything moves at one rate, slows together and resumes together. | c: world-frame-clock test; check:one-clock passes; check:sim.

**SIM-3a** — SIM W2 M · sim · deps: none
b: entity.js drops the freeIds loop; coreSystem.js deletes the freeIds pushes, replaces clearRecycledEntityPointers(+Batch), and restricts the reserved-id door to ledger promotion and restore. | f: src/core/entity.js, coreSystem.js, gameState.js, newGameBoot.js, src/main.js, src/save/saveSystem.js, src/save/migrations.js, src/world/asteroidField.js, dressingTable.js, activityRuntime.js, src/combat/targetIdentity.js, attachments.js, runtime.js, src/systems/survivalWave.js, survivorPod.js, fields.js, lawSecurity.js, src/render/opaqueMaterialBatch.js, plus the other freeIds files | x: state.freeIds; the clearRecycledEntityPointers walk and its batch form; the open reserved-id door | g: A lock, tether, homing shot or kill credit can never land on the wrong ship. | c: save tests plus new test/entity-id-unique.test.mjs (5,000-spawn churn).

**SIM-4** — SIM W2 L · sim · deps: SIM-3a
b: Replace swap-pop and indexOf+splice with mark-dead plus compaction; delete reconcileEntityIndexSource and entityIndexSourceSynced. | f: src/core/coreSystem.js, entityQuery.js, src/features/industrialDisasters/workerAdapter.js, src/combat/industrialBeam.js, src/systems/survivorPod.js, reactiveMatter.js, survivalWave.js, src/main.js, src/save/saveSystem.js, src/core/newGameBoot.js, test/entity-store-door.test.mjs | x: swap-pop and splice removal; entityQuery map order, side tables and the Known hole; the reconcile/settle/swap-pop note functions | g: Every system sees bodies in one order, and deaths stop reshuffling the world. | c: entity-store-door, entity-query and entity-query-systems tests.

**PHYS-3** — SIM W2 M · sim · deps: PHYS-1
b: Export layerOf, collisionGroupsFor, solverGroupsFor and CRAFT_LENGTH_UNIT = 10 WU. | f: src/core/physicsLayers.js, src/core/sg02DynamicBodyOwner.js, test/physics-layers.test.mjs | x: computeCollisionGroups; floorLawCollisionGroups; COLLISION_GROUP_* | g: Pickups and shards stop shoving the ship. | c: physics-layers matrix test on the native owner.

**LOAD-1** — RENDER W2 L · nosim · deps: LVL-1
b: Move WHOLE_SHIP_FILE_BY_HOSTILE_ID/_TRAFFIC_ROLE/_DEF_ID, the *_FACTION_KIT_BY_FACTION tables and WHOLE_SHIP_LOD_FAMILY_* into looks.js; write lookIdFor. | f: src/data/looks.js, src/render/partsLibrary.js, src/render/visualFactory.js, src/core/presentationAdmission.js, scripts/engine/behaviour-lock.mjs, test/looks.test.mjs | x: the partsLibrary file tables and presentationAdmission identity predicates (moved) | g: Nothing visible. Every look in the game now has a name, so it can be loaded ahead of time. | c: looks test; behaviour-lock check --looks (zero unresolved); check:sim.

**DRAW-2** — RENDER W2 L · nosim · deps: DRAW-1
b: frame/archetypes/*.js factories return NodeMaterials; frame/surfacePalette.js packs palette rows; programManifest lists every program. | f: src/render/frame/archetypes/{hullPbr,rockSurface,staticBaked,glass,emissive,particle,ribbon,decal,plume}.js, src/render/frame/surfacePalette.js, src/render/frame/programManifest.js, src/render/frame/frameRenderer.js, test/frame-program-manifest.test.mjs | x: none | g: Every shader the game can use is known and compiled before play. | c: frame-program-manifest test (closed set).

**ASSET-3** — ASSETS W2 L · nosim · deps: ASSET-1, ASSET-2
b: cook.mjs plus stages/{validate,strip,textures,encode,budget,write}.mjs; the textures stage carries the KTX2 profiles over. | f: scripts/cook/cook.mjs, scripts/cook/stages/, assets/ships/cook/sources.json, scripts/lib/renderPackageCompiler.mjs, scripts/lib/releasePackaging.mjs, tools/blender/forge/publish.mjs, package.json | x: build-sg04/hull/release-assets.mjs; compile-render-packages.mjs; build/refresh/generate-render-package-pilots.mjs; promote-zero-popin-packages.mjs; repair-release-shading.mjs; sanitize-glb-tangents.mjs; stamp-wholeship-release-identity.mjs; scripts/lib/renderPackageInputs.mjs; renderPackageCompiler.mjs; assets/ships/render-packages/inputs/ | g: Every model is built the same way from source, so fixes stick. | c: asset-cost --json before and after; --diff shows identical triangles.

**LVL-2** — CONTENT W2 M · nosim · deps: none
b: Add ajv; write level.schema.json, registry.js (levelById, levelsByMode, currentLevel), mechanics.js, scenes.js and validate.js. | f: package.json, src/levels/kit/level.schema.json, registry.js, mechanics.js, scenes.js, validate.js, templates/swarm.level.json, templates/adventure.level.json, src/levels/index.generated.js, scripts/levels/build-index.mjs, scripts/levels/level.mjs, scripts/build-bundle.mjs, server.js, test/level-kit.test.mjs | x: none | g: Nothing yet. A new level starts with level.mjs new and is validated. | c: level-kit test; node scripts/levels/level.mjs new swarm scratch_room validates.

**HEALTH-4** — CONTENT W2 M · nosim · deps: HEALTH-5, HEALTH-6
b: gate.mjs --part=units|replays:<i>/<n>|all, with "gate" in package.json; gate.txt is fast.txt minus test-tiers plus the save tests. | f: scripts/gate.mjs, test/tiers/gate.txt, package.json, .github/workflows/check.yml, retail-smoke.yml, src/data/deedPhrases.js, AGENTS.md | x: test/test-tiers.test.mjs; tiers fast/route/reference; scripts/test-tier.mjs; check-ci-report.mjs and its test; the 15 workflows | g: Breakages are caught on the push that causes them. | c: npm run gate exits 0; the next master push shows a completed green run.

**HEALTH-4b** — CONTENT W2 S · nosim · deps: HEALTH-4
b: Rewrite the scripts block. git grep "npm run check:" in AGENTS.md, docs, scripts, .github and src/*/AGENTS.md, and rewrite each hit. | f: package.json, docs/ORIENTATION.md, docs/TASK_ROUTER.md, src/save/AGENTS.md | x: the 702 check:* scripts and scripts.check | g: Agents stop running and tuning against stale checks. | c: zero check:* keys; gate green.

### W3
**HAND-8** — SIM W3 L · nosim · deps: HAND-7
b: New src/render/presentedRows.js (sample(bracket), rowOf(id)); move scripts/lib/simReadModel.mjs to src/core/readModel.js and repoint its importers. | f: src/render/presentedRows.js, src/core/readModel.js, scripts/lib/simReadModel.mjs, src/core/leanTransport.js, simLaneMain.js, src/runtime/laneSimulationService.js, src/ui/lineRelation.js, src/render/replayEnvironment.js, test/presented-rows.test.mjs | x: simReadModel.mjs (moved); applyFacadeHotFields; combat-actor facade poses; replay pose writes into entities | g: Labels, brackets, blips, sounds and camera sit exactly on the drawn ship. | c: presented-rows and read-model tests; check:sim.

**HAND-10** — SIM W3 L · nosim · deps: HAND-8, LOAD-1
b: Replace the journal subscription in coreSystem with ring-writer hooks; laneSimulationService deletes the vitals shadow walk (614–757). | f: src/core/coreSystem.js, entity.js, src/runtime/laneSimulationService.js, createAuthoritativeRuntime.js, src/core/wholeSimBrowserWorker.js, simEventRing.js, simGameplayFactChannel.js, leanTransport.js, simLaneJournal.js, test/publication-allocation.test.mjs | x: simLaneJournal.js; worker-side presentationJournal use; the vitals walk; leanJournalFacts and LEAN_REPLY_CARRIERS; the journal rebuild RPC | g: The worker stops spending 1.3–1.5 ms and about 180 KB of garbage per step. | c: publication-allocation and lean-transport tests; check:sim.

**STATIC-1** — SIM W3 L · nosim · deps: PHYS-3, SIM-2
b: registerStaticRows(state, ownerId, rows) / clearStaticRows, with dressingStaticLayerFor including owner rows; fixed colliders; the 'level' impact contract; levelQuery. | f: src/world/dressingTable.js, solidDressing.js, src/world/levelQuery.js, src/core/physics.js, sg02DynamicBodyOwner.js, src/systems/collisionConsequences.js, masslineImpactDamage.js, src/combat/kernel.js, src/systems/survivalArena.js, swarmArena.js, weapons.js, tetherGameplay.js, src/data/foundryHall.js, foundryPlate.js, test/level-geometry.test.mjs | x: none | g: Nothing yet (step 1 of 3). | c: level-geometry test (one collider per row).

**STATIC-2** — SIM W3 M · nosim · deps: STATIC-1
b: Move these readers to levelQuery: tacticalAI levelBox/levelRoute/foundryHallRoute/spaceLevelRoute (:473), packBrain hazards (:399), swarmSafety and the rest. | f: src/systems/tacticalAI.js, src/ai/pack/packBrain.js, src/systems/swarmSafety.js, src/core/physics.js, src/systems/survivalArena.js, freightLane.js, swarmFloor.js, foundryGate.js, hazardTotems.js, capitalBossEncounters.js, survivalAnnounce.js, src/runtime/floorProofScene.js, src/render/arenaSets/foundrySet.js, src/render/floorMarks.js, src/ui/radar.js, src/ui/map/flightMinimap.js | x: readers of data.foundryHallBox and data.levelSolidBox | g: Nothing visible. Enemies route around the same boxes from the same table. | c: git grep foundryHallBox or levelSolidBox in src shows only the static table.

**STATIC-3** — SIM W3 L · sim · deps: STATIC-2
b: survivalArena's _materializeHall (:2522) and the space-level spawn (~:1490) call registerStaticRows from planFoundryHall and spaceLevelFor at a fixed origin. | f: src/systems/survivalArena.js, src/core/coreSystem.js, src/world/activityRuntime.js, src/runtime/laneSimulationService.js, representativeCombatActors.js, src/systems/foundryHallRuntime.js, swarmSpaceLevelRuntime.js, survivalRun.js, swarmFortify.js, foundryPlateTheft.js, src/data/foundryHall.js, swarmSpaceLevels.js, src/save/saveSystem.js, src/save/migrations.js, test/static-world-rows.test.mjs | x: the ~300 static solid station entities and their 100,000 hull; anonymousArenaToy; the set-piece vitals/classify/stride code; the _findRoomSolid walk; foundryHallRuntime.js; swarmSpaceLevelRuntime.js; pilot anchoring (foundryHallAnchorForStart) | g: The Foundry runs with about 90 entities instead of 390, and walls never take damage. | c: static-world-rows test (zero room-owner stations).

**LOAD-5** — RENDER W3 L · nosim · deps: LOAD-1
b: Build level manifest v1 (core, menu and level tiers), reusing swarmRunEnemyIds, adventureEnemyPoolForSector and adventureTrafficShipIds through LOOKS. | f: src/render/level/levelManifest.js, src/render/contentManifest.js, precompile.js, renderer.js, residencyManager.js, scripts/engine/behaviour-lock.mjs, scripts/engine/asset-cost.mjs, test/level-manifest.test.mjs, test/content-manifest.test.mjs, test/lean-passes-residency.test.mjs | x: contentManifest.js's guesses, its proof ledger and feeders; content-manifest.test (moved) | g: Each level has a complete list of what it can show. | c: level-manifest test; behaviour-lock check --looks.

**LOAD-2** — RENDER W3 L · nosim · deps: LOAD-1
b: Split buildShipMesh (2225), buildDrone, buildVesperVisual, buildMorrowVisual, buildFoldAberrantVisual, buildCircuitNode and the freighter builders into record-only builders. | f: src/render/visualFactory.js, src/data/looks.js, src/render/instanceLayer/bodyArchetypes.js, test/look-builders.test.mjs | x: the entity-reading branches of the ship/drone/freighter builders | g: Ships look the same, and every hull can be built once ahead of time. | c: look-builders, lean-bodies-archetypes and visual-factory-shared-roles tests.

**LOAD-3** — RENDER W3 L · nosim · deps: LOAD-1
b: Convert buildAsteroid (3111), buildCreditChip, buildSwarmRepairCell, buildPowerChargeCell, buildSwarmDrop, buildPickup and buildProjectile to record-only builders. | f: src/render/visualFactory.js, src/data/looks.js, src/render/asteroidInstancePool.js, rockSurfaceLibrary.js, renderer.js, test/look-builders.test.mjs | x: the *ExemplarSpecs generators; asteroidPoolWarmResources; the entity-reading branches | g: Rocks, loot, shots and wrecks can load up front. | c: look-builders and lean-bodies-archetypes tests.

**ASSET-4** — ASSETS W3 L · nosim · deps: ASSET-3
b: stages/variants.mjs; stages/lightBake.mjs, moving bake-foundry-light.mjs in and porting foundryLightBake.js to Node. | f: scripts/cook/stages/variants.mjs, lightBake.mjs, scripts/bake-foundry-light.mjs, assets/ships/cook/sources.json, src/render/arenaSets/foundryLightBakeClient.js, src/render/runtimeWorkers.js, test/foundry-light-bake-fresh.test.mjs | x: build-place/pack/dock-release-assets.mjs; patch-single-release-place.mjs; bake-foundry-light.mjs; foundryLightBakeWorker.js; the runtime re-bake and IndexedDB cache | g: The Foundry hall is always lit from its first frame. | c: asset-cost --diff identical for places and incubator bodies.

**HEALTH-6b** — CONTENT W3 L · nosim · deps: HEALTH-6
b: Switch each of the 110 importers of fake-dom, fake-dom-markup or mini-dom to withDom. | f: test/helpers/world.mjs, test/*.test.mjs (110 importers) | x: test/helpers/fake-dom.mjs, fake-dom-markup.mjs, mini-dom.mjs | g: UI regressions caught by tests are real. | c: git grep for fake-dom or mini-dom in test and scripts is empty.

**LVL-3** — CONTENT W3 L · nosim · deps: LVL-1, LVL-2
b: A one-shot export-swarm-levels.mjs writes level.json for helios_core, lagrange_crucible, cryo_drift, cinder_sluice, storm_lattice and the other rooms. | f: scripts/levels/export-swarm-levels.mjs (created then deleted), src/levels/swarm/*/level.json, src/levels/playlists/swarm-ladder.json, src/data/combatLabSetups.js, survivalArenas.js, swarmLadder.js, swarmFloor.js, swarmOpticArenas.js, swarmTwists.js, swarmBrood.js, swarmDoorRound.js, src/render/arenaSets/arenaStageSet.js, test/level-swarm-export.test.mjs | x: the literal arena rows (they become derivations until LVL-6) | g: Each Swarm room is one readable file. | c: level-swarm-export test; behaviour-lock exact.

**SWARM-1** — CONTENT W3 M · nosim · deps: LVL-2
b: src/data/rounds/roundSchema.js: a kind table (enemyId → ship; Brood family → light) plus validateRound; roundCompiler; round-sheet tool. | f: src/data/rounds/roundSchema.js, src/systems/rounds/roundCompiler.js, scripts/round-sheet.mjs, test/round-compiler.test.mjs | x: none | g: Nothing yet. This is the format every level's rounds are written in. | c: round-compiler test; node scripts/round-sheet.mjs.

**SWARM-2** — CONTENT W3 M · nosim · deps: SWARM-1, LVL-3
b: A one-shot bake-swarm-course-rows.mjs reads swarmCourse, swarmCourseCast, swarmTwists, the swarmEvents cards and swarmArenaPhase, and writes the course rows. | f: src/levels/playlists/swarm_course.json, src/data/rounds/playlists.js, test/swarm-course-rounds.test.mjs | x: none | g: Nothing yet. Each round is one readable row with its cast. | c: node scripts/round-sheet.mjs --playlist=swarm_course.

**SWARM-3** — CONTENT W3 M · nosim · deps: SWARM-2
b: src/systems/rounds/endlessRounds.js (endlessRoundFor), src/data/rounds/groupLibrary.js and src/data/rounds/bossRows.js (rotation rows). | f: src/systems/rounds/endlessRounds.js, src/data/rounds/groupLibrary.js, bossRows.js, src/data/swarmMode.js, test/endless-rounds.test.mjs | x: none | g: Nothing yet. Rounds 31+ will be composed fights. | c: endless-rounds test; round-sheet --endless=31.60.

**HEALTH-12a** — CONTENT W3 M · nosim · deps: HEALTH-4, HEALTH-6b, ASSET-3
b: Write the architecture test with @babel/parser and add it to gate.txt. Delete per the greps: playwright/electron imports, readFileSync of src, and GLB hash pins. | f: test/architecture.test.mjs, test/tiers/gate.txt, test/*.test.mjs | x: playwright/electron tests; source-text regex tests and assertions; GLB hash pins | g: The suite stops breaking on harmless edits. | c: architecture test green; gate green.

### W4
**SIM-6a** — SIM W4 L · sim · deps: SIM-4, STATIC-1
b: lib.rs gains radius/mask columns, cc_grid_build, cc_grid_query and cc_grid_query_batch. Delete Grid/build_grid and the fixed-extent config. | f: engine/crowd-core/src/lib.rs, tests.rs, src/core/crowdCore/crowd_core.wasm, loader.js, src/core/worldGrid.js, coreSystem.js, src/ai/pack/packBrain.js, src/systems/fields.js, src/core/fields/fieldStepAccelerator.js, test/world-grid.test.mjs | x: the crowd-core Grid/build_grid; the packBrain private grid | g: The pack and fields share neighbour lookups from one grid. | c: cargo test --manifest-path engine/crowd-core/Cargo.toml; world-grid test.

**SIM-6b** — SIM W4 L · sim · deps: SIM-6a
b: Move the state.spatialHash users to worldGrid: fodderCohort, physicalEffects, statuses, perfRuntime, physics, simSnapshot and the rest. | f: src/core/spatialHash.js, combatTable.js, physics.js, coreSystem.js, gameState.js, newGameBoot.js, crowdCore/coreFreeFlight.js, engine/crowd-core/src/lib.rs, src/systems/combat.js, weapons.js, mining.js, tetherGameplay.js, aiFireIntent.js, src/combat/physicalEffects.js, src/world/poseTable.js, src/ui/radar.js, plus the other importers | x: spatialHash.js; combatTable.js; _rebuildSpatialHash; packCombatTable; cc_near_run | g: The per-step hash rebuild and combat-table copy are gone. | c: git grep -l spatialHash in src is empty; world-grid and combat tests.

**SIM-6c** — SIM W4 L · sim · deps: SIM-6b
b: Move the 47 importers (fodderCohort, audioSystem, threatEar, attackHit, physicalEffects, statuses, stuntProjectileEvidence, tetherWebs and the rest) to worldGrid. | f: src/core/spatialQuery.js, worldGrid.js, physicalObstacleQuery.js, src/combat/attackHit.js, src/systems/masslineThrow.js, hullBurst.js, src/audio/threatEar.js, plus the 47 importers | x: spatialQuery.js; the entityList radius fallbacks | g: Busy rooms stop paying for whole-world walks. | c: git grep -l spatialQuery in src is empty; behaviour-lock (re-record).

**SIM-7a** — SIM W4 L · sim · deps: SIM-4, SIM-6a
b: Convert the update loops of stuntGrammar, swarmElites, swarmArena, survivalArena, swarmCourseTwists, swarmBossTricks, killReplay and the rest to owned ids, lanes, tags or the grid. | f: src/systems/stuntGrammar.js, swarmElites.js, swarmArena.js, survivalArena.js, swarmCourseTwists.js, swarmBossTricks.js, killReplay.js, emergentPrimitives.js, environmentMaterials.js, impulseCharges.js, countermeasures.js, bombs.js, uniqueLootAbilities.js, dyingHull.js, reactiveMatter.js | x: the per-step entityList walks in those 15 systems | g: A crowded Swarm round keeps its step time. | c: git grep for entityList loops in those files is empty.

**SIM-7c** — SIM W4 L · sim · deps: SIM-6a
b: Convert massSignature, sectorSim, towlineTable, borrowedVoice, borrowedSun, bandRadio, onboarding, worldPressure and the save system's walk to queries. | f: src/systems/massSignature.js, sectorSim.js, towlineTable.js, borrowedVoice.js, borrowedSun.js, bandRadio.js, onboarding.js, worldPressure.js, src/save/saveSystem.js | x: the entityList walks in those 9 systems | g: Region passes stop walking every body. | c: the grep on those files is empty; behaviour-lock (re-record).

**SIM-7d** — SIM W4 L · sim · deps: SIM-6a, SIM-7c
b: Convert lawSecurity (the remaining walks), scanReveal, barkDirector, shipjack, wreckCourt, terrainAnchors, mining, asteroidFormations and the other directors to queries. | f: src/systems/lawSecurity.js, scanReveal.js, barkDirector.js, shipjack.js, wreckCourt.js, terrainAnchors.js, mining.js, asteroidFormations.js, world.js, heistFacilities.js, encounterDirector.js, salvageActions.js, npcJobsRuntime.js, missions.js, traffic.js | x: the walks in those 15 systems | g: The heaviest Adventure passes touch only what they need. | c: the grep is empty; behaviour-lock (re-record).

**SIM-8** — SIM W4 L · sim · deps: SIM-7d
b: slicedPass(holder, key, period, items, fn) in periodicClock.js; restructure the seven heavy passes by observer, job, lane actor and witness. | f: src/core/periodicClock.js, src/systems/titles.js, src/combat/stuntWitnesses.js, src/systems/npcJobsRuntime.js, traffic.js, lawSecurity.js, barkDirector.js, special500Director.js, encounterDirector.js, test/sliced-pass.test.mjs | x: the single-tick whole-pass bodies | g: The 5–100 ms spikes felt when flying around stations go away. | c: sliced-pass test (at most ceil(n/N) per tick; each item once per period).

**HAND-11** — SIM W4 L · nosim · deps: HAND-10
b: src/core/viewModels.js (registry, subscriptions, cadence, per-view domainDiffer); diffDomains (:1786) stops running as an always-on pass. | f: src/core/viewModels.js, src/runtime/laneSimulationService.js, src/core/readModel.js, leanTransport.js, wholeSimBrowserWorker.js, simLaneMain.js, test/view-models.test.mjs | x: the always-on diffDomains over every DOMAIN_MIRROR_KEYS root | g: The worker stops re-checking sixty menus' state ten times a second. | c: view-models and read-model tests; check:sim.

**HAND-9** — SIM W4 S · nosim · deps: HAND-8
b: Add the command to simLaneCommands.js and apply it in laneSimulationService; add the forbidden-assignment rule for src/ui to inventory.mjs. | f: src/core/simLaneCommands.js, src/runtime/laneSimulationService.js, scripts/engine/inventory.mjs, test/ui-hint-command.test.mjs | x: none (the UI writes go in U-3) | g: First-use hints can be remembered in the save. | c: ui-hint-command test (round-trips into saved player.hints).

**HAND-16** — SIM W4 L · nosim · deps: HAND-5, HAND-9
b: src/core/inputBlock.js; simLaneMain's flushWorkerClockDirectives, appendGamepadFrame, appendCameraFrame and appendCursorProjection write the block and the edge ring. | f: src/core/inputBlock.js, simLaneMain.js, simLaneCommands.js, wholeSimBrowserWorker.js, src/runtime/laneSimulationService.js, src/systems/input.js, scripts/lib/simCommandChannel.mjs, scripts/lib/simSabEnvelope.mjs, test/input-block.test.mjs | x: simCommandChannel.mjs; simSabEnvelope.mjs; the per-frame envelopes; command shedding and acks | g: The ship answers the stick on the next step, however busy the fight. | c: input-block and input reducer tests; check:sim.

**LOAD-4a** — RENDER W4 L · nosim · deps: LOAD-1
b: Convert buildStation (3773, with attachStationHlod), buildGate (3589), buildPlanetSiteVisual, buildBeacon and buildSwarmFortifyVisual to record builders. | f: src/render/visualFactory.js, planetSiteVisual.js, machineVisuals.js, faunaVisuals.js, swarmFortifyVisuals.js, src/data/looks.js, test/look-builders.test.mjs | x: the entity-reading branches of these builders | g: Every station, gate and planet in a sector can be ready before arrival. | c: look-builders test; world-stills Helios.

**LOAD-4b** — RENDER W4 L · nosim · deps: LOAD-1
b: Convert the builders in the 26 *Visual*.js files (anvilOrchard, borrowedVoice, ceresCradleLayout, ceresNinthMouth, ceresShipbreak and the rest). | f: src/render/visualFactory.js, src/data/looks.js, src/render/*Visuals.js (the 26 files), test/look-builders.test.mjs | x: the createVisualFactory().build(e) type/e.data if-chain | g: Bosses and set pieces can be built whole ahead of time. | c: look-builders; behaviour-lock --looks; world-stills of one boss.

**ASSET-5** — ASSETS W4 L · nosim · deps: ASSET-4
b: stages/lod.mjs (weld and remap from build-wholeship-lod.mjs, reading the 70 sibling sources as inputs). | f: scripts/cook/stages/lod.mjs, tools/blender/forge/fleet.json, test/asset-budgets.test.mjs, assets/ships/release/render-packages/ | x: scripts/build-wholeship-lod.mjs, scripts/engine/decimate-place-lods.mjs, extract-ashline-authored-lods.mjs, repair-saucer-lod-normals.mjs | g: Enemy crowds cost about a quarter of today's triangles at range. | c: asset-budgets (all 22 Swarm packages within budget).

**ASSET-8** — ASSETS W4 L · nosim · deps: ASSET-3
b: surfaceLibrary.mjs (sets by content hash → surfaces/library/*.ktx2 plus library.json), stages/palette.mjs and stages/merge.mjs; both package forms are emitted until DRAW-15a. | f: scripts/cook/surfaceLibrary.mjs, stages/palette.mjs, stages/merge.mjs, src/contracts/renderPackage.js, test/asset-budgets.test.mjs, assets/ships/release/surfaces/library/ | x: cook-collapse-materials.mjs; the 5 *StaticMerge.mjs configs; compactUniformNormal/Orm/WhiteAlbedo.mjs | g: Hull draws go from 10–22 to 1–2 once the frame renderer reads them. | c: asset-budgets; surfaceLibrary.mjs --check; behaviour-lock exact.

**ASSET-7** — ASSETS W4 M · nosim · deps: ASSET-5, ASSET-8, LOAD-1
b: stages/archetype.mjs replaces renderPackageRuntimeTable.mjs; renderPackage.js schema; the catalog writer. | f: scripts/cook/stages/archetype.mjs, scripts/lib/renderPackageRuntimeTable.mjs, src/contracts/renderPackage.js, assets/render-packages/catalog.json, test/fixtures/swarm-archetypes.json, test/archetype-record.test.mjs | x: scripts/lib/renderPackageRuntimeTable.mjs | g: Nothing directly. Loading no longer needs to build each enemy. | c: archetype-record test (record parts equal the fixture for all 22).

**DRAW-3b** — ASSETS W4 L · nosim · deps: ASSET-7, LOAD-2, LOAD-3
b: procedural-bodies.mjs (shim, builders, walking the LOAD-5 manifest looks), materialRoleTable.mjs, canvasShim.mjs, and the three→gltf-transform export. | f: scripts/cook/procedural-bodies.mjs, materialRoleTable.mjs, canvasShim.mjs, assets/ships/cook/sources.json, assets/render-packages/catalog.json, package.json, test/procedural-bodies-cook.test.mjs | x: none (runtime deletions are in DRAW-16/17) | g: Every ship and part exists finished before the run. | c: procedural-bodies.mjs reports that every ship and part look has a catalog row.

**LVL-10** — CONTENT W4 L · nosim · deps: LVL-1, LVL-2
b: A one-shot export-adventure-geography.mjs over CORE_SECTORS, frontierRegions/*, sectorCoordinates, sectorAnchors, sectorZones and the place tables. | f: src/levels/adventure/*/level.json, src/data/sectors.js, frontierRegions/east|north|south|west.js, sectorCoordinates.js, sectorAnchors.js, sectorZones.js, authoredPlaces.js, sectorPhysical.js, sectorPhysicalLaws.js, sectorCompositions.js, sectorVisualProfiles.js, PLACE_REGISTRATION.md, test/level-adventure-export.test.mjs | x: the literal geography tables; authoredPlaces.js | g: A sector's map is one file. | c: export test; check:atlas-integrity; behaviour-lock adv-* exact.

**SWARM-4** — CONTENT W4 L · nosim · deps: SWARM-3
b: src/systems/rounds/roundDirector.js consumes plans with rounds:true: triggers, waveMaterialization dispatch, the cohort ledger and clear rules; Brood group API; requestSummon. | f: src/systems/rounds/roundDirector.js, src/systems/swarmBrood.js, src/core/registry.js, test/round-director.test.mjs | x: none | g: Nothing yet. This is the runtime for every round. | c: round-director test; check:sim unchanged (no plan carries rounds:true yet).

**HEALTH-9** — CONTENT W4 L · nosim · deps: HEALTH-6, ASSET-3
b: Rebuild the custody fixture on createTestWorld; fix the pod socket query in anvilOrchardNative.js and anvilOrchardBody.js against the cooked record. | f: test/fixtures/anvil-orchard-custody-source.mjs, test/anvil-orchard.test.mjs, src/core/anvilOrchardNative.js, src/data/anvilOrchardBody.js, design/program/engine/replays/manifest.json | x: ~93 test/anvil*.test.mjs | g: The Orchard work site keeps working across Continue. | c: anvil-orchard test; behaviour-lock --only=adv-anvil-orchard.

### W5
**HEALTH-7** — SIM W5 M · nosim · deps: HEALTH-6
b: nowMs, workNowMs and roundSaveMs (9494–9520) use the injected clock. bounded-autosave and save-player-bounded-capture move to a fake clock. | f: src/save/saveSystem.js, test/bounded-autosave, save-player-bounded-capture, fb-save-fuzz, save-growth-dock-trade-flat, sweep-window-recovery-save, venue-course-worker-continue, al-world-3-captains-4242, save-loaded-completion .test.mjs | x: millisecond asserts; the spawnSync boot | g: Autosave behaves the same on a slow laptop. | c: the 8 files green at concurrency 8 under load.

**SAVE-1** — SIM W5 M · nosim · deps: HEALTH-4
b: Move every entry of _saveCapturePlan (1027–1230), _serializeDataSteps (1258–1490) and the _callDeserialize* lane into one table. | f: src/save/saveSections.js, src/save/saveSystem.js | x: the three hand-ordered lists | g: A system can no longer be saved but not restored. | c: check-save-compat PASS; behaviour-lock with reload verdicts.

**SAVE-2a** — SIM W5 M · sim · deps: SAVE-1, SIM-3a
b: entityRecord.js (fromRecord through makeEntity with the saved id); rewrite _serializeEntities (:1887); bump the version. | f: src/save/entityRecord.js, src/save/saveSystem.js, src/data/saveVersion.js, src/save/migrations.js, test/fixtures/saves/build-continue.mjs, continue-v27-free.json, continue-v27-tether.json, scripts/check-save-compat.mjs | x: the plainEntity generic clone (saveSystem.js:9911) | g: Nothing yet. Saves carry the whole fight. | c: check-save-compat v1–v27; behaviour-lock straight runs unchanged.

**AI-2** — SIM W5 S · nosim · deps: none
b: src/data/combatDoctrineIds.js gets CombatDoctrineId, normalizeCombatDoctrineId, DOCTRINE_TELEGRAPH_TICKS and SWARM_TELL_FLOOR_TICKS; repoint importers. | f: src/data/combatDoctrineIds.js, src/combat/targetIdentity.js, src/ai/combatDoctrine.js, perception.js, squad.js, src/data/squadChoreography.js, src/audio/audioSystem.js, src/systems/enemySpawnSpec.js, lawSecurity.js, scenarioRuntime.js, traffic.js, aiFireIntent.js, countermeasures.js, heroManeuvers.js, weapons.js, aiPorts.js, src/ui/uiRoot.js, src/ui/targetPanel.js, src/careers/ladders/hunterLadderDefs.js, hunterLadderFsm.js, src/careers/origins/hunterOrigin.js, hunterOriginData.js, src/data/scenarios/47aLiveScene.js | x: outside imports of combatDoctrine, perception and squad | g: Nothing visible. | c: node --check; combat-doctrines and doctrine-fire-phases tests.

**AI-3** — SIM W5 M · sim · deps: AI-0, SIM-6a
b: Move packBrain.js and contextSteering.js into src/ai/brain/{brain,agentTable,worldFacts,motor,contextSteering}.js and the doctrine files; worldFacts reads worldGrid. | f: src/ai/brain/brain.js, agentTable.js, worldFacts.js, motor.js, contextSteering.js, doctrines/swarmPack.js, detonatorRun.js, escortScreen.js, src/data/aiArchetypes.js, src/ai/reflexes.js, src/render/incomingMassCue.js, src/systems/tacticalAI.js, aiPorts.js, src/ai/fodderCohort.js, squadFrame.js, test/pack-hazard-gaps.test.mjs, test/swarm-late-rounds.test.mjs | x: src/ai/pack/packBrain.js; src/ai/pack/contextSteering.js; packArchetypes.js; emitIncomingMassCue's body walk | g: Nothing visible yet. There is one brain for the AI to move onto. | c: pack-hazard-gaps, swarm-late-rounds and ai-cloak-lost-target tests.

**AI-4** — SIM W5 L · sim · deps: AI-3
b: src/ai/brain/goalPort.js installs helpers.aiGoals: lease(entity, owner, priority, {onCapture}).set/release, plus capture. | f: src/ai/brain/goalPort.js, motor.js, brain.js, src/systems/aiPorts.js, tacticalAI.js, redKite.js, ilexArk.js, encounterScripts.js, src/data/encounters/344-opening-hauler-raid.js, 358-the-press-camp.js, src/systems/shipControlTransfer.js, npcJobsRuntime.js, src/ai/counterplay/adapterPatch.js, src/testing/formationRig.js, motionScenarios.js, test/ai-goal-port.test.mjs | x: helpers.aiManeuver; _pendingManeuvers; the private ManeuverPlanners in redKite and ilexArk | g: Ships stop twitching between two drivers. | c: ai-goal-port (higher priority wins; capture releases; no head-on contact).

**AI-5** — SIM W5 L · sim · deps: AI-4
b: src/ai/brain/orders.js (API, table, resolvedOrder). Issuers: shovePanic (a fire flag replaces applyShovePanicFireGate), capitalBossOrders and the rest. | f: src/ai/brain/orders.js, brain.js, motor.js, src/data/aiArchetypes.js, src/systems/tacticalAI.js, src/ai/steeringMotor.js, src/systems/aiPorts.js, src/ai/shovePanic.js, kilnback.js, palletJack.js, levelTransit.js, nemesisTactics.js, capitalBossOrders.js, ventPress.js, adventureSenses.js, test/ai-orders.test.mjs | x: heavyAwareManeuverPort and the 4 shape* functions; the re-requests; the stand-down rules; setSteeringShaper; applyShovePanicFireGate | g: Bosses, tugs, gate holds and panicking ships each follow one order. | c: ai-orders, kilnback, kilnback-route and capital-boss-score-contract tests.

**DRAW-8a** — RENDER W5 L · nosim · deps: DRAW-2
b: frame/effects/particles.js (record layout, first-fit, top-trim, epoch rebase, serial cut); vfx.js becomes the spawn sink. | f: src/render/frame/effects/particles.js, frame/archetypes/particle.js, src/render/vfx.js, vfx/gpuParticlePool.js, vfx/vfxWakeRegistry.js, test/frame-particles.test.mjs, test/lean-effects-thrusters.test.mjs | x: none | g: Sparks, smoke and debris cost almost nothing on the CPU. | c: frame-particles test (closed form equals the reference at whole ticks).

**LOAD-7** — RENDER W5 L · nosim · deps: LOAD-5, LOAD-4a, LOAD-4b, ASSET-7, DRAW-2
b: src/render/frame/level/levelLoader.js, levelResidency.js, programGuard.js and frame/packageGeometry.js plus a worker entry; compile the program manifest at load. | f: src/render/frame/level/levelLoader.js, levelResidency.js, programGuard.js, src/render/frame/packageGeometry.js, src/render/runtimeWorkers.js, src/render/compilePipelinesSafely.js, test/level-loader.test.mjs | x: none (the legacy loaders go in DRAW-16) | g: Nothing on the default route yet. One step puts a whole level on screen ready. | c: level-loader test (each file decoded once; a second ensure is a no-op).

**DRAW-4** — RENDER W5 L · nosim · deps: RT-1, HAND-8, DRAW-2, DRAW-3b, LOAD-7
b: frame/bodyCatalog.js (loaded via levelLoader); frame/instanceLayer.js, moved from instanceLayer/instanceLayer.js without material cloning; bodyFeed reads presented rows. | f: src/render/frame/bodyCatalog.js, instanceLayer.js, bodyFeed.js, frameRenderer.js, src/render/instanceLayer/instanceLayer.js, scripts/engine/instance-layer-bench.mjs, test/instance-layer.test.mjs, test/frame-body-catalog.test.mjs | x: none (the legacy instanceLayer/ goes in DRAW-16) | g: Ships and rocks draw by the dozen in a handful of draws. | c: instance-layer and frame-body-catalog tests (every replay VISUAL resolves).

**DRAW-5** — RENDER W5 L · nosim · deps: DRAW-4
b: frame/channels.js: writeAppearance and writeMotion. Port as pure writers: hullHitFlash, enemyRoleVariants, fleetLook and the livery and damage trackers. | f: src/render/frame/channels.js, frame/motion/, frame/bodyFeed.js, hullHitFlash.js, enemyRoleVariants.js, fleetLook.js, livingHullPresentation.js, illustratedLivery.js, illustratedStencils.js, ships/shipDamage.js, ships/kestrelDamage.js, renderer.js, test/frame-channels.test.mjs | x: the tracker bodies inside renderer.js | g: Hits flash and ships bank as before, at almost no frame cost. | c: frame-channels test (golden rows equal the legacy trackers).

**DRAW-PICK** — RENDER W5 M · nosim · deps: DRAW-4
b: src/render/frame/picking.js ports the policy. Move objectHoverFeedback and (mechanically) ui/worldObjectInteraction to it. | f: src/render/frame/picking.js, worldObjectPicking.js, objectHoverFeedback.js, src/ui/worldObjectInteraction.js, creditChipBatch.js, test/frame-picking.test.mjs | x: src/render/worldObjectPicking.js | g: Click and hover work the same and cost no scene walk. | c: frame-picking test (500 cursor picks equal the legacy picker).

**DRAW-3c** — ASSETS W5 M · nosim · deps: DRAW-3b, LOAD-4a, LOAD-4b
b: Extend procedural-bodies.mjs with ironKrakenHull/ArmGeometry, casketWormGeometry, lanternCystGeometry, faunaOpenGeometry, marrowCone and the wreck and pickup builders. | f: scripts/cook/procedural-bodies.mjs, assets/render-packages/catalog.json, assets/ships/cook/sources.json, test/procedural-bodies-cook.test.mjs | x: none (the runtime builders go in DRAW-16/17) | g: Bosses and wrecks arrive whole and compiled. | c: procedural cook test (every Swarm boss and creature kind has a row).

**ASSET-11** — VM2 W5 M · nosim · gpu · deps: ASSET-8, DRAW-3b
b: stages/hardware.mjs runs seatEngineOnHull, addDecalShell and engineGlow (visualFactory 1343, 1521) and retroSkinSeat.js in Node into the packages. | f: scripts/cook/stages/hardware.mjs, src/render/thruster/retroSkinSeat.js, assets/render-packages/ | x: none (the runtime deletion is in DRAW-17) | g: Thrusters and markings are part of the ship from its first frame. | c: asset-budgets; a T4 fleet-look close sheet of the Swarm roster, opened.

**ASSET-13** — VM2 W5 L · nosim · gpu · deps: ASSET-4, ASSET-8
b: scripts/cook/arenas.mjs via procedural.mjs, with foundryStaticIndexPrefix and foundryStaticSectors folded in; scripts/cook/clearance-grid.mjs. | f: scripts/cook/arenas.mjs, scripts/cook/clearance-grid.mjs, scripts/cook/lib/set-builders/, assets/levels/*/set.glb, assets/levels/*/clearance.bin, assets/ships/cook/sources.json | x: none (the runtime builders go in DRAW-17) | g: Arenas appear complete the instant a round loads. | c: asset-budgets (Foundry within the place budget); triangle-budget.mjs.

**LVL-11** — CONTENT W5 L · nosim · deps: LVL-10
b: A one-shot export-adventure-life.mjs over sectorActivityPockets, sectorWayOfLife, sectorWonders, livedSectorOverlays, worldOneOffs and the dressing tables. | f: src/levels/adventure/*/life.json, src/data/sectorActivityPockets.js, sectorWayOfLife.js, sectorWonders.js, livedSectorOverlays.js, worldOneOffs.js, environmentalMachinery.js, opticStructures.js, factionPresence.js, planetStates.js, worldSiteManifests.js, everydaySpaceKitDressing.js, wreckAftermathDressing.js, racingCircuitLayouts.js, raceLevels.js, adventureArenaSites.js, src/systems/adventureArenaSites.js, environmentalMachinery.js, test/level-adventure-export.test.mjs | x: data/adventureArenaSites.js; the literal per-sector tables | g: "Too crowded here" is fixed in one folder. | c: export test; behaviour-lock adv-* exact.

**POP-1** — CONTENT W5 L · nosim · deps: LVL-11
b: Extend level.schema.json with population, cast, triggers, episodes and factions sections, and fill them per sector. | f: src/levels/kit/level.schema.json, src/levels/adventure/*/level.json, scripts/level/extract-levels.mjs (temporary), test/levels.test.mjs | x: scripts/level/extract-levels.mjs after the run | g: Nothing visible yet. Each place's crowd is authored in one file. | c: levels test (validates; archetypes resolve).

**DEFECT-3** — CONTENT W5 S · sim · deps: HEALTH-4
b: Add hullClass to worldOneOffs.js lines 124, 145, 280, 377 and 429; towDoorMassFor(hullClass) in shipCapabilities via dryTowClassMassFor. | f: src/data/worldOneOffs.js, src/systems/shipCapabilities.js, onboarding.js, missionBoardOps.js, test/tow-doors-reachable.test.mjs, test/al-lg-capability-doors.test.mjs, test/al-long-1-revisit-4242.test.mjs, test/tiers/gate.txt | x: hard-coded tow tonnages | g: The Great Tanker revisit opens for a capital ship. | c: the three tests; behaviour-lock.

### W6
**SAVE-2b** — SIM W6 L · sim · deps: SAVE-2a
b: world.js enterSector/enterSectorChunked restore fromSnapshot; restore (7599–7740) branches on the record; the Rapier snapshot is always adopted. | f: src/save/saveSystem.js, src/save/legacySectorLoad.js, src/save/entityRecord.js, src/systems/world.js, src/core/physics.js, src/core/sg02DynamicBodyOwner.js, src/systems/traffic.js, npcJobs.js, encounterDirector.js, test/traffic-restore-roster.test.mjs, test/core-free-flight-save.test.mjs | x: current-sector regeneration on v27 load; the live-owner physics stash drop; entityIdRemap outside legacySectorLoad on the v27 path | g: Continue puts you back in the same fight. | c: behaviour-lock --only=adv-sector-traffic,adv-econ-mining reports identical.

**SAVE-2c** — SIM W6 M · sim · deps: SAVE-2b
b: behaviour-lock fails when reloadVerdict is not identical; delete the known-gap acceptance (513–521) and the reload equivalence bookkeeping. | f: scripts/engine/behaviour-lock.mjs, design/program/engine/replays/manifest.json, src/save/saveSystem.js, src/save/legacySectorLoad.js, src/systems/fields.js, stunts.js | x: the known-gap acceptance; swarm-tether-throw reloadAt; entityIdRemap parameters on the v27 path | g: A Continue mid-fight can never drift without the gate going red. | c: behaviour-lock check: every reload reports identical.

**SAVE-3** — SIM W6 S · nosim · deps: SAVE-1
b: Point slotMetaFromEnvelope, peekSaveCardData and _prepareEnvelopeMeta* at the prepare lane. | f: src/save/saveSystem.js, src/save/saveWorker.js, scripts/fb-fuzz-save-envelope.mjs | x: the saveWorker validate lane | g: The Load screen never offers a save that won't open. | c: fb-fuzz-save-envelope --cases 5000: 0 exceptions, 0 mismatches.

**SAVE-4** — SIM W6 S · nosim · deps: SAVE-1
b: Delete SAVE_SCHEMA.md, generate-save-schema.mjs and their npm scripts; trim src/save/AGENTS.md. | f: SAVE_SCHEMA.md, scripts/generate-save-schema.mjs, package.json, src/save/AGENTS.md | x: SAVE_SCHEMA.md; generate-save-schema.mjs | g: Nothing visible. | c: git grep SAVE_SCHEMA is empty; gate green.

**HEALTH-11** — SIM W6 S · nosim · deps: HEALTH-6
b: world.js: delete the hand-damage after the routeDamage early return at 8039–8048, 8088–8096 and 8188–8200; the same in stageKillers and survivalSwarm. | f: src/systems/world.js, stageKillers.js, src/data/survivalArenas.js, src/systems/survivalSwarm.js, test/swarm-arena-hazards.test.mjs, test/ovh-14-stage-killers-and-tumbler-heist.test.mjs | x: the world.js fallbacks ×3; the stageKillers fallback; the survivalSwarm duplicate applyHit | g: Hazard damage always respects shields and docking. | c: the two tests; behaviour-lock exact.

**PHYS-5** — SIM W6 M · sim · deps: PHYS-3
b: In sg02: _graceFamilies, hooks.filterContactPair, world.step(this._eventQueue, this._hooks) at :2361; clear the hooks on expiry; clear-spawn placement. | f: src/core/sg02DynamicBodyOwner.js, physicsAuthority.js, src/systems/aftermathWrecks.js, hullFracture.js, dyingHull.js, lootShards.js, swarmArena.js, test/spawn-grace-filter.test.mjs, test/collision-colocation-separation.test.mjs | x: the coincident-spawn ladder and constants | g: A kill no longer flings its wreck, pod and shards into each other. | c: spawn-grace-filter test (a concentric family has no contact for 20 ticks).

**SWARM-13** — SIM W6 L · sim · deps: STATIC-3
b: arenaModuleLibrary.machinePose replaces shutterCommand, shutterJammed, SHUTTER_SERVO and SHUTTER_JAM; machines are kinematic bodies with crush sensors. | f: src/data/arenaModuleLibrary.js, foundryMachineCycle.js, foundryArenaPlan.js, foundryHall.js, src/systems/survivalArena.js, src/core/sg02DynamicBodyOwner.js, src/core/fields/fieldKernel.js, test/room-machines.test.mjs | x: the shutter PD servo and jam detector; writeVel; the press ram scan; the dynamic-shutter membrane commands | g: Presses and shutters move on their tell and push cleanly. | c: room-machines test; check:sim; behaviour-lock (re-record).

**DMG-1** — SIM W6 L · sim · deps: STATIC-3
b: src/combat/damagePipeline.js (submitDamage, DAMAGE_KIND, matrixAdmits, the origin-kind table); damageMatrix.js. | f: src/combat/damagePipeline.js, src/data/damageMatrix.js, src/combat/damage.js, src/combat/kernel.js, scripts/bench-sim-fight.mjs, test/damage-matrix.test.mjs | x: npcCrossfireAdmits; npcGrudgeAdmits; friendlyFireRefuses | g: One written rule for who can hurt whom. | c: damage-matrix, w2c-damage-nested-emit and damage-death-recovery tests.

**DMG-2** — SIM W6 L · sim · deps: DMG-1, HEALTH-11
b: Rewrite the 29 routeCombatDamage and 12 bus-route files to submit a kind and a sourceDefId, dropping the bypass flags. | f: src/combat/kernel.js, damage.js, src/systems/*.js (29 + 12 router files), stageKillers.js, swarmArena.js, src/response/mercyService/physics.js, runtime.js, src/systems/collisionConsequences.js, test/damage-single-entry.test.mjs | x: helpers.routeCombatDamage; the combat:routeDamage route; the ignoreFriendlyFire/allowAnyTarget flags; direct hull writes | g: Every hit follows the same shield, armor and kill-credit rules. | c: damage-single-entry and damage-matrix tests.

**DMG-3** — SIM W6 L · sim · deps: DMG-2
b: src/combat/instigator.js. Wire the writers: the physicsAuthority queue and prepare, tetherGameplay, masslineThrow, tumbleStates and the kill path. | f: src/combat/instigator.js, src/core/physicsAuthority.js, src/combat/impulseKernel.js, src/systems/collisionConsequences.js, combat.js, src/combat/killCausality.js, stuntEvidence.js, stuntRecognition.js, src/systems/tetherGameplay.js, masslineThrow.js, tumbleStates.js, aftermathWrecks.js, hullFracture.js, dyingHull.js, lootShards.js, survivalResults.js, environmentMaterials.js, test/instigator-credit.test.mjs | x: the provenance WeakMaps and history; assist chains; kick stamps; energise; provenance hold | g: A ship you throw into a rock is your kill. | c: instigator-credit test plus the ported sfq-b183 tests.

**DMG-4** — SIM W6 XL · sim · deps: DMG-3, PHYS-5, STATIC-1
b: New src/combat/impactLaw.js, src/data/impactProfiles.js and src/systems/contactStage.js, with a 'contacts' entry in PRODUCTION_UPDATE_ORDER after physics. | f: src/combat/impactLaw.js, src/data/impactProfiles.js, src/systems/contactStage.js, src/runtime/authoritativeSystemManifest.js, src/core/physics.js, src/core/eventBus.js, src/systems/collisionConsequences.js, src/combat/impulseKernel.js, src/systems/weapons.js, hullFracture.js, tetherGameplay.js, survivalArena.js, test/impact-law.test.mjs | x: src/systems/collisionConsequences.js; the fan-out cap, carry and coalescing; the inline projectile:hit emit; the impulseKernel damage laws | g: Collisions follow one rule and land on the tick they happen. | c: impact-law test (a light hull into a rock at 145 WU/s with no cap).

**DMG-5** — SIM W6 L · sim · deps: DMG-4
b: masslineImpactDamage becomes thrown_club and tumbling_craft rows; delete the file and its manifest entry; port every special rule to profiles and hooks. | f: src/systems/masslineImpactDamage.js, survivalArena.js, swarmArena.js, swarmElites.js, environmentMaterials.js, aftermathWrecks.js, capitalBossEncounters.js, reactiveMatter.js, plants/pl66RedBarrels.js, src/features/rigWorkshop/cargoImpact.js, counterweightCircuit/physical.js, shipbreakingYard/physics.js, industrialDisasters/physicalSite.js, breakwaterSpur/runtime.js, kineticCatalysts/runtime.js, src/systems/gyreSnare.js, fields.js, impulseCharges.js, swarmBossTricks.js, swarmDrops.js, heistFacilities.js, asteroidSites.js, src/data/impactProfiles.js, src/systems/contactStage.js, test/contact-consumers-presentation-only.test.mjs, test/contact-door.test.mjs | x: masslineImpactDamage.js; the damage, impulse and detonation impact handlers in the listed files | g: Everything that bumps behaves consistently, and taps aren't lethal. | c: the two tests plus impact-law and tether-resting-contact-damage.

**HEALTH-10** — SIM W6 M · nosim · deps: HEALTH-4
b: registry.js wraps content updates and emits system:faulted; manifest tiers; saveSystem keeps _lastGoodSections. | f: src/core/registry.js, src/runtime/authoritativeSystemManifest.js, src/save/saveSystem.js, src/core/simLaneMain.js, src/core/errorBoundary.js, test/system-fault-isolation.test.mjs | x: empty catches in saveSystem and simLaneMain | g: A bug in one side story no longer stops the game. | c: system-fault-isolation test (a plant throwing at tick 10 is skipped).

**DRAW-6** — RENDER W6 L · nosim · deps: DRAW-5, ASSET-13, ASSET-4, LVL-3
b: frame/staticWorld.js loads set.glb plus the bake via levelLoader; frame/clearanceGrid.js; cameraClearanceGuard reads it. | f: src/render/frame/staticWorld.js, frame/clearanceGrid.js, cameraClearanceGuard.js, staticBatchGeometryCache.js, arenaSets/foundryDoorMotion.js, foundryStartPressMotion.js, foundryTallyBoard.js, lawArenaDressing.js, scripts/engine/world-stills.mjs, test/frame-static-world.test.mjs, test/clearance-grid.test.mjs | x: src/render/clearanceQuery.js; three-mesh-bvh if no importer remains | g: The Foundry hall is complete and lit the instant a round loads. | c: static-world test (chunk draws ≤ sectors × archetypes).

**DRAW-7** — RENDER W6 M · nosim · deps: DRAW-6
b: frame/shadow.js; frame/decals.js (the moved ring); contactMarks, causeMarks and HullScorchPool write the ring. | f: src/render/frame/shadow.js, frame/decals.js, floorMarks.js, weapons/contactMarks.js, vfx/causeMarks.js, test/floor-marks.test.mjs, test/frame-shadow.test.mjs | x: the outline-shadow code in floorMarks.js | g: Real shadows every frame, and marks where hits land. | c: the two tests; world-stills foundry-r12-t700 --compare.

**DRAW-8b** — RENDER W6 L · nosim · deps: DRAW-8a
b: Retarget the quarksSystem emitter specs, forceParticleFlow, fragmentFamilies, instancedSpritePool, flipbookSprites and distortionField to GPU particles. | f: src/render/vfx/quarksSystem.js, vfx/forceParticleFlow.js, vfx/fragmentFamilies.js, combat/instancedSpritePool.js, combat/flipbookSprites.js, weapons/distortionField.js, frame/effects/particles.js, test/frame-particle-families.test.mjs | x: none (DRAW-16) | g: Debris keeps its look, and explosion pile-ups stop dropping frames. | c: particle-families test (every emitter id maps; manifest unchanged).

**DRAW-9** — RENDER W6 L · nosim · deps: DRAW-8a, RT-1
b: frame/effects/ribbons.js (open, push, close) plus a lines view on presentedRows; port every strip effect onto it. | f: src/render/frame/effects/ribbons.js, frame/archetypes/ribbon.js, src/render/presentedRows.js, thruster/ribbon/contrailTrail.js, masslineCableSurface.js, bolusCable.js, bolusCanal.js, combat/npcCableFx.js, combat/tetherWebFx.js, combat/persistentBeams.js, forceLanguage/sweptSurfaceBatch.js, forceLanguage/emergentPrimitivePools.js, src/presentation/routeRibbon.js, masslineSwingTrace.js, masslineReleaseArc.js, weapons/ribbonPool.js, test/plasma-stream-thruster.test.mjs, test/frame-ribbons.test.mjs, test/render-table-lines.test.mjs | x: none | g: Rope, beams and contrails come from one cheap system and stay attached. | c: the ribbons, lines and plasma tests; world-stills foundry-r12-t700.

**ASSET-10** — VM2 W6 L · nosim · gpu · deps: ASSET-8, DRAW-4
b: Extend the palette stage, write legacyMaterialMap.mjs, re-cook the 108, tag the Forge place builders, and delete budget-debt.json. | f: scripts/cook/stages/palette.mjs, scripts/cook/legacyMaterialMap.mjs, test/asset-budgets.test.mjs, tools/blender/forge/ | x: assets/ships/render-packages/budget-debt.json | g: Stations, wrecks and modular ships match the fleet's lighting. | c: asset-budgets with no debt; asset-cost totals.

**SWARM-5** — CONTENT W6 L · sim · deps: SWARM-4, LOAD-7
b: survivalRoundPlan stamps rounds:true and survivalWave returns early on it; delete swarmBrood prepareWave, spawnWave and the pack cadence. | f: src/runtime/survivalRoundPlan.js, src/systems/survivalWave.js, swarmBrood.js, swarmArena.js, swarmElites.js, capitalBossEncounters.js, src/core/wholeSimBrowserWorker.js, src/render/frame/level/levelResidency.js, src/systems/swarmJuice.js, swarmBank.js, src/systems/rounds/roundDirector.js | x: swarmBrood prepareWave/spawnWave/pack cadence; the swarmArena Brood beat-hold machinery; foundryStreamHintFor; the _stepMawFood wave gate and rng draw; the direct splitter spawn | g: Every round fields exactly its card's cast, in packs, 24 or fewer alive. | c: round-director and swarm-course-rounds tests.

**SWARM-6** — CONTENT W6 L · nosim · deps: SWARM-5
b: Delete survivalWave's _reinforceSwarm, _swarmReinforcementPick, readNextSwarmReinforcementStock, _spaceOpeningArrivals and the opening lesson. | f: src/systems/survivalWave.js, survivalWavePlanner.js, src/data/swarmMode.js, swarmBrood.js, swarmBroodLate.js, test/ | x: the code above and its tests | g: Nothing visible. | c: inventory shows zero importers; check:sim exact; round tests.

### W7
**DMG-6a** — SIM W7 M · nosim · deps: DMG-5
b: Convert every non-plant on('physics:impact') to the physics:contacts batch: audioSystem, feel, shipMicroMotion, hud (mechanical), gamepad, flightV3, ships, missions and the rest. | f: src/audio/audioSystem.js, src/render/feel.js, shipMicroMotion.js, src/ui/hud.js, src/systems/*.js (non-plant listeners), src/features/, src/sports/kineticLeague/*, src/gallery/orbital/system.js, src/testing/lab/titleVerbScenario.js, src/testing/motionScenarios.js | x: the non-plant per-receipt subscriptions | g: Rock-pile collapses no longer hitch the frame. | c: the touched tests; bench swarm12 profile; replays exact.

**DMG-6b** — SIM W7 M · nosim · deps: DMG-6a
b: Convert the 68 plants with the same filters; delete the contactStage shim and the setPayloadSnapshot('physics:impact') registration. | f: src/systems/plants/*.js (68), src/systems/contactStage.js, src/core/physics.js, test/contact-consumers-presentation-only.test.mjs | x: the physics:impact event; the shim | g: Same reactions, no impact hitches. | c: git grep "physics:impact" in src is empty; plants tests.

**DMG-7** — SIM W7 L · sim · deps: DMG-5
b: src/combat/blastQueue.js absorbs schedulePhysicalBlast, drainBlast and tickPhysicalEffects (removing the physics.js import); deaths phase at the step boundary. | f: src/combat/blastQueue.js, physicalEffects.js, src/core/physics.js, src/combat/damage.js, kernel.js, src/runtime/authoritativeSystemManifest.js, src/core/eventBus.js, authoritativeSimStep.js, coreSystem.js, src/systems/bombs.js, weapons.js, impulseCharges.js, emergentPrimitives.js, swarmLegendaries.js, survivalWave.js, tallyho.js, src/balance/careerCohorts.js, src/core/simLaneMain.js, test/combatant-death-single-owner.test.mjs, test/event-bus-gameplay-deferral.test.mjs | x: schedulePhysicalBlast/drainBlast/tickPhysicalEffects; the inline onKill; synchronous kill delivery; the separate spawn-job drain; the duplicate stepper loop | g: Explosions and deaths happen in a readable order, and chains read. | c: explosion-rupture and phased-explosion-lifecycle tests.

**DMG-8** — SIM W7 L · sim · deps: DMG-7
b: Move lootShards (_detonateExplosiveSlam, applyRadialPublishedImpulse :393, _detonateCryoFlash, thrown fuse) and the volatileExposure rupture onto the blast queue. | f: src/systems/lootShards.js, volatileExposure.js, src/core/fields/clusterDetonate.js, src/systems/fields.js, dyingHull.js, salvageActions.js, mining.js, alienEcology.js, missionStoryOps.js, mines.js, impulseCharges.js, weapons.js, src/combat/lineHeadBehaviors.js, src/data/impactProfiles.js, commodityVolatileClasses.js, src/combat/blastQueue.js | x: the bespoke radial loops; the volatile shock path; the slam constants | g: Cargo stops blowing up when brushed, and a barrel trap is reliable. | c: the ported nxb-008, pq-148-01 and thrown-explosive-proximity tests.

**AI-7** — SIM W7 M · sim · deps: AI-3, AI-1
b: Write coordinator.js porting the squadFrame and fodderCohort math; extend worldFacts; move the doctrines over. | f: src/ai/brain/coordinator.js, worldFacts.js, brain.js, doctrines/swarmPack.js, detonatorRun.js, escortScreen.js, src/data/squadChoreography.js, test/ai-brain-coordinator.test.mjs | x: the pack brain's private ring/side assignment | g: Packs arrive from spread angles with staggered tells. | c: coordinator test (N distinct slots; staggered).

**AI-8** — SIM W7 L · sim · deps: AI-5, AI-7
b: Port the six doctrine modules from combatDoctrine, with a shared elite-charge tell and wounded fallback; reflex.js from REFLEX_KIND. | f: src/ai/brain/doctrines/interceptorFlyby.js, brawlerCommit.js, packPursuit.js, scissorwake.js, rangedStalker.js, rangedDisengager.js, src/ai/brain/reflex.js, brain.js, src/data/aiArchetypes.js, src/systems/tacticalAI.js, test/combat-doctrines.test.mjs | x: applyEliteChargeTell; the elite/champion admission exclusions | g: Every Swarm fighter has its character, and Swarm AI costs one brain. | c: combat-doctrines (rewritten), doctrine-fire-phases and cw-ai-pilots tests.

**DRAW-10** — RENDER W7 L · nosim · deps: DRAW-5, DRAW-9
b: frame/effects/plumes.js reads recipes/registry and sockets; port plasmaStream, rcsImpulse, throttleResponse, accessibility, eventLight and dyingDrive. | f: src/render/frame/effects/plumes.js, frame/archetypes/plume.js, thruster/bodySockets.js, thruster/recipes/registry.js, thruster/systems/plasmaStream.js, rcsImpulse.js, throttleResponse.js, accessibility.js, eventLight.js, dyingDrive.js, volumetricPlume.js, thruster/materials/volumetricPlumeMaterial.js, flowFlipbookMaterial.js, plumeFoldField.js, thruster/volume/plumeNoiseVolume.js, test/frame-plumes.test.mjs, test/plasma-stream-thruster.test.mjs | x: none | g: Every ship keeps its flame in big fights. | c: the plume and plasma tests.

**DRAW-11** — RENDER W7 M · nosim · deps: RT-1, DRAW-4, DRAW-8a
b: frame/effects/bolts.js (a TSL node; WebGL2 via the same node material); port the energyBoltPool look, presenter, heavyImpactVfx and shields. | f: src/render/frame/effects/bolts.js, weapons/energyBoltPool.js, weapons/projectileGeometries.js, weapons/presenter.js, heavyImpactVfx.js, playerSurfaceSplash.js, shieldShell.js, shieldBubblePresentation.js, shieldContacts.js, weaponLights.js, forceLanguage/weaponDischargePool.js, test/frame-bolts.test.mjs, test/render-table-bullets.test.mjs | x: none | g: Thousands of bolts in a handful of draws, curved ones included. | c: frame-bolts and render-table-bullets tests.

**DRAW-13a** — RENDER W7 L · nosim · deps: DRAW-3c, DRAW-5, DRAW-8a
b: Write frame/visualRecipe.js. Port the ironKraken visuals, motion, attack VFX, debris and wreck, plus kilnback, lanternWard, mothlight, fauna and the brood reads. | f: src/render/frame/visualRecipe.js, ironKrakenVisuals.js, ironKrakenMotion.js, ironKrakenAttackVfx.js, ironKrakenDebris.js, ironKrakenWreckVisuals.js, kilnbackVisuals.js, lanternWardVisuals.js, mothlightVisuals.js, faunaVisuals.js, creatureSkinLibrary.js, broodPresentation.js, vfx/broodBurstRead.js, vfx/hiveSacRead.js, forgeRegentCrown.js, lastArgumentVisuals.js, foldAberrantVisual.js, nestBayVisuals.js, lawArenaDressing.js, lawHeatTelegraphVfx.js, swarmFortifyVisuals.js, swarmSpecialistVisuals.js, test/frame-recipes-bosses.test.mjs | x: none | g: Every Swarm boss appears on time and as authored. | c: recipes-bosses test (no program outside the manifest).

**DRAW-13c1** — RENDER W7 L · nosim · deps: DRAW-8b, DRAW-9, DRAW-11
b: Port all 23 files of src/render/combat (arcadeStructuralFx, causalStructuralBurst, explosionRupture, phasedExplosions and the rest) to recipes. | f: src/render/combat/, test/frame-recipes-combat.test.mjs | x: none | g: Explosion chains cause no hitch or late compile. | c: recipes-combat test; world-stills foundry-r12-t700 --compare.

**ASSET-18** — VM2 W7 M · nosim · gpu · deps: ASSET-10
b: factionPalettes.js; the override reader in the palette stage; the write stage emits packages.jsonl, preserving unchanged verdicts. | f: src/data/factionPalettes.js, scripts/cook/stages/palette.mjs, scripts/cook/stages/write.mjs, assets/ships/palette-overrides/, scripts/fleet/asset-review.mjs, design/program/fleet/graphics-asset-review/material-pass/packages.jsonl | x: the hand-kept material lists; the per-hull tint constants the table replaces (cook side) | g: Every faction reads at a glance by its colours. | c: asset-budgets; a T4 fleet-look sheet per faction on the frame renderer, opened.

**HEALTH-12b** — CONTENT W7 L · nosim · deps: HEALTH-12a, HEALTH-7, HEALTH-9, HEALTH-11
b: Add "test:all": "node --test --test-concurrency=8 --test-reporter=dot test/"; get the red list from a CPU VM run; delete the reds. | f: test/*.test.mjs, test/chain-reaction-determinism.test.mjs, scripts/*.mjs, package.json, .github/workflows/nightly.yml, docs/COMMON_BUGS.md | x: red test files; orphaned scripts; the COMMON_BUGS history and void orders | g: Every test that exists tells the truth. | c: test:all 0 failures; gate green.

**SWARM-7** — CONTENT W7 L · sim · deps: SWARM-6, DMG-5
b: capitalBossEncounters (7 sites), capitalBossRuntime:462 and the survival Maw reserve rule read the compiled boss; fightId = row.boss.fightId. | f: src/systems/capitalBossEncounters.js, capitalBossRuntime.js, src/ui/toasts.js, src/ui/capitalBossOverlayMount.js, src/data/swarmMode.js, src/data/rounds/bossRows.js, survivalArenas.js, swarmEvents.js, swarmHangar.js, swarmLadder.js, swarmMachine.js, swarmBrood.js, src/render/level/levelManifest.js, src/runtime/representativeCombatActors.js, src/systems/plants/openDoorPlant.js, survivalAnnounce.js, survivalArena.js, survivalSwarm.js, swarmBank.js, swarmBossTricks.js, swarmJuice.js, src/systems/rounds/roundDirector.js, src/ui/screens/crucible.js | x: all 'swarm:w5' literals; the cadence functions | g: The boss card, HUD bar and Run Over always match the fight. | c: git grep "swarm:w5" in src is empty; rewritten tests.

**SWARM-8** — CONTENT W7 M · sim · deps: SWARM-7
b: survivalArena reads plan.arenaPhase (= row.room); swarmEvents reads row.event; swarmCourseTwists reads row.twist. | f: src/systems/survivalArena.js, src/data/swarmEvents.js, src/systems/swarmEvents.js, swarmCourseTwists.js, src/data/swarmTwists.js, ironKraken.js, src/systems/swarmArena.js, src/data/swarmMode.js, src/levels/playlists/swarm_course.json | x: the phase cycle; event cadence; twist lookup; mass-gap cadence; Kraken cadence | g: The room does what the round's name says, with no surprise events. | c: round-sheet room/event/twist columns; rewritten tests.

**SWARM-9** — CONTENT W7 L · sim · deps: SWARM-8
b: src/systems/rounds/roundObjectives.js takes survivalWave's escort, defend, cores/nodes and purse methods; Circuit stages become playlists. | f: src/systems/rounds/roundObjectives.js, roundDirector.js, src/systems/survivalCircuit.js, survivalRewards.js, survivalRun.js, src/runtime/survivalRoundPlan.js, src/levels/playlists/circuit.json, src/data/rounds/playlists.js, src/systems/survivalWave.js, src/core/registry.js, test/round-objectives.test.mjs | x: circuitRoundFor and its stage helpers; the survivalWave Circuit methods; the planner branch | g: Circuit rounds are authored fights. | c: round-objectives test; round-sheet --playlist=circuit.

**SWARM-10** — CONTENT W7 L · sim · deps: SWARM-9, AI-5
b: A one-shot bake of gauntlet, bossCircuit and conveyorTrial JSON over planFromRecipe for each offered arena (deleted after); survivalWave's order writes move to aiOrders. | f: src/levels/playlists/gauntlet.json, bossCircuit.json, conveyorTrial.json, src/data/rounds/playlists.js, src/runtime/survivalRoundPlan.js, src/core/registry.js, src/systems/survivalWavePlanner.js, survivalWave.js, survivalEndless.js, survivalRun.js, survivalMutators.js, swarmElites.js, swarmCourseTwists.js, src/systems/rounds/roundDirector.js, src/data/survivalWaves.js, survivalActs.js, waveRecipeSimulator.js, swarmArenaLayout.js, swarmMode.js, swarmCourseCast.js, swarmCourse.js, docs/MODULE_MAP.md | x: survivalWavePlanner.js; survivalWave.js; survivalEndless.js; waveRecipeSimulator.js; swarmCourseCast.js; swarmCourse.js; the recipe tables; the act composers | g: Every door plays authored waves on one director. | c: round-sheet for all playlists; inventory zero; check:sim.

**POP-2a** — CONTENT W7 L · sim · deps: SAVE-2b, SIM-3a
b: src/world/population/actorStore.js (entries, shelved grid, ensureRef 'legacy:<id>', shelve, embody, get, poseAt, row-budget GC); fixed sim rings. | f: src/world/population/actorStore.js, rings.js, src/world/activityRuntime.js, activityClassification.js, farActorTable.js, presentationSources.js, worldCatchup.js, src/systems/world.js, src/save/saveSystem.js, src/save/migrations.js, src/save/entityRecord.js, the 18 farActorTable importers, test/population-store.test.mjs | x: farActorTable.js; camera reads in the sim classify pass; the farLedgerScanRadius sweep | g: Ships you fly away from come back the same, never as blank copies. | c: population-store test (record round-trip for every type).

**POP-2b** — CONTENT W7 L · sim · deps: POP-2a
b: Replace stamp-scan census loops with ensure/get in vesper, bracket, solstice, ravel, morrow, borrowedSun, onboarding, playerHullEcho and the other owners. | f: src/systems/vesper.js, bracket.js, solstice.js, ravel.js, morrow.js, borrowedSun.js, onboarding.js, src/world/playerHullEcho.js, src/systems/aftermathWrecks.js, world.js, npcJobsRuntime.js, asteroidSites.js, ceresWorkfleet.js, encounterDirector.js, the 28 story systems, src/world/population/actorStore.js, src/save/saveSystem.js, src/save/migrations.js, test/population-store.test.mjs | x: the census mint-missing loops; the resident list; ceresWorkfleetRefs and _restoreCeresEntityReferences | g: No more twin bodies stacked on one spot and exploding. | c: population-store test (each owner through 50 cycles plus save/load).

### W8
**AI-6** — SIM W8 L · sim · deps: AI-5, SWARM-10
b: Move encounters 344, 350, 351, 352, 355, 356, 362, 365 and 367, plus convoyRaid/runtime, adventureSpeedSetPieces, aceMemory, capitalBossRuntime and the other writers, onto aiOrders. | f: src/ai/brain/orders.js, src/save/migrations.js, src/data/saveVersion.js, src/data/encounters/344…367 (9 files), src/features/convoyRaid/runtime.js, src/missions/adventureSpeedSetPieces.js, src/systems/aceMemory.js, capitalBossRuntime.js, e1EncounterRuntime.js, encounterScripts.js, missionStoryOps.js, onboarding.js, plants/pl61Stowaway.js, ruud.js, scissorwake.js, surrenderRecovery.js, wingmen.js, pirateDisengage.js, src/ai/ambientPredation.js, lootSweep.js, podHunt.js, egressExit.js, shipDecision.js, squad.js, combatDoctrine.js, src/systems/aiPorts.js, test/ai-orders-save-migration.test.mjs | x: runtime order-field writes outside the brain; the predation snapshot/restore | g: Raids, police and story beats stop overwriting each other's orders. | c: ai-orders-save-migration plus pirate-predation-authority tests.

**AI-9** — SIM W8 L · sim · deps: AI-8
b: doctrines/{tetherRaider,fieldAnchor,mineLayer,shieldBreaker}.js; move stepHostileBodyLaunches (tacticalAI:131) to brain/bodyLaunch.js. | f: src/ai/brain/doctrines/tetherRaider.js, fieldAnchor.js, mineLayer.js, shieldBreaker.js, src/ai/brain/bodyLaunch.js, worldFacts.js, brain.js, src/data/aiArchetypes.js, src/systems/tacticalAI.js, src/ai/specialistCounterplay.js, mineLayerVerb.js, npcBombMirror.js, npcFieldDeploy.js, pdScreen.js | x: the specialist call sites in tacticalAI.update; stepHostileBodyLaunches (moved) | g: Specialists fly their one job with one tell. | c: mine-layer, inf-mine-layer-drift and squad-tether-overload-gate tests.

**AI-10** — SIM W8 L · sim · deps: AI-8
b: doctrines/capitalBroadside.js (legs, turret edges, bossStage/turretEdge) plus boss rows. | f: src/ai/brain/doctrines/capitalBroadside.js, escortScreen.js, src/ai/brain/orders.js, brain.js, src/data/aiArchetypes.js, src/ai/capitalBossOrders.js, nemesisTactics.js, src/systems/tacticalAI.js | x: the three gates; the admission exclusions | g: Bosses run their authored score with no stock fire doubling it. | c: capital-boss-score-contract and capital-boss-frozen-clock tests.

**AI-11** — SIM W8 L · sim · deps: AI-9, AI-10, AI-6
b: doctrines/activity.js; lift the Crucible pilot track, securityTargetId and pos, and authoritativeAssignmentTargetId into worldFacts. | f: src/ai/brain/doctrines/activity.js, worldFacts.js, brain.js, src/data/aiArchetypes.js, src/ai/adventureSenses.js, playerAwareness.js, src/systems/wingmen.js, src/data/wingOrders.js, src/systems/tacticalAI.js | x: stack admission for Adventure and team-0 hulls | g: Pirates, police and your wing follow the same readable rules. | c: 47a-jurisdiction-engagement and 47a-doctrine-staging tests.

**AI-12** — SIM W8 M · sim · deps: AI-11
b: doctrines/counterplay.js folds in decide and observe; delete live, adapterPatch, steer, authorityGate, decide, observe, index and ADAPTER.md. | f: src/ai/brain/doctrines/counterplay.js, src/ai/counterplay/catalog.js, policies.js, memory.js, adventure.js, src/ai/brain/brain.js, src/systems/tacticalAI.js | x: counterplay/live.js, adapterPatch.js, steer.js, authorityGate.js, decide.js, observe.js, index.js, ADAPTER.md; the strip | g: Enemies that answer your tricks fly on the same motor as everyone else. | c: counterplay-production and counterplay-intent-clear tests.

**AI-13** — SIM W8 M · sim · deps: AI-11
b: Register recipes in aiEncounter. Delete squadFrame.js and fodderCohort.js, assignAutoSquadRecipes and gatherCohorts. | f: src/ai/brain/coordinator.js, src/systems/aiEncounter.js, tacticalAI.js, src/ai/squadFrame.js, fodderCohort.js, test/encounter-cohort-opt-in.test.mjs | x: squadFrame.js; fodderCohort.js; the driver functions | g: Pirate wings fly authored formations without jitter. | c: encounter-cohort-opt-in and coordinator tests.

**AI-14** — SIM W8 M · sim · deps: AI-12, AI-13
b: src/ai/brain/fire.js absorbs applyEngagementPosture, applyMindAwareFiringIntent, revalidateCachedAIFiringIntents and committedLaneFireHeld. | f: src/ai/brain/fire.js, src/systems/aiFireIntent.js, src/ai/fireDiscipline.js, engagementAuthority.js, src/systems/tacticalAI.js, test/ai-brain-fire.test.mjs | x: the four functions plus heldLaneTelegraphs | g: Enemies shoot only when their attack, rules and lane allow. | c: ai-brain-fire (an ally in the lane holds fire; hold_fire wins).

**AI-18** — SIM W8 L · sim · deps: AI-4
b: Replace (Owned)PhysicsControl on ships with leases and delete the steering math in ceresWorkfleet (and the flightV3:367 branch), freight and racing. | f: src/systems/ceresWorkfleet.js, flightV3.js, freightLane.js, latchNinePropulsion.js, lanternWardWork.js, src/features/convoyRaid/runtime.js, salvageTender/physical.js, breakwaterSpur/physical.js, counterweightCircuit/physical.js, src/missions/racingSetPieces.js, src/ai/racingDriver.js, src/ai/brain/goalPort.js | x: the private ship PD/steering; the flightV3 ceresControl branch | g: Traffic and work fleets avoid rocks and each other. | c: ceres-workfleet-package-nodes and ceres-job-law-response tests.

**PHYS-6** — SIM W8 M · sim · deps: PHYS-5, DMG-4
b: Constructor (447–457) setup at lengthUnit 10 WU; delete MAX_CONTACT_DV, CONTACT_DV_NO_CORRECTION, MAX_CONTACT_DW, TUMBLE_MAX_CONTACT_DV and _applyStructuralGive; add a speed ceiling and a pose-jump revert. | f: src/core/sg02DynamicBodyOwner.js, physicsLayers.js, physicsBodyTable.js, test/sg02-contact-sanity-recovery.test.mjs, test/sg02-player-contact-give.test.mjs, test/sg02-embedded-body-recovery.test.mjs | x: the dv-clamp family; non-player structural give; the expected-kinematics capture; the pose-jump repair; the impulse cap; contact_natural_frequency 240 | g: Thrown bodies carry momentum through a pack. | c: sg02-* (rewritten), rapier-batch-io and core-free-flight-parity tests; behaviour-lock (re-record).

**PHYS-7** — SIM W8 L · sim · deps: PHYS-6
b: In src/core/sg02DynamicBodyOwner.js, _createAttachmentJoints creates the spring and rope joints for every mode except frame_coupler. | f: src/core/sg02DynamicBodyOwner.js; src/data/tetherSprings.js; src/systems/{tetherGameplay.js,masslineThrow.js}; src/save/saveSystem.js; test/sg02-tether-joint.test.mjs | x: _applyAttachmentSprings/_applyAttachmentSpring manual integrator; legacy_rope special case (all modes use joints) | g: The line pulls, swings and whips like a real elastic cable. | c: new test/sg02-tether-joint.test.mjs: a reel shortens the line.

**DRAW-13c2** — RENDER W8 L · nosim · deps: DRAW-9, DRAW-13c1
b: Port the files in f to visual recipes. | f: src/render/forceLanguage/; src/render/{masslinePresentation.js,masslineLatchRim.js,masslineChainReadout.js,bolusView.js,bolusSilhouettes.js,bombPresentation.js,momentumSinkVfx.js,actionVfx.js}; src/render/energy/energyMaterials.js; src/render/reactiveMatter/pass.js; test/frame-recipes-force.test.mjs | x: none | g: Rope snaps, bomb blasts and force fields keep their look at no frame cost. | c: node --test test/frame-recipes-force.test.mjs.

**DRAW-13c3** — RENDER W8 L · nosim · deps: DRAW-13c1
b: Port the vfx modules in f to particle, ribbon and decal recipes. | f: src/render/vfx/; test/frame-recipes-vfx.test.mjs | x: none | g: Every impact, crush, latch and wreck read keeps its look. | c: node --test test/frame-recipes-vfx.test.mjs.

**DRAW-14** — RENDER W8 L · nosim · deps: DRAW-5, DRAW-10
b: frame/hero.js; frame/previewStage.js replaces uiStage.js, shipPreview.js and shipShot.js. Keep adapter exports of uiStage/shipPreview for screens until U-9. | f: src/render/frame/{hero.js,previewStage.js}; src/render/{heroRig.js,uiStage.js,shipPreview.js,shipShot.js,asteroidInteriorPreview.js}; src/ui/asteroid/asteroidRenderer3d.js; src/ui/orrery/; src/main.js; test/frame-preview-stage.test.mjs | x: src/render/{graphicsLab.js,npuLab.js,npuPlayground.js,statusLab.js,backendDecision.js}; src/render/npu/ | g: The hangar and title screens show the same ships as flight. | c: node --test test/frame-preview-stage.test.mjs.

**SWARM-12** — CONTENT W8 M · sim · deps: STATIC-1
b: Room presets only: survivalArena and foundryArenaPlan build each room preset once at level load, and the round row calls setRoomPreset(row.room). The render half is in DRAW-6/7 and the map half in U-6. | f: src/data/foundryArenaPlan.js; src/systems/survivalArena.js; test/ | x: per-round room rebuilds | g: No props popping in or out between rounds. | c: a world-stills Foundry still, opened and looked at; behaviour-lock.

**LVL-4** — CONTENT W8 L · nosim · deps: LVL-3
b: Register mechanic kinds: foundryHall wraps foundryArenaPlan.js, foundryHall.js and foundryMachineCycle.js; plus side rooms, debris, floor and freight. | f: src/levels/kit/mechanics.js; src/systems/{survivalArena.js,swarmArena.js,freightLane.js,swarmFloor.js,swarmBank.js,terrainAnchors.js,foundryPlateTheft.js,waveMaterialization.js}; src/runtime/foundryVisualReservePlan.js; src/data/{foundryArenaPlan.js,swarmFloor.js} | x: debrisLayoutForArena; Foundry/ceres/tethys id branches in src/systems and src/data | g: Same rooms. A new room can get a Foundry-style hall or a freight lane from data. | c: behaviour-lock check (exact).

**LVL-5** — CONTENT W8 L · nosim · deps: LVL-4
b: Convert cinderSluiceArena.js, cryoDriftArena.js, lagrangeCrucible.js, stormLatticeArena.js, asteroidMillArena.js and theHiveArena.js into mechanic kinds parametrised by level data. | f: src/systems/{cinderSluiceArena.js,cryoDriftArena.js,lagrangeCrucible.js,stormLatticeArena.js,asteroidMillArena.js,theHiveArena.js,survivalArena.js,swarmArena.js,swarmSpaceLevelRuntime.js,swarmCourseTwists.js,swarmJuice.js,survivalAnnounce.js,survivalCircuit.js,swarmElites.js}; src/data/{arenaModuleLibrary.js,arenaFloorLaw.js,swarmSpaceLevels.js,cryoLevel.js,lagrangeLevel.js,swarmJuice.js}; src/contracts/spaceLevelAudit.js; src/levels/kit/mechanics.js | x: src/data/swarmSpaceLevels.js; literal layouts in cryoLevel.js/lagrangeLevel.js; the six *_ARENA_ID exports; LAW_ARENA_IDS and the law branches | g: Same rooms. A designer can drop a thermal field or gravity well into any room. | c: behaviour-lock check (exact).

**LVL-6** — CONTENT W8 L · nosim · deps: LVL-5
b: survivalWavePlanner passes currentLevel's cast.swarm into planSwarmWave, which filters to the room's pool. The maxAlive part is dropped (DEC-10: aliveMax ≤ 24). Crucible/arena-select repoints land here; the look is U-7. | f: src/systems/{survivalWavePlanner.js,survivalRecords.js}; src/data/{swarmMode.js,swarmLadder.js,combatLabSetups.js,survivalArenas.js,combatLab.js,survivalMutators.js}; src/ui/{crucibleLaunch.js,survivalHud.js,swarmArenaArt.js,swarmCabinetAttractTape.js}; src/ui/screens/{crucible.js,shareCode.js}; src/core/{runShareCode.js,runState.js,wholeSimBrowserWorker.js}; src/contracts/combatLabSetupSchema.js; src/runtime/{referenceInputTape.js,floorProofScene.js}; src/main.js | x: COMBAT_LAB_ARENAS arena rows, ARENA_LAWS, SURVIVAL_ARENAS, SWARM_ARCADE_SEEDS/STAR_GATES/ORDER, CRUCIBLE_ARENA_ID, KILN_HOST_ARENA_ID, DEFAULT_CRUCIBLE_ARENA_ID | g: Same runs. Each room can now get its own crowd. | c: behaviour-lock check (exact).

**POP-3a** — CONTENT W8 L · sim · deps: POP-2b
b: Replace worldRecords' captureEntityRecord, upsertRecord, spawnSpecFromRecord, applyRecordVitals and bindEntityToRecord for NPC, traffic, wreck, rock and ambient kinds with actor-store snapshots. | f: src/world/{worldRecords.js,resourceBodyRecords.js,worldCatchup.js}; src/world/population/actorStore.js; src/systems/{world.js,traffic.js,aftermathWrecks.js}; src/save/migrations.js; worldRecords importers; test/population-store.test.mjs | x: worldRecords entity-record capture/spec path for NPC/traffic/wreck/rock/ambient kinds | g: Places you left are exactly as you left them when you come back. | c: node --test test/population-store.test.mjs (Helios to Ceres to Helios).

### W9
**AI-15** — SIM W9 L · sim · deps: AI-14
b: Delete src/ai/stack.js, perception.js, shipDecision.js, squad.js, director.js, maneuver.js, reflexes.js and steeringMotor.js; tacticalAI becomes the brain system. | f: src/systems/{tacticalAI.js,encounterDirector.js}; src/ai/brain/{brain.js,goalPort.js}; src/presentation/enemyMindTells.js; src/ai/{stack.js,perception.js,shipDecision.js,squad.js,director.js,maneuver.js,reflexes.js,steeringMotor.js,combatDoctrine.js,sg03ActionPort.js,inspection.js,trace.js,index.js}; src/ai/enemyMind/ | x: src/ai/{stack.js,perception.js,shipDecision.js,squad.js,director.js,maneuver.js,reflexes.js,steeringMotor.js,combatDoctrine.js,sg03ActionPort.js,inspection.js,trace.js,index.js}; src/ai/enemyMind/; raw_controls goal kind; 6 review/legacy test files | g: Every enemy runs on one brain. | c: inventory.mjs --check (zero importers of deleted files).

**AI-16** — SIM W9 M · sim · deps: AI-15
b: Write brain row serialize and restore in src/ai/brain/agentTable.js; add the migration in src/save/migrations.js and bump the version. | f: src/ai/brain/agentTable.js; src/save/{migrations.js,saveSystem.js}; src/data/saveVersion.js; src/ai/tacticalRuntimeSave.js; test/{ai-brain-save-migration.test.mjs,tactical-ai-continue-runtime.test.mjs,capital-boss-save-roundtrip.test.mjs} | x: src/ai/tacticalRuntimeSave.js; saveSystem tacticalAI / tacticalAIEntityBindings capture | g: Old saves keep loading, and every enemy picks its fight back up. | c: node --test test/ai-brain-save-migration.test.mjs.

**AI-17** — SIM W9 L · nosim · deps: AI-16
b: Delete from aiPorts.js _sensorFrameFor, _sensorFramesFor, _ephemeralSensorFramesFor and _listSquads, then the file. | f: src/systems/{aiPorts.js,aiFireIntent.js,aiEncounter.js}; src/ai/brain/goalPort.js; src/runtime/{authoritativeSystemManifest.js,nodeSystemFactoryTable.js} | x: src/systems/aiPorts.js; helpers.aiSensors; helpers.aiRoster; sensor-frame tests | g: Nothing visible. About 2,600 lines of per-ship world scanning go. | c: inventory.mjs --check.

**SIM-3b** — SIM W9 L · nosim · deps: SIM-3a
b: scripts/engine/codemod-occupant-generation.mjs is a jscodeshift-style AST pass over the sim directories. | f: src/core/{entity.js,coreSystem.js,sg02DynamicBodyOwner.js}; src/runtime/laneSimulationService.js; src/combat/persistence.js; src/systems/{faction_frontier.js,faction_pitborn.js,ceresWorkfleet.js}; src/features/breakwaterSpur/physical.js; src/save/saveSystem.js | x: occupantGeneration in ~300 sim-side files | g: Nothing visible. | c: git grep -c occupantGeneration in the sim dirs is 0.

**PHYS-8** — SIM W9 L · nosim · deps: PHYS-7
b: Create src/core/physicsAdapters/orchard.js, ceresWorkfleet.js, floorLaw.js and anchoredRecoil.js, and move the feature code into them. | f: src/core/{sg02DynamicBodyOwner.js,physics.js}; src/core/physicsAdapters/{orchard.js,ceresWorkfleet.js,floorLaw.js,anchoredRecoil.js} | x: Orchard/Ceres/floor-law/anchored-recoil code inside sg02DynamicBodyOwner.js | g: Nothing visible directly. Physics fixes stop tangling with feature code. | c: node --test test/sg02-*.test.mjs test/orchard-*.test.mjs.

**DRAW-12** — RENDER W9 L · nosim · deps: DRAW-6, DRAW-7
b: frame/staticWorld.js gains addSector(sectorId). Port to recipes deepFieldPresentation.js, deepFieldStructureArt.js and the rest of f. | f: src/render/frame/staticWorld.js; src/render/{deepFieldPresentation.js,deepFieldStructureArt.js,deepFieldStructureRecipes.js,farPlaneLife.js,dockingCradle.js,dockApproachBeacons.js,beaconLampLife.js,ambientFixtures.js,apronFloodlights.js,lampBus.js,residencyManager.js}; src/render/vfx/stationNightLights.js; test/frame-adventure-world.test.mjs | x: none | g: Stations and sectors arrive complete and lit, with nothing popping in. | c: node --test test/frame-adventure-world.test.mjs.

**DRAW-13b** — RENDER W9 L · nosim · deps: DRAW-12
b: Port to recipes ceresCradleLayoutVisuals.js, ceresJobActionVfx.js, ceresNinthMouthVisuals.js, ceresShipbreakVisuals.js and the rest of f. | f: src/render/{ceresCradleLayoutVisuals.js,ceresJobActionVfx.js,ceresNinthMouthVisuals.js,ceresShipbreakVisuals.js,ceresWorkfleetPackageNodes.js,ceresWorkfleetVisuals.js,latchNineVisuals.js,machineVisuals.js,infrastructureMotion.js,npcJobSignatureVfx.js,toolConduit.js,lineHardware.js,lineVisualProfile.js,anvilOrchardVisuals.js,anvilOrchardGuides.js,lastShiftVisualIdentity.js,foundryBankSurface.js,foundryEnvironment.js,foundryTapPreparation.js,ilexArkVisuals.js}; src/render/vfx/{npcJobSignatureMethods.js,stationOperationVfx.js}; src/render/wreckCourt/present.js; test/frame-recipes-ops.test.mjs | x: none | g: Job sites, machines and workfleets look the same as now and never stall. | c: node --test test/frame-recipes-ops.test.mjs.

**DRAW-13d** — RENDER W9 L · nosim · deps: DRAW-13b, DRAW-SWARM-CUT
b: Port to recipes the views of src/features/{convoyRaid,stormChase,shipbreakingYard,rigWorkshop,counterweightCircuit,kineticCatalysts} and the cue and race modules in f. | f: src/features/convoyRaid/view.js; src/features/stormChase/index.js; src/features/shipbreakingYard/; src/features/rigWorkshop/; src/features/counterweightCircuit/; src/features/kineticCatalysts/presentation.js; src/presentation/{wantedSearchVolume.js,customsWeir.js}; src/render/{racingCourseView.js,racingGhostView.js,borrowedVoiceVisuals.js,arrivalRead.js,gateEmergenceRead.js,hazardStormRead.js,incomingMassCue.js,hullDustWake.js,engineWash.js,deathSlide.js,killcamStage.js,crucibleGhost.js,focusPausePlate.js}; src/render/spectrum/; test/frame-architecture.test.mjs | x: none | g: Every feature, cue and race view draws through the same fast path. | c: node --test test/frame-architecture.test.mjs.

**DRAW-SWARM-CUT** — VM1 W9 L · nosim · gpu · deps: DRAW-6, DRAW-7, DRAW-8b, DRAW-10, DRAW-11, DRAW-PICK, DRAW-13a, DRAW-13c2, DRAW-13c3, DRAW-14
b: registry.js and presentationRegistry.js select the frame renderer by mode. Absorbs LOAD-9a: Swarm launch, Again and arena change go through the loader, and every Swarm body mounts from its resident look. | f: src/core/registry.js; src/runtime/{presentationRegistry.js,renderPath.js}; src/render/renderer.js; design/program/engine/stills/stills.json; package.json; test/; src/main.js; src/render/level/{levelResidency.js,programGuard.js}; scripts/probe-player-build.mjs | x: src/render/arenaSets/foundryStaticIndexPrefix.js; src/render/{scenarioPropBatching.js,crucibleWarmPackageResidency.js,openingEffectWarm.js}; Swarm-only branches in src/render/renderer.js and the tests that pin them; Swarm use of the authored boundary and residency holds | g: Swarm, the main mode, plays on the new renderer with no shader stalls. | c: node --test test/frame-*.test.mjs; a T4 boot of a Foundry round, opened.

**POP-3b** — CONTENT W9 L · sim · deps: POP-3a
b: Delete the special cases in worldRecords.js: the imports at lines 1-13, the normalizeRecord ward/ninth branches at 366-409, and the per-place branches. | f: src/world/{worldRecords.js,tallyThreeIdentity.js,lanternWardActors.js,ceresNinthMouthBodies.js}; src/combat/{capitalPlatePersistence.js,orchardWorkDamage.js}; src/missions/starterWorkday.js; src/data/{ceresWorkfleetHardware.js,lanternWardHardware.js}; src/systems/ceresWorkfleet.js; src/save/{saveSystem.js,migrations.js}; test/population-store.test.mjs | x: per-place branches and imports in worldRecords.js; saveSystem capital-plate / Ceres hostile-owner serialization special cases | g: Torn plates, the starter buoy and the Lantern Ward crew persist like everything else. | c: node --test test/population-store.test.mjs (each kind round-trips).

**POP-4** — CONTENT W9 L · sim · deps: POP-1, POP-2b
b: Create src/world/population/director.js: system 'population', registered just before 'world' in authoritativeSystemManifest.js; the spawn gateway in spawnService.js. | f: src/world/population/{director.js,spawnService.js}; src/systems/{world.js,traffic.js}; src/runtime/authoritativeSystemManifest.js; src/save/migrations.js; test/population-director.test.mjs | x: world.js ambient-cast functions and AMBIENT_HEADROOM; traffic.js ambient count/top-up spawning | g: The harbour stops flooding. Each place has the number and kind of ships its level asks for. | c: node --test test/population-director.test.mjs (embodied hulls per category stay within budget).

**POP-5** — CONTENT W9 L · sim · deps: POP-4, POP-3b
b: In src/systems/world.js, delete RESIDENCY_TIER.REDUCED and its paths, including the REDUCED branch of _ensureSectorMaterializedChunks. | f: src/systems/world.js; src/world/population/director.js; src/data/levels/index.js; ui/render readers of neighbour stations (35 candidate files); test/population-director.test.mjs | x: RESIDENCY_TIER.REDUCED, _promoteSectorToFull and neighbour materialization | g: Crossing from Helios into Ceres keeps a steady frame. | c: node --test test/population-director.test.mjs, extended: no neighbour entity.

**POP-6a** — CONTENT W9 L · sim · deps: POP-4
b: Port encounterDirector.js, tensionDirector.js, livedWorldDirector.js and the rest of f with scripts/level/codemod-spawns.mjs. | f: src/systems/{encounterDirector.js,tensionDirector.js,livedWorldDirector.js,stationSideEventDirector.js,gateControlDirector.js,lawSecurity.js,bountyHunt.js,warrantHunterWaves.js,missionSpawningOps.js,missionObjectiveOps.js,missionStoryOps.js,traffic.js,trafficConvoyOps.js,trafficTugOps.js,trafficCausalChainOps.js,travelLanes.js,factionPresence.js,npcJobsRuntime.js,worldSiteRuntime.js}; src/missions/*.js (spawning files); scripts/level/codemod-spawns.mjs; test/architecture-population.test.mjs | x: direct spawnEntity and spawnBudget calls in these files | g: Fights, patrols, bounties and jobs arrive within the place's budget. | c: node --test test/architecture-population.test.mjs.

**POP-6b** — CONTENT W9 L · sim · deps: POP-6a
b: Run the codemod and hand-fix every remaining non-plant src/systems spawner on the architecture test's list. | f: src/systems/{faction_*.js,heistFacilities.js,lamplighter.js,alienEcology.js,terrainAnchors.js,shipjack.js,shepherd12.js,intervention.js,foldAberrant.js,gravedigger.js,tallyho.js,ilexArk.js,holdfast.js,planetRuntime.js,wreckCourt.js,uniqueWrecks.js}; remaining src/systems spawners on the test list; test/architecture-population.test.mjs | x: direct spawnEntity in these systems | g: Faction scenes and set pieces respect the place's budget. | c: node --test test/architecture-population.test.mjs.

**POP-6c** — CONTENT W9 M · sim · deps: POP-6a
b: Port the world-actor spawns in combat.js, weapons.js, hullFracture.js, salvage.js, mining.js and aftermathWrecks.js to the consequence category, with a clear seat. | f: src/systems/{combat.js,weapons.js,hullFracture.js,salvage.js,mining.js,aftermathWrecks.js}; test/architecture-population.test.mjs | x: direct world-actor spawnEntity in these files | g: Wrecks and broken pieces appear where they fit, never inside each other. | c: node --test test/architecture-population.test.mjs plus a store test.

**POP-6d** — CONTENT W9 L · sim · deps: POP-6a
b: Port to actors.spawn/ensure, then remove each file from the test list: lanternWardActors.js, ceresNinthMouthBodies.js and the rest of f. | f: src/world/{lanternWardActors.js,ceresNinthMouthBodies.js,veilRayHabitat.js,veilRayNursery.js,anvilOrchard*.js,spillVultures.js,tritonResearchArrival.js,nereidFreightAnnex.js,vestaWinnowRecovery.js,charonSalvageSupply.js,tethysTallyResidency.js,racingGridArrival.js}; src/features/*/; src/data/scenarios/*; test/architecture-population.test.mjs | x: direct spawnEntity in these owners | g: The opening harbour shows its working crews at a readable density. | c: node --test test/architecture-population.test.mjs.

**LVL-9** — CONTENT W9 L · sim · deps: SWARM-2, DRAW-6
b: Add enterLevelFrame(level) in levelHost.js: it sets the frame, places the player at layout.start, and sets the look from level.look.profileId. | f: src/levels/kit/levelHost.js; src/systems/world.js (arenaOnly branch only); src/systems/{survivalRun.js,survivalArena.js,foundryHallRuntime.js,swarmSpaceLevelRuntime.js}; src/data/swarmArenaLayout.js; src/core/newGameBoot.js; src/ui/sandbox/sandboxSetup.js; src/render/renderer.js (title forecast seam); src/save/migrations.js; scripts/levels/export-room-frames.mjs (created then deleted); src/levels/swarm/*/level.json | x: world.js arenaOnly + state.world.swarmArenaOnly; HALLS/LEVELS WeakMaps and pilot anchoring; playerAnchor room anchoring; GATE_BEARINGS; survivalArenaSpawn, sectorId/spawnPos on Swarm levels | g: Every room is a real place with fixed walls and doors. | c: behaviour-lock check (positions move, so the lead re-records).

### W10
**SIM-13** — SIM W10 L · nosim · deps: SIM-2, SIM-4
b: src/core/entity.js: class Entity with hp accessors on the prototype. Delete heapNum, stableEntityFields/baseEntityFields and ENTITY_PROTO re-parenting. | f: src/core/{entity.js,coreSystem.js,physics.js}; src/systems/{flight.js,phaseBlink.js,furnaceIntake.js}; test/entity-shape.test.mjs | x: heapNum; stableEntityFields/baseEntityFields duality; sealFastEntity; ENTITY_PROTO literal re-parenting; verbatim spec-key copy; 22 bolted _fields on bodies | g: Nothing visible. Every system reads bodies of one fixed shape. | c: node --test test/entity-shape.test.mjs (%HaveSameMap across 20 types).

**DRAW-15a** — VM1 W10 L · nosim · gpu · deps: DRAW-12, DRAW-13b, DRAW-13d
b: Point registry.js and presentationRegistry.js only at frame/frameRenderer.js. Absorbs LOAD-10a: Adventure New Game, Continue and jumps go through the loader, every body mounts from its look, and the authored boundary is deleted. | f: src/core/registry.js; src/runtime/presentationRegistry.js; src/render/{camera.js,cameraDirector.js,contentManifest.js,residencyManager.js,renderer.js,partsLibrary.js,visualFactory.js,entityMeshVisibility.js,authoredUpgradePolicy.js,readyPackagedBodies.js}; src/ui/agentFeedback.js; package.json; design/program/engine/inventory.json; design/program/engine/stills/stills.json; test/; scripts/; src/render/level/{levelLoader.js,levelResidency.js}; src/main.js; scripts/probe-player-build.mjs | x: src/render/{renderer.js,authoredUpgradePolicy.js,readyPackagedBodies.js}; src/runtime/renderPath.js; the tests and scripts that pin renderer.js behaviour, and their package.json entries; the TRANSPORT/BODIES/PASSES/EFFECTS lean-default constants; partsLibrary authored boundary, upgrade queue, retries, *ForProbe upgrades, lazy LOD demotion, opening predicates | g: The whole game, Adventure included, runs on the new renderer with no mid-flight shader stalls. | c: inventory.mjs --check shows zero importers of every deleted path; a T4 boot of Helios, opened.

**LVL-13** — CONTENT W10 L · nosim · deps: LVL-11
b: Write levelHost.js and rewrite plantsRuntime.js update() to step currentLevel(state).scenes. Absorbs POP-7a: one trigger list per sector, and plants run only while their volume is live; the exclusive beat slot. | f: src/levels/kit/{levelHost.js,scenes.js}; src/systems/plants/plantsRuntime.js; src/systems/plants/*.js (88 sector-bound + 5 arena-bound); src/levels/adventure/*/scenes.json; src/levels/swarm/*/level.json; src/save/migrations.js; test/plants-activation.test.mjs; scripts/levels/export-plant-scenes.mjs (created then deleted); src/world/population/{triggers.js,beatSlot.js}; src/data/levels/*.js | x: plant sectors: arrays, *_SECTOR constants and sector self-guards; plantsRuntime sector activation lists (sectorListFor, _sectorLists); the plantsRuntime sectors activation gate | g: Same set pieces. Any set piece can be reused in a new sector by adding one scene entry. | c: behaviour-lock check (exact).

**POP-7b** — CONTENT W10 L · sim · deps: LVL-13
b: Write scripts/level/codemod-plant-triggers.mjs (deleted after the run). It rewrites the plants that use activationRadius-style polling onto trigger volumes. | f: src/systems/plants/*.js (Adventure plants); scripts/level/codemod-plant-triggers.mjs (temporary); src/data/levels/*.js; test/plants-activation.test.mjs | x: plant distance-polling guards; plant sectors declarations and literal anchors | g: The same scenes, with plants costing nothing while you are away. | c: node --test test/plants-activation.test.mjs test/levels.test.mjs.

**POP-6e** — CONTENT W10 L · sim · deps: POP-6d, LVL-13
b: Run scripts/level/codemod-spawns.mjs on src/systems/plants/pl0*.js, pl1*.js and mercies/*.js (owner = plant name, category 'vignette'), then hand-fix the leftovers. | f: src/systems/plants/{pl0*.js,pl1*.js}; src/systems/plants/mercies/*.js; test/architecture-population.test.mjs | x: direct spawnEntity in batch A plants | g: Small scenes no longer drop rocks, containers or strangers into crowded places. | c: node --test test/architecture-population.test.mjs.

**POP-6f** — CONTENT W10 L · sim · deps: POP-6e
b: Run the codemod on pl2*.js, pl3*.js and the named plants (afterHoursCoach … yourWake), then hand-fix player-relative placements. | f: src/systems/plants/{pl2*.js,pl3*.js}; src/systems/plants/<named>.js; test/architecture-population.test.mjs | x: direct spawnEntity in batch B plants | g: Same as POP-6e, for the rest of the small scenes. | c: node --test test/architecture-population.test.mjs.

**POP-6g** — CONTENT W10 M · sim · deps: POP-6b, POP-6c, POP-6f
b: In coreSystem.js spawnEntity / stageEntitySpawn (:433-450), an Adventure world-actor spawn without a director grant throws. This job takes coreSystem.js under a lock after SIM-13. | f: src/core/coreSystem.js; src/systems/spawnBudget.js (deleted); test/architecture-population.test.mjs; remaining spawnBudget importers | x: src/systems/spawnBudget.js; state.spawnBudget; the architecture-test pending list | g: No system can quietly add ships any more. | c: node --test test/architecture-population.test.mjs with an empty pending list.

**POP-8** — CONTENT W10 L · sim · deps: LVL-13, POP-6a
b: Fold tensionDirector.js, livedWorldDirector.js, stationSideEventDirector.js and gateControlDirector.js into deck modules under encounterDirector, sharing the beat slot. | f: src/systems/encounterDirector.js; src/systems/encounterDirector/*.js (new decks); src/systems/tensionDirector.js (deleted); src/systems/livedWorldDirector.js (deleted); src/systems/stationSideEventDirector.js (deleted); src/systems/gateControlDirector.js (deleted); src/runtime/authoritativeSystemManifest.js; src/save/migrations.js; test/encounter-director*.test.mjs | x: src/systems/{tensionDirector.js,livedWorldDirector.js,stationSideEventDirector.js,gateControlDirector.js} | g: The world breathes: one big thing, then calm, then the next. | c: node --test test/encounter-director*.test.mjs (deck planners are pure).

**POP-9** — CONTENT W10 M · sim · deps: POP-5
b: world.js _spawnPOIs (:3958) writes POI rows to dressingTable.js on FULL, as REDUCED already does (:2172-2217), instead of spawning fx entities. | f: src/systems/{world.js,scanReveal.js,scanner.js,scannerReadModel.js,travelLanes.js}; src/world/{dressingTable.js,explorationJournal.js}; src/systems/plants/{pl205*.js,pl230*.js,pl264*.js,pl273*.js,pl274*.js}; test/population-director.test.mjs | x: the POI-as-fx entity path in _spawnPOIs; entity spawns for decor beacons and lamps | g: The same markers and lamps, with none of them costing sim time. | c: node --test test/population-director.test.mjs (no fx entity for POIs).

**POP-10** — CONTENT W10 L · sim · deps: POP-1
b: Create src/systems/factionsRuntime.js: one manifest entry dispatching update() only to the factions the level lists as present. | f: src/systems/{factionsRuntime.js,faction_meridian.js,faction_helix.js,faction_concord.js,faction_drift.js,faction_vael.js,faction_archive.js,faction_choir.js,faction_pitborn.js,faction_verge.js,faction_frontier.js,faction_fulfillment.js,faction_understory.js}; src/runtime/authoritativeSystemManifest.js; test/entity-query-systems.test.mjs | x: the 12 separate faction registrations; per-update full entity walks in faction modules | g: About 2.9 ms of every simulation step goes back to the frame. | c: SF_QUERY_VERIFY=1 node --test test/entity-query-systems.test.mjs.

**LVL-14** — CONTENT W10 L · nosim · deps: LVL-13
b: Move the bodies of _spawnFreeDriveRing (4383), _spawnHeliosRopeCache (4548), _spawnKettleLinePayoff (4590) and _spawnCachePayoffs (4652) into placement kinds. | f: src/systems/world.js; src/levels/kit/placements.js; src/levels/adventure/*/scenes.json; src/data/{vestaOreCache.js,pallasHiddenCache.js,kettleLine.js,vxFreeDriveRing.js} | x: world.js per-sector spawners and sector-id literals | g: Same world. A cache, ring or payoff can be put in any sector. | c: behaviour-lock check (adv-* and adv-47a exact).

### W11
**HAND-13** — SIM W11 L · nosim · deps: DRAW-15a, HAND-10, RT-1
b: Delete src/render/presentationWorld.js, presentationPublisher.js and the rest of the chain. Absorbs HAND-15b: delete the combat picture packet and the required-outcome acks; outcomes become KILL and IMPACT ring records. | f: src/render/{presentationWorld.js,presentationPublisher.js,presentationSnapshot.js,presentationBindMemo.js,presentationQueries.js,snapshotFence.js,presentedRows.js}; src/core/{presentationJournal.js,presentationRunner.js,leanTransport.js,sim.js,wholeSimBrowserWorker.js,simLaneMain.js}; src/world/presentationSources.js; src/main.js; src/runtime/{createAuthoritativeRuntime.js,combatDrawPacket.js,combatPicturePublisher.js,committedCombatFrame.js,localCombatPublication.js,representativeCombatActors.js,requiredCombatOutcomes.js}; scripts/engine/inventory.mjs; test/ | x: src/render/{presentationWorld.js,presentationPublisher.js,presentationSnapshot.js,presentationBindMemo.js,presentationQueries.js,snapshotFence.js}; src/core/presentationJournal.js; presentationSources journal collectors; src/runtime/{combatDrawPacket.js,combatPicturePublisher.js,committedCombatFrame.js,localCombatPublication.js,representativeCombatActors.js}; required-outcome ack/retry | g: Several milliseconds of main-thread copying per frame go away. | c: inventory.mjs --check (zero importers).

**LOAD-12** — SIM W11 M · nosim · deps: DRAW-15a
b: Delete the gating in src/core/presentationAdmission.js (presentationAllowsPlayerFacingAction and the rest). Leave a true-returning hud.js stub for U-10. | f: src/core/{presentationAdmission.js,coreSystem.js,entity.js}; src/systems/{weapons.js,mining.js,miningBeamTargetingRead.js,traffic.js,theBolus.js,asteroidSites.js,borrowedVoice.js,interactionDescriptors.js,worldSiteRuntime.js}; src/ui/{hud.js,uiRoot.js}; src/world/{asteroidField.js,dressingTable.js}; src/features/industrialDisasters/{physicalSite.js,render.js,runtime.js,workerAdapter.js}; src/features/rigWorkshop/render.js; src/features/cinderglassJob/physical.js; src/runtime/foundryVisualReservePlan.js; src/data/entityInteractionProfiles.js; src/testing/bots/adventureRoute.js; src/render/{partsLibrary.js,visualFactory.js} | x: src/core/presentationAdmission.js; entity.presentationAdmission / presentationFallbackVisible slots | g: Lock-on, mining and hails work on every contact at once. | c: check:sim; behaviour-lock check.

**SIM-3c** — SIM W11 M · nosim · deps: SIM-3b, DRAW-15a
b: Run the same AST pass over src/render, src/ui, src/audio, src/observability and src/testing. renderer.js is already gone, so sweep the frame renderer. | f: src/core/entity.js; src/ui/radar.js; src/audio/audioSystem.js | x: stampOccupantGeneration; occupantGenerationOf; presentationOccupantGeneration; nextOccupantGeneration | g: Nothing visible; one identity concept in the whole game. | c: git grep -l occupantGeneration in src returns nothing.

**SIM-9a** — SIM W11 L · sim · deps: SIM-6a, RT-1, DRAW-15a
b: engine/crowd-core/src/lib.rs: the bullet step uses the new grid plus the static layer; add cc_bullet_redirect; the hit buffer is overflow-safe. writeBullets switches to the crowd-core rows. | f: engine/crowd-core/src/{lib.rs,tests.rs}; src/core/crowdCore/{crowd_core.wasm,loader.js,coreFreeFlight.js}; src/core/{bullets.js,physics.js}; src/systems/{weapons.js,combat.js,shieldPylons.js}; src/save/saveSystem.js; test/bullets-core.test.mjs | x: none | g: The planned worst fight (about 2,000 bullets) runs as a tight loop in the core. | c: cargo test --manifest-path engine/crowd-core/Cargo.toml; node --test test/bullets-core.test.mjs.

**SIM-9b** — SIM W11 M · sim · deps: SIM-9a
b: Move the 19 sim files that read the projectiles lane or type 'projectile' (countermeasures, fields, shieldPylons, bombs, killReplay and the rest) to the bullets API. | f: src/systems/{countermeasures.js,fields.js,bombs.js,killReplay.js}; src/combat/{stuntProjectileEvidence.js,attackHit.js}; src/core/bullets.js | x: projectile-lane reads in sim systems | g: Point defence, dodging and field bending react to the same bullets. | c: git grep for 'projectiles' and type === 'projectile' in src/systems is empty.

**SIM-9c** — SIM W11 M · nosim · deps: SIM-9b
b: Delete index.projectiles and the projectiles lane in entityQuery, plus the projectile branches in physics sync, integrate and sweepProjectiles. | f: src/core/{projectileFlight.js,physics.js,coreSystem.js,entityQuery.js}; engine/crowd-core/src/lib.rs; src/core/crowdCore/loader.js | x: src/core/projectileFlight.js; projectile entity type paths; cc_fly_batch | g: One bullet path, so a shot behaves the same everywhere. | c: git grep for core/projectileFlight.js or cc_fly_batch in src returns nothing.

**HAND-17** — SIM W11 S · nosim · deps: HAND-13, HAND-16
b: Extend scripts/check-one-world-clock.mjs so presentedS can come only from worldFrame.js; add the no-wait and no-write rules. This freezes entity views only; the domain-root freeze is U-3. | f: scripts/check-one-world-clock.mjs; scripts/engine/inventory.mjs; package.json | x: none | g: The freeze, the blip and the many-clocks feel cannot quietly return. | c: npm run -s check:one-clock; inventory.mjs --check.

**AI-19** — SIM W11 L · sim · deps: AI-17, external: ship transforms in the crowd core (TARGET §5 step 3; no plan builds it)
b: engine/crowd-core/src/steer.rs runs cc_steer(count) per ship row, reading the goal and flight-profile columns. | f: engine/crowd-core/src/{steer.rs,lib.rs,tests.rs}; src/core/crowdCore/{crowd_core.wasm,loader.js}; src/ai/brain/{motor.js,contextSteering.js,worldFacts.js,agentTable.js,goalPort.js} | x: JS context steering and control law in src/ai/brain/motor.js and contextSteering.js; the promoted JS ship grid in worldFacts.js | g: Steering for 60 ships costs a fraction of a millisecond. | c: cargo test (steer fixtures: separation holds, TTC brake stops short).

**DRAW-16** — RENDER W11 M · nosim · deps: DRAW-15a
b: Delete the files in x and their tests. Absorbs:
- LOAD-9b: every Swarm, title, menu and Foundry warm.
- LOAD-10b: Adventure opening admission, sector prewarm and sector-entry preload.
- LOAD-13a: draw-time residency holds and distance residency.
- LOAD-13b: paced in-flight compile and pipeline readiness.
- LOAD-13c: precompile salvos, startup GPU residency, shadow-depth admission and the program-binary cache.
- LOAD-13d: the residency service, stripped out of renderer.js.
- LOAD-14: level set ownership replaces assetResidency's LRU, sector rotation, governor and CPU detach.

f: src/render/{vfx.js,bodyAdmissionFamilies.js,flightReadySet.js,openingLoadPolicy.js,openingAdmission.js,openingGpuAdmission.js,openingSubmissionPlan.js,saveEnvelopeSectorWarm.js,nextContactWarm.js,openingSkyPrepare.js,assetLoader.js,precompile.js,residencyManager.js,liveGeometryAdmission.js,latePipelineAdmission.js,textureReadiness.js,asyncAdmission.js,authoredAdmissionPolicy.js,tabletopPolicy.js,pipelineReadiness.js,compilePresentSlice.js,frameTasks.js,pipelineAutoFlushPolicy.js,admissionSliceBudget.js,appearanceAdmissionReceipt.js,liveSceneCook.js,gpuQueuePace.js,startupPacing.js,decodeTaskBudget.js,startupGpuResidency.js,shadowDepthAdmission.js,programBinaryCache.js,canvasTextureStore.js,shaderLinkReporter.js,rigidBatchShadowGate.js,dynamicLightPool.js,spaceBackground.js,canonicalMaterials.js,contextResourceLifecycle.js,assetResidency.js,resourceGovernor.js,packageCpuDetach.js,textureBank.js,imageSourceDedupe.js,renderPackageLoader.js}; index.html; package.json; test/; test/{swarm-deferred-warm.test.mjs,level-loader.test.mjs}; src/render/runtime/{openingAdmissionPlanning.js,sectorPrewarmPopulation.js,sectorBoundaryLifecycle.js,residencyAdmissionQueries.js,shadowDepthStage.js}; src/render/level/{levelResidency.js,levelLoader.js}

x: src/render/{assetResidency.js,asyncAdmission.js,authoredAdmissionPolicy.js,flightReadySet.js,latePipelineAdmission.js,liveGeometryAdmission.js,openingAdmission.js,openingGpuAdmission.js,pipelineReadiness.js,pipelineAutoFlushPolicy.js,compilePipelinesSafely.js,shadowDepthAdmission.js,startupGpuResidency.js,textureReadiness.js,admissionSliceBudget.js,appearanceAdmissionReceipt.js,bodyAdmissionFamilies.js,nextContactWarm.js,saveEnvelopeSectorWarm.js,precompile.js,compilePresentSlice.js,gpuQueuePace.js,packageCpuDetach.js,rigidOpaqueBatch.js,rigidOpaqueBatchPolicy.js,rigidBatchShadowGate.js,opaqueMaterialBatch.js,materialBatchKey.js,batchedInstanceRenderer.js,instanceChunkSubmitPolicy.js,compiledWorldDrawCommands.js,opaqueStateSort.js,asteroidInstancePool.js,creditChipBatch.js,pooledPresentationMarks.js,rendererPoolProducer.js,openFaunaBatch2Geometry.js,staticChildMatrices.js,bloom.js,shadowPresentCadence.js,shadowCasterPolicy.js,shadowReceiverTally.js,contactShadowReceivers.js,lod.js,hlod.js,wholeShipLodPolicy.js,entityViewSyncBand.js,entityMeshVisibility.js,visualCullRadius.js,particleShards.js,engineTrailSurfaces.js,particlePriorityIndex.js,openingLoadPolicy.js,openingSubmissionPlan.js,openingSkyPrepare.js,residencyManager.js,leanDrawProof.js,liveSceneCook.js,startupPacing.js,programBinaryCache.js,resourceGovernor.js}; src/render/runtime/{openingAdmissionPlanning.js,residencyAdmissionQueries.js,sectorPrewarmPopulation.js,shadowDepthStage.js,sectorBoundaryLifecycle.js}; src/render/weapons/{energyBoltPool.js,ribbonPool.js}; src/render/forceLanguage/{weaponDischargePool.js,emergentPrimitivePools.js,sweptSurfaceBatch.js}; src/render/post/spaceRenderGraph.js; src/render/nocturne/shadows.js; src/render/vfx/{quarksSystem.js,gpuParticlePool.js}; src/render/thruster/thrusterAllocator.js; src/render/thruster/systems/{overflowRibbonJets.js,familyFleet.js,continuousPlume.js}; three.quarks (package.json, index.html); test/swarm-deferred-warm.test.mjs; assetLoader.prepareSectorEntry/preloadAuthoredParts; precompile.settleOpeningCompositionTail; tabletopPolicy residency radii; decodeTaskBudget forced-frame spend; shaderLinkReporter first-use guard; every remaining exemplar precompile/prewarm builder; textureBank sector pinning; assetLoader runtime registry/lease machinery; the lod.js sibling-package swap

g: About 70 files of stall-hiding and batching machinery are gone, so nothing can hold a draw. | c: inventory.mjs --check and node --test test/frame-*.test.mjs.

**DRAW-17** — RENDER W11 M · nosim · deps: DRAW-16
b: Update index.html (the import map and modulepreloads at 142 and 1719) and the build-bundle aliases to npm three; move the builders to scripts/cook/lib; architecture lint becomes blocking. Absorbs:
- ASSET-9B: name-based material resolution and the runtime rescue layers.
- The runtime halves of ASSET-11 (hull hardware), ASSET-12A (code-built crowd looks) and ASSET-12B (wrecks, code-built ships and the load-time static merge).

f: index.html; scripts/build-bundle.mjs; package.json; src/render/frame/; scripts/cook/lib/; test/frame-architecture.test.mjs; src/render/{partsLibrary.js,visualFactory.js,authoredMaterialProfiles.js,illustratedSurface.js}; src/render/thruster/retroSkinSeat.js; src/render/instanceLayer/leanBodies.js

x: vendor/{three.module.js,three.core.js}; vendor/addons/; src/render/GLTFLoader.js (if present); src/render/visualFactory.js, partsLibrary.js and canvasTextureStore.js (moved to scripts/cook/lib); src/render/{canonicalMaterials.js,programCanon.js,materialClone.js,sharedMaterialRoles.js,materialAbi.js,glInstrumentation.js,bufferResizeDiagnostic.js,industrialMaterialFamilies.js}; partsLibrary name resolution (isMaplessSharedHullName, isTexturedSharedHullName, hullDecalToken, findCanonicalTexturedHullMaterial, resolveCanonicalHullMaterial, reconcileMaplessHullMaterialAliases, applyFittedDriveGlow, poolSwarmRetroHardware, syncHostileRetroIdleHotPool); runtime seatEngineOnHull, addDecalShell and engineGlow; the runtime drone, pickup, payload, mine and vectormine builders; src/render/instanceLayer/bodyArchetypes.js; the exemplar build path in leanBodies.js; optimizeStaticBatches, optimizeStaticBatchesForRoot, isBatchCandidate and mergeMeshGeometries; runtime builders of the cooked wreck and ship looks

g: A stock engine the game can upgrade, and tests run the same three.js the game does. | c: npm run build succeeds with no vendor three; frame-architecture test.

**ASSET-6** — ASSETS W11 S · nosim · deps: DRAW-15a, ASSET-5
b: After DRAW-15a, delete the sibling *_lod1/*_lod2 packages and the whole-ship LOD rows. The cook already writes meshopt LODs inside each package; the runtime wholeShipLodPolicy.js and the lod.js swap go in DRAW-16. | f: assets/ships/**/*_lod1.glb; assets/ships/**/*_lod2.glb; assets/ships/parts/parts_manifest.json; scripts/cook/ | x: sibling *_lod1/*_lod2 packages; whole-ship LOD rows in the parts manifest | g: Ships change detail inside one model instead of swapping files mid-fight. | c: node --test test/render-package-loader.test.mjs; asset-budgets.

**ASSET-9A** — ASSETS W11 S · nosim · deps: DRAW-17
b: Strip the v1 material slots and baked images from cooked packages; the cook writes v2 only. The palette contract already lives in DRAW-2/ASSET-8, and the runtime readers went in DRAW-17. | f: scripts/cook/cook.mjs; scripts/lib/renderPackageStorage.mjs; cooked packages | x: v1 material slots and baked images in packages | g: An enemy hull is 1–2 draws instead of 10–22, and downloads shrink. | c: surfacePalette tests (row packing, livery offset); asset-budgets.

**LVL-15** — CONTENT W11 L · sim · deps: LVL-13
b: Convert each listed system: its sector guard goes, its anchor and sector constants become scene params, and its lifecycle is tied to the level. | f: src/systems/{heliosClaimOpening.js,heliosCuttingCourtesy.js,heliosCuttingTow.js,heliosSharedCut.js,lamplighter.js,anvilWork.js,kilnback.js,runawayKilnRuntime.js,bellhop.js,mop.js,receipt.js,tallyho.js,tallyThree.js,tethysTallyPassage.js,latchNineService.js,latchNineTender.js,rookBooth.js,rookReceivingBrake.js,bouncer.js,docket.js,rubric.js}; src/core/registry.js; src/levels/adventure/sector_helios_prime/scenes.json; src/levels/adventure/sector_tethys_junction/scenes.json; src/save/migrations.js | x: registry entries and sector guards of the listed systems | g: Same characters and scenes in Helios and Tethys. | c: behaviour-lock check: digests close, the lead re-records.

**LVL-16** — CONTENT W11 L · sim · deps: LVL-15
b: The same conversion as LVL-15: remove the guards, move constants to params, and tie the lifecycle to the level. | f: src/systems/{ceresAnchorWinching.js,ceresNinthMouth.js,ceresWorkfleet.js,ceresWorkfleetStagecraft.js,furnaceIntake.js,pallasWorkLoop.js,holdfast.js,gravedigger.js,quill.js,ravel.js,redKite.js,ruckus.js,ruud.js,sableVenn.js,secondRinse.js,slateColumn.js,shepherd12.js,towlineTable.js,tare.js,varianceAdjustmentBerth.js}; src/systems/encounterDirector.js (ninth-mouth seam); src/core/registry.js; src/levels/adventure/*/scenes.json; src/save/migrations.js | x: registry entries and sector guards of the listed systems | g: Same set pieces in Ceres, Vesta and Pallas. | c: behaviour-lock check: digests close, the lead re-records.

**LVL-17** — CONTENT W11 L · sim · deps: LVL-16
b: Convert the listed systems as in LVL-15. For the generic systems, add each needed field to the schema and the sector files, and replace sector-literal branches with level reads. | f: src/systems/{theBolus.js,ilexArk.js,kesslerDeckDamping.js,kesslerScale.js,lanternWardWork.js,lastShift.js,memorialThief.js,morrow.js,mothlight.js,nestVisit.js,solstice.js,special500CollectiveHours.js,struckBellRuntime.js,sweepWindowRuntime.js,vesper.js,wexTicket.js,workingBattlefieldRuntime.js,choirReliefBerth.js,gateThreeWeir.js,heistFacilities.js,bracket.js,borrowedVoice.js,seedCharter.js,traffic.js,story.js,economy.js,faction_frontier.js,faction_meridian.js,faction_understory.js,faction_verge.js,alienEcology.js,asteroidSites.js,aftermathWrecks.js,bandRadio.js,scenarioRuntime.js,npcJobsRuntime.js,planetRuntime.js}; src/core/registry.js; src/levels/kit/level.schema.json; src/levels/adventure/*/level.json; src/save/migrations.js | x: registry entries of the listed place-bound systems; sector-literal behaviour switches in generic systems | g: The whole world's set pieces are content. | c: behaviour-lock check (the lead re-records adv-*).

**POP-13b** — CONTENT W11 L · nosim · deps: LVL-17
b: Convert src/missions (furnaceWorksite, mawWorksite, slateCoreWorksite, spineBreakWorksite, weighingWorksite, starterWorkday and the rest), world and features to read placements from level data. | f: src/missions/*.js; src/world/*.js; src/features/*/; src/data/levels/*.js; test/levels-no-hardcoded-sectors.test.mjs | x: sector-id and anchor literals in missions/world/features; the test's pending list | g: Nothing changes in play. A worksite, crew or feature can be placed in any sector. | c: node --test test/levels-no-hardcoded-sectors.test.mjs with an empty pending list.

**LVL-12** — CONTENT W11 M · nosim · deps: LVL-11
b: Write a one-shot codemod, scripts/levels/codemod-sector-imports.mjs, using the existing @babel/parser and @babel/traverse; callers move to levelById. | f: scripts/levels/codemod-sector-imports.mjs (created then deleted); src/data/sectors.js; src/core/atlasIndex.js; importers of src/data/sectors.js (codemod) | x: SECTORS / SECTOR_BY_ID / CORE_SECTORS exports | g: Nothing visible. Sector data cannot drift back into JS tables. | c: behaviour-lock check (exact).

**LVL-18** — CONTENT W11 L · nosim · deps: LVL-9, LVL-14, LVL-17
b: Write src/levels/kit/manifest.js, keeping today's entry shape (family|id), and rebase LOAD-5's manifest v1 onto level assets. Absorbs POP-11: one content manifest from the level packages, and the director refuses anything the manifest does not name. | f: src/levels/kit/manifest.js; src/render/level/levelManifest.js; src/render/sectorArchetypeBank.js; src/runtime/sectorCastManifest.js; src/levels/adventure/*/level.json; src/world/population/spawnService.js; test/{level-manifest-closure.test.mjs,content-manifest.test.mjs} | x: src/runtime/sectorCastManifest.js; adventureEnemyPoolForSector + ADVENTURE_* pools; the own-lane exemption for arena-prop/arena-set/debris | g: Ships, props and rooms are loaded before a level opens. | c: node --test test/level-manifest-closure.test.mjs.

**LVL-19** — CONTENT W11 M · nosim · deps: LVL-18
b: Add @resvg/resvg-js. Add boot {kind:'level', levelId, wave?} to behaviour-lock's bootRun, world-stills.mjs and world-stills/host.mjs; add level.mjs plan. | f: package.json; scripts/levels/{level.mjs,plan-render.mjs}; scripts/engine/{behaviour-lock.mjs,world-stills.mjs}; scripts/engine/world-stills/host.mjs; src/contracts/contentFactory.js; scripts/{content-factory-validate.mjs,content-factory-lint.mjs,content-factory-preview.mjs,content-factory-estimate.mjs,content-factory-simulate.mjs,content-factory-dashboard.mjs,check-crucible-content.mjs}; src/data/{contentFactoryExamples.js,waveRecipeSimulator.js}; test/{level-kit.test.mjs,content-factory.test.mjs} | x: the content-factory scripts, examples, simulator, npm scripts and test/content-factory.test.mjs (folded into level-kit) | g: Better levels sooner: a designer sees a room's layout and rounds without booting. | c: node scripts/levels/level.mjs plan the_hive (open the PNG).

**POP-14** — CONTENT W11 M · nosim · deps: LVL-18, POP-13b
b: scripts/level/new-level.mjs <id> --mood=harbour|working|lawless|hollow --near=<sectorId> writes a new level package from a mood template; headless census. | f: scripts/level/new-level.mjs; src/data/levels/schema.js; src/data/sectors.js; test/levels.test.mjs | x: none | g: The owner can start making new levels: pick a mood, place it, play it. | c: the test scaffolds a throwaway level, validates it and passes the census.

### W12
**DRAW-18** — VM2 W12 L · nosim · gpu · deps: DRAW-17
b: src/render/frame/renderWorker.js is the worker entry, with its own requestAnimationFrame; renderHost and cameraShare connect it over OffscreenCanvas. | f: src/render/frame/{renderWorker.js,renderHost.js,cameraShare.js,frameRenderer.js,picking.js}; src/runtime/presentationRegistry.js; src/core/registry.js; scripts/build-bundle.mjs; test/frame-render-worker.test.mjs | x: the in-thread frame renderer registration path | g: The HUD and menus stop stealing frame time from the world. | c: node --test test/frame-render-worker.test.mjs; a T4 frame-time capture.

**LVL-20** — VM1 W12 M · nosim · gpu · deps: LVL-19
b: server.js gets the SSE endpoint and the watcher, in dev mode only; add src/levels/dev/levelReloadClient.js; ?level=<id>[&wave=N] boots straight in. | f: server.js; src/levels/dev/levelReloadClient.js; src/main.js; src/core/simLaneMain.js; src/levels/kit/levelHost.js; src/render/frame/frameRenderer.js (level reload seam); scripts/build-bundle.mjs | x: none | g: Levels get made and polished much faster: edit, save and see it live. | c: the lead boots once with the Dev launcher at ?level=the_hive&wave=5, edits the file, and watches it reload.

**ASSET-15** — ASSETS W12 L · nosim · deps: ASSET-7, ASSET-13, DRAW-17
b: Write src/render/packIndex.js and the pack writer in scripts/cook/stages/write.mjs; move every hand-written reference to ids. The src/render files are taken under lock after DRAW-17. | f: src/render/{packIndex.js,assetLoader.js,sectorArchetypeBank.js}; scripts/cook/stages/write.mjs; src/data/{wreckAftermathDressing.js,everydaySpaceKitDressing.js,occupationalTrafficCraft.js,wholeShipVisualIdentity.js}; src/ui/asteroid/worksPartLoader.js; src/response/mercyService/models.js; test/no-asset-urls.test.mjs | x: src/render/renderPackageManifest.js; assetLoader.js renderPackagePilotForSourceUrl and assertSourceRouteAdmitted; assets/ships/render-packages/{pilots.json,flight-static-v3.json} | g: Each mode and sector knows exactly what it needs before play. | c: node --test test/no-asset-urls.test.mjs.

**ASSET-16** — ASSETS W12 M · nosim · deps: ASSET-15, ASSET-10, DRAW-17
b: In renderPackageLoader.js, fetchVerifiedRenderBytes becomes a single force-cache fetch with a byte-length check; packages are content-addressed. | f: src/render/{renderPackageLoader.js,runtimeWorkers.js}; scripts/lib/releasePackaging.mjs; scripts/cook/stages/write.mjs; scripts/check-asset-reachability.mjs | x: src/render/{renderPackageDigest.js,renderPackageDigestWorker.js}; SHA-256 verification in renderPackageLoader.js; assets/ships/release/parts/; assets/ships/release/release_manifest.json; scripts/check-release-manifest-pins.mjs | g: Faster boots: the game stops hashing about 125 MB of models every launch. | c: node --test test/render-package-loader.test.mjs.

**ASSET-17** — ASSETS W12 S · nosim · deps: ASSET-16
b: Delete the listed scripts. Point package.json check:art, check:bundle, check:render-package-* and check:station-hlod at the cook's validate and budget stages. | f: package.json; tools/blender/forge/FORGE.md; docs/visual-assets/README.md | x: scripts/texture-*.mjs (32); scripts/{check-render-package-pilots.mjs,check-render-package-encoding.mjs,check-render-package-equivalence.mjs,check-render-package-instance-plan.mjs,audit-render-package-freshness.mjs,check-sg04-release-assets.mjs,audit-gltf-assets.mjs} | g: Nothing directly; old tools stop quietly rebuilding assets the wrong way. | c: npm run check:art and npm run check:bundle pass.