## Summary

Implement the requested deterministic fire, shock and cryo rules, Swarm flamethrower, Fire Brazier and standalone effects lab on `pro/status-fire`, based on latest `master`.

- [x] D1: Audit
- [x] D2: Burning spread
- [x] D3: Thrown fire
- [x] D4: Cryo puts out fire
- [x] D5: Shock from the Arc Coil
- [x] D6: Flamethrower and existing thermite in Swarm
- [x] D7: Fire Brazier
- [ ] D8: Visuals and reviewed frames
- [x] D9: Effects lab

### Burning/shock API contract

The existing combat status service remains the sole owner:
- `kernel.statuses.schedule(entity, runtime, { id, stacks, durationTicks?, applyTick?, data? }, { attackerId?, actionId?, sustainedBurn? })`
- `kernel.statuses.advance(entity, runtime, routeDamage)` and `.clear(entity, runtime, statusId)`
- Status bags: `state.combat.entities[String(entity.id)].statuses[statusId] = { id, stacks, appliedTick, expiresTick, nextPeriodicTick, attackerId, actionId, data? }`. Ordinary queued applications default to the next tick.
- Existing receipts: `combat:statusApplied { attackerId, targetId, statusId, stacks, expiresTick, cueId }`; `combat:statusExpired { targetId, statusId, data }`. Damage remains on `kernel.routeDamage`.
- D2 adds `isFlammableBody(state, entity)`, backed by combat definitions, for reuse by D7. The existing service checks spread every 6 ticks, orders candidates by entity id, applies the 60-tick source/target cooldown and bounds spread to 6 bodies per rolling 60 ticks. Bookkeeping is transient service-owned state.
- D3 consumes `tether:broken` with `reason: 'tether_cut'` and the physics owner's version-1 `physics:impact` receipt. Its transient records check occupant identity/generation, active burn, contact tick and the inclusive 120-tick release window. Kernel subscriptions share the existing disposal lifecycle.
- D5 keeps `status_ionized` and extends the existing weapon and flight status readers. It uses `state.rng` for each shot attempt.

### Specification contradictions

The user brief takes precedence over `design/overhaul/31_WEAPONS_AND_STATUS.md`: it requires the new `flame` family, a 6-tick cone weapon, proximity spread, the existing `status_ionized` rather than a new shock status, cryo extinguishing/refusal, and a `fire` brazier with the specified mass/radius/cadence/wake. The design document instead describes an existing-family sustained-fire weapon, contact-only spread, a new shock status, a steam interaction, and a `brazier` row with different dimensions and field/heat behavior. The brief also prohibits re-recording the Adventure golden. The final description will enumerate the precise resolved differences.

## What a player gets

Burning bodies ignite nearby flammable matter through the existing status owner, with deterministic ordering, per-source cooldowns and a bounded spread rate. The Swarm draft/shop also offers the 220-WU flamethrower and the existing thermite payload. Thrown burning bodies transfer fire on physical contact within 120 ticks, cryo extinguishes fire and blocks reignition, and Arc strikes briefly disrupt guns and thrust. With the existing hazard flag enabled, the Foundry also contains a towable Fire Brazier that leaves a burning wake; the flag remains OFF by default. The standalone lab loads real ship models and effects without launching the game. Visual completion and acceptance are tracked above.

## D1 audit table

Baseline audited at `7e6ff3e57efc596f02a633e0ce0fc6079825c501`; source line numbers below refer to that master commit.

| id | What applies it today (live source file:line) | What it does in the sim | Whether it draws (yes/no, plus file) |
|---|---|---|---|
| `status_tumbling` | Massline/impact tumble owner: `src/systems/tumbleStates.js:982` (duration and metadata from the accepted physical tumble); Havoc Pod payload: `src/data/bombs.js:272`, delivered by `src/systems/bombs.js`. | Default 360 ticks, refresh, one stack. Blocks `dash`, `tether`, `weapon` actions. The tumble owner consumes its metadata for loss of control and recovery; it clears the player’s tumble as immune. The status does not own velocity. | **Yes** — hull tumble/recovery pose in `src/render/shipPitchPresentation.js`, state read in `src/render/masslinePresentation.js:37`, continuous thrash/trails in `src/render/vfx.js:12085`. |
| `status_gravity_marked` | Gravity Marker S: `src/data/weapons.js:302`; Gravity Tag attack trait: `src/data/attackTraits.js:320`; field mark operation: `src/systems/fields.js:1676`. Weapon/trait packets use `src/combat/damage.js:357` (otherwise non-damageable matter) or `:571` (ordinary recipients). | 360 ticks, refresh, one stack. Multiplies field coupling by 3; no direct damage, movement-input or velocity rewrite. Environmental marks join the existing combat tick roster. | **Yes** — `src/render/statusAttachedVfx.js:29` maps to gravity matter, drawn by `src/render/vfx/statusMatterVfx.js` as body-seated jaws. |
| `status_momentum_sink` | Momentum Sink S: `src/data/weapons.js:318`; capital score payloads: `src/data/encounters/capital-boss/ala.js:75`, `iron-kraken.js:87`, `tollman.js:78`, `yardmaster.js:75` and `:90` (all in that same directory), delivered by `src/combat/capitalBossScore.js`. | Default 240 ticks, replace, one stack. `src/combat/momentumSink.js:21` queues bounded impulses opposing velocity relative to the live attacker’s frame, capped at 36 WU/s² with authored-mass resistance; the sink stops acting when that frame is unavailable. The weapon’s bungee behavior has its own existing owner. | **Yes** — sink matter in `src/render/vfx/statusMatterVfx.js:141`, fed by `src/render/vfx.js:12823`; the player also gets `src/ui/momentumSinkOverlay.js`. |
| `status_pinned` | Ballast Slug: `src/data/bombs.js:297`; WELL mass-state refresh: `src/systems/fields.js:2278` and `:2290`. | Default 90 ticks, refresh, one stack. Effective mass and inertia ×6. Consumes `status_unmoored`; it does not freeze controls or assign velocity. | **Yes** — `src/render/statusAttachedVfx.js:30` maps to pinned matter; `src/render/vfx/statusMatterVfx.js` draws cool, compressed hull platens. |
| `status_unmoored` | REPULSOR mass-state refresh: `src/systems/fields.js:2278` and `:2290`; capital throw-window definition `src/data/encounters/capital-boss/shared.js:43`, applied by `src/combat/capitalBossScore.js:218` and extended by `src/systems/capitalBossEncounters.js:217`. | Default 90 ticks, refresh, one stack. Effective mass and inertia ×0.3. Consumes `status_pinned`; no independent shove or input rule. | **Yes** — `src/render/statusAttachedVfx.js:31` maps to unmoored matter; `src/render/vfx/statusMatterVfx.js` draws warm, lifting hull pieces. |
| `status_ionized` | `action_burst`: `src/data/combatDefs.js:159`; Ion Payload and Storm Carom traits: `src/data/attackTraits.js:268` and `:553`; Static Bomb: `src/data/bombs.js:221`; Black Flag pulse: `src/combat/kernel.js:589`; capital score packets: `src/data/encounters/capital-boss/adjudicator-44c.js:74`, `hive-hulk.js:74` and `:99`, `tollman.js:73` and `:78` (all in that directory). | Baseline 90 ticks, refresh, up to three stacks. Capacitor regeneration multiplier `0.70^stacks`. Serves as a chain prerequisite. If overheated is also present, applies scrambled. No baseline shot-misfire or thrust-scale behavior. | **No attached effect** — no ionized entry in `src/render/statusAttachedVfx.js:25`; no ionized branch in `src/render/vfx/statusMatterVfx.js`. Capacitor-denial text may appear through `src/ui/targetCondition.js:66`. |
| `status_burning` | Incinerator Twin Laser M: `src/data/weapons.js:181` (three stacks, explicit 240-tick duration; sustained refresh through `src/combat/damage.js:566`); Incendiary Payload trait: `src/data/attackTraits.js:294`; Thermite Canister: `src/data/bombs.js:246`; lance hull burst: `src/systems/hullBurst.js:388`; Cryo Drift hot pockets and surviving thermal-shock remainder: `src/systems/survivalArena.js:1911` and `:1938`; capital score packets: `src/data/encounters/capital-boss/ala.js:62` and `:80`, `furnace-maw.js:66`, `:81` and `:91` (same directory). | Default 120 ticks, additive stacking capped at three. Every 30 ticks while live, routes 4 thermal and 1 heat per stack through `src/combat/damage.js`. Reapplication extends expiry. Baseline has no general proximity or thrown-contact ignition. Existing thermal-shock callers can consume burn; burning also feeds volatile exposure and burns off attached leeches. | **Yes** — burn map in `src/render/statusAttachedVfx.js:27`; hull-seated fire in `src/render/vfx/statusMatterVfx.js`. Collection is per entity, includes moving rocks with a live combat status, and reads their velocity. |
| `status_cryo_lock` | Cryo Payload trait: `src/data/attackTraits.js:455`; cryo-pod burst: `src/systems/lootShards.js:1080`; orbit-node hit: `src/systems/orbitNodeRuntime.js:203`; unburning hull crossing Arc Wire: `src/combat/tetherWebs.js:367`; Cryo Drift cold pocket: `src/systems/survivalArena.js:1902`. | Default 90 ticks, refresh, up to three stacks. Existing helm reader `src/combat/cryoLock.js:79` scales control to `max(0.2, 0.35/min(stacks,3))`; coast preserves momentum. Baseline has no universal extinguish/refusal rule; thermal shock is explicitly handled by its existing callers. | **No attached effect** — no cryo entry in `src/render/statusAttachedVfx.js:25` or branch in `src/render/vfx/statusMatterVfx.js`. Cryo-room scenery is separate from the hull’s status. |
| `status_goo` | Tarburst bomb: `src/data/bombs.js:185`; its persistent cloud reapplies through `src/systems/bombs.js:1633` and sheds the status after leaving the cloud at `:1691`. | 240 ticks, additive stacking capped at three. Movement multiplier `0.72^stacks`; effective mass/inertia `1.8^stacks`. Every 30 ticks routes 3 kinetic damage per stack. Physics owns the resulting motion. | **Yes** — goo map in `src/render/statusAttachedVfx.js:28`; attached deposits and runoff in `src/render/vfx/statusMatterVfx.js`. |
| `status_overheated` | **none** — the catalog defines it, but the live simulation contains no producer that schedules this status. Ordinary weapon heat/venting is separate. | If restored or explicitly applied: 60 ticks, refresh, one stack. Blocks weapon/burst actions, heat dissipation ×0.35. Combines with ionized to apply scrambled. | **No attached effect** — absent from `src/render/statusAttachedVfx.js:25`. `status_hull_vent` is a separate hull-integrity visual, not this status. A condition label exists in `src/ui/targetCondition.js:62`. |
| `status_scrambled` | Catalog interaction when ionized meets overheated, in both application orders: `src/data/combatDefs.js:244` and `:286`, resolved by `src/combat/statuses.js:235`. No independent live producer; overheated currently has no ordinary producer. | 75 ticks, refresh, one stack. Disables sensor capability and blocks `lock`/`sensor` actions. | **No attached effect** — absent from `src/render/statusAttachedVfx.js:25`; sensor-offline HUD text is read by `src/ui/targetCondition.js:49`. |

## D6 DPS table

Nominal sustained full-payload comparison from the definitions. The burning column assumes the flamethrower has reached and maintains three stacks; it is zero during initial ramp-up until the periodic ticks begin. Direct and status damage are shown separately.

| Weapon | Damage/hit | Shots/s | Direct DPS | Maintained burn DPS | Total DPS | Effective range (WU) | Total DPS × range |
|---|---:|---:|---:|---:|---:|---:|---:|
| `wpn_autocannon_s` | 16 | 3 | 48 | 0 | 48 | 240 | 11,520 |
| `wpn_flamethrower_s` | 3 thermal | 10 | 30 | 24 | 54 | 220 | 11,880 |
| `wpn_pulse_laser_s` | 10 | 5.5 | 55 | 0 | 55 | 240 | 13,200 |

The requested direct damage of **3 is retained**: the complete payload already falls strictly between the other two guns. Burning contributes `4 × (60 / 30) × 3 = 24` thermal DPS when fully stacked. An earlier direct-only comparison was corrected before final acceptance. Impulse is exactly `56 × 0.15 = 8.4`. Burn duration/period/stack cap remain 120/30/3. These are definitions-based rates, not heat-duty-cycle or armor-adjusted encounter measurements.

The flamethrower shares Autocannon S's tier 1, 18-Scrap ask, wave availability and `number` draw classification; no explicit rarity field exists. Thermite remains two stacks/radius 104 and uses Frag's tier 1. The named `swarmMods.js` contains Forge/Tap modifiers, not a weapon/bomb pool; the live Swarm shelf and bomb-rack owners provide the actual paid equip route. Displaced rounds return to existing stock.

## Tests and commands run (with output summaries)

- `npm ci`: exit 0; 648 packages installed. Existing dependency/deprecation warnings recorded.
- Master `npm run check:sim`: exit 0; deterministic, 20 repeats, 720 ticks and save/reload at tick 600.
- D1 `npm run check:src-syntax`: exit 0; 3,737 modules parse clean.
- D2 focused and existing seam-status tests: 15/15 passed. Boundary, cadence, cooldown, insertion order, six-spread rolling cap, immunity, recycled ids, loose bodies and existing burn numbers verified. D2 syntax: exit 0.
- D2 occupant-identity review: 11/11 focused tests passed; recycled ids cannot inherit a previous occupant's burning source or asteroid flammability.
- D2 collision-radius review: 10/10 focused tests passed, including authored rock colliders extending beyond the spatial hash's reference radius; syntax passed.
- D3 `node --test test/pro-status-d3.test.mjs`: 10/10 passed, including 119/120/121 ticks, actual attachment cut, duplicate contacts, expired/extinguished fire, stale generations and disposal. No added physics query.
- D4 focused tests: 8/8 passed. Cryo removes every burning stack and pending burn in its application tick; burning is refused with reason `cryo`. Simultaneous applications and a spread tick with due cryo are order-independent, while immune/rejected cryo leaves fire intact.
- D5 focused tests: 7/7 passed. The real weapon path produced 511 misfires in 1,000 seeded attempts (51.1%), with exactly 1,000 chance draws. Expiry at 24 ticks, Arc direct/hop packets, paid cadence, twin beams, player/NPC/drone thrust at 0.6, preserved yaw and external impulses verified. Combined existing drive/status/hazard checks: 31/31 passed; syntax passed.
- D6 root rerun: 12/12 focused/family tests passed. Builder checks also passed glyph presentation 7/7, bomb-rack economy 12/12, armory repair 7/7 and arsenal identity 5/5. The initial glyph export omission was corrected once and its regression passed.
- D6 collider integration: 8/8 focused tests passed. Flame reaches live and compact physical rock colliders beyond the reference radius, using cached conservative bounds maintained by existing indexes. A first run exposed dormant-rock eligibility; that correction passed the next run. No new saved fields or per-shot global field scan.
- D6 complete-payload review: direct damage restored to the requested 3; 6/6 focused tests passed using the explicit direct-plus-burn comparison.
- The fight benchmark now supports the required named weapon loadout and status/cause observation; `--help` exits cleanly without starting a fight.
- D7 focused plus existing hazard tests: 24/24 passed (13 new and 11 existing), including dormant cadence, all direct recipients, shared proc-budget payment/exhaustion, 15-point wake, per-hostile cooldown, cryo refusal, pilot/allies/neutral exclusion, flag OFF, clear floor placement and real Arc towing. Syntax passed.
- D8 implementation checkpoint: 29/29 focused/legacy hazard and status tests passed, including seven new non-GPU proofs. Ionized/cryo map, precise arc geometry, static top-face sparkles, read-only tint overlay, thrown-rock attachment, fire factory/wake and existing material prewarm are covered. The browser import-map addition passed the lab's four tests. Import and syntax gates now pass (3,738 modules; 14,997 relative specifiers). Visual batch review is in progress.
- D9 `node --test test/pro-status-lab.test.mjs`: 3/3 passed. All eight presets, real import specifiers, 60 Hz times and 400-WU arc checked. Browser captures follow D8.

### Wave 2 acceptance

`npm ci` passed. `check:sim` passed with the master hash. The exact requested status/tumble/hazard command passed **246/246** tests. Source syntax passed; the first import check identified only the not-yet-created D8 `hazardFireVfx.js` module referenced by the lab and will be rerun after that implementation. The three-wave/30-second Swarm causality check passed all contracts. Full-length default and flamethrower fight measurements are being collected; final acceptance repeats after visual integration.

## check:sim sha256 (master vs branch)

Master (`7e6ff3e57efc596f02a633e0ce0fc6079825c501`): `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`.
Wave 2 branch (`43485499a034d1576d268af4d74c73c7e185373b`): `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b` — identical. Final branch rerun pending; no golden was re-recorded.

## Frames (the six D8 captures, inline)

### Review checklists

| Effect / presets | Colour | Count and size | Timing / motion | 60° review criterion |
|---|---|---|---|---|
| Burning ship (`burning-ship-1`, `burning-ship-3`) | Existing burn palette unchanged | Existing one/three-stack presentation | Existing burning duration 120 ticks; periodic damage unchanged | Fire remains attached to the real hull and is visible at the gameplay camera |
| Thrown burning rock (`burning-rock-thrown`) | Existing burn palette unchanged | Existing body-attached burn | Rock moves at 300 WU/s after release | Fire follows the moving rock and remains visible |
| Ionized ship (`ionized-ship`) | `#bfe6ff`, additive/emissive | Exactly 3 jagged hull arcs, 4 segments each, 6–10 WU long | Reseeded every 6 ticks from tick and entity id; absent after expiry | All three short arcs read on the hull at 60° |
| Cryo-locked ship (`cryo-ship`) | Hull tinted 25% toward `#d8f3ff`; white sparkles | Exactly 4 static points on the top face | Exists only while cryo is active; tint restores on expiry | Hull colour shift and four top-face points are visible at 60° |
| Brazier at rest (`brazier-rest`) | Drum `#2b2b2e`; rim `#ff7a1a`; flame `#ffb347` → `#ff5a1f` | Drum radius 24 WU; 3 flame cones | Flicker 8–12 Hz | Drum, rim and three-cone flame column read from 60° |
| Towed brazier (`brazier-towed`) | Same body/flame palette | Small flame quads along the retained points | 400-WU arc; last 15 points sampled every 6 ticks; wake fades over 1.5 s | Wake is visible behind the body at the same gameplay camera |
| Arc Coil reference (`arc-coil-towed`) | Existing colours unchanged | Existing effect unchanged | Existing towed presentation | Reference remains visually intact |

One batch of all eight presets per review pass; at most two passes total per effect. New materials/programs must use the existing prewarm path. These images establish appearance only, not GPU performance.

Final frames pending.

## Not done / not verified (frame-time performance: no GPU)

Frame-time performance is unverified: this environment has no hardware GPU. Software WebGL frames are used only for visual inspection.

## Follow-ups

Pending implementation and acceptance results.
