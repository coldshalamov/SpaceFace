# World records

`src/systems/world.js` manages sectors, fuel, jumps and discovery.
`src/systems/factions.js` changes sector ownership during war.

`stableRecordId` and schema IDs are save keys. Capacity limits evict reclaimable rows,
preserving durable, mission and player records. `worldCatchup.js` leaves fights unresolved.

`activityRuntime.js` shares activity tiers with the renderer. Retirement and ID reuse can
disturb iteration order. `test/lean-presentation-activity.test.mjs` compares worker and
renderer membership on the same flight.
