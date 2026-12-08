# D-WASTE-08 — BATCH: one dying ship or rock no longer pays the slow per-lane removal, and the worker stops serialising the time-effects state every turn

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: waste register #38 (design/program/waste/01-core-sim-matter-world.md, C1), #40 (design/program/waste/01-core-sim-matter-world.md, time-effects key). #39 (C3, stampNearWorkBudget) is dropped, see the end.

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag. Simulation results stay identical.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Budget: 60 minutes.

## Job 1 — waste-single-corpse-batch-path: removing one body uses the same single-pass removal as removing many (riskiest, do first)
Files: src/core/coreSystem.js, test/waste-single-corpse-batch-path.test.mjs (new)
- Today `_removeEntityAtIndex` (src/core/coreSystem.js:810-840) is a second full copy of the per-corpse bookkeeping, and calls `removeEntityIndex` (:1616), which pays one `indexOf` + `splice` per lane bucket (`removeFromIndexArray`, :1733). The batch twin `_removeEntitiesAtIndices` (:845-891) with `removeEntitiesFromIndex` (:2005) already does the identical bookkeeping with one filter per bucket and is already what runs when 2+ corpses die in a tick (:1043). Callers of the single path: `removeEntity` (:534, immediate removal) and `lifetimeSweep` (:1042, exactly one corpse).
- Change: make `_removeEntityAtIndex(i, state, opts)` a thin wrapper over the batch method and delete its body:
  ```js
  _removeEntityAtIndex(i, state, opts) {
    const list = state.entityList;
    if (!list || !list[i]) return false;
    const one = this._singleCorpseScratch || (this._singleCorpseScratch = [0]);
    one[0] = i;
    return this._removeEntitiesAtIndices(one, state, opts) === 1;
  },
  ```
  In `_removeEntitiesAtIndices` (:845) change the dedupe guard to skip the `new Set` copy for a single index: `if (indices.length > 1 && !(opts && opts.sortedUniqueDesc === true)) { ... }`. A one-element scratch is already unique and sorted.
- Then delete the now-unused `removeEntityIndex` function (:1616 to its closing brace at ~:1698) and the helpers only it used. Run `git grep -n "removeEntityIndex\|removeFromIndexArray\|removeTypedLaneMembership\|unindexSlotMember" -- src test docs` and delete each helper that has no remaining caller (`removeFromIndexArray` and `removeTypedLaneMembership` may still be called by other code: keep any that are). Before deleting, diff the tail of `removeEntityIndex` (:1640-1698: machines, flavorCarriers, worldSiteRoots, worldSite buckets, capitalBossCast, activity slot ids, sector key, worldRecordId counts and the worldRecordId remap scan, `spatialStaticVersion`, `physicsStaticVersion`, `index.version++`, `classifiableVersion`) against the tail of `removeEntitiesFromIndex` (:2005 to its end): if the batch tail is missing any step, add that step to the batch tail with the same arithmetic, because the single path must lose nothing. In particular confirm the batch keeps the `byWorldRecordId` survivor remap and the `version`/`classifiableVersion` bumps.
- Keep `clearRecycledEntityPointersBatch` (:172): with one recycled id it already calls `clearRecycledEntityPointers`, so pointer clearing is unchanged.
- Test: new test/waste-single-corpse-batch-path.test.mjs using `createSimulation({ seed: 6, systems: [] })` as test/classify-prune-sweep.test.mjs:156-175 does. Spawn a ship, an asteroid and a projectile; for each call `sim.helpers.removeEntity(id, { immediate: true, reason: 'test' })` and assert: the id is out of `state.entities`, `entityList` and every lane in `state.entityIndex` (`ships`, `shipLike`, `asteroids`, `projectiles`, `collidables`); `state.entityIndex.version` rose by exactly 1; `freeIds` holds the id; the queued `entity:destroyed` carries `reason: 'test'` and the entity ref; the last list member took the freed slot (swap-pop); a holder with `ownerId` and `data.combat.targetId` pointing at the removed id gets both nulled. Add one case where lifetimeSweep removes exactly one dead body (set `alive = false`, step once) and assert the same index state.
Checks: `node scripts/test-kit/own-tree.mjs --own=src/core/coreSystem.js,test/waste-single-corpse-batch-path.test.mjs -- node --test test/waste-single-corpse-batch-path.test.mjs test/classify-prune-sweep.test.mjs test/sf-279-entity-id-recycle.test.mjs test/d134-recycled-pointers.test.mjs test/entity-lifecycle-residency-recycle.test.mjs`; `node scripts/test-kit/own-tree.mjs --own=src/core/coreSystem.js -- node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

## Job 2 — waste-time-effects-key: the worker no longer serialises the whole time-effects state each turn to see if it changed
Files: src/core/leanTurnPublish.js, test/lean-transport-worker.test.mjs
- Today src/core/leanTurnPublish.js:226-234 builds `key = `${msg.lifecycleGeneration}|${JSON.stringify(reply.timeEffectsSnapshot)}`` on every worker turn. The snapshot is the frozen object from src/core/timeEffects.js:290 `{ generation, revision, requests }`, and `revision` is bumped (`++revision`, :290) on every local publish, so generation plus revision already identifies its content.
- Replace the key lines with:
  ```js
  const snap = reply.timeEffectsSnapshot;
  let key = null;
  if (snap === null) key = `${msg.lifecycleGeneration}|null`;
  else if (snap && Number.isSafeInteger(snap.generation) && Number.isSafeInteger(snap.revision)) {
    key = `${msg.lifecycleGeneration}|${snap.generation}|${snap.revision}`;
  }
  ```
  and keep the existing `if (key === null || key !== memory.timeEffectsKey)` send logic and the `memory.timeEffectsKey = key` write unchanged, so a snapshot with no usable revision is sent every time (same as the old stringify-failure path, never skipped). Delete the `try/catch` and `JSON.stringify` there.
- Test, in test/lean-transport-worker.test.mjs (the 'unchanged time effects are not repeated' test at ~:360-385): add `revision: 1` to `base.timeEffectsSnapshot`, and give the changed snapshot `revision: 2`. Add cases in the same test: same generation and revision with a different `requests` object is not resent (pins that revision is the content key); a bumped revision is resent; a snapshot with no revision is resent every turn; `null` is sent once then not repeated. Spy `JSON.stringify` (wrap it with a counter around the calls) and assert it was not called with the snapshot.
- Check consumers before finishing: `git grep -n "lastTimeEffectsKey\|timeEffectsKey" -- src test` (src/core/wholeSimBrowserWorker.js:360-369 only stores the string) and fix any other test that seeds a revision-less snapshot and expects change detection.
Checks: `node scripts/test-kit/own-tree.mjs --own=src/core/leanTurnPublish.js,test/lean-transport-worker.test.mjs -- node --test test/lean-transport-worker.test.mjs`; `node scripts/test-kit/own-tree.mjs --own=src/core/leanTurnPublish.js -- node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.

Dropped from this packet: #39 stampNearWorkBudget (src/core/activityScheduler.js:205-245). The existing near list (`runtime.nearIds`, src/world/activityRuntime.js:832) is in classification order and holds every near entity, not ships in `entityIndex.shipLike` order; the budget's rotating start walks shipLike order and also grants ships that carry no activity stamp (`tier &&` at :233). Stamping from nearIds would change which 16 civilians think each tick, so results would not stay identical. An exact version needs a new id-to-shipLike-position structure, which is its own design call.

Rules every job carries: a delete greps for leftovers (imports, tests, docs that name it); a new event or flag names its consumer and a test that fires it; a behaviour change that a test pins updates that test in the same commit; never `git add` a path that is not the job's.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside each job's files.
