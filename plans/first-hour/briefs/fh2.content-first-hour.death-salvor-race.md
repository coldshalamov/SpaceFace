# fh2-content-first-hour-death-salvor-race: A salvor races you to your wreck

- **Player gets:** A hauler heads for your wreck at 90% of your hull speed; reach it first (rope it) inside 3 minutes or it is claimed.
- **Feel / skill / environment:** Feel: urgency. Skill: rope speed. Environment: harbour traffic.
- **Design call:** Existing NPC hauler hull, fixed speed, a 3-minute claim timer on the recovery offer; claimed means the wreck contents are lost to the 15% loss rule already paid.
- **Build:** 1. Spawn and path the salvor. 2. Claim timer. 3. Test win and lose.
- **Files:** `src/systems/missionStoryOps.js`, `test/death-salvor-race.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** after a recovery offer.
- **Check:** `node --test test/death-salvor-race.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-death-makes-a-job
- **Wave:** 4
