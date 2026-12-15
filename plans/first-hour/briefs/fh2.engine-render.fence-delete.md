# fh2-engine-render-fence-delete: One moment per frame: the snapshot fence is deleted

- **Player gets:** Ship, circle, rope and shots come from one instant: no body is ever on a different clock from the thing attached to it.
- **Feel / skill / environment:** Feel: the frame the owner called "the frame" reads clean. Skill: aiming lead is true. Environment: none.
- **Design call:**
- Absorbs `engine.presented-clock-accessors`' render half and `mine-engine-audits.pres-one-clock-presented-moment`. `snapshotFence.js` (2,187 lines), `presentationBindMemo.js` and `presentationPublisher.js` go. `worldFrame.js` is the rendered-frame clock over the presented pair: main's `DisplayClock` picks one presented moment per displayed frame from the newest committed publication, the renderer draws the pair there, and the worker owns the target tick. Never extrapolate.
- Rebuild.E critic 11: when the clock is outside the 8-slot ring, the feed holds the newest slot; stated, tested.
- Single-writer note: this job is the only writer of `src/core/presentationRunner.js` for the fence removal; the main-lane delete (wave 1) has landed.
- **Build:**
1. Move the last fence readers to `presented()`; delete `snapshotFence.js`.
2. Delete `presentationBindMemo.js` and `presentationPublisher.js`.
3. Delete the fence tests (`snapshot-fence-*`); add one test for hold-at-newest.
4. Add `test/presented-clock-one.test.mjs`: drives a recorded flight and asserts only one presented clock remains (no `snapshotFence` import anywhere).
- **Files:** src/render/snapshotFence.js, src/render/presentationBindMemo.js, src/render/presentationPublisher.js, src/render/worldFrame.js, src/render/frameView.js, src/core/presentationRunner.js, src/render/renderer.js. **Lane:** render
- **Deletes:** snapshotFence, presentationBindMemo, presentationPublisher.
- **Done means on:** One clock in every route.
- **Check:** `node --test test/presented-reader.test.mjs`; `npm run -s check:sim`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-worker-single-publish, fh2-engine-render-main-lane-delete, fh2-perf-main-lane-bench, fh2-perf-frame-bench
- **Wave:** 2

## Performance plan amendment (2026-12-09, PERFORMANCE-PLAN.md)

- **Design call:** Main's `DisplayClock` (I2) keeps one presented moment per displayed frame from the newest committed publication; there is no demand clock and no `targetTick` header word. Remove the _fencePack* state, the pack wallet and the degrade twin in the same job. The worker half that was `fh2-perf-display-clock` is superseded 12-15 by the TIME foundation jobs (TIME-2); this job stays one writer of `presentationRunner.js` and `worldFrame.js`.
- **Depends on:** fh2-engine-render-worker-single-publish, fh2-engine-render-main-lane-delete, fh2-perf-main-lane-bench, fh2-perf-frame-bench

## Risk tier and checks

Tier 3. Simulation, boot, save or input reach: focused node --test through the live route, npm run -s check:sim, behaviour-lock for replays it can move, and an old-save fixture for any saved shape. Check through node scripts/test-kit/own-tree.mjs --own=<your files>. One strongest reviewer, one fix round. No game boots.

## Done when

- Bench: `node scripts/engine/main-lane-bench.mjs --scene=swarm6`
- Before number (source): Publisher plus fence plus presentationWorld ms and bytes per frame, once.
- Target: Fence and publisher cost zero and no per-frame allocation.
- Run once before and once after; if the number does not move past noise, revert with two lines on why. The old path is deleted in the same job.

## Stop rules

- Hard budget: 90 minutes; at the budget commit what is green and wired in, or revert.
- A moved golden is noted (hash and replay), not chased; at most 10 minutes of hash forensics.
- Off-route edge cases get a note unless they crash, lose input or corrupt a save.
- One review fix round. Delete the old path in the same job. Never a capture campaign.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-main-lane-bench: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
