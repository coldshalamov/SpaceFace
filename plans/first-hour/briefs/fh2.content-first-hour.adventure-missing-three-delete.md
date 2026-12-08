# fh2-content-first-hour-adventure-missing-three-delete: The "missing three" lines and holds are gone and the rail says one thing

- **Player gets:** No holds on your first job choice and no competing lines; the rail prints one instruction at a time (banner or tracker, never both).
- **Feel / skill / environment:** Feel: you are trusted. Skill: none gated. Environment: Helios is open.
- **Design call:** Advisor call 2: one onboarding owner; the missing-three lines are deleted and the drills folded. Part 1 of 3 (R16: the player chooses the first fight, so no hold may stand in front of a job choice). This job lands in one change with `adventure-five-beats` (wave 1 too): the delete alone would leave the first Adventure hour with no teaching, so the director lands the pair together and `five-beats` depends on this job.
- **Build:** 1. Delete `src/onboarding/missingThree.js` and every importer and hold on the job choice, for everyone. 2. In the rail, one instruction source: tracker if a step is live, else banner. 3. Test.
- **Files:** `src/onboarding/missingThree.js`, `src/systems/onboarding.js`, `test/adventure-missing-three.test.mjs`. **Lane:** sim
- **Deletes:** `missingThree.js` and its holds.
- **Done means on:** new Adventure save.
- **Check:** `node --test test/adventure-missing-three.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check`; re-record the `adv-*` goldens if they move and say so.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
