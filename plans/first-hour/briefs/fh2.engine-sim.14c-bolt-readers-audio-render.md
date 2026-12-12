# A bank sounds where it hit, even after the bolt is gone

`fh2-engine-sim-14c` · Risk 3 · 45 minutes · Player value 3/5

## Build

Read position, incoming direction, surface and weapon from the existing hit packet delivered by 12. Remove audio and flash dependence on the continued existence of the projectile. Leave special ordnance supported.

**Files:** `src/audio/audioSystem.js`, `src/render/vfx/weaponImpactVfx.js`, `src/combat/presentationImpact.js`, `test/projectile-hit-presentation.test.mjs` **Lane:** render

**Depends on:** fh2-engine-sim-12, fh2-feel-environment-environment-verb-sounds

## Done in play

Drain two delayed hits after slot reuse. Hear and see one impact at each original surface with zero bolt entity lookups.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.

**Bench** · A bank sounds where it hit, even after the bolt is gone · `node --test test/projectile-hit-presentation.test.mjs`
