# D-FH2-SEAT-30 — BATCH: Continue and the title Load list appear at once after every save or autosave, even with a big old save folder

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (1 job; write the receipt at minute 0 and update the row as the job lands; commit the job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: plan job fh2-engine-boot-save-input-31-save-index-patch-on-write (brief: plans/first-hour/briefs/fh2.engine-boot-save-input.31-save-index-patch-on-write.md; entry in .devshots/director/pipeline/fh2-jobs.json).

Changes: one job below, built by its own subagent, refuted by a fresh one, and committed with its [fh2:fh2-engine-boot-save-input-31-save-index-patch-on-write] tag.
Number: the job LANDED or REVERTED with the refuter's reason; `test/save-index-patch.test.mjs` and the existing slot-index tests pass at HEAD plus the job through own-tree. `npm run -s check:sim:quick` is not needed (no simulation file: the job touches only src/save and test).

Budget: 60 minutes.

## Job 1 — fh2-engine-boot-save-input-31-save-index-patch-on-write: a save patches the slot-card cache instead of forcing a full rescan
Files: src/save/saveSystem.js, src/save/saveStoreGeneration.js (only if a small export is needed; likely untouched), test/save-index-patch.test.mjs (new).

Today (re-find every anchor with `git grep -n`; these are snapshots): every write bumps `saveStoreGeneration`, so the next `listSlotsIndexCards()` / `_slotIndexWithFallback()` misses `_slotIndexCache` (sig `'gen:' + _saveStoreGeneration`) and `_slotStoreSignature()` (saveSystem.js ~2785) walks every `sf.save.*` and `sf.recovery.*` key, reads each blob and hashes it. `deleteSlot` (~3725) already avoids this: it splices `_slotIndexCache.merged` and re-stamps `sig: 'gen:' + _saveStoreGeneration`. The write path does not.

The change, following the `deleteSlot` pattern:
1. In `_writeSlot` (~2215), read `const genBefore = _saveStoreGeneration;` at the very start of the synchronous write and `const genAfter = _saveStoreGeneration;` right after `_updateIndex` returns (~2430). Return both on the ok result next to `mirrorPatch` as `indexPatch: { genBefore, genAfter }`. (The write body is synchronous, so cache.sig === 'gen:'+genBefore proves the only moves since were this write's own.)
2. In `_publishSaveResult` (~2540), inside `if (write && write.ok)` before the durability promise, call a new helper `this._patchSlotIndexCache(slot, write)`. The helper:
   - returns without doing anything unless `write.indexPatch`, `typeof write.mirrorPatch?.[INDEX_KEY] === 'string'`, `this._slotIndexCache` exists with `typeof cache.merged === 'object'` and `cache.sig === 'gen:' + write.indexPatch.genBefore`, and `_saveStoreGeneration === write.indexPatch.genAfter` (anything else moved the store: leave the cache stale so the next list rescans, the generation walk stays the authority for another tab, an import or any external writer);
   - parses `write.mirrorPatch[INDEX_KEY]` inside try/catch (the index is small cards, not blobs) and takes `idx[slot]`; if absent, return;
   - builds the public card: `{ ...idx[slot] }` with `_blobHash`, `_recoveryBlobHash`, `_recoveryCard` deleted (same stripping `_slotIndexWithFallback` does ~2868-2878);
   - recovery copy: if `write.mirrorPatch[RECOVERY_PREFIX + slot]` is a string and `idx[slot]._recoveryCard` exists, keep the primary card as the merged entry (the primary is valid) exactly as the full merge does for a slot whose primary scanned fine; if it is `null` (tombstone) nothing extra. Read `_scanRecoverySlots` (~3428) and `mergeSlotIndexes` before writing this so the patched card equals what a rescan would publish; the test below compares them;
   - older autosave history (`OLDER_AUTOSAVE_KEY` in the patch) has no card of its own for the primary slot: do not add one; if slot is `AUTOSAVE_SLOT` and a rescan would publish the older autosave as a recovery card, leave that path to the rescan by returning without patching in that one case (name the case in a comment);
   - sets `this._slotIndexCache = { sig: 'gen:' + _saveStoreGeneration, merged: { ...cache.merged, [slot]: card }, authoritative: cache.authoritative }`.
3. The failure branches in `_publishSaveResult` that call `bumpSaveStoreGeneration(null)` after a failed local commit (~2580, 2604, 2618) already move the generation, so the patched stamp goes stale there on its own. That is correct; do not touch them.
4. Every caller of `_writeSlot` already reaches `_publishSaveResult` (~1889, ~1993, ~2206); `git grep -n "_writeSlot(" -- src` and confirm no caller skips it. The retry write inside `_publishSaveResult` (~2606) does not patch; it bumps the generation, which forces the safe rescan.

Test (new file `test/save-index-patch.test.mjs`, style of test/save-slot-discovery.test.mjs: fake `localStorage` map, `save` from src/save/saveSystem.js, `currentEnvelope()` helper):
- save to a slot, call `listSlotsIndexCards()` once so the cache is warm, save the same slot again, wrap `localStorage.getItem` in a counting spy, call `listSlotsIndexCards()` and `save._slotIndexWithFallback()`: the spy reads zero `sf.save.*` / recovery blobs and the card equals the one a forced rescan (reset `save._slotIndexCache = null`, call again) publishes (compare with `assert.deepEqual`);
- an external write (`localStorage.setItem('sf.save.other', blob)` straight on the fake store) bumps the generation: the next list rescans once (spy count > 0) and shows the new slot;
- the title Load enabled state: after the write, in the same tick, `mainMenuScreen`'s slot read (src/ui/screens/mainMenu.js ~262 `normalizeSlots(sys.listSlotsIndexCards())`) lists the written slot as occupied;
- a failed write (`write.ok === false`) leaves the cache untouched.
Run the existing `test/save-slot-discovery.test.mjs` and `test/m6-corrupt-save-recovery.test.mjs` too.

Checks:
- `node scripts/test-kit/own-tree.mjs --own=src/save/saveSystem.js,src/save/saveStoreGeneration.js,test/save-index-patch.test.mjs -- node --test test/save-index-patch.test.mjs test/save-slot-discovery.test.mjs test/m6-corrupt-save-recovery.test.mjs`
- `git grep -ln "_slotIndexCache" -- test` and run every test it names the same way (up to 4 more).
- `node --check src/save/saveSystem.js`.

Deletes: the full rescan after every successful write (the code that makes it needed is not deleted; the cache hit now skips it). Grep for leftovers: no comment in src/save names "rescan after every write".

Rules this job carries: a new helper names its caller (`_publishSaveResult`) and a test that fires it; never add a flag or switch; a behaviour change an existing test pins updates that test in the same commit; never edit design/program/engine/replays.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF (src/save/saveSystem.js is LF today). Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:fh2-engine-boot-save-input-31-save-index-patch-on-write]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside the job's files.
