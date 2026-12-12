# Hit the wing and the wing comes off

`fh2-break-seam` · Risk 3 · 90 minutes · Player value 5/5

One separating hull should read as a heavy event even on integrated graphics. Use authored seams, the existing live chunk ceiling and deterministic body reuse. Preserve all gameplay mass and outcomes across quality presets. Presentation chips never collide.

## Build

Choose the nearest valid authored seam in local impact coordinates, with stable tie breaking. Keep the central wreck as the largest throwable piece and carry its markings.

**Files:** `src/systems/hullFracture.js`, `src/systems/collisionConsequences.js`, `src/combat/impulseKernel.js`, `src/data/hullFractureSeams.js`, `test/break-seam.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Mirror a hard impact across the same hull. The released part changes sides without doubling the kill.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
