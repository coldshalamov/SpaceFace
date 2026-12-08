# fh2-content-first-hour-adventure-returning-pilot-skip: A pilot who has done this before skips the lessons

- **Player gets:** A second Adventure save opens straight at `free`: no rope lesson, no raider beat, the board open.
- **Feel / skill / environment:** Feel: respect. Skill: you proved it already. Environment: Helios.
- **Design call:** Part 3 of 3. Profile flag `completedFirstHour` set when the `ticket` beat completes on any save. New saves with the flag start at `free`. The flag lives in the profile record with a migration (old profiles load with it false; one old profile with a finished ticket sets it true).
- **Build:** 1. Set and read the flag. 2. Migration. 3. Test both starts and an old-profile load.
- **Files:** `src/systems/onboarding.js`, `src/save/profileSettings.js` (the profile record file), `test/adventure-returning-pilot.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** second Adventure start on the ordinary route.
- **Check:** `node --test test/adventure-returning-pilot.test.mjs`; `npm run -s check:sim`; behaviour lock.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-adventure-five-beats
- **Wave:** 3
