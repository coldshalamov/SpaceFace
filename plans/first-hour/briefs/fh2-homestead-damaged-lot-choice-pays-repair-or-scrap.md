# Damaged cargo pays scrap until you fit its missing part

`fh2-homestead-damaged-lot-choice-pays-repair-or-scrap` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

A damaged export lot arrives at the site receiver with repair part list and scrap value shown before acceptance. This pays full market price only after physical parts are installed. If a needed part is missing, hold the lot unpaid and keep it recoverable beside receiver.

**Files:** `src/systems/worldSiteRuntime.js`, `src/systems/siteProduction.js`, `src/economy/marketModel.js`, `src/ui/asteroid/asteroidScreen.js`, `test/homestead-damaged-lot-choice-pays-repair-or-scrap.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Deliver damaged lot without required valve confirm unpaid hold then install valve from hold and receive full price once.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
