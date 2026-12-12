# Adding one prop stops rebuilding the whole draw group

`fh2-feed-incremental-projection-group-rows` · Risk 2 · 75 minutes · Player value 4/5

Reduce the work submitted for an identical moving picture. Use the existing producer and its invalidation boundary. Preserve first use, final clear, generation changes, moving camera and context recovery. The target below belongs in a focused fixture. Judge frame time only on a matched batch.

## Build

Make refreshCompiledProjectionGroup update only added or removed child rows instead of remapping every child after childadded or childremoved microtasks. Retained index order and null fallback rows stay identical for untouched children. Edge: swapped geometry or material on existing child must rebuild that row alone.

**Files:** `src/render/compiledWorldDrawCommands.js`, `src/render/post/spaceRenderGraph.js`, `test/feed-incremental-projection-group-rows.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Adding one mesh to a fifty-child projection group rewrites exactly one compiled row in the refresh.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.

**Bench** · Adding one prop stops rebuilding the whole draw group · `node --test test/feed-incremental-projection-group-rows.test.mjs`
