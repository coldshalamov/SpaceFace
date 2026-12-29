# Enemies

Enemy kinds, how they think, how a boss hull is marked and fought, and who decides when enemies appear.

## 1. What the player meets

In Swarm the early rounds are Wasps in packs, with Reavers, Darts, Jackals, Bruisers, Raiders and Zealots mixed in as rounds go on. Every ship in the arena knows where the player is (R15). Dangerous attacks wind up for at least 0.6 s. Every fifth round (the first course) is a named champion: the Iron Maw first, then the Corsair Wing, Mirrorjaw Foreman, Yardmaster, Anvil and Forge Regent. The design intent is that each is beaten by a physical answer (throw something into the Maw's open jaw, and so on), not by gun damage alone.

In Adventure an ordinary hostile does not know where the player is. It sits unaware on its post, grows suspicious when the player crosses its outer ring, engages when the player closes in or someone calls it, and heads home when wounded, leashed too far or when it loses the player. Fights are small casts of different kinds, placed by the encounter director with calm between them. The sector-boss Dreadnought and mission capitals (Hulk, Tollman, Ala and the rest) are scored fights with plates, turrets and phases.

## 2. How it works

### Kinds and bodies

- `src/data/enemies.js`, export `ENEMY_TYPES`, is the one roster (35 rows at HEAD). A row holds `id`, `name`, `kind`, `shipId`, `silhouette` (render only), `factionId`, `aiArchetype`, `combatDoctrineId`, `levelRange`, the three-layer defence (`shield`, `armor`, `hull`, plus `armorFlat`), movement (`maxSpeed`, `accel`, `turnRate`, `combatSpeed`), `collisionRadius`, `mass`, `weapons`, `aiDoctrine`, `telegraph`, `counterHint`, `bountyCr`, `shipClass`, `loot`. Five rows come from `lastArgument.js`, `kilnback.js`, `mothlight.js`, `palletJack.js` and `ironKraken.js` (two Kraken rows) in `src/data/`.
- Lookups: `ENEMY_BY_ID`, `ENEMY_NAME_BY_ID`, `ENEMY_MASS_BY_ID`, `ENEMY_KIND_WORD_BY_ID` (`frozenIndex` tables, `src/data/rowIndex.js`); `enemyKindWord(row)` gives the short word on arrows and radar.
- `src/systems/enemySpawnSpec.js`, `makeEnemySpawnSpec(enemyTypeId, level, pos, opts)`, is the one door from a row to a body (re-exported by `combat.js`). It scales hull, armor, shield by level (`scaleCombatant`), copies stats onto a `makeShipEntitySpec` hull, and expands `weapons` (with `count`) into per-body mounts. Enemy direct-fire shots fly at 380 WU/s at least.
- `src/systems/spawnBudget.js` is the live-ship cap. Wave spawns ask it for a grant (`budget.request`) and bind each body to it.
- `ENEMY_DOCTRINE_OVERRIDES` in `src/data/combatDefs.js` replaces a row's doctrine (wasp: `swarm_pack`, corsair: `shield_breaker`).

### Minds and doctrines

- `src/ai/combatDoctrine.js`: `CombatDoctrineId` names the sixteen doctrines; `CombatDoctrineRuntime` runs them as telegraphed phases (`WINDUP_PHASES`, `ATTACK_PHASES`, `EXPOSED_RECOVERY_PHASES`). `src/ai/doctrine.js` holds `ActivityKind`, `RulesOfEngagement`, `canFireByDoctrine`.
- `src/ai/enemyMind/` is the nine-verb utility mind; personality comes from `ENEMY_MIND_ARCHETYPES` in `src/data/enemies.js` (`swarm_pack` brood, `pack_pursuit` grinder, `ranged_stalker` specter, `brawler_commit` bulwark), read through `enemyMindArchetypeFor`. Tuning lives in `src/data/enemyMindTuning.js`.
- `src/systems/tacticalAI.js` is the live tactical AI system, executed through `src/systems/aiPorts.js`. It consults `src/ai/engagementAuthority.js` (`authorizeAIEngagement`, the final hostility and fire authorization seam; squad votes, perception and target choice are advisory), perception, squads (`squad.js`), fodder cohorts (`fodderCohort.js`) and specialists (`specialistPlans.js`, `swarmSpecialistRuntime.js`).
- `FighterCast` in `src/ai/core/brain.js` keeps one row per hull and occupant generation in the current world. Tether, sighting, crew response and lifecycle events invalidate affected pilots. The cast also checks direct order edits, controller ownership, live leases and pursuit limits that can change silently. A pilot changing jobs gives up the old aim and helm but keeps its attack cooldown and sensor slot. Continue rebuilds membership from the restored hulls before resuming validated orders. The profiler reports this work under `tacticalAI.cast`.
- Wing queries start in `ObserverGroups` in `src/ai/core/worldView.js`. Each batch groups nearby pilots in first-seen order, then releases all pilot references. The two callers share this grouping only. `src/systems/aiPorts.js` filters the shared disc before ordering its surviving contacts by ID. Cloak fades can run listeners mid-scan, so those scans retain the full candidate order. Visibility, confidence and hostility remain per observer. `AICoreBrain._refreshHazardsBatch` queries square footprints and classifies each obstacle once per group. A lone pilot reads the query directly. Change shared shape rules in `hazardRadius` and pilot-specific wall faces or gap ordering in `_selectHazards`. The eight slots use rounded coordinates and keep the earlier candidate on a tie. Exercise both routes with `test/pack-hazard-gaps.test.mjs` and `test/ai-sensor-cloak-edge.test.mjs`.
- `src/ai/adventureSenses.js` (`updateAdventureSenses`, `SENSE_STATE`) owns the unaware, suspicious, engaged and returning states. Records sit in a per-state `WeakMap`, never saved. Swarm, mission, story and boss-tagged ships are exempt.
- `isEliteCombatant(entity)` in `src/data/enemies.js` names the hulls that must show intent: sector bosses, `data.encounterBoss`, remembered aces, nemesis rivals and rare specialists.

### Firing and restraint

- `src/systems/aiFireIntent.js` owns the trigger and fire group. Traffic and job routes release both through `clearAITrigger` without changing the last combat verdict. Only the firing gate can approve a shot.
- `pilotGrip` reads `playerTetherLink` from `src/combat/attachments.js`. A fighter caught on either the standard rope or the action Massline leaves ordinary pack control. The live attachment decides even before the first tether sample and immediately after a cut.
- Enemy mind stores hull fractions from 0 to 1 in `obs.hull` and `msg.hull`. Combat owns the ship’s hit points. SG-06 checks both record names and rejects stale exceptions.

### The boss record

- `src/systems/capitalBossRecord.js`: `stampBoss(target, {kind, name, wave, fightId, scoreId, mode})` writes `data.boss` once at spawn (and sets `data.scanLabel`). `bossOf(entity)` reads it. `kind` is `swarm`, `commander`, `capital` or `sector`; `mode` is `swarm`, `gauntlet` or `adventure`. `bossFightId`, `fightModeOf`, `fightWaveOf` build and read fight ids (`swarm:w10`).
- Stampers: `src/systems/waveMaterialization.js` (Swarm champions and capitals, from the wave request), `src/systems/survivalWave.js` (commanders), `src/systems/world.js` (sector-boss spawn and its saved-record rebuild), `src/missions/capitalBossSpawn.js` (mission capitals), and `src/systems/capitalBossEncounters.js` (`_restampBosses` after `save:loaded`, for live bosses missing a record). `swarmBossTricks.js` stamps only its own trick fields, not the record.
- `buildCapitalBossRecord(state, fight)` and `capitalBossRecordFor(state, bossId)` are the one health read for bars: `{id, name, hull, hullMax, plates, winMeter}`. `capitalBossMeterFraction` gives 0..1. They write nothing.

### Capital boss fights

- Data: `src/data/encounters/capital-boss.js` exports `requireCapitalBossEncounter(id)` and `CAPITAL_BOSS_ENCOUNTERS`; one file per boss (17) in `src/data/encounters/capital-boss/`. `bossCrossRules` in `scripts/content/check.mjs` (with `scripts/content/schemas/boss.schema.json`) is the gate each score passes.
- Score: `src/combat/capitalBossScore.js` is pure JSON state. `createCapitalBossFight`, `restoreCapitalBossFight`, `rebindCapitalBossFight`, `bindCapitalBossWing`, `stepCapitalBossFight`. Fight state is `state.capitalBossEncounters.fights`, saved through the `capitalBoss` slot in `src/save/saveSystem.js`.
- Owner: `src/systems/capitalBossEncounters.js` (`createCapitalBossEncounters`) steps fights, emits telegraphs (`capitalBoss:telegraphEnd`), routes swarm thrown-mass damage as `combat:routeDamage`, and runs the Iron Maw jaw (`mawBiteFor`). `src/systems/capitalBossRuntime.js` is the production wiring (`createProductionCapitalBossEncounters`, the `capitalBossEncounters` singleton) with mission-owned wing spawning. Damage goes out as `combat:routeDamage` events for the combat kernel to apply.
- Orders to the AI go through `src/ai/capitalBossOrders.js` (`capitalBossOrder`, `shapeCapitalBossManeuverRequest`, `applyCapitalBossFireGate`).
- Plates: `src/combat/bossArmorPlates.js` (`initBossArmorPlates`, `resolveBossPlateDamageMod`, `accumulateBossPlateTear`) and `capitalPlates.js` (`capitalPlatePull`, `capitalPlateUnderLine`); detached plates persist through `capitalPlatePersistence.js`. `bossSurface.js` resolves the authored mirror-prow contact verdict (a ricochet banks inside the prow arc, ordinary armor outside).
- Swarm champion tricks: `src/data/swarmBossTricks.js` (`SWARM_BOSS_TRICKS`) holds the numbers; `src/systems/swarmBossTricks.js` is the only writer of per-fight trick state and is not persisted. `swarmBossFor(wave, arenaId)` and `SWARM_BOSS_ROTATION` in `src/data/swarmMode.js` choose the champion.

### Who places enemies

- `src/systems/encounterDirector.js` (`encounterDirector`) plans and runs Adventure encounters from the catalog built in `src/data/encounters/` (`buildEncounterCatalog`, `index.generated.js`). `planEncounters` and `planEncountersDay` roll per sector and day from the seed. `requestAuthoredEncounter` is the entry for scripted ones. Pacing: `SESSION_RHYTHM_PHASES` and `encounterPacingBlockReason` (through `sessionRhythmBlockReason`) forbid combat in the work, aftermath and quiet phases. `seedEscalationFromAct` / `advanceEscalationSeeds` carry consequences into later encounters. `src/systems/encounterComposer.js` (`composeEncounter`) builds a cast from a recipe.
- Swarm waves: `src/systems/survivalWavePlanner.js` (`planWave`, pure) plans a batch; `src/systems/waveMaterialization.js` is the one place a wave creates entities, always through `spawnBudget` and `makeEnemySpawnSpec`.

### Events

Listens: `sector:enter`, `sector:exit`, `day:tick` (encounter director). Emits: `combat:routeDamage` (swarm thrown-mass on a capital), `capitalBoss:telegraphEnd`, `toast`. Kills, loot and defeat belong to `combat.md`.

## 3. Rules and numbers in force

- Level scaling: `scaleCombatant` multiplies hull, armor, shield and damage by `1 + 0.12 * (level - 1)`.
- Spawn budget: `DEFAULT_MAX` 24, `HARD_MAX` 40 live ships.
- `DOCTRINE_TELEGRAPH_TICKS` gives Swarm and Adventure enemies 36 ticks (0.6 s) to signal an attack. Capital score beats require at least 90 locked tell ticks and allow at most 60 active ticks (`bossCrossRules`). A score has three acts and up to two wing members.
- Adventure senses: `DEFAULT_ADVENTURE_PERCEPTION_WU` 900, `SUSPICIOUS_RING_MULT` 1.35, `SUSPICIOUS_ALERT_S` 2.5, `EARSHOT_CALL_WU` 450, `ADVENTURE_LEASH_WU` 1800, `RETURN_WOUNDED_FRAC` 0.50, `LOST_PLAYER_RETURN_S` 8.
- Boss plates: `BOSS_PLATE_ARMORED_MULT` 0.55, `BOSS_PLATE_EXPOSED_MULT` 1.65, `BOSS_PLATE_TEAR_HEAD_BONUS` 1.5 (for `BOSS_PLATE_TEAR_HEADS`: breaker, barb, harpoon). A plate tears at `mass * 0.45` clamped to 140..420. `CAPITAL_PLATE_FULL_PULL` is 3000 (a starter hull's full-burn line force).
- Adventure capital fights engage and suspend by `engageRadius` / `suspendRadius` (`capitalBossInRange`); Swarm ones are always in range.
- Swarm thrown mass on a capital deals `THROWN_MASS_SUBSYSTEM_DAMAGE` 40, cycling thrusters, turrets, bays.
- Iron Maw (`dreadnought_boss`: hull 6000, armor 2200, shield 2400, mass 2000, radius 60 on the row; the score's capital actor has its own hull). In Swarm the fight is a mouth (`swarmMouth` in `iron-maw.js`): mouth disc radius 30 at 58 ahead of the hull, jaw open 300 ticks, drift floor 80 WU/s, verb window `IRON_MAW_VERB_WINDOW_TICKS` 450, the weak point stays open after 7200 ticks, a live Dart adds 120 ticks. Bites of the bar, closed / open: husk 2% / 10%, slug or slag 3% / 14%, pallet or plate 4% / 20%, live Dart 6% / 25%. Spent slugs (3) drop after broadsides; one Wasp per 6 s while fewer than two throwables lie within 500 WU; a Keelbreaker lunge that ends against the room stuns it 240 ticks with the jaw open.
- Swarm champions by round: the first course holds 5 Iron Maw, 10 Corsair Wing, 15 Mirrorjaw Foreman, 20 Yardmaster, 25 Anvil, 30 Forge Regent. Past the win `SWARM_BOSS_ROTATION` walks by decade from 60 (Quiet Choir, Brood Queen, then Tendril through Hive-Hulk at 140) and wraps escalated from 150. A Swarm boss round holds at most 18 ships in the room (`swarmConcurrent`), a population ceiling, not an attack limit (R15).

## 4. Decided, not yet built

- Every boss arrives through a door reveal, shadow first, and a dead boss's halves stay as terrain through the next round (CX-113 director rules; jobs `gameplay.boss-room`, `gameplay.boss-staged-death`).
- A release aimed within 14 degrees of an open weak point bends to it, and the arc on the floor turns gold (CX-113 rule 3).
- Any thrown or towed mass that strikes a boss hurts it by momentum anywhere on the hull, never refused (CX-113 rules 1 and 2). Today the Maw uses its own mouth-bite table and other Swarm capitals take the flat `THROWN_MASS_SUBSYSTEM_DAMAGE`.
- Each remaining arena boss becomes a record extending the Iron Maw's (CX-113; jobs `content.boss-iron-maw-record`, `content.boss-arena-identities`, `content.boss-corsair-wing`, `content.boss-mirrorjaw-foreman`, `content.boss-yardmaster`, `content.boss-anvil`, `content.boss-forge-regent`).
- `swarmBossTricks` folds into the scores and both files are deleted (jobs `content.boss-tricks-fold-a`, `content.boss-tricks-fold-b`).
- One `bossOf` read replaces the five legacy damage branches (job `content.boss-derivations`); one boss executor and plate system (jobs `gameplay.boss-executor`, `gameplay.boss-plates`).
- Enemy rows become plain pack rows loaded lazily (jobs `content.pack-kind-enemies-ships`, `content.pack-loader`).
- Telegraphs drawn in the world from attack data (job `rc.telegraph-world`); heavy and boss tells never dropped from the pool (job `gameplay.telegraph-pool-bump`).
- Adventure difficulty escalates by act as +1 to counts in open regions, never by hit points (CX-156). The first-haul ambush stays Wasp x3-4 with a warning. At most one combat encounter per lane leg under 60 s (CX-156).
- Difficulty comes from composition, not hull points; a role must have a situation where it is weak (WF-02, consistent with ruling R19).


## 5. Traps

- `bossOf` has only a few callers. Many files still read legacy marks (`data.encounterBoss` above all, then `data.capitalBossId`, `data.isCapitalBoss`, `entity.isCapitalBoss`). `isCapitalBossEntity` in `bossArmorPlates.js` accepts both the old marks and `data.boss.scoreId`. A new boss must be stamped with `stampBoss` and also satisfy the legacy marks until the rebuild finishes.
- The boss record is plain JSON on `data.boss`; keep it free of clocks and object references.
- Fight ids are keys; read `record.mode` and `record.wave`, never parse the string.
- `makeEnemySpawnSpec` silently falls back to the first roster row on an unknown id (it warns once). A recipe typo ships a Wasp.
- A kind's doctrine can come from three places: the row, `ENEMY_DOCTRINE_OVERRIDES`, and `MISSION_TAG_BOSS_DOCTRINE` for mission capitals. Check all three before blaming the mind.
- `armorFlat` at or above the starter's shot damage (8) makes a hull unkillable.
- Adventure sense records are not saved; a load resets every ship to its post state.

## 6. Where to change X

- A kind's numbers, weapons, loot or tell: its row in `src/data/enemies.js`; how it fights: `combatDoctrine.js`, `ENEMY_MIND_ARCHETYPES`, `enemyMindTuning.js`.
- A boss's script, plates or phases: its file in `src/data/encounters/capital-boss/`.
- Which champion a Swarm round fields: `SWARM_BOSS_ROTATION` and `swarmBossFor` in `src/data/swarmMode.js`.
- What a Swarm wave contains: `planWave` in `src/systems/survivalWavePlanner.js`.
