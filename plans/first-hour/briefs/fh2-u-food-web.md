# fh2-u-food-web: The fauna eat each other: predators hunt prey species

- **Player gets:** Fly into a living sector and some creatures are already doing something to each other before you arrive: a predator closes on a grazer, the grazers scatter, the sector is a place that runs without you.
- **Design call:** Predator species gain a preysOn list and one hunt branch, so the ecology is a food web and not a roster of separate drives. Calm until touched stays law: hunting is between species, and a creature never turns on the player unprovoked. Bounded: at most one active hunt per sector at a time.
- **Build:**
  1. Add preysOn to the predator species rows in src/data/alienEcology.js.
  2. Add one hunt branch in src/systems/alienEcology.js that picks the nearest prey, chases, and resolves the kill as an ordinary death event.
  3. Add test/u-food-web.test.mjs: a predator with prey in range hunts it; with none, it idles; it never targets the player.
- **Files:** src/data/alienEcology.js, src/systems/alienEcology.js, test/u-food-web.test.mjs. **Lane:** sim.
- **Done means on:** In a normal save a predator can be watched catching a grazer. The sim check still replays unchanged unless the golden is re-recorded in the same change. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-food-web.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 70 minutes.
- **Depends on:** none
