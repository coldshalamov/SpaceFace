# fh2-d-practice-yard-place: A practice yard beside Helios: free throwables and a crusher to try the rope on

- **Player gets:** Fly a short hop from Helios into a safe yard with free rocks and crates to throw and a crusher to feed, where nothing can hurt or cost you.
- **Design call:** The yard is a small bounded place beside Helios, the first-hour hub. Throwables respawn free and carry no value (they never enter cargo or the economy). The crusher is a real environment machine that reacts to thrown bodies. It is placed from data in heliosPracticeYard.js; practiceYard.js owns spawn and reset. The old range screen and rangeRails.js are read for what already exists and folded in where they do the same job.
- **Build:**
  1. heliosPracticeYard.js and practiceYard.js: place, throwable spawner, crusher.
  2. Add a short hail from Helios so the player finds it on the ordinary route.
  3. Test: the yard spawns, throwables respawn, nothing enters cargo.
- **Files:** src/data/heliosPracticeYard.js, src/systems/practiceYard.js, src/data/rangeRails.js, src/ui/screens/range.js, test/practice-yard-place.test.mjs. **Lane:** sim.
- **Deletes:** The duplicate parts of the old range screen that the yard covers.
- **Done-when:** A new Adventure save can fly to the yard from Helios and use it. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/practice-yard-place.test.mjs; npm run -s check:sim (re-record the golden if the change is meant to move it).
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
