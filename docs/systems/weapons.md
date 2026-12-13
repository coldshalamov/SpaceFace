# Weapons

How guns, beams, missiles, mines and the drift-bomb bay work.

## 1. What the player meets

Every ship starts with a competent gun. The starter is Pulse Laser S: about six seconds of steady fire, then a short forced vent. Each gun trades damage for kick. A stream gun soaks a target and barely moves it; a cannon sends a light hull across the room so the collision does the killing. A heavy kick gun moves a small or mid rock but not a huge one.

Guns heat as they fire. Peg the gauge and that one gun locks for a moment. Release the trigger in the amber band and the gun dumps its heat at once, so the player feathers the trigger for rhythm. Guns also draw on the capacitor.

Beyond guns there are missile racks, beams, mines, wells and tools that act on one body (snare, marker, shunt, tumbler). The Bomb power (key 4) drops drift bombs from a fitted rack: two sockets at the start, loaded with Frag and Goo.

In Swarm guns are bought on the floor, the Forge upgrades the gun in hand, and run credits buy rate-of-fire levels. In Adventure the same guns are bought, salvaged and fitted at a station, and bombs are bought into hangar stock and loaded into the rack.

## 2. How it works

### Owners

- `src/systems/weapons.js`, export `weapons`, is the one owner of fire. It runs after AI and flight and before physics. Each tick it cools weapon instances, steers homing rounds, builds and decays missile locks, then fires for the player (`state.input.fire`) and for NPC ships whose AI wrote an intent to fire. It spends capacitor (`e.cap`) and adds heat to the mount instance (`w._heat`, `w._lockUntil`, `w._feathering`), and spawns projectile entities. Beams push a transient ray into `state.combat.beams`. It does not apply damage.
- Damage belongs to `src/systems/combat.js` with `src/combat/damage.js` (`scalarHitToDamagePacket`); `buildWeaponDamagePacket` and `beamDamagePacket` in `weapons.js` build the packets.
- `src/core/physics.js` sweeps projectiles and emits `projectile:hit`. Projectiles are not Rapier bodies; they fly in `src/core/projectileFlight.js`. `src/combat/projectileFlight.js` owns the flight budget (`projectileFlightPlan`, `reserveProjectileCapacity`).
- Hit impulse goes through `src/combat/impulseKernel.js` (`resolveWeaponImpulseForHit`) and `src/core/physicsAuthority.js` (`queuePhysicsImpulse`).
- `src/combat/attackSpec.js` (`compileAttackSpec`) compiles a weapon plus fitted traits into the volley, bounce and pierce spec.
- Gun heat is a different thing from WANTED heat. `src/systems/heat.js`, export `heat`, owns `state.player.heat` (the law's hunt). Gun heat lives on each mount in `weapons.js`. `src/ui/weaponHeat.js` (`weaponHeatSummary`) reads gun heat for the HUD.
- `src/systems/bombs.js`, export `bombs`, owns the bay: `state.bombs` (rack, stock, selection, cooldowns), bomb entities (type `bomb`) and their fields. Bombs write their own kinematics (`physicsBody: false`); blast math is in `src/combat/bombDynamics.js` and `src/combat/shockwaveSweep.js`.
- `src/systems/mines.js`, export `mines`, owns entities of type `mine` (laid by mine-layer AI, thrown by the player, or placed on `mines:placeRequest`). The Vector Mine and Gravity Well weapons are separate: `weapons.js` spawns type `vectormine` entities (`_spawnVectorMine`, `_tickVectorMines`) and runs the mortar and debris orbit itself.
- AI side: `src/ai/gunnery.js` (lead pip, wraps `solveLeadAngle` from `src/combat/leadAngle.js`), `src/ai/fireDiscipline.js`, `src/systems/aiFireIntent.js`, `src/ai/mineLayerVerb.js`, `src/ai/npcBombMirror.js`.
- Render reads results: `src/render/weapons/` (`presenter.js`, `recipes.js`), `src/render/bombPresentation.js`. Audio: `src/audio/bombAudio.js`.

### Data tables

- `src/data/weapons.js`: `SHIPPED_WEAPONS`, `WEAPONS` (51 rows, including saucer and emergent-primitive rows), `WEAPON_MOUNT_CLASSES`, `HARDPOINT_ACCEPTS`, `npcWeaponDef`. Rows carry damage, rate, energy, speed, range, heat, `impulsePerHit`, `tumbleTorque` and `statuses`. User-dropped JSON weapons merge in at module load, and unknown keys are rejected (`USER_WEAPON_KEYS`).
- `src/data/gunFamilies.js`: `GUN_FAMILIES`, `GUN_FAMILY_BY_WEAPON_ID`, `gunFamilyOf`, `GUN_FAMILY_BANDS`, `ROCK_SIZE_CLASS`, `rockKickSpeed`, `weaponShopFigures`. Every weapon id has a family.
- `src/data/bombs.js`: `BOMB_DEFS`, `BOMB_DRIFT`, `BOMB_RACK`, `BOMB_STARTER_KIT`, `resolvedBombDef`.
- `src/data/swarmWeaponLevels.js` (rate levels), `src/data/swarmMods.js` (Forge, `SWARM_FORGE_HERO_FORMS`, `swarmForgeTraits`), `src/data/swarmStarterProfiles.js` (per-hull damage multiplier), `src/data/combatDefs.js` (status ids).
- NPC guns use the same rows: `npcWeaponDef(def)` overlays `npcProfile`, and enemy rows in `src/data/enemies.js` add `dmgOverride` and `rofOverride`.

### Families

Eight families in `GUN_FAMILIES`, the 51 rows split trick 19, burn 8, boom 8, pew 6, thump 4, hose 3, needle 2, flame 1. Hose soaks, Pew is the pistol, Burn melts, Flame paints a short burning cone, Needle pierces, Thump walls, Boom scatters, Trick changes the rules for one body.

### Mounts

A hardpoint is `ring` or `fixed`. `HARDPOINT_ACCEPTS` lets a ring carry only `gun` and `turret` mounts; launchers and spinal guns need a fixed hardpoint. An aimed gun on a ring keeps reduced output. Turrets slew at `TURRET_SLEW_RAD_S` and fire only within `TURRET_ON_SOLUTION_RAD`.

### Events

- `weapons.js` emits `combat:fire`, `combat:beamStop`, `combat:lockChanged`, `missile:guidanceLost`, `weapons:vent` and the `weapons:` mine, mortar, shunt, momentum-sink and debris-orbit events, plus `audio:cue`, `presentation:vfxCue` and `toast`. It listens to `projectile:hit`, `physics:impact`, `combat:damage`, `entity:killed`, `sector:enter`, `save:loaded`, `game:new`.
- `bombs.js` emits `bombs:dropped`, `armed`, `primed`, `detonated`, `commanded`, `cycle`, `denied`, `rackChanged`, `stockChanged` (each prefixed `bombs:`) and `combat:routeDamage`. It listens to the `ui:` payload buy, sell, fit, unfit, restock and rack-upgrade requests, `projectile:hit` and `sector:enter`/`sector:exit`. Credits move only through `economy:chargeCredits` and `economy:grantCredits`.
- `mines.js` emits `mines:placed`, `armed`, `triggered`, `detonated`, `struck`, `expired`, `capReached` (prefixed `mines:`) and `combat:routeDamage`.

### Input and routes

Bomb verbs are the actions `dropBomb`, `cycleBomb` and `chargeDetonate` (labels in `src/data/inputBindingLabels.js`). `bombs.js` reads their edges before the impulse-charge owner. Fire is `state.input.fire`.

### Saves

- Bomb bay: `bombs.serialize()` stores `selectedId`, `cooldownUntil`, per-payload `cooldowns`, `rack` (`sockets`, `cells`), `stock` and `bombChosen`. A save with no rack gets the starter kit. Live bomb entities do not save.
- Mount heat, locks and cooldowns live on the ship's `data.weapons[]` instances. The weapons system keeps its own RNG stream (`_bindWeaponsRng`).

## 3. Rules and numbers in force

Heat and vent (`weapons.js`, active only with the `weaponHeatVent` flag: on in production, off in the legacy 47-A replay profile, both in `src/runtime/runtimeProfiles.js`):

- `WEAPON_RECHARGE_MULT` 1.15: player cap and heat recover this much faster than authored.
- Player gun: pegs `heatMax`, locks for `PLAYER_GUN_LOCK_S` 1.2 s, only that gun. `FEATHER_BAND` 0.6 of `heatMax`; release the trigger above it and the gun dumps in `FEATHER_DUMP_S` 0.35 s.
- NPC bank: `WEAPON_VENT_S` (2 / 1.15 s) ship-wide lock, dump rate `WEAPON_VENT_DUMP` (1.6 x 1.15).
- Starter Pulse Laser S: dmg 10, rof 5.5, dps 55, heat 6 per shot, `heatMax` 100, dissipation 16, impulse 84, range 240. NPC copies use its `npcProfile` (dmg 5, heat 8 per shot).
- `TURRET_RING_OUTPUT` 0.75 (damage and splash an aimed gun keeps on a ring), `TURRET_SLEW_RAD_S` 1.5, `STAGGER_MIN_KICK_IMPULSE` 140, `SHOVE_METRIC_MIN` 10 (smallest impulse the shop shows as kick).
- Rock kick scale (`ROCK_SIZE_CLASS`): radius to 14 is 1.6, to 26 is 1, to 45 is 0.2, larger is 0.
- Missiles (`missileV2`, on in production): fuel 6 s, seeker cone 100 deg, seeker range 2000, coast drag 16 (`MISSILE_*` in `weapons.js`).
- Projectiles: `PROJECTILE_FLIGHT_SECONDS` 16, bounce refresh `PROJECTILE_BOUNCE_REFRESH_SECONDS` 12 up to `PROJECTILE_BOUNCE_REFRESH_CAP` 3, `PROJECTILE_LIVE_CAP` 420 (oldest retire first). `range` is engagement range, not the flight limit.
- Incinerator Twin Laser M (`wpn_incinerator_m`): spinal, tier 4, hitscan beam, dmg 105/s, range 280, energy 24, heat 64/s against dissipation 23, applies `status_burning` 3 stacks for 240 ticks. Adventure unlocks it with the `tech_capital_weapons` research; Swarm puts it on the Cinder Sluice floor as a wall gun from wave 2. `incineratorBeamOrigins` seats its two apertures on the hull's forward skin.

Swarm:

- Weapon levels: `SWARM_WEAPON_LEVEL_MAX` 5, each level adds `SWARM_WEAPON_LEVEL_STEP` 0.12 to the rate (`swarmWeaponRofScale`). Prices by level: 18, 30, 46, 66, 90 run credits.
- Forge: `SWARM_FORGE_PRICE` 3500, `SWARM_FORGE_DMG_MULT` 1.4, `SWARM_FORGE_IMPULSE_MULT` 1.35, once per gun per run. Six hero forms in `SWARM_FORGE_HERO_FORMS`: Concussion Cannon to Wrecking Ball, Bank Stream to Pinball, Railgun to Skewer, Heavy Beam to Sunlance, Disc Launcher to Ricochet Saw, Singularity Mortar to Event Horizon. Any other gun becomes "Forged <name>".
- Hull weapon multiplier (`SWARM_STARTER_PROFILES`): Kestrel 1.4, Wasp 2.0, Mule 1.0.

Bombs (`src/data/bombs.js`, `src/systems/bombs.js`):

- `BOMB_DRIFT`: drag 0.14/s, drop standoff 7 wu, `maxActive` 6 per owner, `maxWorldActive` 24, warning 0.18 s, release latch 0.35 s, arm delay 0.5 s, max spin 1.7 rad/s. A full bay refuses the drop and never deletes a live bomb.
- `BOMB_RACK`: 2 sockets, up to 3 (weld costs 4500 cr), restock fee 40 cr, sell-back 0.5 of price. Starter kit Frag and Goo, full magazines.
- Payloads (price, magazine, recharge s, fuze s, blast radius). Frag does 30 damage and 420 impulse; Goo brakes motion in its cloud; EMP disables subsystems; Thermite burns; Scrambler shoves tangentially and tumbles; Anchor pins a mass; Singularity pulls, then collapses. `bomb_concussion` is retired into the Shove power and kept for old saves:

| Payload | Price | Mag | Recharge | Fuze | Radius |
|---|---:|---:|---:|---:|---:|
| `bomb_frag` | 140 | 4 | 1.2 | 6 | 96 |
| `bomb_goo` | 180 | 3 | 2.5 | 6 | 110 |
| `bomb_emp` | 220 | 3 | 1.5 | 5 | 72 |
| `bomb_thermite` | 160 | 4 | 1.5 | 6 | 104 |
| `bomb_scrambler` | 260 | 3 | 3 | 5 | 82 |
| `bomb_anchor` | 240 | 3 | 2 | 6 | 88 |
| `bomb_singularity` | 380 | 2 | 3.5 | 4.5 | 150 |
| `bomb_concussion` | 110 | 4 | 1.6 | 5 | 130 |

- Fuze: hostile craft only; the owner and the bomb's own team never trigger it. Blast damage keeps friendly fire.
- Mines (`mines.js`): `MINE_OWNER_CAP` 6, `MINE_ARM_DELAY_S` 2.0, `MINE_TRIGGER_RADIUS` 55, `MINE_HULL` 28, `MINE_BLAST_DAMAGE` 42, `MINE_STRIKE_MIN_SPEED` 25 (a hurled body at or above it trips an armed mine), `MINE_CORRIDOR_COUNT` 3 laid along one flank of the approach line.

## 4. Decided, not yet built

- Each gun family gets one Forged variant: numbers up one step and one named trait (Hose "Torrent", Needle "Seamstress", Thump "Wrecker"; CX-157). Code has only the six hero forms and the flat Forge multipliers.
- Adventure makes Forged guns from a recipe (base gun, two tech parts, 2.5x base price) at a Kiln outpost, and the Pit unlocks recipes used in Swarm (CX-157; 11_THE_ARMORY: one Forged form per gun, a job at Vesta each).
- Seen in Swarm means known in Adventure: anything used in a run shows in the Adventure catalogue with where to get it (11_THE_ARMORY).
- A kill by Kick pays more and is named on screen (11_THE_ARMORY).
- Weapons become one row table with one `WEAPON_BY_ID` accessor, then JSON pack rows (jobs `gameplay.combat-weapon-table`, `content.pack-weapon-accessor`, `content.pack-kind-weapons`, `gameplay.weapon-identity-data`).
- One fire path with one NPC writer, mount state as data, hit resolution as a behaviours module (jobs `gameplay.combat-fire-path`, `gameplay.combat-mount-state`, `gameplay.combat-hit-resolution`).
- One blast backend shared by bombs and impulse charges (`gameplay.combat-ordnance`), with previews on the power rail (`rc.power-state-a`).
- Projectiles become core rows swept against the grid (`engine.proj-cutover`).

Dropped: the old CX-115 and CX-092 family table (Concussion shotgun, charged Tumbler, "no overheat lockout ever"), because the code keeps a per-gun lock and the `GUN_FAMILIES` above (R5). The old Armory screen is gone from Swarm (R3: gear is bought on the floor), and its hero names lost to `SWARM_FORGE_HERO_FORMS`.

## 5. Traps

- NPC guns read `npcProfile` and `dmgOverride`; retuning the player's row does not change what enemies fire. `src/data/wasteHeat.js` is ecology, not gun heat.
- Weapon rows are copied into local `Map`s in several files (for example `src/ai/tumbleRake.js`); a new row field must reach every copy.
- Any change to fire rate, heat, spread or projectile flight moves the `check:sim` hash; say so and name the moved replay; the lead re-records.
- Two mine implementations exist (`mines.js` `mine`, `weapons.js` `vectormine` and gravity well); a fix to one does not reach the other.
- A bomb never writes a victim's velocity. Impulses go through the physics port, and only accepted impulses publish hitstun.
- Retired `bomb_concussion` is still in `BOMB_DEFS` and `BOMB_IDS`. Shop code must filter on `retiredInto`.

## 6. Where to change X

- A gun: its row in `src/data/weapons.js` and its family in `src/data/gunFamilies.js` (a test keeps the two in step). What enemies fire: `npcProfile` and `dmgOverride`.
- Heat, vent and feathering: `_tickPlayerGunHeat`, `_tickVent`, `_beginVent` in `weapons.js`; HUD gauge `src/ui/weaponHeat.js`.
- A fire behaviour: `_serviceBeam`, `_serviceDeployWeapon`, `_serviceProjectileWeapon` in `weapons.js`; volley shape in `src/combat/attackSpec.js`.
- A bomb payload or the rack economy: `src/data/bombs.js` (`BOMB_DEFS`, `BOMB_RACK`); behaviour in `src/systems/bombs.js`; blast and field math in `src/combat/bombDynamics.js`.
- Swarm Forge and rate levels: `src/data/swarmMods.js`, `src/data/swarmWeaponLevels.js`.
