# fh2-converge-tumble-pin-credit: A flung hull that hits a wall, crate or rock credits the thrower and counts in the multi-kill

- **Player gets:** Knock a hull into a furnace wall or a crate pile and the kills it causes are yours: they feed the multi-kill window and the word.
- **Feel / skill / environment:** Feel: the room is the weapon and you pulled the trigger. Skill: banking a tumbling hull off a wall into a pack is the master move; it is rewarded by the same word as a throw. Environment: walls, crates and rocks are the pins.
- **Design call:** Advisor gold standard (systemic physics where the player authors the event). The attribution rule exists (`tumble-fling-attribution`, `tumble-fling-throw-attribution` tests): a body flung by the player keeps the player as the cause for the attribution window. This job makes sure two things hold for a Tumbler-flung hull specifically: (1) a kill by that hull colliding with environment bodies or other hulls inside the window is credited to the player with cause `physics`; (2) that kill enters `swarmJuice`'s multi-kill window as cause `physics` (so a bank shot that kills three fires `multi`; the pile-up rule `swarmPileUp` already names all-physics windows). Read the window constant from the existing attribution code; do not add a second one.
- **Build:**
  1. Grep the attribution window in `src/core/physics.js`/`src/systems/combat.js` named by the two attribution tests.
  2. Make the Tumbler (`impulseProvenance: 'tumbler_gravity_bolt'`) flung hull carry the same attribution as a thrown hull if it does not.
  3. Test `test/tumble-pin-credit.test.mjs`: a flung hull killing two others after hitting a wall credits the player twice and raises one `multi` word marker. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** `src/core/physics.js`, `src/systems/swarmJuice.js`, `test/tumble-pin-credit.test.mjs`. **Lane:** sim
- **Deletes:** none
- **Done means on:** A bank-shot kill pays like a thrown kill.
- **Check:** node --test test/tumble-pin-credit.test.mjs test/tumble-fling-attribution.test.mjs test/tumble-fling-throw-attribution.test.mjs; npm run -s check:sim (events may move: record privately and report).
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-converge-tumbler-gun-in-the-hand, fh2-converge-kill-words-sim-marker, fh2-feel-verbs-impact-chain-table
- **Wave:** 2
