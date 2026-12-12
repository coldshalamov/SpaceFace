# Noisy running sites attract raiders at export time

`fh2-homestead-loud-site-draws-raiders-to-rock` · Risk 3 · 90 minutes · Player value 3/5

A yard earns its keep by changing how you fly and what you can physically recover. Use existing site, custody and settlement commands. Keep cargo conserved, failures recoverable and existing sites productive. Show choices at the owning work surface.

## Build

Running machines raise site signature and louder layouts draw raiders to the rock during export instead of quiet stations. This lets player throttle a machine to go quiet before launching cargo. If signature peaks during defense, raiders seize one unguarded store lot only.

**Files:** `src/systems/siteSignatureModel.js`, `src/systems/worldSiteRuntime.js`, `src/features/convoyRaid/encounter.js`, `test/homestead-loud-site-draws-raiders-to-rock.test.mjs`, `src/save/migrations.js`, `src/data/saveVersion.js`, `src/save/registry.js` **Lane:** sim

**Depends on:** None

## Done in play

Run furnace constantly launch export watch raiders arrive then throttle furnace next run and launch past them unnoticed.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.
