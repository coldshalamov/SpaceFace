# fh2-content-first-hour-door-goal-line: The Swarm door says what the next run is chasing

- **Player gets:** On the Swarm door, one line: your best round, the next thing you unlock and what earns it ("Round 10 opens Boss Circuit"), and, when a checkpoint is banked, "Round 11 opens with 10 hands to pick".
- **Feel / skill / environment:** Feel: a reason for one more run. Skill: the line names the next mark. Environment: none.
- **Design call:** All the facts are read, nothing is invented. Best round: `bestWave` in the ladder record (`swarmLadder.js`). Next unlock: the lowest-`min` row in `SURVIVAL_UNLOCK_CATALOG` the profile has not earned, worded by the existing `unlockConditionText(entry)` in `crucible.js` (plus the two rows from `fh2-content-first-hour-first-unlocks-table`). Checkpoint line: from `checkpoint` in the ladder record and the hand count from `fh2-content-first-hour-checkpoint-catch-up-hands`. One line each, max two lines total, in the door's quiet text style; no new panel, no chip, no tooltip. The door keeps its two doors and its one press-play (`fh2-content-first-hour-one-press-play`).
- **Build:**
  1. A pure `doorGoalLines(profile, ladder)` in `src/ui/screens/crucible.js`.
  2. Render under the Play plate in `crucible-doorLayouts.js`.
  3. Walk crucible-door at 1536x864, 1280x720 and phone; a fresh profile shows only the next unlock.
- **Files:** `src/ui/screens/crucible.js`, `src/ui/orrery/crucible-doorLayouts.js`, `test/swarm-door-goal.test.mjs` (new). **Lane:** screens
- **Deletes:** none.
- **Done means on:** the Swarm door for every profile.
- **Check:** `node scripts/ui-bench.mjs --shot=crucible-door`, open the PNG, then `--walk`; `node --test test/swarm-door-goal.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-run-over-teach-line, fh2-content-first-hour-first-unlocks-table, fh2-content-first-hour-checkpoint-catch-up-hands
- **Wave:** 4
