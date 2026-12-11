# fh2-engine-sim-11b: a bolt's life, damage, radius, team, owner, pierce and bounce live in the store columns (slice 2 of the projectile store; bolts stay entities)

**Lane:** sim. **Budget:** 80 minutes. **Risk tier:** 3. After fh2-engine-sim-11a (664d880a74e): flight state is in persistent columns, bolts still entities with `e._slot`.

## What the player gets
No visible change. The bolt sweep in `physics.js`/`projectileFlight.js` and the hit consumers read a bolt's scalars from columns by slot instead of from the entity's `data` object, so the later slice that drops the per-bolt entity changes no reader.

## The work
1. Add columns prevX, prevZ, life, radius, damage, team, owner, pierceLeft, bounceLeft, flags, spawnTick (and a generation counter per slot) to `projectileStore.js`; fill them where `weapons.js` spawns a bolt (the one spawn site), and update them where pierce/bounce/life tick down.
2. The sweep and the hit consumers (`src/systems/weapons.js` hit listeners, `combat.js` damage) read the scalars from the columns through small accessors; delete the duplicate fields on the entity `data` for plain bolts (missiles, torpedoes and mines keep theirs).
3. Tests drive the real spawn and sweep: a pierce-2 bolt hits two ships then dies; a bounce-1 bolt ricochets once; life expiry frees the slot. `check:sim:quick` twice, same hash as before.
Wired-in: the live weapons spawn and physics post phase. No flag.
