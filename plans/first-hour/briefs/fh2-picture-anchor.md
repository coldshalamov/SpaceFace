# Station details stay put across a sector origin change

`fh2-picture-anchor` · Risk 2 · 75 minutes · Player value 5/5

Bind visible bodies from committed membership changes. Keep one authoritative transform per presented body. Compare the first and next presented samples using the existing renderer fixture. Any visible body that can be hit must be identifiable on its first active frame.

## Build

Bind static roots, moving bay props and the player to one sector transform generation. Discard the outgoing interpolation bracket on transfer.

**Files:** `src/render/presentationWorld.js`, `src/render/sectorVisualTransition.js`, `src/render/presentedAnchor.js`, `src/render/stationBayTraffic.js`, `test/picture-anchor.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Return through a gate at speed and immediately lock a berth. No one-frame station smear or displaced dock cue.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
