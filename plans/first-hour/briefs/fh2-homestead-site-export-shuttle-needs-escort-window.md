# Give a loaded export shuttle a fighting chance

`fh2-homestead-site-export-shuttle-needs-escort-window` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

When the pilot launches a full shuttle, expose a flyable interception lane through the existing convoy event. Let the pilot escort it or trust installed defences. Settle only the actual delivered lot. Never destroy an absent player’s yard on a timer.

**Files:** `src/systems/siteLogistics.js`, `src/systems/worldSiteRuntime.js`, `src/systems/fieldDepletion.js`, `src/systems/trafficConvoyOps.js`, `test/homestead-site-export-shuttle-needs-escort-window.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Load a full export store launch its shuttle then defend one pass and receive payment for exactly delivered lots only.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
