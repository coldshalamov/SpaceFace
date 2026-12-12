# fh2-perf-static-solids-query — Index room placements once during construction

Swarm installs its hall and wave machinery without searching all previously installed
objects for each wall. Players keep the same placement, collision, and release rules.

## What was slow

`design/program/engine/budget.json` reports zero general entity walks per tick for
Swarm 6, Swarm 12 and Adventure. The counter missed a separate construction cost.
`survivalArena._findRoomSolid` walked the whole entity list for each new placement.
For 301 distinct placements that means 45,150 checks of earlier placements alone.
The 51 direct station readers already use an indexed lane. Keep that API intact.

## Build

1. Maintain `byRoomSolidId` in `src/core/coreSystem.js` on append, single and batch
   removal, reset and rebuild. The key belongs to the placement across body and type
   changes. Preserve staged publication and protect replacement owners during cleanup.
2. Expose `queryRoomSolid(state, solidId)` in `src/core/entityQuery.js`. Return the
   live owner or null. Preserve list order for duplicate restored keys and fall back
   to the source while the index is stale.
3. Use the query in `src/systems/survivalArena.js` before each spawn and remove the
   local scan. The separate collider-batch proposal needs its own cost evidence.

## Checks

Run `test/static-solids-query.test.mjs` and `test/pq-133-04-foundry-room.test.mjs`
through own-tree. Installing 64 distinct walls must never inspect an unrelated
station's room key. Cover duplicate installs, dynamic shutters, same-wave replacement,
numeric ID reuse, cleanup, and list replacement. The lead runs the tier 3 simulation
and behaviour checks. No save shape or gameplay change is intended.

Lane sim · Wave 3 · 80 minutes · Depends on fh2-engine-sim-29b, fh2-engine-sim-32,
fh2-engine-sim-10 and fh2-perf-classify.
