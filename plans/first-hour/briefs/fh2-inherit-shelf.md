# The Rig tells a discovery from a purchase

`fh2-inherit-shelf` · Risk 3 · 90 minutes · Player value 5/5

Borrow in the Pit, own in Adventure. Resolve one catalogue id to actual stock, a working route and the active pilot's capped fitted rank. Keep the three milestone blueprints, Yard Chit and Saucer credential separate from learning about gear. No free stats, duplicate wallets or compulsory Swarm for ordinary progression.

## Build

Resolve Seen, Stocked, Owned and Fitted from their actual readers. Replace the unavailable action with the next source or compatible slot. Keep price, point cost and rank distinct.

**Files:** `src/data/rigShelves.js`, `src/data/swarmCrossover.js`, `src/ui/screens/rig.js`, `src/ui/orrery/rigLayouts.js`, `test/inherit-shelf.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** fh2-inherit-route, fh2-d-rig-screen

## Done in play

Discover a fitting, earn early stock, buy it and fit it. Follow each state and the balance through reopening.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
