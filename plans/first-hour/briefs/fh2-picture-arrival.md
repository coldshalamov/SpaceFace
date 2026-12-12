# A new ship cannot spend its first frame invisible

`fh2-picture-arrival` · Risk 2 · 75 minutes · Player value 5/5

Bind visible bodies from committed membership changes. Keep one authoritative transform per presented body. Compare the first and next presented samples using the existing renderer fixture. Any visible body that can be hit must be identifiable on its first active frame.

## Build

Consume the spawn delta against prebound archetypes before submitting its first pose. A coalesced batch must retain every body id even when the batch is mostly bolts.

**Files:** `src/render/spawnReconcileGate.js`, `src/render/presentationPublisher.js`, `src/render/renderer.js`, `src/render/sectorArchetypeBank.js`, `test/picture-arrival.test.mjs` **Lane:** render

**Depends on:** fh2-resident-raider

## Done in play

Publish bolts plus one heavy in the same step. Draw the heavy immediately and do no whole-world reconcile for a bolt-only batch.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
