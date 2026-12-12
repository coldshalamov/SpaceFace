# Maw debris cleanup scans bodies once per sync

`fh2-sector-maw-worksite-owned-pass` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change syncMawWorksite to collect live owned bodies by slot in one entityList pass before retiring spent or lost slots, instead of rescanning entityList inside the terminal-row loop, while keeping every exact-owned duplicate eligible for retirement and material fragments untouched as before.

**Files:** `src/missions/mawWorksite.js`, `src/systems/missions.js`, `test/sector-maw-worksite-owned-pass.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Lose a Maw body and sync the worksite. Retire all exact twins in at most one traversal and retain the failure message.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Maw debris cleanup scans bodies once per sync · `node --test test/sector-maw-worksite-owned-pass.test.mjs`
