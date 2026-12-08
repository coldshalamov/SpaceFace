# fh2-content-first-hour-room-line-variants: Kiln speaks each room's own lines in the rounds written for the Foundry

- **Player gets:** In the two space rooms the Foundry-only round lines (crusher, press, furnace) are replaced by lines about that room, still in Kiln's voice.
- **Feel / skill / environment:** Feel: the room is a place, not a reskin. Skill: none. Environment: each room names what is in it.
- **Design call:** Advisor call 2: Kiln hosts all three arenas, deadpan ledger voice, text first. Speaker is Kiln for every room line. Lines are written by the builder (a lane seat, not bulk) against this landmark vocabulary: foundry = crusher, press, furnace, freight lane, lane lights; Lagrange = core, rim; Cryo = warm wreck, cold front. Sixteen new lines, two per place-bound round. Before writing, `git grep` `swarmCourse.js` to confirm the place-bound round list (dossier says 10, 12, 13, 16, 19, 20, 27, 30) and use the real list.
- **Build:** 1. Confirm the round list. 2. Write the Lagrange and Cryo variants. 3. Delete the empty `SWARM_COURSE_NO_LANE_FIXES` (swarmCourse.js:147) and the `NO_LANE_ROUNDS` reader (line 159) and its use at line 176. 4. Test: no foundry-only word appears in a space-room line, and no space-room line is empty.
- **Files:** `src/data/swarmCourse.js`, `test/swarm-course-room-lines.test.mjs`. **Lane:** sim
- **Deletes:** `SWARM_COURSE_NO_LANE_FIXES` and `NO_LANE_ROUNDS`.
- **Done means on:** Swarm in each room on the ordinary route.
- **Check:** `node --test test/swarm-course-room-lines.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
