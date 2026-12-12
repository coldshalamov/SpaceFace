# Faction tension reads each sector signal once

`fh2-sector-sectorsim-signal-once-per-risk-pass` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change _injectConflictTension to memoise this.signal per contested sector in a map cleared at pass start, instead of rebuilding signal objects for every faction pair naming that sector, while influence danger and contest maths stay untouched because no sector field mutation occurs during the synchronous pass.

**Files:** `src/systems/sectorSim.js`, `src/data/sectors.js`, `test/sector-sectorsim-signal-once-per-risk-pass.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Advance a contested day. Resolve each distinct sector signal once per pass. Preserve tension gains.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Faction tension reads each sector signal once · `node --test test/sector-sectorsim-signal-once-per-risk-pass.test.mjs`
