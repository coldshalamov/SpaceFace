# Never lose the ship behind a moving doorway

`fh2-picture-turn` · Risk 2 · 75 minutes · Player value 5/5

Bind visible bodies from committed membership changes. Keep one authoritative transform per presented body. Compare the first and next presented samples using the existing renderer fixture. Any visible body that can be hit must be identifiable on its first active frame.

## Build

Evaluate camera-to-player obstruction against moving gate geometry at the presented pose. Cut only intersecting foreground parts and keep the gameplay edge visible.

**Files:** `src/render/cameraOccluders.js`, `src/render/foundrySightlineCutaway.js`, `src/render/cameraClearanceGuard.js`, `test/picture-turn.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Fly beneath the closing press and lock across it. Pilot stays visible while the collision face remains clear.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
