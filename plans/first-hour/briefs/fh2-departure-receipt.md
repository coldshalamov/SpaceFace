# A long legitimate load survives the watchdog

`fh2-departure-receipt` · Risk 3 · 90 minutes · Player value 5/5

Fix the reported three-to-five-minute wait. Make the work smaller by changing who owns it. Leave load failure, cancellation, authored appearance and context recovery intact. Never make a deadline pass by extending it, hiding a missing ship or declining the job. Use the existing load session and cook ledger.

## Build

Deliver actual completion deltas from each picture phase into its session. Filter out foreign owners, duplicate event counts and arbitrary label changes. A bounded worker operation reports completed chunks, a GPU wait reports its last real completion and the identity of the outstanding batch. Split long CPU work at the existing cursor. Stop resetting the watchdog on unrelated receipts. Keep honest failure on a nonadvancing batch and show a human action with Retry or Back.

**Files:** `src/core/loadSession.js`, `src/core/bootWork.js`, `src/render/pipelineReadiness.js`, `src/ui/loadingPresenter.js`, `test/loading-boot-resilience.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Drive the real watch with a fake foreground clock. Four minutes of useful progress completes. A dead batch with a looping movie and unrelated work still fails. A recovered context cannot credit the old job. The callback identifies the outstanding operation.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.

**Bench** · A long legitimate load survives the watchdog · `node --test test/loading-boot-resilience.test.mjs`
