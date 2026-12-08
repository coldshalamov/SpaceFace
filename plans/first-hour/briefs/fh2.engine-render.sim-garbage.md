# fh2-engine-render-sim-garbage: The simulation stops allocating on kills and every tick (allocation owner)

- **Player gets:** The worst spikes in a big fight shed their garbage-collection pauses, and the churn (1624 KiB a tick) that feeds them drops; not a fix for the long steps themselves, which are work bursts (job 45).
- **Feel / skill / environment:** Feel: a throw into a crowd stays smooth. Skill: none. Environment: big crowds are playable.
- **Design call:**
  - Job zero verdict (design/program/waste/24-hitch-gc.md, 12-08 04:30): BURSTS. Only 96 of 2123 steps over 33 ms (4.5%) hold a GC pause of 5 ms or more, so GC is not the main hitch cause; `fh2-engine-sim-45` (spawn and death burst slicing) is the hitch job and goes first. This job is the allocation owner that stays second (advisor call 4 ruling 1's list): the run measured 1624 KiB of allocation a tick, 199 pauses over 205 s (116 of 5 ms or more, max 265 ms), and the worst spikes still sit on GC pauses. It runs after job 45 because both edit physics.js.
  - Three fixes, designed here: (1) the run-envelope clone made per kill becomes a preallocated ring of reusable envelope objects filled in place; (2) the `String(e.id)` mints in `physics.js` 1943 and 3960-3961 and `kernel.js` 418 become integer-keyed lookups (intern each id once at spawn into a numeric slot on the entity runtime record, never saved); (3) per-tick `new Set()` calls (such as `claimed` at `physics.js` 1922) become module-level Sets cleared at the start of the step.
  - Also takes `renderUpdatePhase.js` (moved from frame-garbage): module-level scratch for its per-frame closures.
  - Number: the bench allocation row (`bench-sim-fight --scene=swarm6 --profile`, KiB per tick) falls against the same bench before the job; report it, do not tune it.
- **Build:**
1. Add the envelope ring and move the per-kill clone to it.
2. Replace id string mints with integer slots in the three named sites; find the rest with `git grep -n "String(.*.id)" -- src/core/physics.js src/combat/kernel.js src/core/entityQuery.js`.
3. Replace per-tick Sets with reused module Sets.
4. Scratch objects in `renderUpdatePhase.js`.
5. Test: a 600-tick synthetic fight run with `--expose-gc` keeps heap growth under a bound set in the test.
- **Files:** src/combat/kernel.js, src/core/physics.js, src/core/entityQuery.js, src/core/renderUpdatePhase.js, src/core/eventTrace.js, test/sim-garbage.test.mjs (new). **Lane:** sim
- **Deletes:** The per-kill clone, the per-tick Sets and the id string mints.
- **Done means on:** Always; the only sim path.
- **Check:** `node --test test/sim-garbage.test.mjs`; `npm run -s check:sim` exact (behaviour must not move).
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-sim-45
- **Wave:** 1
