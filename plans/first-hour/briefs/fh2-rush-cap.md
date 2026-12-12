# One lookup pass for a hold full of salvage

`fh2-rush-cap` · Risk 3 · 90 minutes · Player value 5/5

Save the frame where the pilot did something worth watching. Compare the same launch or fixed-step encounter on the same machine. Never defer input, confirmed contact, a death, its ownership or an inventory transaction for a pretty graph.

## Build

Replace capVictimIndices' indexOf per overflow victim with one pass over the authoritative list for multi-victim removals. Match exact object identity, keep the existing oldest-first selection and missing-body fallback. Keep the single eviction cheap.

**Files:** `src/systems/lootShards.js`, `test/rush-cap.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Evict a mixed burst with a recycled id and missing row. Remove only the original objects, once each. One list pass for the whole batch.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · One lookup pass for a hold full of salvage · `node --test test/rush-cap.test.mjs`
