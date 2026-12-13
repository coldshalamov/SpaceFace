# A replay re-record can no longer silently erase a boss fight

**Why.** 31 commits re-recorded the replay goldens in 2.5 days. One of them (e1d5427edb8) blessed four of six boss fights no
longer issuing a single encounter phase and Iron Maw no longer calling reinforcements (ai:encounterCommand 2 -> none,
ai:encounterPhase 1 -> none, ai:reinforcementScheduled 1 -> none, entity:killed 2 -> 1). behaviour-lock.mjs (612 lines) has no
floor on vanished events. scripts/engine/lean-compare.mjs already compares final event and body counts against the expected files
with a +-10% band and reports kill/award/loot deltas (--vs-expected), but it is not a gate.

**Design call (made).**
1. Each replay in design/program/engine/replays may carry a `mustHappen` list: event names with a minimum count (e.g. boss
   replays: ai:encounterPhase >= 1, ai:reinforcementScheduled >= 1 for iron_maw, entity:killed >= 1; wave replays:
   run:waveMaterialized >= N). Put the list in the replay's input/spec file, not the expected file, so a re-record cannot rewrite it.
2. behaviour-lock `check` AND `record` fail when a mustHappen floor is not met, naming the replay, the event and the counts. A
   re-record that would erase a promised event refuses to write.
3. Boss replays are long enough to reach the director's first phase decision (iron_maw is 800 ticks = 13.3 s today). Lengthen boss
   replays to cover the first phase; record the new boss goldens in a private dir (--dir=.devshots/lock/replay-floors) and report
   them — the director copies them in.
4. Seed mustHappen floors only for events the CURRENT code produces (run the replays first). The boss phase/reinforcement floors
   that today's code fails go in as a separate list the boss-director restore job will switch on; write them into its brief
   plans/first-hour/briefs/fh2-x-boss-director.md (create it: restore the encounter director phase and Iron Maw reinforcements
   lost in e1d5427edb8, with the floors as its acceptance).

**Files:** scripts/engine/behaviour-lock.mjs, scripts/engine/lean-compare.mjs, the replay input files under
design/program/engine/replays (not the *.expected.json), test/behaviour-lock-floors.test.mjs, plans/first-hour/briefs/fh2-x-boss-director.md.
**Check** the new test and `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/replay-floors` through game-lock +
own-tree. · tier 2 · tooling · 60 min
