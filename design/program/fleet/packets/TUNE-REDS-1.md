# TUNE-REDS-1 — three tests turned red by the hull/gun tuning: fix the right side

Seat: DeepSeek V4.1 Flash (cursor). Commit when green (stage only your own hunks, never `git add -A`).
RECEIPT.md with RAW output.

Commits 021d1ddbbb, a2281603af, be1431f0c2 (packet SWARM-TUNE-1: hull drives now follow each hull's own
mass and handling; enemy movement outliers; guns got real heat budgets) turned these red:
- test/travel-drive.test.mjs
- test/travel-latch.test.mjs
- test/pkg1-combat-feel-readability.test.mjs
(test/ship-stats.test.mjs is handled by STALE-TESTS-1 — skip it.)

For EACH: run it, read the failing assertion, read the packet design/program/fleet/packets/SWARM-TUNE-1.md
and the tuning receipt .devshots/fleet/runs/SWARM-TUNE-1.devin3.*/RECEIPT.md, then decide:
- The test pins an old number that the tuning changed ON PURPOSE -> rewrite the expectation from the
  current data (not a new magic number), with the new rule in the assertion message.
- The tuning broke a real property the test protects (for example Adventure travel/supercruise speed
  or a travel latch that no longer engages, a gun losing its identity) -> fix the tuning in the smallest
  way that restores the property, and explain in the receipt.
Never delete an assertion. Finish with all three files green and `npm run check:sim` (paste tails).
