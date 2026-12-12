# Broken site machines wait for the exact part you carry in

`fh2-homestead-broken-machine-needs-physical-part` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Let the damaged machine request the matching salvage part from the rover at its cell. Fitting a recovered part completes a physical repair without cash. Retain the normal paid repair if the part is unavailable.

**Files:** `src/systems/worldSiteRuntime.js`, `src/systems/siteProduction.js`, `src/systems/asteroidSites.js`, `src/ui/asteroid/asteroidController.js`, `test/homestead-broken-machine-needs-physical-part.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** fh2-u-site-machine-hulls

## Done in play

Break furnace carry replacement valve to its rock install valve beside hot machine wait cooldown confirm production resumes once.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
