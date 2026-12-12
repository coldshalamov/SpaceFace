# A reused slot never wears the previous pilot's face

`fh2-picture-recycle` · Risk 2 · 75 minutes · Player value 5/5

Bind visible bodies from committed membership changes. Keep one authoritative transform per presented body. Compare the first and next presented samples using the existing renderer fixture. Any visible body that can be hit must be identifiable on its first active frame.

## Build

Key slot history by generation and clear tint, dissolve, selection and damage when ownership changes. Seed previous pose from current on first use.

**Files:** `src/render/instanceLayer/instanceLayer.js`, `src/render/instanceLayer/instanceAppearance.js`, `src/render/presentationBindMemo.js`, `test/picture-recycle.test.mjs` **Lane:** render

**Depends on:** fh2-engine-render-instance-appearance-channels

## Done in play

Reuse a burning pirate slot for a blue freighter. No red flash, trail to origin or half-transparent hull.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
