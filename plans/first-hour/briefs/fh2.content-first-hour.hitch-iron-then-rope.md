# fh2-content-first-hour-hitch-iron-then-rope: The Hitch cuts iron, then swings a boulder into a hopper from the same claim

- **Player gets:** Ticket 1 for the Hitch: cut 2 iron, then rope the claim boulder and tow it into the claim hopper.
- **Feel / skill / environment:** Feel: mining becomes a rope job. Skill: the tow. Environment: the claim boulder and hopper are the stage.
- **Design call:** Pay stays 420 / 640 / 840 for the three steps. Iron amount 2 (unchanged). Boulder = one of the three pinned claim bodies, heavy mass class (the one `claimableBodies.js` lists as `heavy`); hopper at 400 WU from the claim centre toward Helios. New objective op `rope_deliver` in `missionObjectiveOps.js`: complete when a tether-latched body of the named claim id enters the hopper radius (event `objective:rope_delivered`). Pay rule: mining-identity ticket pay per hour is never the lowest of the three hull chains. The mined-sample lesson is deleted by `47a-towed-sample`, not here. The op is split from ticket data if the 90 minutes do not fit: op first, data second, same job.
- **Build:** 1. `rope_deliver` op and its completion event. 2. Step 1b in `starter_hitch` using it. 3. Test.
- **Files:** `src/data/starterJobs.js`, `src/systems/missionObjectiveOps.js`, `src/data/claimableBodies.js`, `test/hitch-first-ticket.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** new Adventure save with the Hitch.
- **Check:** `node --test test/hitch-first-ticket.test.mjs`; `npm run -s check:sim`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-adventure-five-beats, fh2-content-first-hour-47a-towed-sample, fh2-content-first-hour-hull-first-chains
- **Wave:** 3
