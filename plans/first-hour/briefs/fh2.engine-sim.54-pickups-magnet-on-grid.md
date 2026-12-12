# fh2-engine-sim-54 · Keep distant scrap out of the magnet pass without losing long-range loot or custody

After clearing a pack, the pilot can outrun a spill and still see earned chips catch up. Distant ore stays put. A rescuer can take a pod in tow without vacuuming its load by accident.

## Build

- **Files:** src/systems/mining.js, src/core/pickupAcceptance.js, test/pickup-magnet-homing.test.mjs

1. Keep collision collection in src/core/physics.js. Its collectPickups already switches to a smaller-side spatial query for large products. Keep the small pair path, event order and counters. No second grid, new Wasm export or change to integration.
2. In src/systems/mining.js, narrow the existing indexed pickup and payload snapshot as it is copied. Use a conservative box around the larger of vacuum reach and per-body scoop reach. Let the current circular test settle corners. Keep pickup-then-payload order and a stable list across synchronous collection events.
3. A remote kill burst homes from anywhere, and a beam reaches past the scoop. Keep both, along with jettison collision reactivation, collector-specific retry expiry and Orchard custody. Preserve the Swarm magnet and fitted range. Leave the shard-specific payload owner in lootShards.js alone. Never write motion for a latched load.
4. In src/core/pickupAcceptance.js avoid mutating ordinary data that never had a retry. Continue clearing expired deadlines, partial legacy records and protected holds through their existing owners.

## Check · risk 3 · sim · 80 min

Use test/pickup-magnet-homing.test.mjs for a near and distant mixed field, a distant beam, an oversized contact and release ticks. Check partial acceptance, Orchard, rope and combat settlement through their live producers. Run check:sim. The existing pickupCandidates counter should describe the narrowed snapshot, with distant ordinary ore absent. Confirm unchanged credits, cargo, life and pickup order. No save format change. This removes work per distant chip. It makes no claim to halve physics or shrink a burst in which every chip is in range.
