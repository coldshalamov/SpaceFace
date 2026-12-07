# AUDIO-SPINE-1 — sounds come from where they happen, the duck holds, and the player's own hits are never culled

Seat: fusion3 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push.

Changes: four narrow fixes in `src/audio/audioSystem.js` (the whole-game review, 12-07). Design call (lead):
1. Stereo pan is mirrored in camera space and patched with hand flips. Negate the camera-frame pan ONCE, in
   `play()` and in the loop updater, and delete every hand flip (search the file for the sign flips on pan).
2. Player-hit cues (the player taking a hit) play at the player's position, pan from the hit vector (where the
   shot came from), and are never distance-culled.
3. The duck does not hold: add the missing `_duckUntil` term so a duck lasts its full window.
4. Loop eviction picks by CURRENT distance to the listener (not the distance at start), and the squelch window for
   player-owned cues drops to 60 ms so rapid player fire is not swallowed.

Write the red test FIRST for each fix (a node test with a fake AudioContext/listener; reuse the existing audio test
helpers: `git grep -l "audioSystem" -- test`). Each test must fail on HEAD and pass after the fix; say so in the
receipt with the failing assertion text.

Number:
- Hand pan flips in audioSystem.js: today N (count them) → 0.
- New red-then-green audio tests: 0 → 4.

Budget: 120 minutes.

## Files
`src/audio/audioSystem.js` and new or existing tests under `test/` for it. Nothing else.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <audio tests>`
  (at most 8 test files per call).
- `node --check src/audio/audioSystem.js`; `node scripts/fleet/head-link-check.mjs` after you commit.
- Audio is not simulation: no 47-A run needed unless you touch `src/core`, `src/systems` or `src/sim` (you must not).
- No game boots, no captures.

## Do not touch
Anything outside `src/audio/audioSystem.js` and its tests. If a fix needs another file, stop and write the exact
change in the receipt.
