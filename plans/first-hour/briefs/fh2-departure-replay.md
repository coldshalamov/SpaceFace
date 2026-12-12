# A second launch pays only for the changed loadout

`fh2-departure-replay` · Risk 3 · 90 minutes · Player value 5/5

Fix the reported three-to-five-minute wait. Make the work smaller by changing who owns it. Leave load failure, cancellation, authored appearance and context recovery intact. Never make a deadline pass by extending it, hiding a missing ship or declining the job. Use the existing load session and cook ledger.

## Build

Retain immutable decoded assets across menu return, sharing by content hash, loader version and renderer configuration. Release world instances and subscriptions exactly once. Use the existing residency budget to evict unreferenced assets. Reuse driver readiness only inside the same context. Invalidate the changed hardpoint and material set on refit.

**Files:** `src/core/loadSession.js`, `src/render/renderer.js`, `src/render/renderPackageLoader.js`, `src/render/residencyManager.js`, `test/departure-replay.test.mjs` **Lane:** render

**Depends on:** fh2-departure-ticket

## Done in play

Launch, back out, choose a different weapon, launch again. Reuse the unchanged hull, rebuild the new weapon, and ensure one ship, one set of listeners and no old uniforms. GPU reset forces a fresh admission.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.

**Bench** · A second launch pays only for the changed loadout · `node --test test/departure-replay.test.mjs`
