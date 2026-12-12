# Cross a jump without unloading the world twice

`fh2-departure-turn` · Risk 3 · 90 minutes · Player value 5/5

Fix the reported three-to-five-minute wait. Make the work smaller by changing who owns it. Leave load failure, cancellation, authored appearance and context recovery intact. Never make a deadline pass by extending it, hiding a missing ship or declining the job. Use the existing load session and cook ledger.

## Build

Use the chosen jump destination as a cancellable preparation request. Retain the departure set until arrival commits. Borrow already-resident material and geometry shared by both sectors and bound speculative bytes by unused budget. A course change cancels only its unreferenced work. Fall back to the existing safe transition if the target is still preparing.

**Files:** `src/core/loadSession.js`, `src/render/renderer.js`, `src/render/renderPackageLoader.js`, `src/render/openingAdmission.js`, `test/departure-turn.test.mjs` **Lane:** render

**Depends on:** fh2-departure-ticket

## Done in play

Start a jump with a tethered load, cancel, select a different destination and complete it. The original world remains intact until commitment, then exactly one destination publishes. No loss of custody or arrival pop.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.

**Bench** · Cross a jump without unloading the world twice · `node --test test/departure-turn.test.mjs`
