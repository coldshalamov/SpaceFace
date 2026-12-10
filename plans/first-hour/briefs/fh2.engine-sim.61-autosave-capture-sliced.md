# fh2-engine-sim-61: An autosave in flight no longer stops the world for the length of the capture

- **Player gets:** An autosave mid-fight or mid-mining is invisible: no frozen frame every few minutes, and the default interval returns to two minutes so a crash costs less.
- **Feel / skill / environment:** Feel: saving is invisible. Skill: a master mid-chain is never stalled by the clock. Environment: Adventure sessions, where saves are largest.
- **Design call:**
  - Evidence in the repo: `src/core/defaultSettings.js` (near line 50) says the worker-lane autosave captures in one synchronous task that stalls sim ticks for its full duration on mature saves, and the default was lengthened to 300 s as a stopgap 'until the capture is sliced'. The frozen path already slices (`_serializeDataFrozenAsync`, src/save/saveSystem.js:1184, an iterator `_serializeDataSteps()` with a yield slice); the flight path does not. This job slices the flight path and removes the stopgap. (Sector entry already defers its materializers through src/core/sectorEnterDefer.js and Continue is owned by fh2-engine-boot-save-input-36, so those hitch sources have owners.)
  - Design: in flight, the cold sections (what the dirty journal says changes rarely: meta, nav, watchlist, news, memory, crafting, missions) are serialised by `_serializeDataSteps()` over successive ticks within `AUTOSAVE_SLICE_MS = 2` per tick. Hot sections (player, cargo, the entity snapshot, native physics, entropy) are captured at the final tick in one step budgeted at `AUTOSAVE_FINAL_MS = 4`, together with a re-serialise of any cold section whose dirty-journal generation moved during the slices, so the written save is consistent at one boundary (`captureSaveSnapshotBoundary`). If a sector change or a dock happens between slices the capture restarts (the existing retake rule). Time is read from the frame ledger, never wall clock in the sim.
  - Then set `autosaveIntervalS` default to 120 and delete the stopgap comment. Settings still offer Off/60/120/300.
  - Replay-exact: the sim state is untouched; saves keep loading; the written payload is byte-equal to a synchronous capture at the same boundary (tested).
- **Build:**
1. Sliced flight capture with the cold/hot split and the dirty-generation recheck; exported `AUTOSAVE_SLICE_MS` and `AUTOSAVE_FINAL_MS`.
2. Default interval 120 s; delete the stopgap comment.
3. Test (test/save-autosave-sliced.test.mjs, new): on a large Adventure fixture no single capture slice exceeds its budget on the frame ledger; the sliced payload equals the synchronous payload at the same boundary; a cold section edited between slices is re-serialised; a sector change restarts the capture; an old save fixture still loads.
- **Files:** src/save/saveSystem.js, src/core/defaultSettings.js, test/save-autosave-sliced.test.mjs (new). **Lane:** sim
- **Deletes:** the one-synchronous-task autosave capture in flight and the 300 s stopgap default.
- **Done means on:** Always; every interval autosave in flight takes the sliced route.
- **Check:** node --test test/save-autosave-sliced.test.mjs and the save fixture tests via own-tree; npm run -s check:sim exact (save shape unchanged, no migration needed).
- **Budget:** 85 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-36a-save-restore-staged-validate-swap, fh2-engine-sim-10
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Keep the autosave interval at 300 s until fh2-perf-save-write-off-main lands, then lower it to 120 s.
- **Depends on (current):** fh2-engine-boot-save-input-36a-save-restore-staged-validate-swap, fh2-engine-sim-10, fh2-perf-save-write-off-main

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/bench-sim-fight.mjs --scene=swarm6 --profile (through game-lock)`
- Before number (source): Max step during an autosave, once.
- Target: No step over 33 ms attributable to capture.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 85 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.
