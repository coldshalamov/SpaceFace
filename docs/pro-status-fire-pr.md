## Summary

Implement D1–D9 on `pro/status-fire`, based on master `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Fire, thrown contacts, cryo and shock use the existing combat/status owners. The Swarm weapon/shop paths, hazard owner and presentation modules are extended in place. No saved shape changes or new simulation owner.

- [x] D1: Audit
- [x] D2: Burning spread
- [x] D3: Thrown fire
- [x] D4: Cryo puts out fire
- [x] D5: Shock from the Arc Coil
- [x] D6: Flamethrower and existing thermite in Swarm
- [x] D7: Fire Brazier
- [x] D8: Visuals and reviewed frames
- [x] D9: Effects lab

All seven prohibited files are unchanged. Existing line endings are preserved. Burning remains **120 ticks**, **4 thermal every 30 ticks**, **maximum 3 stacks**. The bomb catalog is unchanged, including thermite's **2 stacks / 104 WU**. `HAZARD_TOTEMS_DEFAULT_ON` remains **false**.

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

The explicit brief takes precedence over `design/overhaul/31_WEAPONS_AND_STATUS.md`. Resolved differences:

| Design section | Design proposal | Delivered rule from the brief |
|---|---|---|
| §1, §2.1, §6 | Keep seven families; no new family; tier-2 continuous hitscan/volley flamethrower using sustained-burn refresh and heat-per-second tuning. | New `flame` family; Autocannon S's tier/availability; 220-WU cone with 30° half-angle, every 6 ticks, ordinary one-stack hits, 3 direct thermal, impulse 8.4. |
| §2.1 | Contact-only fire spread; no spread across open distance. | Hull-edge distance ≤30 WU, checked every 6 ticks, flammability gate and 60-tick same-source cooldown. Thrown contact additionally uses the existing physics receipt within 120 ticks of release. |
| §2.1 | Burn plus cryo consumes into steam. | Cryo removes all burn in its application tick and blocks new burn with reason `cryo`; no new steam behavior. |
| §2.2, §4 | Brazier paints whatever lies in its radius, including cold rocks. | Dormant brazier affects flammable hostiles within 90 WU. Its towed wake affects hostiles within 40 WU of retained points. Pilot/allies are excluded. The flamethrower can ignite rocks directly; proximity spread cannot ignite a cold asteroid. |
| §2.3 | Rework burning into prescribed one-seam/two-seam/full-etch steps and new tongue shaping. | Existing burning visuals retained; their attachment to a moving thrown rock is verified in the lab. |
| §3.1, §3.3, §6 | Keep ionized at 90 ticks and add `status_shock` at 45 ticks with movement ×0.85, capacitor ×0.50 and application heat 2; swap the EMP bomb's status. | Reuse `status_ionized` at 24 ticks, seeded 50% per-shot misfire and thrust input ×0.6. Arc direct and hop strikes apply one stack. Existing ionized capacitor/interaction behavior remains; the bomb catalog is unchanged. |
| §3.1 | Reconcile cryo movement to a new table multiplier of 0.8. | Existing cryo control reader remains; this brief adds extinguishing/refusal and the specified visual. |
| §3.2 | Shock is a one-shot seam spark plus two-tick running-light jitter; cryo is speed-scaled frost edging. | Ionized has 3 four-segment arcs, 6–10 WU, `#bfe6ff`, reseeded every 6 ticks. Cryo has a 25% `#d8f3ff` hull tint and 4 static white top-face points. |
| §4, §6 | Fire data kind `brazier`, mass 44, radius 22; dormant radius 60; hot radius 150/repaint every 0.5 s with sustained burn, gun-like heat venting and a floor-radius read. | Kind `fire`, mass 27 = 1.5 × Kestrel's 18, radius 24; dormant one-stack pulse every 120 ticks at 90 WU; towed 15-point/6-tick ring, 40-WU wake and 30-tick per-hostile cooldown. The specified drum, rim, three cones and fading flame quads supply its appearance. |
| §3.3, §6 | Re-record the Adventure golden for a status-table change. | Master and branch hashes must match; no golden was re-recorded. |

The design's additional radiation, gravity, shield and combo proposals are outside this brief.

## What a player gets

Burning ships, drones, wrecks and crates can ignite nearby flammable bodies, with deterministic id ordering, per-source cooldowns and at most six proximity transfers in a rolling second. A burning body thrown from a tether transfers fire on contact for the next 120 ticks. Cryo extinguishes it immediately when applied and prevents reignition while active.

Every Arc Coil strike briefly ionizes its victim: each committed weapon shot has a seeded 50% misfire chance and thrust input is scaled to 0.6. The Swarm draft/shop offers the 220-WU flamethrower and the existing thermite payload at the requested tiers.

When the existing hazard flag is enabled, the Foundry gains one Fire Brazier at the second coil's wing position plus 160 WU on x. Its dormant pulse and towed wake affect hostiles and spend the Arc Coil's shared proc budget. The flag stays OFF by default.

The permanent standalone effects lab loads the real player trio and a Swarm Wasp, the real Foundry environment/materials/bloom, and the game's 144-WU/60° camera. Eight URL presets drive the production effect modules without booting the game.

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

The requested direct damage of **3 is retained**: the complete payload already falls strictly between the other two guns. Burning contributes `4 × (60 / 30) × 3 = 24` thermal DPS when fully stacked. Impulse is exactly `56 × 0.15 = 8.4`. Burn duration/period/stack cap remain 120/30/3. These are definitions-based rates, not heat-duty-cycle or armor-adjusted encounter measurements.

The flamethrower shares Autocannon S's tier 1, 18-Scrap ask, wave availability and `number` draw classification; no explicit rarity field exists. Thermite remains two stacks/radius 104 and uses Frag's tier 1. The named `swarmMods.js` contains Forge/Tap modifiers, not a weapon/bomb pool; the live Swarm shelf and bomb-rack owners provide the actual paid equip route. Displaced rounds return to existing stock.


## Tests and commands run (with output summaries)

### Final acceptance

All commands below exited **0**. The complete status suite and import/syntax checks were rerun after the final visual correction. The causality and fight runs used the final simulation sources; the subsequent correction touched presentation and its tests only.

| Command | Output summary |
|---|---|
| `npm ci` | 648 packages installed; completed successfully. Existing dependency/configuration warnings do not fail installation. |
| `npm run check:sim` | Deterministic across 20 repeats, 720 ticks, save/reload at tick 600. Printed sha256 exactly matches master below. |
| `node --test test/pro-status-*.test.mjs test/*status*.test.mjs test/*tumble*.test.mjs test/hitstun-curve.test.mjs test/hazard-tow-1.test.mjs` | **257 tests, 257 pass, 0 fail, 0 skipped.** |
| `npm run check:src-imports && npm run check:src-syntax` | **3,738 modules**, **14,997 relative specifiers resolved**; all **3,738 modules parse clean**. |
| `node scripts/check-swarm-causality.mjs --waves=3 --seconds=30` | **ALL SWARM CAUSALITY CONTRACTS PASSED**, seed 4242. Passive R3: 0 deaths, 0 XP, 0 scrap. Cruise/no-fire R3: 3 deaths, 0 XP, 0 scrap. Deliberate spark R1: 5 credited kills, 25 XP, 80 scrap, chain peak 6. |
| `node scripts/bench-sim-fight.mjs --help` | Available flags checked; exits without starting a fight. |
| `node scripts/bench-sim-fight.mjs --pay --status-stats --out=../final-bench-default.json` | Default loadout; 900 warm-up + 3,600 measured steps, complete status trace across all 4,500 steps. Cause/limit results below. |
| `node scripts/bench-sim-fight.mjs --weapon=wpn_flamethrower_s --pay --status-stats --out=../final-bench-flame.json` | Flamethrower loadout; same full-length run and observation span. Cause/limit results below. |
| `SPACEFACE_CHROMIUM_PATH=/home/agent/.cache/puppeteer/chrome-headless-shell/linux-142.0.7444.175/chrome-headless-shell-linux64/chrome-headless-shell node scripts/capture-status-lab.mjs` | All **8** presets at **1920×1080** in **37.144 s**, below 180 s total. SwiftShader images opened and reviewed; no render-performance inference. |

The capture script uses Playwright's normal Chromium default when installed; the optional browser-path environment variable selected the installed headless shell in this workspace. That capture script (`scripts/capture-status-lab.mjs`) was removed on 2026-12-07 with the dead render labs; the row above is the record of what was run, not a command to repeat.

### Kills by cause and burning limits

These are the observer's exact kill-receipt categories across the complete run, including room-caused kills. `generic` is retained as reported and is not relabeled as burning.

| Recorded cause | Default loadout | Flamethrower loadout |
|---|---:|---:|
| `kinetic` | 7 | 1 |
| `terrain_collision` | 20 | 11 |
| `ship_collision` | 4 | 2 |
| `generic` | 0 | 7 |
| `wasted` | 0 | 3 |
| **Total** | **31** | **24** |

| Observed bound | Default loadout | Flamethrower loadout |
|---|---:|---:|
| Maximum burning stacks | 0 | **3** |
| Proximity-spread applications | 0 | **403** |
| Maximum distinct proximity-spread recipients in any rolling 60 ticks | 0 | **6** |
| Trace complete | true | true |

The service enforces these limits; the benchmark observes them without changing simulation behavior. The one-second spread measurement covers proximity propagation, separately from direct weapon/bomb/hazard hits.

### Deliverable proofs

| Deliverable | Focused result and important cases |
|---|---|
| D1 | Eleven catalog statuses audited against the base commit; the table above is copied from `docs/systems/combat.md`. |
| D2 | **11/11**: 30-WU inclusion / 31-WU exclusion, 6-tick cadence, 60-tick cooldown, id order, rolling spread cap, immunity, authored collision radii, loose bodies and recycled-occupant identity. |
| D3 | **10/10**: actual tether cut, contact ages 119/120/121, duplicate contacts, expiry/extinguishing, stale generations and disposal. Existing version-1 physics contact receipt; no new physics query. |
| D4 | **8/8**: all-stack extinguish, queued burn cancellation, reason `cryo`, simultaneous applications and due-cryo/spread ordering, rejected cryo leaves fire intact. |
| D5 | **7/7**: duration 24; **511/1,000 misfires (51.1%)** with exactly 1,000 seeded chance draws; paid cadence, twin beams, Arc direct/hop strikes, player/NPC/drone thrust ×0.6, unchanged yaw/external impulses. Combined drive/status/hazard checks **31/31**. |
| D6 | **8/8** final focused tests: exact definitions, complete-payload DPS condition, existing thermite/shop integration, live and compact authored rock colliders. Existing family, glyph, bomb-rack, armory and arsenal-identity checks also passed. Conservative query bounds are maintained by the existing indexes; no per-shot global field scan. |
| D7 | **13/13** new tests plus **11/11** existing hazard tests: dormant cadence, all eligible recipients, shared-budget exhaustion, 15-point wake/cooldowns, pilot/allies/neutral exclusion, cryo refusal, flag OFF and real Arc towing. |
| D8 | **7/7**: map entries, exact arc construction, top-face points, read-only tint, thrown-rock attachment, GPU-free fire factory/wake and material prewarm. |
| D9 | **5/5**: all eight presets, real module import specifiers, 60-Hz advance/hold, 400-WU tow path, browser import map, frozen-body transform and measured visual bounds. Final D8+D9 correction run **12/12**. |

### Wave 2 checkpoint and resolved failures

After wave 2, installation, the master-matching simulation hash, source syntax, all causality contracts and both full-length fight runs passed. The exact requested status command passed **246/246**. The first import gate identified the lab's reference to the not-yet-landed D8 fire module; final import validation passes after D8.

During focused integration, a missing family glyph export and dormant-rock query eligibility each failed once, were corrected, and passed the next run. No deliverable failed twice for the same reason. No unrelated failing tests were changed.

The final source-policy review found no edits to the seven prohibited files, no line-ending conversions in modified existing files, no newly introduced restricted word, and no prohibited simulation randomness, wall-clock, Three.js or DOM access. New runtime bookkeeping is private/transient; no save migration is needed.

## check:sim sha256 (master vs branch)

| Revision | Printed sha256 | Result |
|---|---|---|
| Master `7e6ff3e57efc596f02a633e0ce0fc6079825c501` | `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b` | exit 0 |
| Wave 2 `43485499a034d1576d268af4d74c73c7e185373b` | `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b` | identical |
| Final code `c7ae24f6a2668bc8f459d4dfed97c67ebc58cf50` | `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b` | exit 0; identical |

No golden was re-recorded. Later commits attach the reviewed frames and this evidence only.

## Frames (the six D8 captures, inline)

### Review checklists

Published in the draft before the first capture:

| Effect / presets | Colour | Count and size | Timing / motion | 60° review criterion |
|---|---|---|---|---|
| Burning ship (`burning-ship-1`, `burning-ship-3`) | Existing burn palette unchanged | Existing one/three-stack presentation | Existing burning duration 120 ticks; periodic damage unchanged | Fire remains attached to the real hull and is visible at the gameplay camera |
| Thrown burning rock (`burning-rock-thrown`) | Existing burn palette unchanged | Existing body-attached burn | Rock moves at 300 WU/s after release | Fire follows the moving rock and remains visible |
| Ionized ship (`ionized-ship`) | `#bfe6ff`, additive/emissive | Exactly 3 jagged hull arcs, 4 segments each, 6–10 WU long | Reseeded every 6 ticks from tick and entity id; absent after expiry | All three short arcs read on the hull at 60° |
| Cryo-locked ship (`cryo-ship`) | Hull tinted 25% toward `#d8f3ff`; white sparkles | Exactly 4 static points on the top face | Exists only while cryo is active; tint restores on expiry | Hull colour shift and four top-face points are visible at 60° |
| Brazier at rest (`brazier-rest`) | Drum `#2b2b2e`; rim `#ff7a1a`; flame `#ffb347` → `#ff5a1f` | Drum radius 24 WU; 3 flame cones | Flicker 8–12 Hz | Drum, rim and three-cone flame column read from 60° |
| Towed brazier (`brazier-towed`) | Same body/flame palette | Small flame quads along the retained points | 400-WU arc; last 15 points sampled every 6 ticks; wake fades over 1.5 s | Wake is visible behind the body at the same gameplay camera |
| Arc Coil reference (`arc-coil-towed`) | Existing colours unchanged | Existing effect unchanged | Existing towed presentation | Reference remains visually intact |


The existing prewarm path includes every new material/program family; the lab compiles its scene behind the loading cover. Both agents opened and reviewed all eight final PNGs together against this checklist. Static images establish appearance; source and focused tests establish exact dimensions, counts, tick timing and expiry.

**Two batches total, one bounded correction pass.** Batch one took 37.6 s. It exposed a frozen rock transform/missing measured bounds, clipped wake framing and possible repeated cryo overlay coats. The correction updated only the lab's pose/bounds/framing adapter and the tint's depth behavior. The final batch took **37.144 s** and passes: the thrown rock carries visible attached fire, the entire retained wake span fits on canvas, and cryo retains 0.25 opacity with strict depth preventing coincident overlay coats. No further visual adjustments or captures were made. All frames use **144 WU / 60°**.

### 1. Burning ship — one stack

![Burning ship, one stack](https://raw.githubusercontent.com/coldshalamov/SpaceFace/797b5de558f2344439fbd6ba93e4022297a9fd9e/.devshots/pro-status-fire/burning-ship-1.png)

### Burning ship — three stacks

![Burning ship, three stacks](https://raw.githubusercontent.com/coldshalamov/SpaceFace/797b5de558f2344439fbd6ba93e4022297a9fd9e/.devshots/pro-status-fire/burning-ship-3.png)

### 2. Burning rock after throw — 300 WU/s

At tick 72, the rock is at x = 360 WU with the existing burn effect seated on its measured body bounds.

![Thrown burning rock](https://raw.githubusercontent.com/coldshalamov/SpaceFace/797b5de558f2344439fbd6ba93e4022297a9fd9e/.devshots/pro-status-fire/burning-rock-thrown.png)

### 3. Ionized ship

Three pale-blue arcs per hull at tick 12, within the 24-tick status lifetime.

![Ionized ships](https://raw.githubusercontent.com/coldshalamov/SpaceFace/797b5de558f2344439fbd6ba93e4022297a9fd9e/.devshots/pro-status-fire/ionized-ship.png)

### 4. Cryo-locked ship

A 25% hull tint and four white top-face points per hull.

![Cryo-locked ships](https://raw.githubusercontent.com/coldshalamov/SpaceFace/797b5de558f2344439fbd6ba93e4022297a9fd9e/.devshots/pro-status-fire/cryo-ship.png)

### 5. Brazier at rest

![Fire Brazier at rest](https://raw.githubusercontent.com/coldshalamov/SpaceFace/797b5de558f2344439fbd6ba93e4022297a9fd9e/.devshots/pro-status-fire/brazier-rest.png)

### 6. Brazier towed, with wake

The complete retained wake span is visible; its oldest end fades, and the newest points can be naturally occluded by the drum.

![Towed Fire Brazier and fading wake](https://raw.githubusercontent.com/coldshalamov/SpaceFace/797b5de558f2344439fbd6ba93e4022297a9fd9e/.devshots/pro-status-fire/brazier-towed.png)

### Existing Arc Coil — reference

![Towed Arc Coil reference](https://raw.githubusercontent.com/coldshalamov/SpaceFace/797b5de558f2344439fbd6ba93e4022297a9fd9e/.devshots/pro-status-fire/arc-coil-towed.png)

The eight PNGs and `capture-report.json` are committed under `.devshots/pro-status-fire/`; the report records preset, tick, held-frame state, real model assets, camera and capture runtime.

## Not done / not verified (frame-time performance: no GPU)

Frame-time performance on a hardware GPU is unverified. This workspace uses SwiftShader; these captures establish appearance and capture-script completion only. No frame-time performance claim is made. No requested deliverable remains unfinished.

## Follow-ups

Hardware-GPU frame-time validation remains separate from this visual/software-rendering acceptance. No additional gameplay feature is proposed by this PR.
