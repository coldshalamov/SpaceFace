# fh2-feel-swarm-curve-19: One level per round: the XP table that makes the hand a rhythm

- **Rebased on b5d7be239e3:** Ranked cards are dealt by default (b5d7be239e3), so most levels now spend a pick on a rank: total ranks <= level - 1 (the wild slot also deals single-use cards). At the landed caps (+1 Shot 2, seven other ranked cards at 3) 23 ranks exist, so the rank-up slot will not starve before god mode at level 13; at cap 5 (job 26) there is more headroom. test/ovh-01a-pilot-tree.test.mjs already carries the slice's edits: re-read it before changing its pins. Job 06's remaining cards do not gate this job.
- **Player gets:** Round 1 ends with two quick picks, then a hand at nearly every break, so a run climbs toward god mode on a steady, readable beat.
- **Feel / skill / environment:** Feel: a pick lands every round break; the build visibly grows. Skill: a better player earns XP faster and banks more levels, so the hand is skill-gated by pace. Environment: room kills pay 2.5 XP each, so using the room levels you faster than guns.
- **Design call:**
  - Finding written into the brief: today XP is linear (runState.js RUN_XP_LEVEL_BASE 24, STEP 22): level 2 at 24 XP, level 3 at 70, about level 6 at the end of round 3 and level 14 at the end of round 10. So round 1 already yields two hands; the problem is a fast front and a flat middle, not a missing first pick. (The critic read "at most one pick" from the L2/L3 figures; they give two.)
  - Replace the linear formula with a table keyed to par XP per round. Levels reached at round end at par: R1 = 3, R2 = 4, R3 = 6, R4 = 7, R5 = 8, R6 = 9, R7 = 10, R8 = 11, R9 = 12, R10 = 13, R15 = 17, R20 = 20, R30 = 25. One pick per level above 1, so total ranks = level - 1; GOD_RANK_TOTAL (12) lands at level 13, about round 10.
  - Banked picks: at most 2 hands per break (job 04); surplus levels carry to the next break, never dropped.
  - Par XP: kill 3 (killXpFor), room kill 2.5, wave clear 64 + 14 x wave, as in survivalRewards and swarmRewards; the test reconstructs par XP per round and asserts the level table.
- **Build:**
1. runState.js: replace runXpForLevel and runLevelForXp with the table (same exported names; monotone, never 0).
2. swarmCourseCast.js: expose par XP per round for the test.
3. Update test/ovh-01a-pilot-tree.test.mjs pins to the new table (the old "level 6 at end of round 3" pin is replaced; say so in its message).
4. Test: the 30-round total lands on the stated levels; no level skipped; banked picks carry and never exceed 2 per break.
5. Golden: this job moves Swarm replays. Run check:sim and the behaviour lock through own-tree and record only into a private folder (--dir=.devshots/lock/<job>); job 38 copies the final goldens in one commit.
- **Files:** src/core/runState.js, src/data/swarmCourseCast.js, src/systems/runSession.js, test/swarm-xp-ramp.test.mjs, test/ovh-01a-pilot-tree.test.mjs. **Lane:** sim
- **Deletes:** The linear XP formula and its old pins.
- **Done means on:** Always on; every Swarm run uses the table. No flag; wired into the ordinary route.
- **Check:** node --test test/swarm-xp-ramp.test.mjs test/ovh-01a-pilot-tree.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-06
- **Wave:** 1
