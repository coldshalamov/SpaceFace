# One first-picture request from New Game through Continue

`fh2-departure-join` · Risk 3 · 90 minutes · Player value 5/5

Fix the reported three-to-five-minute wait. Make the work smaller by changing who owns it. Leave load failure, cancellation, authored appearance and context recovery intact. Never make a deadline pass by extending it, hiding a missing ship or declining the job. Use the existing load session and cook ledger.

## Build

Replace the two New Game callbacks into waitForRequiredOpeningPicture with one owner call. The existing promise cache already joins same-owner work. Preserve that property when carrying the receipt through scene, GPU and physics progress. Continue and Retry must consume the same contract. Remove the second wrapper after the callers move. Preserve exact rejection codes and stale owner checks.

**Files:** `src/main.js`, `src/core/newGameStartTransition.js`, `src/core/loadSession.js`, `src/render/pipelineReadiness.js`, `test/opening-loading-admission.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

A mocked slow success enables input only after its own physics and image agree. A late completion from a replaced save cannot release the current veil. Count one owner request per generation, even when a UI subscriber attaches late.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.

**Bench** · One first-picture request from New Game through Continue · `node --test test/opening-loading-admission.test.mjs`
