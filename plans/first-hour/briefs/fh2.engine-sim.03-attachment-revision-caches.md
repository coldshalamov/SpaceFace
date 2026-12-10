# fh2-engine-sim-03: The rope stops rebuilding its bookkeeping sixty times a second

- **Player gets:** Flying with or without a rope costs the same small amount; no per-tick garbage from the rope census in Adventure or Swarm.
- **Feel / skill / environment:** Feel: the rope never adds a hitch. Skill: roping many things (a god build tows a crowd) stays cheap. Environment: Adventure tows and Swarm throws.
- **Design call:**
  - Advisor call 4 item 1: "the per-tick Sets in collisionConsequences and rockCore". Waste 22 F1 and F2: `rockCore.update` walks every attachment and builds `new Set(bodies.map(...))` each tick (rockCore.js:124-141, playerLineBodies 49-65); `collisionConsequences` calls `protectedPlatingIds` (hullFracture.js:76-97) which does `Object.values(attachments.byId)` plus a Set every flight tick.
  - Cache both on `state.combat.attachments.revision` (bumped on create, cut and prune at attachments.js:546, 673, 706) plus the explicit flail-link invalidation rockCore already has. rockCore keeps {ratingT, tier, lineBodies, throwCable} per revision; protectedPlatingIds keeps its endpoint Set per revision plus a key of the player-mirror fields it also reads (miningTargetId, tether, remoteMassline) because those sit outside the revision.
  - The revision deliberately ignores reel and telemetry updates, which neither consumer reads, so the answer is exact. Replays stay exact.
  - Moved to wave 1 (critic): a revision-keyed cache is not flip-only; it lands after the cross-check proves exact equality.
- **Build:**
1. rockCore: compute the rating only when `attachments.revision` or the flail membership changes; reuse one Set.
2. hullFracture.protectedPlatingIds: iterate with for-in, add only active endpoints, cache per revision and mirror-key; collisionConsequences uses the cached set.
3. Cross-check test: over a 600-tick scripted rope fight (create, reel, flail, cut, re-create, player-mirror field changes) the cached rating and the cached protected-plating set equal the uncached recomputation on every tick, so a wrong invalidation fails the test. Tests: create, reel, cut, re-create a line and assert the rating recomputes only on create and cut; an NPC tow plus a player line holds plating TTL, and cutting resumes decay.
- **Files:** src/systems/rockCore.js, src/systems/hullFracture.js, src/systems/collisionConsequences.js, test/attachment-revision-caches.test.mjs (new). **Lane:** sim
- **Deletes:** The per-tick attachment walks, Set and mapped-array allocations.
- **Done means on:** Always on; the rope and wreck systems read the cached answers on the ordinary route. No flag, no default-off switch.
- **Check:** node --test test/attachment-revision-caches.test.mjs plus rock-core and hull-fracture tests; npm run -s check:sim and lock through own-tree (replay-exact). Replay-exact: every replay and the check:sim golden stay unchanged; a moved hash is a bug in this job.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1

## Bench slot (2026-12-09)

Performance slot 6c in PERFORMANCE-PLAN.md. Bench: `npm run -s check:sim-budget; the number is the counter row this job names, committed with --lower.` Run once before and once after; the job lands when that number moves past noise (counters exact) or it is reverted with two lines on why.
