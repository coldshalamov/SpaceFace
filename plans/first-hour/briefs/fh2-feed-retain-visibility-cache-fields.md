# Busy flight stops allocating visibility entries during fast sweeps

`fh2-feed-retain-visibility-cache-fields` · Risk 2 · 75 minutes · Player value 4/5

Reduce the work submitted for an identical moving picture. Use the existing producer and its invalidation boundary. Preserve first use, final clear, generation changes, moving camera and context recovery. The target below belongs in a focused fixture. Judge frame time only on a matched batch.

## Build

Replace fresh visCache objects allocated by exactVisible on each miss with retained per-slot fields mutated in place, allocated once on capacity growth and cleared on slot reuse. Every compared key stays identical. Edge: entity or generation change must overwrite all fields before any cached result returns.

**Files:** `src/render/presentationQueries.js`, `src/render/presentationWorld.js`, `test/feed-retain-visibility-cache-fields.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

High-speed sweep across five hundred entities allocates zero visibility-cache entries after warmup.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.

**Bench** · Busy flight stops allocating visibility entries during fast sweeps · `node --test test/feed-retain-visibility-cache-fields.test.mjs`
