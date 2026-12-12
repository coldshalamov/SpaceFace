# Quiet flight stops committing empty effect buckets

`fh2-feed-skip-empty-flipbook-commits` · Risk 2 · 75 minutes · Player value 4/5

Reduce the work submitted for an identical moving picture. Use the existing producer and its invalidation boundary. Preserve first use, final clear, generation changes, moving camera and context recovery. The target below belongs in a focused fixture. Judge frame time only on a matched batch.

## Build

Skip commitBucket for empty flipbook buckets in commitInstancedSpriteBuckets when writeCount and visibility both unchanged since last commit, retaining first empty commit that hides bucket. Sustained families still commit normally. Edge: bucket becoming empty after live writes must commit once to clear stale instances.

**Files:** `src/render/combat/instancedSpritePool.js`, `src/render/dynamicBufferRanges.js`, `test/feed-skip-empty-flipbook-commits.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Quiet flight with no flipbook effects performs zero empty-bucket commits per frame after initial hide.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.

**Bench** · Quiet flight stops committing empty effect buckets · `node --test test/feed-skip-empty-flipbook-commits.test.mjs`
