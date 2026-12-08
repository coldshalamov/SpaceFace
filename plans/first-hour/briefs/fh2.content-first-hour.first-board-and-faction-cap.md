# fh2-content-first-hour-first-board-and-faction-cap: After the ticket the first board is three tickets with a verb each, from at most four factions

- **Player gets:** After beat 5 the Helios board shows three tickets, each a different verb (rope, ram, mine), and hour one shows at most four factions.
- **Feel / skill / environment:** Feel: a choice, not a menu. Skill: pick your verb. Environment: Helios.
- **Design call:** R2: no job is a menu plus empty travel. Faction cap 4 of 14 in hour one; the board is a fixed first board in `starterJobs.js` until three tickets are done.
- **Build:** 1. Faction cap in `factionPresence.js`. 2. First board data. 3. Test.
- **Files:** `src/data/starterJobs.js`, `src/data/factionPresence.js`, `test/first-board.test.mjs`. **Lane:** sim
- **Deletes:** none
- **Done means on:** Adventure after the ticket beat.
- **Check:** `node --test test/first-board.test.mjs`; `npm run -s check:sim`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-adventure-five-beats, fh2-content-first-hour-hull-first-chains, fh2-content-first-hour-hitch-iron-then-rope
- **Wave:** 3
