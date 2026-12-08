# fh2-content-first-hour-adventure-five-beats: The Adventure opening is five named beats, and the ticket is offered at first dock

- **Player gets:** Rope the loose rock, face a raider, dock, take your hull's ticket, free. Docking at Helios puts the ticket on the table at once.
- **Feel / skill / environment:** Feel: a clear first hour. Skill: the raider beat ends on rope or fly-away, your choice. Environment: Helios and its rock.
- **Design call:** Part 2 of 3; absorbs `first-dock-job-now`. Five beat ids in one table in `onboarding.js`: `rope`, `raider`, `dock`, `ticket`, `free`. Flight drills are folded into `rope` for everyone (the drill file is deleted). The raider beat ends on rope-latched or the raider out of range (R16). Delete the "ticket waits for the rail end" gate at `onboarding.js:2302-2314`; the `dock` beat completion sets starter step `starter_ticket_offered`, which offers the hull's `starter_jobs` chain step 1.
- **Build:** 1. Beat table. 2. Delete `flightDrill.js` and `firstHalfHourPace.js` and fold their steps into `rope`/`raider`. 3. Delete the ticket gate and key the offer on `dock`. 4. Test each beat transitions once, in order.
- **Files:** `src/systems/onboarding.js`, `src/onboarding/flightDrill.js`, `src/onboarding/firstHalfHourPace.js`, `src/data/starterJobs.js`, `test/adventure-five-beats.test.mjs`. **Lane:** sim
- **Deletes:** the flight drills, the pace file, the ticket-waits gate.
- **Done means on:** new Adventure save, no flag.
- **Check:** `node --test test/adventure-five-beats.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check`; re-record the `adv-*` goldens and say so.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-adventure-missing-three-delete
- **Wave:** 2
