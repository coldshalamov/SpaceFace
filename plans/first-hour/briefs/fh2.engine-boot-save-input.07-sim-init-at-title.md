# fh2-engine-boot-save-input-07-sim-init-at-title: The simulation is fully initialised under the title, so Launch only waits on the run itself

- **Player gets:** Press Launch and the only thing left to prepare is your run; the world, tables and settings were ready while you read the title.
- **Feel / skill / environment:** Feel: Launch answers at once. Skill: none. Environment: none.
- **Design call:**
- rebuild.D-boot critic defect 4: the init payload does not depend on the game graph. The init seed is the wall clock (`main.js` near 139); the run's seed and loadout ride `newGameBoot` (near 1072); settings exist at the title and title edits are already replayed (`titleEntry.js` 173-176); the pose table, render table and shared-memory arena are plain allocations (`simLaneMain.js` 3921-3975).
- `simWorkerChannel` builds the whole init payload at title frame 0 (tables, arena, storage keys, settings, census bytes, the 47-A contract) and posts `init` right after `prepare`. `createSimLaneRuntime` adopts the tables instead of allocating them.
- Census: today `main.js` awaits `loadModelTruthCensus` (lines 126-127, `runtimeDataReady`) and forwards the bytes through `takeModelTruthCensusBytes` (`simLaneMain.js` 3951) on the critical path. The channel now fetches `src/data/modelTruthCensus.json` itself at frame 0 and transfers the buffer in `init`; `main.js` still loads its own copy for the render side but nothing awaits it before init. The main-side forward (`takeModelTruthCensusBytes` use in `simLaneMain.js`) is deleted.
- `newGameBoot` gets its own mark `sf:boot:new-game-boot`: that is the real per-run work and today it hides inside the join. The loading card waits only on that mark plus the render legs. Settings changed on the title after init are replayed through the existing title-edit replay; no new path. Deterministic sim is untouched (`check:sim` exact).
- **Build:**
1. Move table and arena allocation and the storage-key collect out of `createSimLaneRuntime` into the channel.
2. Move the census fetch into the channel and delete the main-side forward.
3. Write the `sf:boot:new-game-boot` mark around the existing rpc.
4. Tests in `test/sim-init-at-title.test.mjs`: init is built with no game graph imported; init carries census bytes when `main.js`'s own load has not resolved; a settings edit between init and Launch reaches the worker once.
- **Files:** src/runtime/simWorkerChannel.js, src/core/simLaneMain.js, src/main.js, test/sim-init-at-title.test.mjs (new). **Lane:** sim
- **Deletes:** The post-load allocation of tables and arena; the main-side census forward on the critical path.
- **Done means on:** Every launch.
- **Check:** `node --test test/sim-init-at-title.test.mjs test/sim-worker-channel.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-06-sim-channel-frame0
- **Wave:** 2
