# Deliver one immutable hit even when the bolt slot has been reused

`fh2-engine-sim-12` · Risk 3 · 90 minutes · Player value 5/5

## Build

At contact copy the minimal effect facts into the existing hit event before freeing the row. Carry source, team, trait lineage, surface, hit point, tick and slot generation. Move damage and propagation readers to this receipt. Never retain a mutable slot view. Drain current listeners before retiring the entity lookup.

**Files:** `src/core/projectileStore.js`, `src/systems/weapons.js`, `src/systems/combat.js`, `src/combat/attackHit.js`, `src/combat/attackPropagation.js`, `src/core/physics.js`, `test/projectile-hit-snapshot.test.mjs` **Lane:** sim

**Depends on:** fh2-engine-sim-11

## Done in play

Destroy a bolt, reuse its slot for the opposite team and consume the old event. One burn and one payout still belong to the first shooter. No post-free entity lookup.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Deliver one immutable hit even when the bolt slot has been reused · `node --test test/projectile-hit-snapshot.test.mjs`
