# Rerouting live cable blacks out machines downstream for seconds

`fh2-homestead-live-cable-reroute-pauses-downstream` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Rerouting a live cable during production forces a rover present power cut affecting machines downstream for ten seconds. This accepts brief shutdown to fix layout instead of rebuilding rock. If cut severs return path, rover stays supplied by entrance battery and machines restart safely.

**Files:** `src/systems/siteLogistics.js`, `src/systems/siteStructuralModel.js`, `src/systems/asteroidSites.js`, `src/ui/asteroid/asteroidController.js`, `test/homestead-live-cable-reroute-pauses-downstream.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Cut live cable while furnace runs watch downstream machines pause ten seconds reconnect cable confirm production resumes without lost lots.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
