# fh2-engine-render-sim-garbage: The simulation stops allocating on kills and every tick

- **Player gets:** No pause when bodies die and spawn in a big fight; fewer 13 to 55 ms garbage-collection stalls.
- **Feel / skill / environment:** Feel: a throw into a crowd stays smooth. Skill: none. Environment: big crowds are playable.
- **Design call:**
- Advisor call 4 point 1 (hitches first; the 12-08 dossier counts about 2 MB per tick and 88 collection pauses a minute). Three fixes, designed here: (1) the run-envelope clone made per kill becomes a preallocated ring of reusable envelope objects filled in place; (2) the `String(e.id)` mints in `physics.js` 1943 and 3960-3961 and `kernel.js` 418 become integer-keyed lookups (intern each id once at spawn into a numeric slot on the entity runtime record, never saved); (3) per-tick `new Set()` calls (such as `claimed` at `physics.js` 1922) become module-level Sets cleared at the start of the step.
- Also takes `renderUpdatePhase.js` (moved from frame-garbage): module-level scratch for its per-frame closures.
- **Build:**
1. Add the envelope ring and move the per-kill clone to it.
2. Replace id string mints with integer slots in the three named sites; find the rest with `git grep -n "String(.*\.id)" -- src/core/physics.js src/combat/kernel.js src/core/entityQuery.js`.
3. Replace per-tick Sets with reused module Sets.
4. Scratch objects in `renderUpdatePhase.js`.
5. Test: a 600-tick synthetic fight run with `--expose-gc` keeps heap growth under a bound set in the test.
- **Files:** src/combat/kernel.js, src/core/physics.js, src/core/entityQuery.js, src/core/renderUpdatePhase.js, src/core/eventTrace.js, test/sim-garbage.test.mjs (new). **Lane:** sim
- **Deletes:** The per-kill clone, the per-tick Sets and the id string mints.
- **Done means on:** Always; the only sim path.
- **Check:** `node --test test/sim-garbage.test.mjs`; `npm run -s check:sim` exact (behaviour must not move).
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
