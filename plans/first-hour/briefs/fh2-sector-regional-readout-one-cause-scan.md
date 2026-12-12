# Sector cards read faster with one cause scan

`fh2-sector-regional-readout-one-cause-scan` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change regionalEcologyReadout so openCausesFor runs once and its list feeds counterBiasFor, the wound counts and unresolvedCauses instead of three separate Object.values filters, while woundPressureFor accepts that list too, preserving missing-profile and empty-cause behaviour exactly.

**Files:** `src/systems/regionalEcology.js`, `src/economy/regionalSupply.js`, `test/sector-regional-readout-one-cause-scan.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Open a sector after a cause resolves. Collect open causes once for that readout and preserve danger and law values.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Sector cards read faster with one cause scan · `node --test test/sector-regional-readout-one-cause-scan.test.mjs`
