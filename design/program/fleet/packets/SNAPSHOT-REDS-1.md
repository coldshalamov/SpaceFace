# SNAPSHOT-REDS-1 — tests that have been red since the 2026-11-28 snapshot

Seat: ZCode GLM 5.3 Flash (or DeepSeek). Scoped test truth. Commit each file's fix alone (stage only
your own hunks, never `git add -A`). RECEIPT.md with RAW output for each. Do not boot the game.

These were red before tonight's work (verified by the reviewers; not caused by recent packets). For
EACH, run it, read the failure, find what the test was meant to protect, then fix the RIGHT side:
a missing/renamed function or stale fixture -> point the test at the real current code; a real bug in
src -> fix the smallest source change. Never delete an assertion without replacing it with the rule
it meant to pin (write the rule in the message).

1. test/sim-lane-dom-interruptions.test.mjs — imports `publishDisplayedMasslineMark` from
   src/systems/input.js, which has not existed since the snapshot. Find where the displayed Line mark is
   published now (grep masslineAcquisition / displayed mark / acquisition receipt in src/systems/input.js,
   src/systems/tetherGameplay.js, src/core/simLaneMain.js) and use that.
2. test/anvil-orchard-bearing-query.test.mjs — TypeError reading `.values`.
3. test/al-fight-3*, test/al-long-1*, test/al-race-1* (find the exact files with `ls test | grep al-`).
4. test/tabletop-policy*.test.mjs — looks for `TABLE_HEARING_FAR_WU`, which is gone from src/render/vfx.js.
5. test/test-tiers.test.mjs "Windows timeout stops the tier when tree cleanup fails" — taskkill could
   not terminate a child on this machine; decide if the test is environment-fragile (make it
   deterministic) or the tier runner has a real cleanup bug.
Finish with the list of files and their before/after status.
