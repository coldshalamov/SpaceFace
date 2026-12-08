# fh2-gap-rounds-1-5-table: Rounds 1 to 5 each bring one new enemy, one machine to use and one skill moment

- **Player gets:** Round 1 teaches the rope on one drone kind; round 2 adds the press so rocks and enemies can be crushed; round 3 adds the Arc Coil totem; round 4 adds a plated kind that only a thrown rock breaks; round 5 previews the champion.
- **Feel / skill / environment:** Feel: each round has a name you could say aloud. Skill: each ends with one thing the player could not do at the start (rope kill, press kill, coil chain, rock-break, champion survived). Environment: one machine per round the player may use or ignore.
- **Design call:** One data table `rounds1to5` in `swarmArenaLadder.js`: {round, newKind, machine, markMoment, enemyCount}. R1 drones 8 to 14, no machine, mark: first rope-throw kill. R2 adds brawlers, machine press, mark: a press kill. R3 adds gunners, machine Arc Coil totem, mark: coil chain of 3. R4 adds plated (bolts glance off; thrown rock breaks), machines all three, mark: rock-break. R5 champion preview per the existing champion job. The composer reads the table; no per-round code branches remain.
- **Build:** 1. Author the table in `swarmArenaLadder.js`. 2. Move `encounterComposer.js` round 1-5 selection to read it. 3. Emit `skillMark` events that the existing feat stamp consumes. 4. Test: composer output per round matches the table.
- **Files:** `src/data/swarmArenaLadder.js`, `src/systems/encounterComposer.js`, `test/gap-rounds-1-5-table.test.mjs`. **Lane:** sim
- **Deletes:** Scattered round 1-5 spawn conditionals in the composer.
- **Done means on:** Swarm rounds 1-5 on the default route.
- **Check:** `node --test test/gap-rounds-1-5-table.test.mjs`; `npm run -s check:sim` (re-record golden in the same change)
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-19, fh2-feel-swarm-curve-35
- **Wave:** 2
