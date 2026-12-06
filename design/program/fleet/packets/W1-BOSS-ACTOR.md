# W1-BOSS-ACTOR — the Iron Maw is the fight its score wrote, and its bar is its health

Seat: DeepSeek (grunt builder). The design call is made below; build exactly it. Commit by exact paths when your checks pass (fleet PROTOCOL rule 4). Do not push.

Changes: Swarm spawns score bosses with the score's own actor stats; the live boss bar, the run-over and the Adventure overlay read one boss record (hull bar with plate pips).
Number: Iron Maw effective hit points in Swarm drop from ~10,600 (6000 hull + 2200 armour + 2400 shield, 60/s regen) to the score's 680 hull, 0 shield, 0 armour; the live bar moves with every hull hit instead of sitting at 50%.
Budget: 3 hours.

## Why (playtest 1324, finding 1; read `.devshots/codex/deep-review/research/playtest-roots-1324.md` "Finding 1" in full first)
- Swarm materializes the Iron Maw from the stock `dreadnought_boss` enemy row (`src/systems/waveMaterialization.js:349`, `src/systems/enemySpawnSpec.js:189-192`, `src/data/enemies.js:227-231`), not from the score actor (`src/data/encounters/capital-boss/iron-maw.js:62-63`, `shared.js:30-33`).
- The live bar is attached-plates / total plates (`src/ui/survivalHud.js:1629-1641`), so one torn plate reads 50% forever, while the run-over reads hull from `swarm:bossHp` (`src/systems/survivalResults.js:644`, `src/systems/swarmJuice.js:769`). Two truths.

## Build (the design call)
1. **One spawn decorator.** Extend `decorateCapitalBossSpawnSpec` (`src/missions/capitalBossSpawn.js:5`) to stamp `hull/hullMax`, `shield/shieldMax` (0 unless the actor authors one), `armorHp/armorMax` (same), `mass`, `radius` and `speed` from the score's `capital_hull` actor. Call it from `waveMaterialization` for every `capitalBoss` request, and from the mission path. Delete the mission-only hull copy at `src/systems/missionObjectiveOps.js:2126-2128` (the decorator now does it) and any stock-stat path for score bosses.
2. **One boss record.** Publish one read `{ id, name, hull, hullMax, plates: [{ id, label, attached }], winMeter }` from the fight (put the pure builder beside the capital boss runtime; it reads, owns no state). `winMeter` is `'hull'` for a hull boss and `'parts'` only for a boss whose score says the fight ends on parts. The live Swarm plate (`survivalHud._bossVitals`, `swarmHudLayer.js:651-678`), the run-over and the Adventure overlay (`src/ui/capitalBossOverlayMount.js:519-522`) all read this record. Plates draw as pips/segments on the bar, never as the bar's fill. Delete the "parts for every score boss" branch in `_bossVitals`.
3. **Tests.** Rewrite the tests that pin the old rule, with the new rule in their message: `test/w-colossi-547.test.mjs:320-336`, `test/swarm-hud-2.test.mjs:467-472`, and any other test that pins a plate fraction as the bar. New test: an Iron Maw spawned through Swarm has hull 680, shield 0, armour 0; after 340 hull damage the bar reads 0.5 with both plates still attached; the run-over reads the same 0.5.

Do NOT change: the boss room, range suspension, jaw/mouth, wave-5 checks (later jobs), boss art, AI.

## Checks
- `node --test` on every test file you touched plus every test that imports the files you changed (find them with `git grep -l`).
- `node --check` on every changed source file.
- `npm run -s check:sim` — the 47a Adventure replay has no capital boss; its sha256 must stay `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. A moved hash is a bug in your change.
- Known red before you started (not yours, do not chase): `M2 player slalom…`, three `SFQ-I008 seed 4242…`, `mutation: deleting lane hysteresis…`.

## Rules
Edit only the files this needs. No game boots, browsers, probes, stills or captures. Never stash, reset, restore, rebase or amend. Receipt: what the player now gets, the files, the commit hash, the test results.
