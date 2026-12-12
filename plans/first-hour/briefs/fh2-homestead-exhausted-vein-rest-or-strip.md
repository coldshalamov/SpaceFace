# Spent veins can be rested or stripped one last time

`fh2-homestead-exhausted-vein-rest-or-strip` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Boring a depleted vein offers resting it for regrowth or stripping final rich pocket at lower yield. This is shown on survey with recovery time before drill touches rock. If pocket charge was already claimed, survey marks vein exhausted and blocks duplicate rich seam payout.

**Files:** `src/systems/fieldDepletion.js`, `src/systems/drillFieldModel.js`, `src/systems/siteSurvey.js`, `src/ui/asteroid/asteroidController.js`, `test/homestead-exhausted-vein-rest-or-strip.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Survey depleted vein choose strip final pocket hit depleted yield then rest rock confirm rich seam cannot pay twice.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
