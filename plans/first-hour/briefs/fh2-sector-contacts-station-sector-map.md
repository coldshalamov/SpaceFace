# Kept contacts resolve stations without scanning sectors

`fh2-sector-contacts-station-sector-map` · Risk 3 · 90 minutes · Player value 4/5

Remove repeated work from a real Adventure operation. The named count is a fixture assertion at the producer, never a new telemetry system or a prediction of FPS. Use the current indexes first. Keep iteration order, stale-id removal, RNG use, saves and payouts identical.

## Build

Change sectorOfStation to read a module-load Map from station id to sector id built once from static SECTORS, mirroring the existing by-id maps elsewhere, instead of scanning every sector and station array per talk or deed lookup, with first-sector-wins on any duplicate station id.

**Files:** `src/systems/stationContacts.js`, `src/data/sectors.js`, `test/sector-contacts-station-sector-map.test.mjs` **Lane:** sim

**Depends on:** None

## Done in play

Talk at two stations in different sectors. No sector traversal per contact. Preserve regional lines.

Exercise the producer through the named test in own-tree. Run check:sim and affected behaviour locks. Use state.rng and fixed ticks. For persisted changes migrate an old save in the same job.

**Bench** · Kept contacts resolve stations without scanning sectors · `node --test test/sector-contacts-station-sector-map.test.mjs`
