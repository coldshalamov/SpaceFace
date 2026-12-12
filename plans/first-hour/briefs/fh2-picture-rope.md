# The cable stays bolted to both moving ships

`fh2-picture-rope` · Risk 3 · 90 minutes · Player value 5/5

Bind visible bodies from committed membership changes. Keep one authoritative transform per presented body. Compare the first and next presented samples using the existing renderer fixture. Any visible body that can be hit must be identifiable on its first active frame.

## Build

Resolve both sockets from the same bracket as their hulls. At membership changes snap only the discontinuous end to a valid new sample. Remove the line on the committed cut.

**Files:** `src/runtime/combatLineFrames.js`, `src/render/masslinePresentation.js`, `src/render/presentedAnchor.js`, `src/core/renderTable.js`, `test/picture-rope.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

Skip a publication during a hard orbit, then cut. No line to the previous tick, previous id or world origin.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.
