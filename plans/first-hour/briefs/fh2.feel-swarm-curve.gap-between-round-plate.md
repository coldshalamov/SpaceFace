# fh2-gap-between-round-plate: Between rounds: a 10-second window with a timer, a skip and one useful tip

- **Player gets:** After a round you get 10 seconds to pick and breathe; hold Space to skip; a tip names what killed you last or what the next round brings.
- **Feel / skill / environment:** Feel: a breath, then back in. Skill: the tip teaches. Environment: the Kiln stays lit.
- **Design call:** Window 10 s (8 s after round 5). Timer ring on the hand plate; skip is a 0.5 s hold; tip chosen by last death cause, else by the next round newKind from the rounds table.
- **Build:** 1. Timer and skip. 2. Tip selection. 3. Wire into the hand plate. 4. Test.
- **Files:** `src/ui/swarmHudLayer.js`, `src/ui/swarmTeaching.js`, `src/data/swarmArenaLadder.js`, `test/gap-between-round-plate.test.mjs`. **Lane:** screens
- **Deletes:** Any indefinite wait on the pick screen.
- **Done means on:** Every round break.
- **Check:** `node --test test/gap-between-round-plate.test.mjs`; `node scripts/ui-bench.mjs --shot=between-rounds`
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-05, fh2-feel-swarm-curve-30, fh2-gap-rounds-1-5-table
- **Wave:** 3
