# fh2-gap-mission-fail-retry: Lose the ship or drop the tow mid-mission and you wake at the last dock with the job still open

- **Player gets:** Death, abandoning, or losing the tow mid-mission returns you to the last dock with the objective intact and a fail line; retry is one press.
- **Feel / skill / environment:** Feel: failure costs a trip, not the mission. Skill: the second try is shorter because the player now knows the route. Environment: the dropped tow stays where it fell for 120 s.
- **Design call:** On death or abandon, mission state moves to `retryable` (kept; progress reset except discovered items) and the player respawns at the last dock; the cargo or tow object persists 120 s then returns to its origin. Reward penalty: none on the first fail of a mission, 10% off after. Fail line goes through the comms strip.
- **Build:** 1. Add the `retryable` state and transition in the mission system. 2. Persist the dropped tow for 120 s. 3. Respawn at last dock and a retry key. 4. Test: fail, retry, complete.
- **Files:** `src/missions/compostRoute.js`, `src/core/runState.js`, `src/core/coreSystem.js`, `test/gap-mission-fail-retry.test.mjs`. **Lane:** sim
- **Deletes:** Silent mission loss on death.
- **Done means on:** Every Adventure mission.
- **Check:** `node --test test/gap-mission-fail-retry.test.mjs`
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-death-makes-a-job, fh2-gap-comms-line
- **Wave:** 3
