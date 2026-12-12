# Count real work before the exact submission exists

`fh2-departure-progress` · Risk 3 · 90 minutes · Player value 5/5

On this laptop Adventure entered current-sector after required meshes and remained there until the load watchdog fired. The owner's longer launches also finish after three to five minutes. Both paths need a much shorter preparation. The amount of work and whether it can complete are separate concerns.

## Build

Expose the exact flight actor's outstanding leg through the existing load session before openingSubmission is assigned. Count completed actor prepares, shader groups and texture batches with beginBootWork. Add the last pending leg to the existing failure detail. The player sees plain progress and can leave, while developers see the resource id in the existing log. Clear it on success, ownership change and cancellation.

**Files:** `src/render/renderer.js`, `src/render/pipelineReadiness.js`, `src/core/bootWork.js`, `src/ui/loadingPresenter.js`, `test/departure-progress.test.mjs` **Lane:** render

**Depends on:** fh2-departure-receipt

## Done in play

At Helios a slow actor is distinguishable from a frozen link. Paused or stale work earns no credit. A real completion advances the card only once.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.

**Bench** · Count real work before the exact submission exists · `node --test test/departure-progress.test.mjs`
