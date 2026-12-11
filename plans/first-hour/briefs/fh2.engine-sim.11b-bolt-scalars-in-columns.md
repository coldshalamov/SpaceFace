# fh2-engine-sim-11b: a bolt's life, damage, radius, team, owner, pierce and bounce live in the store columns (slice 2 of the projectile store; bolts stay entities)

**Lane:** sim. **Budget:** 80 minutes. **Risk tier:** 3. After fh2-engine-sim-11a (664d880a74e): flight state is in persistent columns, bolts still entities with `e._slot`.

## What the player gets
No visible change. The bolt sweep in `physics.js`/`projectileFlight.js` and the hit consumers read a bolt's scalars from columns by slot instead of from the entity's `data` object, so the later slice that drops the per-bolt entity changes no reader.

## The work
1. Add columns prevX, prevZ, life, radius, damage, team, owner, pierceLeft, bounceLeft, flags, spawnTick (and a generation counter per slot) to `projectileStore.js`; fill them where `weapons.js` spawns a bolt (the one spawn site), and update them where pierce/bounce/life tick down.
2. The sweep and the hit consumers (`src/systems/weapons.js` hit listeners, `combat.js` damage) read the scalars from the columns through small accessors; delete the duplicate fields on the entity `data` for plain bolts (missiles, torpedoes and mines keep theirs).
3. Tests drive the real spawn and sweep: a pierce-2 bolt hits two ships then dies; a bounce-1 bolt ricochets once; life expiry frees the slot. `check:sim:quick` twice, same hash as before.
Wired-in: the live weapons spawn and physics post phase. No flag.

## Manager note (P3, 12-11): run 1 stopped on file scope and a dirty physics.js
The live sweep reads scalar bolt damage in src/core/physics.js and the lifetime clock is in src/core/coreSystem.js; both are now in this job's files. physics.js is clean at HEAD now (CRLF blob; the old LF working-tree flip and the entity-index hunks were committed). Edit it keeping CRLF line endings (do not rewrite the file whole; check `git diff --stat` stays small). Implement now: migrate every scalar reader (damage, lifetime, owner/team, etc.) to the columns, delete the per-bolt object copy path, commit.

## Split (P3, 12-11): two stops with no code, so this job is now slice 1 of 2
The live code also spawns split and optic children and mutates lifetime and attack budgets in src/combat/projectileFlight.js, src/combat/attackPropagation.js and src/combat/opticField.js, so one slice cannot move every reader. **This job (11b) moves ONLY the flight-kernel scalars for plain bolts: `prevX, prevZ, life, radius, spawnTick` (and the generation counter).** Columns are authoritative for them: fill at the `weapons.js` spawn, tick `life` down where the lifetime clock runs (coreSystem), read `radius`/`prev` in the sweep (physics.js) and projectileFlight, and delete those fields from the plain-bolt entity data. Child spawns (split, optic) that need those scalars write them to the columns through the same spawn function. Damage, team, owner, pierceLeft, bounceLeft and flags stay on the entity for now: they move in `fh2-engine-sim-11c`. Tests: life expiry frees the slot; a sweep hit uses the column radius; split-children spawn with columns filled.

## Design call (P3, 12-11, after the third no-code stop): bridge by accessor, leave prevPos alone
Terra found `radius` and `ttl` are top-level entity fields and `prevPos` is a ColumnVec3 over `state.transforms`, read directly by presentation, save/serialization, optic and retirement. Decisions:
- **`prevPos` stays exactly as it is** (it is already column-backed in transforms). Drop prevX/prevZ from this job.
- **Columns are authoritative for `ttl` (life), `radius` and `spawnTick` of plain bolts. The entity keeps the same property names as accessors**, not copies: at spawn, define `ttl` and `radius` once per bolt entity with `Object.defineProperty` (or a shared prototype for bolt entities) whose getter and setter read and write `store.life[slot]` / `store.radius[slot]`. Every existing reader (presentation, save, optic, retirement) keeps working unchanged and there is one authoritative copy. The hot sweep and lifetime loops read the columns directly by slot; they never touch the accessor.
- Save: serialization reads through the accessor, so the saved shape is unchanged (no migration). On load, bolts respawn through the same spawn function and fill the columns.
- Retirement frees the slot and the generation counter bumps; stale entity references read 0 after retirement.
- 11c later applies the same accessor bridge to damage, team, owner, pierceLeft, bounceLeft and flags.
Build it now; do not stop to ask. Tests: expiry frees the slot; a sweep hit uses the column radius; the saved bolt shape is identical to HEAD's; setting `e.ttl` through the accessor changes the column.
