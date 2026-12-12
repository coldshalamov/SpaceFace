# Engine trails publish once per frame instead of per spawn

`fh2-feed-batch-lean-streak-commits` · Risk 2 · 75 minutes · Player value 4/5

Reduce the work submitted for an identical moving picture. Use the existing producer and its invalidation boundary. Preserve first use, final clear, generation changes, moving camera and context recovery. The target below belongs in a focused fixture. Judge frame time only on a matched batch.

## Build

Remove per-spawn commitFamily streak call from _spawnLeanStreak, deferring streak publication to once-per-frame _commitLeanEffects with all spawns that frame included. First-frame read preserved because commit still precedes draw. Edge: spawn during post-commit event tails must publish next frame, never mid-commit.

**Files:** `src/render/vfx.js`, `src/render/vfx/gpuParticlePool.js`, `test/feed-batch-lean-streak-commits.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Sustained engine trails from twenty ships cause exactly one streak family commit per presented frame.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.

**Bench** · Engine trails publish once per frame instead of per spawn · `node --test test/feed-batch-lean-streak-commits.test.mjs`
