# Compare clean title money against fast fence money at dock

`fh2-homestead-lawful-or-fence-yard-price-choice` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Yard quotes show lawful price and fence price side by side with lien risk and saturation penalty before player commits. This is public clean title versus fast illicit credits with later claims. If quote fingerprint changes after loading, refuse settlement and require fresh quote at same dock.

**Files:** `src/shipjack/yardOperations.js`, `src/shipjack/market.js`, `src/systems/shipjack.js`, `src/ui/station/screens/market.js`, `test/homestead-lawful-or-fence-yard-price-choice.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Dock with lien vessel compare both quotes choose fence sale then reload old save elsewhere confirm old quote is refused.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
