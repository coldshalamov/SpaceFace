# fh2-engine-sim-11c: a bolt's damage, team, owner, pierce, bounce and flags live in the store columns (slice 3 of the projectile store)

**Lane:** sim. **Budget:** 90 minutes. **Risk tier:** 3. After 11b (flight scalars are in columns): this slice moves the combat scalars.

## What the player gets
No visible change. Hit consumers read a bolt's `damage, team, owner, pierceLeft, bounceLeft, flags` from the columns by slot instead of the entity `data` object, so the later slice that drops the per-bolt entity changes no reader.

## The work (implement now)
1. Add columns damage, team, owner, pierceLeft, bounceLeft, flags to `src/core/projectileStore.js`; fill them at the one spawn site in `weapons.js` and in the child spawns (split, optic) through the same spawn function.
2. Move every reader/writer: `src/systems/weapons.js` hit listeners, `src/systems/combat.js` damage, `src/combat/projectileFlight.js` pierce/bounce tick-down, `src/combat/attackPropagation.js`, `src/combat/opticField.js`, and the physics.js sweep hit hand-off (keep physics.js CRLF, small diff). Delete the duplicate fields from plain-bolt entity data (missiles, torpedoes and mines keep theirs).
3. Tests drive the real spawn and sweep: a pierce-2 bolt hits two ships then dies; a bounce-1 bolt ricochets once; a split child carries its parent's team and owner; damage applied equals the column damage. `check:sim:quick` twice, same hash (manager runs it).
Wired-in: the live weapons spawn, the physics post phase and the combat damage path. No flag.
- **Files:** src/core/projectileStore.js, src/core/projectileFlight.js, src/combat/projectileFlight.js, src/combat/attackPropagation.js, src/combat/opticField.js, src/systems/weapons.js, src/systems/combat.js, src/core/physics.js, test/projectile-store.test.mjs. **Budget:** 90 minutes.

## Design call (P3): same accessor bridge as 11b
Follow the 11b brief's "Design call" section: columns authoritative, the entity keeps the same property names as accessors defined once at spawn; hot loops read columns by slot; saved shape unchanged.
