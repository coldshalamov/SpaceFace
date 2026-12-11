# fh2-content-first-hour-death-makes-a-job: Dying in Adventure wakes you at the berth with a wreck-recovery job

- **Player gets:** You wake at the berth, your wreck is a waypoint, and a salvor is racing you to it.
- **Feel / skill / environment:** Feel: loss makes a story. Skill: rope speed wins. Environment: harbour traffic.
- **Design call:** `wreckMissions.js` is a 245-line data file of short salvage offers (templates with id, type, reward floor); it already supplies the offer shape and I reuse it. The berth wake-up always works. On death: the wreck gets a waypoint and a `wreck_recovery` offer from that table; the salvor is an existing NPC hauler hull (the Helios freight hauler) at fixed speed 90% of the player's hull, with a 3-minute claim timer; losing costs 15% of carried credits (named `WRECK_LOSS_FRAC`). If the offer cannot be created, plain respawn is the fallback. Slow-time and death beat belong to `feel-verbs.death-beat`; this job starts after it. Two jobs: first mission creation, then the salvor race.
- **Build:** 1. Death handler creates the offer and waypoint, with the fallback. 2. Test. (The salvor race is a second job: `fh2-content-first-hour-death-salvor-race`.)
- **Files:** `src/systems/missionStoryOps.js`, `src/data/wreckMissions.js`, `test/death-makes-a-job.test.mjs`. **Lane:** sim
- **Deletes:** the plain respawn as the default (kept only as fallback).
- **Done means on:** any Adventure death after the opening.
- **Check:** `node --test test/death-makes-a-job.test.mjs`; `npm run -s check:sim`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-adventure-five-beats, fh2-content-first-hour-black-line-tug
- **Wave:** 4

- 12-11 sim manager: the actual death subscription and existing cargo-loss recovery are in missionObjectiveOps.js and missions.js, both under active edits; integrate there after those writers finish to avoid competing handlers.
