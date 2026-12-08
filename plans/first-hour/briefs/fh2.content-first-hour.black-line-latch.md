# fh2-content-first-hour-black-line-latch: The black ship can rope what you are towing

- **Player gets:** The black hull throws a rope onto your towed sample and pulls.
- **Feel / skill / environment:** Feel: a contest. Skill: angle and mass. Environment: open claim space.
- **Design call:** Reuse the rope-contest raider's latch routine (advisor call 2) from `src/ai`: the builder calls that raider's existing latch function on the black hull and writes no second one. Tug rule: each side's pull = hull mass x cos(angle off the sample line). The player wins if its pull exceeds the black hull's for a continuous 20 s window; otherwise the black hull wins at 20 s. Black hull mass is 1.4 x the player's hull. Seat is the in-process lane, not a cloud VM: it edits `missionObjectiveOps.js` and `missionStoryOps.js`, which the lane builders own, and a VM cannot see the unmerged predecessors.
- **Build:** 1. Call the existing latch on the black hull. 2. `tug` state with the pull comparison and 20 s window, emitting `tug:won` / `tug:lost`. 3. Test with synthetic masses and angles.
- **Files:** the rope-contest raider's AI file under `src/ai` (existing), `src/systems/missionObjectiveOps.js`, `test/black-line-tug.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** after the presentation beat.
- **Check:** `node --test test/black-line-tug.test.mjs`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-black-line-presentation, fh2-feel-verbs-rope-live-spring, fh2-content-first-hour-hitch-iron-then-rope
- **Wave:** 4
