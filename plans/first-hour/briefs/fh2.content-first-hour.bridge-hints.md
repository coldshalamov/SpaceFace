# fh2-content-first-hour-bridge-hints: Each door tells you how the other earns the same cards

- **Player gets:** A Swarm-first player sees one line on the Swarm results about Adventure rigs; an Adventure-first player sees one hint about borrowing Swarm guns.
- **Feel / skill / environment:** Feel: the two doors are one game. Skill: none. Environment: both doors.
- **Design call:** The hit: the Swarm god build is what Adventure climbs toward. One line each, text first. Reads the stored best build name from `god-build-bridge`.
- **Build:** 1. Two lines in data. 2. Show on Run Over and at the Helios board. 3. Test.
- **Files:** `src/data/barks.js`, `src/ui/screens/crucible.js`, `test/bridge-hints.test.mjs`. **Lane:** screens
- **Deletes:** none
- **Done means on:** Run Over and the Helios board.
- **Check:** `node --test test/bridge-hints.test.mjs`.
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-god-build-bridge, fh2-content-first-hour-kill-record-delete, fh2-content-first-hour-kiln-wager-and-run-over-line, fh2-content-first-hour-run-over-build-and-again, fh2-content-first-hour-zone-chapter-plates
- **Wave:** 4
