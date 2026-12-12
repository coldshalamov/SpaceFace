# Station lights reuse the same resolved roots

`fh2-feed-memoize-light-target-roots` · Risk 2 · 75 minutes · Player value 4/5

Reduce the work submitted for an identical moving picture. Use the existing producer and its invalidation boundary. Preserve first use, final clear, generation changes, moving camera and context recovery. The target below belongs in a focused fixture. Judge frame time only on a matched batch.

## Build

Memoize each light target resolved root in updatePresentedSceneMatrices, validating cached root parent and target ancestry stamp before skipping ancestor walk. Recompute walk only after reparenting, visibility flips or scene-root changes invalidate stamp. Edge: hidden target under visible light must still receive updateWorldMatrix exactly once.

**Files:** `src/render/presentedSceneMatrices.js`, `src/render/staticChildMatrices.js`, `test/feed-memoize-light-target-roots.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Static factory scene with eight aimed lights performs zero ancestor walks per frame after first resolution.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.

**Bench** · Station lights reuse the same resolved roots · `node --test test/feed-memoize-light-target-roots.test.mjs`
