# Heat sensitive cargo loses value while you fight overheated

`fh2-homestead-hot-cargo-spoils-during-raid-escort` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Heat sensitive export lots lose value while their carrying shuttle sits above safe temperature during a raid escort. This forces player to vent cargo bay or outrun attackers before spoilage spreads. If lot spoils fully, payment becomes scrap value only and original harvest receipt stays unpaid.

**Files:** `src/systems/siteProduction.js`, `src/systems/siteThermalModel.js`, `src/features/convoyRaid/runtime.js`, `src/ui/cargoBag.js`, `test/homestead-hot-cargo-spoils-during-raid-escort.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Escort heat sensitive lot while overheated confirm value falls vent bay during raid then deliver remaining lot at reduced price.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
