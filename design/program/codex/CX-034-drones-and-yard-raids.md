# CX-034: Drones carry the money, pirates hunt the drones, and your yard gets raided by named Swarm rounds

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: E/F · Wave 5 (after CX-033) · Owners: CX-033's asteroid works, the encounter system, and the Swarm round
director (`swarmCourse.js`, the survival waves)

## The owner's words
"getting drones to pick up from them and take to the station, maybe they have an x percent chance of getting pirated
depending on the danger of the area, but you can make security drones... now it's self sufficient." And 01 §5: "your
asteroid works attract raids; a raid is a named Swarm round fought on your ground with your lane, your traps and your
turrets."

## Build
1. **Transport drones:**
   - physical bodies that fly the lane from the Silo to the station's market;
   - each carries one load;
   - the value is credited on arrival.
2. **Risk:** each trip rolls a pirate interception by the area's danger (0-30%), seeded, through `state.rng`. An
   interception is a *real encounter on the lane*: you can see it if you are near and fight it.
3. **Security drones:** escort transports and cut the interception chance by a measured amount (each escort -40%
   relative, at most 2).
4. **Yard raids:** when a yard's weekly income passes a threshold, a raid is scheduled (a warning 2 in-game hours
   ahead, on the radio). The raid is a **named Swarm round** (CX-020's data) fought at your asteroid:
   - your turrets (CX-033) fight;
   - your conduits can be cut;
   - losing costs stored material, never the yard.
5. **Self-sufficiency:** a yard with ≥ 2 security drones and ≥ 2 turrets survives raids without the player ≥ 70% of
   the time (seeded sims).

## Targets
| Target | Measure |
|---|---|
| A yard with 0, 1 or 2 escorts loses 25%, about 15% and about 9% of loads in a danger-25 area (±3%) over 400 trips | a sim test |
| A raid is a playable Swarm round at your yard, and the bot can defend it | the bot |
| Saves keep drones and raid schedules | the migration test |

## Don'ts
- Raids never destroy the yard (failure mutates, never deletes). No raid while the player is docked and away for over
  24 h of real time.

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- CX-033's asteroid works live in `src/systems/asteroidSites.js` (4,185 lines), not in a new file: `commissionSiteDrone` :2476-2514, `deploySiteDefense` :2417-2474, machine placement `template === 'refinery'` :2385-2410, per-tick site step and drone fleet :3620-3624, physical drone launch :3917-3950.
- Drone fleet and raids: `src/systems/beltEmpireSystem.js` — `stepBeltDroneFleet` :317-392 (harvester cargo loop, shuttle phase, patrol phase), `stepBeltEmpireSector` :649-730 (raid check every 180 s, pressure = 25 + sites*15 + danger*10), `raidWorstGuardedRock` :740-770 (loots the worst-guarded rock's stores; machines/cables/rock never touched).
- Drone data: `src/data/beltEmpireData.js:330-363` (`BELT_DRONE_TYPES`: harvester, shuttle, patrol, costs and ratings). Raid rules: `src/data/sites.js:69-72` (`RAID_RULES: lootShare 0.2, minStockU 12`).
- Outpost raids (a second, older abstraction): `src/systems/automation.js` — `_updateOutposts` :2141-2172, `_outpostRaids` :2390-2410 (raid chance `clamp(danger*0.4/defenseMult, 0, 0.5)`, `OUTPOST_RAID_INTERVAL_S = 600`, cooldown 300 s), guard fleet ships cut the chance :3332.
- The physical lane and traffic owners that a transport drone should reuse: `src/systems/freightLane.js`, `src/systems/laneErrands.js`, `src/systems/traffic.js` + `trafficConvoyOps/EscortOps/RecoveryOps`, `src/systems/travelLanes.js`.
- Save: sites ride `src/save/saveSystem.js:1136, 1375-1376, 7649` (`asteroidSites`); automation drones ride the automation bag (:3951).
- The Swarm round director is `src/systems/survivalSwarm.js` / `survivalWavePlanner.js` / `survivalWave.js` and the arena `src/systems/swarmArena.js`; `src/data/swarmCourse.js` is data only. There is no `src/systems/swarmCourse.js`.

**What already exists**
- Transport drones exist as **abstract** shuttles: a shuttle drone adds `linkBoostPerMin: 12`, a 10 % pod-speed bonus and guard 4 (`beltEmpireData.js:342-352`), with `phase` set to `escorting:<site>` or `standby` (`beltEmpireSystem.js:379-381`). It does not fly a body and does not credit a load on arrival.
- Harvester drones are a real cargo loop: they pick a wild rock within 1100 WU, accumulate ore, and deposit it into site lane stores on the 1-unit threshold (`beltEmpireSystem.js:334-378`).
- Security is `patrol` drones: defence rating 20 and `podRiskReduction: 0.02` (`beltEmpireData.js:353-362`), folded into the belt's guard total. There is no per-trip interception roll and no -40 % escort model.
- Yard raids already exist as a **deterministic guard check**, not a playable fight: every 180 s the belt compares total defence rating to pressure; on failure it loots up to 20 % of each good from the worst-guarded rock, emits `site:raidChecked` / `site:raided`, and news reads it (`src/ui/worldNewsBeats.js:294-301`). The yard is never destroyed.
- The older outpost system has a danger-driven raid roll, a 600 s cadence and a 300 s cooldown, and `automation.js:3332` already counts guard-order fleet ships as raid mitigation.
- Saves already carry sites and their drones; no new schema is needed for a drone list, only for interception/raid schedule fields.

**Current numbers**
- Harvester: 4.5 units/min, range 1100 WU, defence 4. Shuttle: +12 units/min link, +10 % pod speed, defence 4. Patrol: defence 20, pod risk -0.02.
- Belt raid cadence 180 s; pressure starts at 25 and adds 15 per site plus 10 x danger; a failed check loots 20 % of each good on the worst-guarded rock (minimum 12 units to be worth hitting).
- Outpost raid: every 600 s, chance `danger*0.4/defenseMult` capped at 0.5, 300 s cooldown, loses stored volume only.
- A site caps at 12 drones (`asteroidSites.js:501`) plus builder bonuses; `getSiteDroneCapacity` is the live cap.

**Contradictions**
- LEAD-QUESTION: the plan's "transport drones: physical bodies that fly the lane from the Silo to the station's market; each carries one load; value credited on arrival" conflicts with the shipped shuttle, which is an abstract throughput bonus. Building physical couriers is a new lane entity with its own traffic, interception and save shape — is that the intent, or should the shuttle's abstract run be upgraded in place?
- LEAD-QUESTION: the plan's risk model is per-trip interception `0-30%` by danger, with each escort cutting it 40 % relative (max 2) and target losses 25/15/9 % over 400 trips. The shipped model is a 180 s belt guard-vs-pressure check (or the older 600 s outpost roll), with no trip count and no per-escort multiplier. Which model is canon? The two produce different player experiences: per-trip risk rewards escorting specific routes; the guard check rewards total defence.
- LEAD-QUESTION: "a raid is a named Swarm round fought at your asteroid" does not exist in any form. The shipped raid is a text/news event that removes stock. Building a playable yard raid needs a new arena recipe that binds a real site's layout, turrets and conduits into the Swarm arena; `survivalSwarm.js` builds rounds from `swarmCourse.js` casts, not from site state. Is CX-034 allowed to add a Swarm arena variant (a large architectural change), or should the raid stay an off-screen event with a visible aftermath?
- The plan names `swarmCourse.js` as an owner; that file is pure data and lives in `src/data/`. The round director is `survivalSwarm.js` / `survivalWavePlanner.js`.
- The plan's "a yard with ≥2 security drones and ≥2 turrets survives raids without the player ≥70%" can be measured against the shipped guard model, but not against the plan's 0-30 % per-trip model until that model exists.
- `OUTPOST_RAID_INTERVAL_S` (600 s) and the belt's 180 s check are two raid clocks for two systems (automation outposts vs asteroid sites). Adding a third would violate one-system guidance; pick one.

**Risks and order**
- Physical transport drones collide with traffic, collision consequences, the Line (a drone is towable), piracy and saves. Land them on the existing `freightLane`/traffic owners, not a new system.
- A playable yard raid is the largest item and depends on CX-033's site layout being readable in the arena. It must not block the drone/escort work; do those first.
- `src/systems/automation.js` is 4,000+ lines and already has raid logic; do not add a second raid path there.
- Order: (1) decide per-trip vs guard-check risk; (2) make the existing shuttle a physical body with a load and a credit-on-arrival receipt; (3) escorts as a modifier on that one roll; (4) raid schedule + warning on the radio using `bandRadio`; (5) the playable round last, behind a flag; (6) save fields with a migration.
