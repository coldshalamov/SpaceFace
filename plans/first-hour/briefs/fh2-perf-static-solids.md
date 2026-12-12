# Static room geometry and live stations

The room build now indexes placements by roomSolidId. A real station retains docking, law, damage and mission identity. Those readers stay on the station index. The general entity-walk counter recorded zero. The earlier estimate of 1–1.5 ms from deleting every station shell had no supporting measurement.

- **Files:** src/systems/survivalArena.js, src/core/sg02DynamicBodyOwner.js, src/core/renderTable.js, src/core/entityQuery.js, test/static-solids-query.test.mjs

## Build

1. In survivalArena.js classify the authored placements once at room creation. Fixed walls can share static collision geometry. A shutter that can open, a breakable, a target, a towable or a pressure trigger keeps its own life, pose and contacts.
2. In sg02DynamicBodyOwner.js use one fixed room body with a table from each fixed collider handle to its placement. Preserve the hit position, wall normal and stable solid identity for glance, ricochet and contact feedback. Release all child handles at a room transition. Remove the replaced fixed-body path for these placements.
3. Keep queryRoomSolid as the construction lookup. Share the render transform for immovable scenery while retaining distinct culling bounds. Station readers and the active camera must never see a vanished shutter or a phantom berth.
4. In test/static-solids-query.test.mjs exercise repeat mounts, native wall hits, a moving shutter, round reset and a reused room key. Validate fixed-body count by actual qualifying room, independent of scenery density. Reject any loss of cover, contact detail or throw opportunities.

This packet depends on fh2-perf-static-solids-query. The separate native simulation owner and render table remain the authority for their respective data. Use the ordinary Swarm room and the affected replays.
