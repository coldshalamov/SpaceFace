# fh2-engine-render-fence-delete: One moment per frame: the snapshot fence is deleted

- **Player gets:** Ship, circle, rope and shots come from one instant: no body is ever on a different clock from the thing attached to it.
- **Feel / skill / environment:** Feel: the frame the owner called "the frame" reads clean. Skill: aiming lead is true. Environment: none.
- **Design call:**
- Absorbs `engine.presented-clock-accessors`' render half and `mine-engine-audits.pres-one-clock-presented-moment`. `snapshotFence.js` (2,187 lines), `presentationBindMemo.js` and `presentationPublisher.js` go. `worldFrame.js` is the FrameClock: `gameNow`, present the table slot pair at `gameNow - D`, clamp to the newest published tick plus D, never extrapolate.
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
- **Depends on:** fh2-engine-render-worker-single-publish, fh2-engine-render-main-lane-delete
- **Wave:** 2
