# Rush Hour shares a periapsis

`fh2-orbit-freight` · Risk 3 · 90 minutes · Player value 4/5

Lagrange is billiards on a bent table. Use the authored gravity core, rim and jump runways. Each change must affect motion before any text changes. Loose stock rests until touched. Preserve free flight outside the field.

## Build

Use opposite tangents at different radii for the two convoys. A sideways shove makes them trade lanes under the same field. Keep the centre dangerous for both.

**Files:** `src/systems/swarmCourseTwists.js`, `src/systems/lagrangeCrucible.js`, `test/orbit-freight.test.mjs` **Lane:** sim

**Depends on:** fh2-backhalf-sixteen

## Done in play

Pass untouched without a crash, then intercept one at the inner crossing.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
