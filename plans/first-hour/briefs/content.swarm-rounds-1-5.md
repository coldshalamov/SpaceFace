# content.swarm-rounds-1-5: Rounds 1 to 5 teach one new verb each, in a room that has the rock for it

- **Player gets:** Round 1 shoot and take the telekinesis pack; round 2 Tab onto the two Lancers; round 3 rope the Dart; round 4 throw a rock into the Bruiser; round 5 meets the Iron Maw. Each round a latchable rock sits inside rope reach.
- **Feel / skill / environment:** Feel: a new verb each round, learned by needing it. Skill: the verb you just learned is the one that wins the next fight. Environment: the room hands you the rock; the press and furnace are the weapons.
- **Design call:** The ladder is the landed one (HEAD already has the sticky verb card that retires on use, round 2 fielding two Lancers, round 4 teaching the throw). The dossier ladder is binding; the old tether/swing/chain table and the five "questions for the lead" are deleted from this file. The Bruiser bleed rule is dropped (it would break gun-proof identity). Only three things get built:
- **Build:**
  1. One debut clock. Derive `swarmCharacter` debut waves for the rounds 1-5 kinds from `swarmCourseCast` (merged into `fh2-feel-swarm-curve-21-roster-debut-clock-and-tells`, which owns the clock); rewrite `test/swarm-character.test.mjs:41` (it pins two clocks equal) to pin the one.
  2. A ladder test that walks rounds 1-5 in the Foundry and both space rooms and asserts: one new verb per round, a latchable rock inside rope reach of the player spawn, no enemy kind before its debut round.
  3. Only if that test finds a gap: the authored rock for that round in the arena layout (`src/data/swarmTeaching.js`, `src/systems/swarmCourseTwists.js`, the arena set).
  4. Remove the "(0-10 s)" wording from the three plan JSON files in the same change.
- **Files:** `src/data/swarmCourseCast.js`, `src/data/swarmCharacter.js`, `src/data/swarmTeaching.js`, `src/systems/swarmCourseTwists.js`, `src/render/arenaSets/foundrySet.js` (only on a gap), `test/swarm-character.test.mjs`, `test/swarm-rounds-ladder.test.mjs`. **Lane:** sim
- **Deletes:** the second debut clock; the "(0-10 s)" wording.
- **Done means on:** Swarm round 1-5 on the ordinary route. Moved replays are re-recorded by the builder.
- **Check:** `node --test test/swarm-rounds-ladder.test.mjs test/swarm-character.test.mjs`; `npm run -s check:sim`; `node scripts/engine/behaviour-lock.mjs check` (re-record and say so).
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
