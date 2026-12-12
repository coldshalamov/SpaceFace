# A wreck stays on your rope when the ship dies

`fh2-break-carry` · Risk 3 · 90 minutes · Player value 5/5

One separating hull should read as a heavy event even on integrated graphics. Use authored seams, the existing live chunk ceiling and deterministic body reuse. Preserve all gameplay mass and outcomes across quality presets. Presentation chips never collide.

## Build

Transfer the attachment to the surviving piece containing the socket. Keep the world anchor continuous. A vanished socket gives an honest cut with residual momentum.

**Files:** `src/systems/hullFracture.js`, `src/systems/tetherGameplay.js`, `src/systems/towlineTable.js`, `src/systems/masslineThrow.js`, `test/break-carry.test.mjs` **Lane:** sim

**Depends on:** fh2-break-seam

## Done in play

Kill a ship mid-swing and finish the throw. No teleport to the centre, second latch or phantom tension.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
