# Repeated shadow requests stop touching flags every call

`fh2-feed-coalesce-shadow-refresh-requests` · Risk 2 · 75 minutes · Player value 4/5

Reduce the work submitted for an identical moving picture. Use the existing producer and its invalidation boundary. Preserve first use, final clear, generation changes, moving camera and context recovery. The target below belongs in a focused fixture. Judge frame time only on a matched batch.

## Build

Coalesce scheduleRealtimeShadowRefresh calls per light between presents, recording requested state once and applying needsUpdate only on first change per present, instead of rewriting shadowMap and shadow flags on every request. Design preserves missed-vsync skip owned by shouldRefreshRealtimeShadowMap. Edge: context loss must force fresh application next present.

**Files:** `src/render/shadowPresentCadence.js`, `src/render/renderer.js`, `test/feed-coalesce-shadow-refresh-requests.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Ten refresh requests for one light between presents write shadow needsUpdate flags exactly once total.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.

**Bench** · Repeated shadow requests stop touching flags every call · `node --test test/feed-coalesce-shadow-refresh-requests.test.mjs`
