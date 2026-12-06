# W2-CANVAS-ENCODE — no image is compressed on the main thread while the player is loading or flying

Seat: zcode (builder; render + screens files that no other running builder touches). The design call is made below; build exactly that. Commit by exact paths when your checks pass. Do not push.

Changes: three places compress pictures on the main thread at the moments a player feels it.
1. **Loading and flight.** Every canvas-built texture (hull decals, signage, plates) is PNG-encoded into the browser's texture cache the moment it is built. That happens during loading and in the first minutes of flight, as a ~600 ms burst of encodes. After this change a build only queues the texture. One drain encodes one texture per UI frame, and only on the title, in a station, or in pause. A second launch still starts warm.
2. **Flight clips.** When no worker encoder is available, the flight-clip recorder JPEG-encodes full frames on the main thread during flight. After this change that fallback is gone: with no worker or WebCodecs backend, clips are unavailable and the Clips screen says so.
3. **Save.** Pressing Save encodes a full-screen PNG of the live canvas, then throws most of it away to fit a 24 KB slot picture. After this change Save draws the canvas once into a 160×90 canvas and encodes one small JPEG.

Number:
- Texture-cache PNG encodes started during loading or flight: one per built texture → 0.
- Main-thread full-frame JPEG encodes in flight: up to 10/s in the fallback → 0.
- Full-size PNG encodes per Save click: 1 → 0, replaced by one 160×90 JPEG.

Budget: 2.5 hours.

## Why (lines on HEAD 848c1dbdfc1; re-find them with `git grep -n` before editing)
- **Texture cache.**
  - `src/render/visualFactory.js:~426` calls `persistCanvasTexture(key, t)` on every cache-miss build.
  - `src/render/canvasTextureStore.js:101-124` calls `canvasToPngBlob(image)` right away. That is `toBlob`, line ~79.
- **Flight clips.** `src/ui/screens/flightFootageCapture.js:~532-557` (`captureFrame`) holds the main-thread fallback: `encoding` flag, `canvas.toBlob(land, 'image/jpeg', 0.88)`, and ring push. It runs when there is no `claim` and no usable worker slot. The worker `convertToBlob` path (~117) and the WebCodecs path are the real encoders.
- **Save.** `src/ui/screens/saveLoad.js:~1705-1716` calls `capturePhotoPngAsync(canvas)` (`src/ui/screens/pause.js:~826`) on the live canvas. It hands the full PNG to `boundSlotThumbnail` (`src/save/slotStill.js`), which redraws it at 160×90 as a JPEG when it is over 24 KB, which is always.

## Build (the design call; do not redesign it)
1. **`canvasTextureStore.js`: a queue and a one-at-a-time drain.**
   - `persistCanvasTexture(key, texture)` only enqueues `{key, texture, meta}`:
     - dedupe by key, with the latest winning;
     - cap at 256 entries, dropping the oldest;
     - no `toBlob` at enqueue.
   - Export `drainCanvasTextureStoreOne()`:
     - It does nothing until `hydrateCanvasTextures` has opened the store, and nothing while an encode is already in flight.
     - Otherwise it takes the oldest entry. It skips the entry if `texture.image` is gone or has no `toBlob`. It then encodes with the existing `canvasToPngBlob` and puts the result with the existing `idbPut`.
     - It returns whether it started an encode.
   - Export `canvasTextureStorePending()`, which returns the queue length.
   - `pendingPuts` and its flush at hydrate stay as they are.
   - No worker and no `createImageBitmap` encode: `toBlob` is already the browser's async encoder. The goal is only to start it at a time the player does not feel.
2. **`src/main.js`: the one caller.**
   - `main.js` already imports `onUiFrame` from `./ui/uiFrameClock.js` and owns `state`. Register one `onUiFrame` callback that calls `drainCanvasTextureStoreOne()` when all of these hold:
     - `canvasTextureStorePending() > 0`;
     - `state.mode` is the title menu after the title is interactive, a station or docked screen, or pause;
     - no loading screen is up.
   - Find the real `state.mode` names with `git grep -n "state.mode = '" src`. Never call it in flight, in combat, or during loading.
   - The callback returns `true` so it stays registered. No `setInterval` or `setTimeout`; `test/one-frame-loop.test.mjs` forbids raw timers.
   - The later title-idle job will move this caller into its dwell-lane runner. Keep it one small block, so that move is a cut and paste.
3. **`flightFootageCapture.js`: delete the main-thread fallback.**
   - Delete the `encoding` flag, the `canvas` and `context` used only by it, the `toBlob` call, and its ring push.
   - When a frame arrives with no `claim`, no usable worker slot and no WebCodecs backend, close the frame and mark capture unavailable through the existing status the Clips screen reads. Find it with `git grep -n "unavailable\|status" src/ui/screens/flightFootage*.js`.
   - The Clips screen must say clips are unavailable, not show an empty list as if nothing was recorded.
4. **`slotStill.js` and `saveLoad.js`: one small capture.**
   - Add `captureSlotStill(canvas)` to `src/save/slotStill.js`:
     - Draw `canvas` once into a 160×90 2D canvas.
     - Encode it once with `toDataURL('image/jpeg', 0.7)`. A 160×90 encode is about a millisecond.
     - Return the data URL only when it is within `SLOT_THUMB_MAX_BYTES`; otherwise return `undefined`.
   - Before writing it, read how `capturePhotoPngAsync` gets real pixels from the WebGL canvas (a forced draw, `preserveDrawingBuffer`, or a draw-then-read in one task), and do the same. The still must not be black.
   - In `saveLoad.js`, replace the `capturePhotoPngAsync(canvas)` call with `captureSlotStill(canvas)`, and keep `thumbnailSource`.
   - `boundSlotThumbnail` keeps its read-side role. Its redraw branch is no longer needed by Save. Delete the branch if nothing else calls `boundSlotThumbnail` with a source (`git grep -n boundSlotThumbnail`); otherwise leave it.
   - `capturePhotoPngAsync` stays for Photo Mode export.
5. **`test/no-canvas-encode-in-play.test.mjs` (new): a guard.**
   - Scan git-tracked `src` for `toDataURL(`, `toBlob(`, `convertToBlob(` and `getImageData(`, and fail on any file outside a fixed allow-list.
   - The allow-list:
     - `canvasTextureStore` (the drain);
     - `slotStill`;
     - `pause.js` (Photo Mode);
     - `logbookMedia`;
     - the footage worker and codec files;
     - the dev tools (`agentFeedback`, `shipShot`, `shipPreview`, `fleetLook`, `asteroidInteriorPreview`);
     - the screen-only `getImageData` readers (`hullPoster`, `hullSchematic`, `shipworks`, `asteroidRenderer3d`, `flightFootage`).
   - Each allow-list entry gets a one-line reason.

**Not in this job:** the dev feedback pill's mount in `uiRoot.js`. It is the owner's Mark tool in the Dev launcher and only captures on a click.

## Checks
- New `test/canvas-texture-store-deferred.test.mjs`. Use a fake texture whose `image.toBlob` counts calls, and assert:
  - `persistCanvasTexture` makes zero `toBlob` calls;
  - `drainCanvasTextureStoreOne` before hydrate does nothing;
  - after a faked open store it encodes exactly one per call, and none while one is in flight;
  - the 257th enqueue drops the oldest;
  - a duplicate key replaces;
  - a texture whose image was cleared is skipped.
  - Fake IndexedDB the way existing canvas-store tests do: `git grep -ln canvasTextureStore test`.
- New `test/flight-footage-no-main-thread-encode.test.mjs`: with no usable worker encoder and no WebCodecs backend, `captureFrame` never calls `canvas.toBlob` and the status reads unavailable.
- Extend `test/fb-save-slot-label-still.test.mjs`: the Save click makes one small-canvas encode (160×90 JPEG ≤ 24 KB) and no `capturePhotoPngAsync`/`toBlob` on the live canvas.
- Main-thread gate: a test, or an addition to an existing `main.js` drain test if one fits, that the drain is not called while `state.mode` is flight. If `main.js` is too heavy to import in a test, put the gate predicate in `canvasTextureStore.js` as a pure exported `canvasDrainAllowed(mode, loading)`, test that, and have `main.js` call it.
- Run, through the watchdog only, at most 8 files per call:
  - the new tests;
  - `test/fb-save-slot-label-still.test.mjs`;
  - `test/pq-159-03-photo-mode.test.mjs`;
  - `test/one-frame-loop.test.mjs`;
  - every test file `git grep -ln "canvasTextureStore\|flightFootageCapture\|slotStill\|captureSlotStill" test` lists.
  - Command: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`.
  - Anything red must be red on HEAD too (prove it), or be fixed.
- `npm run -s check:sim` must still print sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
- No game boots and no captures.

## Report
Lead with done or not done. Give the commit sha(s), what the Clips screen now says with no encoder, and anything unverified.
