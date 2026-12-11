# fh2-content-first-hour-swarm-returning-pilot: A pilot who has played before skips the lessons they have already earned, in both doors

- **Player gets:** A returning pilot meets no teaching card for a verb they have already used three times, in Swarm or in Adventure, and their first Swarm run is just the fight.
- **Feel / skill / environment:** Feel: you are respected. Skill: the verb counts you already earned follow you across both doors. Environment: none.
- **Design call:** One record joins the doors: `crucible_meta.verbsDone = { rope, throw, tab, tk }` (row in `firstHourProfileKeys.js`). Each counter increments once per successful use (a rope latch, a throw that lands, a Tab lock, a telekinesis cast) from the event the HUD already reads. A Swarm teaching card for a verb with count >= 3 is not shown (the card is skipped at selection in `swarmTeaching.js`); the Adventure lesson for the same verb is skipped by `adventure-returning-pilot-skip` reading the same record, so a pilot who learned the throw in Swarm skips the Adventure throw lesson and the reverse. Counts never decrease and a fresh save keeps them (profile-scoped).
- **Build:**
  1. Increment `verbsDone` from the four use events in `survivalRecords.js` settlement or its event listener.
  2. Skip cards for verbs at >= 3 in `swarmTeaching.js` selection.
  3. Point `adventure-returning-pilot-skip` at the same record (one-line read in `onboarding.js`).
  4. Test: three throws then a new run shows no throw card; a fresh profile shows it.
- **Files:** `src/data/swarmTeaching.js`, `src/systems/survivalRecords.js`, `src/systems/onboarding.js`, `src/data/firstHourProfileKeys.js`, `test/swarm-returning-pilot.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** Swarm round 1 and an Adventure new save, for a profile that has played.
- **Check:** `node --test test/swarm-returning-pilot.test.mjs test/swarm-first-run-1.test.mjs`; `npm run -s check:sim`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-profile-keys-one-owner, fh2-content-first-hour-one-teaching-ledger, fh2-content-first-hour-adventure-returning-pilot-skip
- **Wave:** 4


**Lead note (12-11 02:45, wiring audit 4):** `onboarding.js` runs in the sim worker. Prove through the live path that the worker sees the saved lesson record on a fresh page load (first new game after reload), not only the staged completed-first-hour flag. If it reads empty, the rope and throw skip never fires: stage the lesson record into the worker at start the same way the flag is staged.
