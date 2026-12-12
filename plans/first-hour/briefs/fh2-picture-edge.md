# A projectile entering the frame never arrives after the hit

`fh2-picture-edge` · Risk 3 · 90 minutes · Player value 5/5

Bind visible bodies from committed membership changes. Keep one authoritative transform per presented body. Compare the first and next presented samples using the existing renderer fixture. Any visible body that can be hit must be identifiable on its first active frame.

## Build

Cull fast movers using swept extent across the presented interval. Retain the terminal segment for the matching impact sample. Reset history on handle reuse.

**Files:** `src/runtime/projectileDrawFrames.js`, `src/render/projectileMotionPresentation.js`, `src/render/presentPath.js`, `test/picture-edge.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Move a fast bolt from outside view into a hull in one tick. The visible segment ends at contact without a second projectile.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.
