# Combat

How damage, kills, defeat, hits, tumbles, targeting and the fight's pace work.

## 1. What the player meets

The player starts with a Pulse Laser S: ten damage a shot, 5.5 shots a second. A Wasp dies in about two seconds of fire. Guns heat up. Overheat one gun and only that gun locks for a short beat; ease off the trigger while it is amber and it cools fast.

Every hit has weight. A shot pushes the body it hits, a hard shove takes the helm away and the hull tumbles end over end, and a tumbling hull knocks the next hull loose. The player's shield protects the hull completely while it is up.

Killing a hull plays a short dying beat (it veers, rolls, sheds a slab), then it ruptures once. Loot and credit are paid by the kill, never twice. If the player dies in Adventure, a defeat sheet offers recovery at a station. Ironman ends the run.

In Swarm the pilot cannot be hurt until the first real input of a round, and on the Easy stake (`exhibition`) incoming damage is eased for the first three rounds. A click or Tab locks a hostile; the lock does not jump between crossing ships. In a heavy fight the game slows by up to 12 percent so the picture stays readable.

## 2. How it works

### Owners

- `src/systems/combat.js`, export `combat`, owns kills, loot payout at the kill, player defeat and recovery, shield and capacitor regeneration, beam damage, thrown repair canisters and charge cells.
- `src/combat/damage.js`, export `createDamageRouter`, is the one damage door (`routeDamage`). All damage is a packet: `normalizeDamagePacket`, `scalarHitToDamagePacket`, `legacyHitToDamagePacket`. The router is the only writer of `shield`, `armorHp` and `hull` on a hit.
- `src/combat/kernel.js` and `runtime.js` (`ensureCombatant`) keep the per-entity combat runtime (`state.combat.entities`). `src/combat/statuses.js` (`createStatusService`) owns status application, expiry and the damage-over-time ticks.
- `src/systems/weapons.js` owns firing, heat, vent, projectiles, beams, mines and missiles; `buildWeaponDamagePacket` makes the packet a weapon sends.
- `src/systems/tumbleStates.js` owns tumble, recovery and the free-spin fling; `src/combat/tumbleStatus.js` is the read side (`isTumbling`, `isRecovering`).
- `src/systems/collisionConsequences.js` turns physics impacts into damage, stagger, tumble and tear-off debris; `hullFracture.js` and `hullBurst.js` (the fitted Gravity Bumper) sit beside it.
- `src/systems/dyingHull.js` and `src/combat/lifecycle.js` (`LIFECYCLE`, `DYING_WINDOW_LAW`) own the failure interval between a decisive kill and its single rupture. `src/systems/combatOutcome.js` is observer-only: one outcome receipt per hostile, plus `aftermathChoices.js`.
- `src/combat/impulseKernel.js` owns impulse provenance and the one credit law: assist chains (`stampAssistChain`, `readPlayerAssistChain`, `isPlayerCreditedKill`) and the hitstun law (`resolveHitstunLaw`, `HITSTUN_LAW`). `src/combat/killCausality.js` (`KillCause`) names why something died; `chainKills.js` records chained kills.
- Targeting: `src/combat/targetTruth.js` (`projectTargetTruth`) reads the selected target, the Rope target and the gun target into one answer. `targetIdentity.js` binds a selection to its occupant so a recycled id is never the old target. `targetAcquisition.js` (`stepAcquisition`, called by `src/ui/uiRoot.js`) picks automatic locks. `autoTargetMode.js` (`resolvePlayerGunTarget`, `tickAutoTarget`) and `aimAssist.js` do the aim correction; `contactClassifier.js` (`classifyContact`, `gunLineDenial`) gives contact marks and denial reasons.
- Arsenal readout: `src/data/arsenalPresentation.js` projects the live weapon, fitting and binding into the one description the rail, shop and tooltips show; it reads rules and never restates them.
- Pace: `src/systems/combatPace.js` (`createCombatPaceController`) publishes a time scale through `timeEffects`; `bulletTime.js` creates it.
- Linked shield pylons: `src/systems/shieldPylons.js` with `pylonShield*` files in `src/combat/`; an endpoint is a damageable `fieldEmitter` body.
- Off-screen threat halo: `src/ui/threatHalo.js` (`createThreatHalo`) owns placement, ranking, telegraph cues, the ward mark and the accessible mine count, publishing plain `records.hostiles` and `records.missiles` for `src/ui/markerCanvas.js` (`drawThreatHaloRecords`) to paint on the HUD's one marker canvas. Its only DOM element is the layer carrying the ward attribute and hidden accessible name.

### State and who writes it

- Hull, shield, armor: the router only. Shield and capacitor regeneration: `combat.update`.
- Kill: `combat.kill` sets `alive = false` and pays; player death goes to `beginPlayerDefeat` (receipt: `buildDefeatReceipt` in `src/combat/playerDefeat.js`).
- Tumble: the `status_tumbling` status owns the action block; `tumbleStates` owns spin and recovery. Velocity is written only through the physics port.

### Events

- Emits: `combat:damage`, `shieldDown` (from `damage.js`), `entity:killed`, `shieldRestored`, `combat:baseDestroyed`, `loot:drop`, `player:death`, `game:over`, `player:respawn`, `combat:fire` (from `combat.js`), `weapons:vent` (`weapons.js`), `combat:tumbled` (`tumbleStates.js`), `combat:collisionConsequence`, `dyingHull:begin`, `dyingHull:ruptured`, `combat:outcome`, `combat:aftermathChoices`, `hullBurst:activated`, `hullBurst:hit`, `hullBurst:released`, `hullBurst:ended`.
- `combat.js` listens: `projectile:hit`, `tether:whipImpact`, `dock:docked`, `dock:undocked`, `player:recoveryRequested`, `ship:breakRoll`, `save:loaded`.
- Hit presentation rides the committed picture: renderers (`src/render/feel.js`, `src/render/shipMicroMotion.js`) subscribe to `combat:damage` with `committedPresentation: true`, so the flash lands when the presented clock reaches the hit's tick.

### Data tables read

- `src/data/combatDefs.js` (`DAMAGE_MODEL`, `STATUS_DEFS`), `weapons.js` (`WEAPONS`, `npcWeaponDef`), `ships.js`, `enemies.js` (`ENEMY_TYPES`), `difficulty.js` (`DIFFICULTY_PROFILES`).
- `src/data/featureFlags.js`: `combatFlag`. Production profile in `src/runtime/runtimeProfiles.js` (`PRODUCTION_FEATURES`) turns on the combat flags (`missileV2`, `weakPoints`, `whipDamage`, `weaponHeatVent`, `tumbleFling`, `arcadeLoot`, `salvageBay` and more). The `legacy47a` profile (the `check:sim` golden) turns the newer flags off, with `weaponImpulseConsequences` pinned.

### Saved

- `serializeCombatState` / `restoreCombatState` in `src/combat/persistence.js` save attachments and workfleet links. `state.combat.lastPlayerDefeat` is save-durable. The dying runtime, kill presentation receipt and impulse provenance are transient and never saved.

### How a hit resolves (`routeDamage`)

1. A warden guard may redirect part of the packet. Directional armor, boss armor plates, Pit-champion answers (`weaponDamageMult`, `collisionDamageMult`), Iron Kraken core, difficulty, Swarm newcomer ease and held-body grip scale the channels.
2. Rejections, with reasons: `target_missing`, `target_docked`, `target_invulnerable`, `target_not_damageable`, `friendly_fire`, `swarm_waiting_for_input`, `swarm_waiting_for_player`, `empty_packet`. Impulse still lands when damage is refused.
3. Shield absorbs first (per-channel multipliers), then flat armor, then armor hit points, then a subsystem share (`subsystemShare`), then the hull. `packet.penetration` and `packet.shieldBypass` skip the shield; both are forced to 0 on the player while the player's shield is up. `structuralHull` packets (crush) remove hull points directly.
4. Lethal hull damage calls `onKill`. `combat:damage` is emitted with `shieldBroke`, `dominantLayer` and before/after vitals.

## 3. Rules and numbers in force

Damage model (`DAMAGE_MODEL`): channels `kinetic, thermal, ion, plasma, phase`. Shield multipliers 0.82 / 1.0 / 1.35 / 1.15 / 0.35. Armor multipliers 0.92 / 0.78 / 0.28 / 1.20 / 0.55. Hull multipliers 1.0 / 1.0 / 0.55 / 1.08 / 1.0. `subsystemShare` 0.35.

Ships: the starter hull is the Hitch (id `ship_kestrel`) with hull 170, shield 40, `baseShieldRegen` 8. A hull's shield starts regenerating after `shieldRegenDelay` (entity default 3 s) with no damage; rate is `shieldRegenRate` per second.

Grace windows: `UNDOCK_INVULN_S` 8 s; the roll, from 0.10 s to 0.35 s after it starts (`BREAK_ROLL_TUNING` in `flightV3.js`). Boost gives none. Difficulty (`DIFFICULTY_PROFILES`, player outgoing / incoming): casual 1.30 / 0.40, standard 1.15 / 0.50, veteran 1.0 / 1.0, ironman 1.0 / 1.0. NPC against NPC is always 1. A live Survival run is exempt from the profile and pacing. Defeat mercy: `DEFEAT_STREAK_MERCY_MIN` 2 defeats inside `DEFEAT_STREAK_WINDOW_S` 1200 s ease incoming by `DEFEAT_STREAK_MERCY_SCALE` 0.82 (casual and standard only). Pacing: incoming floor 0.55, outgoing cap 1.25. Swarm newcomer ease (`swarmNewcomerIncomingScale`, stake `exhibition`, rounds 1 to 3): 0.35, 0.55, 0.75; rim slam and crusher jaws are not eased.

Starter gun (`wpn_pulse_laser_s`): dmg 10, rof 5.5, dps 55, heat 6 a shot, dissipation 16 a second, impulse 84. NPC copies use `npcProfile` (dmg 5, heat 8, dissipation 12). Autocannon S: dmg 16, rof 3.0, armorPierce 0.65. Heat: `PLAYER_GUN_LOCK_S` 1.2 s lock for the overheated gun only; `FEATHER_BAND` 0.6 of heatMax, then a trigger release dumps heat in about 0.35 s. NPC mounts vent ship-wide for `2 / 1.15` s. Weapon recharge and heat dissipation run at 1.15 times base (`WEAPON_RECHARGE_MULT`).

Aim and lock: `AIM_ASSIST_CONE` 0.16, `AIM_ASSIST_RANGE` 700, mouse magnetism 1 (only with lock on), pad 0.35, touch 0.55. `TARGET_ASSIST_SCALES` 1 / 0.75 / 0.4 / 0 (full, standard, light, off). `AUTO_TARGET_REFRESH_S` 0.12. `ACQUISITION_PROTOTYPE`: enter 36 WU, exit 60 WU, dwell 0.24 s, rear gate 100 degrees (prototype numbers, scaled by camera zoom).

Tumble and impact: `TUMBLE_IN_MIN_S` 0.11 to `TUMBLE_IN_MAX_S` 0.20 spin-up; recovery 0.55 to 2.40 s (`TUMBLE_RECOVERY_MIN_S`, `TUMBLE_RECOVERY_MAX_S`); `status_tumbling` lasts 360 ticks and blocks dash, tether and weapon actions. A tumbling hull bounces at restitution 0.6 (`TUMBLE_RESTITUTION` in `src/core/physics/contactResponse.js`). `PROJECTILE_HULL_LAW` governs a loose hull knocking another; `ASSIST_CHAIN_MAX_HOPS` 3 and `ASSIST_CHAIN_WINDOW_S` 4 s (plus 2 s while tumbling) decide who is credited; `CHAIN_KILL_WINDOW_S` 6 s. Whip damage ceiling 45 (`WHIP_DAMAGE_MAX`). A carried body deals 0.5 damage (`HELD_BODY_OUTGOING_DAMAGE_SCALE`). `PILOT_BOSS_STRUCTURAL_CHUNK` 250 (a boss is never one-shot by contact). Live debris pieces are capped at 32 (`PHYSICAL_BREAKUP_LAW`).

### Hull fracture

`hullFracture.js` owns one ledger per simulation. A slam stays fresh for 12 ticks and a weapon, mine or bomb blow for two. Mining consumes both notes for the victim's ID and occupant generation on death. A fresh slam takes precedence.

A producer reserves the entire group before spending mass or cargo. Reservations and live pieces share the 32 slots, including sleeping bodies. Ship impact plating has a 20-piece allowance within that limit. Tear-offs expire after 60 seconds of unattached life. A marker-bound primary also needs a wreck pool slot. Fracture admission budgets up to 12 native creations and eight removals per tick. The native physics owner retains control of actual body reuse and disposal.

Mining reserves every chunk before spending the final cut. Brittle gates and volatile shells retry a refused group with the source intact. A frozen impact gets lethal shatter damage only when all six shards fit. An orbit plate needs space for all three chips before retirement. One persistent chip carries any uncut freight. Fragments share the source's mass, centre of mass, momentum and throw expiry.

Foundry steel opens only when both towable halves can publish. A refused armour tear leaves the plate attached. An accepted tear takes mass from the core and balances recoil. Swarm capital deaths reserve their entire scatter together with any Iron Maw halves. The sixty Maw scrap pickups spend no fracture slots. The old local face selects the new rope carrier, and the same joint is rebound at its original world anchor.

Core constructs a group before publishing any of its spawn events. A refused seam split leaves a whole salvage wreck. The single `hull:fractured` event identifies the victim and child lives, tick, seam, position, rotation, motion and the seam's impulse. The remainder receives the opposite impulse. Deferred chips pay for their slots once. A hard sector exit releases unminted reservations. Continue derives occupied slots from the surviving saved bodies and their new generations. No ledger is stored in the save.

Dying hull (`DYING_WINDOW_LAW`): window from 0.35 s (mass 6) through 1.3 s (mass 80) and 2.2 s (mass 200) to 3.0 s (mass 600); fodder capped at 1.2 s. `DYING_FRAGMENTS`: 1, 1, 2, 3 slabs by tier. A hull falling below 0.55 of max (`HULL_VENT_BAND_HI`) starts venting.

Statuses (`STATUS_DEFS`, ticks): tumbling 360, gravity mark 360, momentum sink 240, pinned 90 (mass x6), unmoored 90 (x0.3), ionized 24 (misfire 0.5, thrust 0.6), burning 120 (4 thermal every 30 ticks, spreads to flammable bodies within 30 WU of the hull edge, checked every 6 ticks, by `BURNING_SPREAD`), cryo lock 90, goo 240, overheated 60, scrambled 75.

Pace (`combatPace.js`): runs only in Adventure or active Swarm flight, with `ADAPTIVE_PACE_DEFAULT` (true, `src/core/gameState.js`) and the accessibility toggle `slowMotionInHeavyFights` on. Engaged means the player fired, was hit or latched within `COMBAT_PACE_ENGAGEMENT_SECONDS` 2 and at least 3 hostiles are inside 720 by 640 WU. Floor `COMBAT_PACE_MIN_SCALE` 0.88, ramp in 0.5 s, out 0.8 s.

Loot: overflow ore converts to credits at `LOOT_OVERFLOW_SCRAP_RATE` 0.08 (in `src/systems/mining.js`). A repair canister heals `REPAIR_CANISTER_HEAL_FRACTION` 0.22 of max hull, also when thrown at a ship or drone. Small pickups magnet in within 80 WU.

## 4. Decided, not yet built

- Shield break plays a 300 ms ripple across the hull surface (never a bubble or ring; today `src/render/vfx.js` draws an expanding ring) and a break shield recharges from zero after 6 s, not the usual delay (CX-178-shields-and-hull-decided).
- Shield regeneration at 4.0 s after the last damage and 15 percent of max per second for every hull; the code has per-hull `shieldRegenRate` and a 3 s default delay (CX-178-shields-and-hull-decided). Its hull class bands do not match shipped hulls and are not adopted.
- The HUD damage ghost drains over 400 ms and the shield bar shows a thin recharging sweep only while regenerating (CX-178-shields-and-hull-decided).
- Repair canisters restore 25 percent; the code restores 22 percent (CX-178-shields-and-hull-decided).
- A soft automatic lock may re-target with hover hysteresis and dwell; the picker supports it but `targetNearestHostileToPlayer` keeps a held lock until Tab, a click or loss (02_COMBAT_READABILITY_AND_TARGETING).
- Telegraph footprints equal their query for capital bosses, mine layers and predation tells; grouped low-priority pack intent and an offscreen threat label (02_COMBAT_READABILITY_AND_TARGETING).
- Phone power wheel shows the live bomb and Gyre payload; touch press-to-inspect (01_ARSENAL_AND_INPUT).
- Every combat relationship tears down cleanly across pause, new game, sector change, Continue and id reuse; cosmetic effects never saved (09_PERFORMANCE_AND_LIFECYCLES).

## 5. Traps

- Arena, swarm and boss paths still write `hull` or `shield` by hand. A new damage rule added only in `damage.js` misses them until every write moves onto the router.
- Credit follows provenance, not the last hit. An impulse source that skips `recordImpulseProvenance` loses kill credit.
- The sim golden (`npm run check:sim`) runs with the `legacy47a` profile, so the newer `combatFlag` rules are off there. A change inside a flagged branch is mostly invisible to the golden; test it with the production profile.
- Three target fields mean different things: `state.player.targetId`, the Rope target, and `resolvePlayerGunTarget()`. Read `projectTargetTruth`; never add a fourth.
- The per-tick ship walks in `combat.update`, `tumbleStates`, `collisionConsequences` and `combatOutcome` each sleep on a quiet latch (the one production path, with no bench toggle); any new event that creates work must wake it (`wakeQuiet` in `combat.init`).
- A Survival body pays the run wallet, never campaign credits; `runOwnsReward` and `missionOwnsReward` gate payout in `combat.kill`.

## 6. Where to change X

- Damage layers, multipliers, rejections: `routeDamage` and `DAMAGE_MODEL`. Difficulty and newcomer ease: `src/data/difficulty.js`, `src/systems/swarmSafety.js`.
- Kill payout: `combat.kill`; defeat and recovery: `beginPlayerDefeat`, `recoverPendingPlayer`; the dying beat: `DYING_WINDOW_LAW`.
- A new status: a row in `STATUS_DEFS`, apply and expiry in `src/combat/statuses.js`, drawing in `src/render/statusAttachedVfx.js`.
- Off-screen threat markers, edge tags, countermeasure ring/word and telegraph cues: `src/ui/threatHalo.js`; painting: `drawThreatHaloRecords` in `src/ui/markerCanvas.js`.
