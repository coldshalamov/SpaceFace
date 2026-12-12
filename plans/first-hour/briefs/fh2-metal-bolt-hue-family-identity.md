# Bolt colours identify weapon families in dogfights

`fh2-metal-bolt-hue-family-identity` · Risk 2 · 75 minutes · Player value 3/5

Industrial hulls have a job you can read in silhouette. Work in the active authored package for the named hull or family. Reuse the current material atlas, pivots and batches. No added hot-path traversals, variant compiles, collisions or markings over the Hitch nose art. Compare at play zoom.

## Build

Assign bolt hue through existing boltHueFor family mapping in recipes so pulse, heavy and beam bolts keep distinct colours in flight. This makes threat readable by tracer colour before impact. If a weapon lacks hue family data, recipe fallback warm hue applies once at resolveWeaponRecipe time.

**Files:** `src/render/weapons/boltHue.js`, `src/render/weapons/recipes.js`, `src/render/weapons/presenter.js`, `test/metal-bolt-hue-family-identity.test.mjs` **Lane:** render

**Depends on:** None

## Done in play

In Swarm crossfire, face pulses heavies and beams together and confirm bolt colour alone tells which weapon family is firing at you.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
