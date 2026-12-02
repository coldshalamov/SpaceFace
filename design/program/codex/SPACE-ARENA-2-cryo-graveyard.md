# SPACE-ARENA-2 — Cryo Graveyard (`cryo_drift`)

**Status:** ready for one Cloud session. **Owner of record:** this packet. **Base:** `master` after the
zero-g foundation commit (the commit that added `src/data/swarmSpaceLevels.js`,
`src/systems/swarmSpaceLevelRuntime.js`, `src/data/spaceSetpieceCatalog.js`,
`src/render/arenaSets/spaceArenaKit.js`, `src/contracts/spaceLevelAudit.js`, the `0★` ladder rows,
and the two baseline level stubs).

Read first: root `AGENTS.md`, `design/overhaul/01_THE_GAME.md` §3/§4/§6, and
`design/overhaul/00_RULINGS.md` R11, R12, R18, R23, R26, R27. The rule is **make a good game**; this
packet is not a second rulebook.

## 1. Owned files (edit ONLY these)

- `src/data/cryoLevel.js`
- `src/systems/cryoDriftArena.js`
- `src/render/arenaSets/cryoSet.js`
- `test/cryo-level-layout.test.mjs` (new)
- Existing `test/*cryo*` assertions that pin the retired **420 WU** quadrant field may be updated
  with the new rule in the message. Keep `test/survival-arena-cryo-kernel.test.mjs` green unless the
  packet changes its law; if you change it, rewrite the assertion with the new rule in the message.

Do not edit `src/data/swarmSpaceLevels.js`, `src/systems/survivalArena.js`,
`src/systems/swarmArena.js`, `src/systems/swarmSafety.js`, `src/systems/waveMaterialization.js`,
`src/systems/tacticalAI.js`, `src/data/swarmFloor.js`, `src/render/arenaSets/arenaStageSet.js`,
`src/render/renderer.js`, `src/data/spaceSetpieceCatalog.js`, `src/render/arenaSets/spaceArenaKit.js`,
or `src/contracts/spaceLevelAudit.js`. If a shared seam genuinely needs a change, describe it in the
PR body instead of editing it.

## 2. The room

`cryo_drift`, **true zero-G glacial space**, `4200 × 3200 WU`, `halfX = 2100`,
`halfZ = 1600`, `omitDeck: true`, `floorGravity: false`. Fixed `at` once per run (already supplied
by `spaceLevelFor` / `ensureSwarmSpaceLevel`). `+x` east, `+z` south (screen up).

| Place | Room-local position | What it is |
|---|---|---|
| Start | `(-820, 520)` | warm lip, **100 % thruster grip at spawn** |
| North island — Fly-Through Wreck Cathedral | `(0, -940)`, warm radius `340` | `place_landmark_wreck_cathedral`, two long-plate walls, open 220 WU W↔E corridor, `cryo-forge` |
| South-west island — Broken Liner Bow | `(-1120, 760)`, warm radius `420` | `place_aftermath_wreck_liner_bow_authored_down`, `place_dead_hulk`, `place_worklight_tower`; `cryo-gun-shard`, `cryo-tap-west`, docked `140 t` `coolant_tank` |
| South-east island — Ruptured Reactor Freighter | `(1020, 640)`, warm radius `330` | `place_io_reach_wreck`, `place_quiessence_freighter_c`, `place_radiator_bank`; `cryo-gun-beam`, `cryo-tap-east`, docked `140 t` `heat_manifold` |
| Ruptured exhaust plume | `(860, 520) → (520, 240)`, width `150` | `hot` zone; frozen hulls knocked into it resolve through `resolveThermalShock` |
| Deep-freeze channels | three straight 650 WU-wide lanes: centres `x = -680`, `0`, `+680`, `z = -900 … +900` | `cold`: velocity preserved 100 %, helm `0.35` |
| Ice spires | eight `place_rock_ice_monolith` on the outer flanks | `Wasp` Line anchors; static disc colliders |
| Calm ice pockets | `(-680, 420)`, `(680, 420)`, `(0, -600)`, radius `150` each | 4 boulders each, 12 total, at rest |
| Jump-Ring gates | `(0,-1540)` in `(0,1)`; `(0,1540)` in `(0,-1)`; `(-2040,0)` in `(1,0)`; `(2040,0)` in `(-1,0)` | 300 WU runways |
| Nocturne lights | 3 warm hulk cores `0xff9e42`, `0xff6a24`; 1 glacier fill `0x7ae2ff` | **exactly 4, stationary** |

### Floor shops (`CRYO_FLOOR_PLAN`, offsets from `at`)

| Pad | defId | dx, dz | wave |
|---|---|---|---|
| `cryo-gun-shard` | `wpn_inertial_shunt_s` | `-700, 260` | 2 |
| `cryo-gun-beam` | `wpn_beam_laser_m` | `760, 360` | 3 |
| `cryo-tap-west` | — | `-620, 300` | — |
| `cryo-tap-east` | — | `620, 300` | — |
| `cryo-forge` | — | `0, -940` | — |

Three crate spots: `(0, 80)`, `(-520, 250)`, `(520, 250)`. Every shop must keep **64 WU** clear of
every static hull (the audit checks it).

**Start-clearance note (important):** the audit requires the start to be **≥140 WU from every
static collider** and inside the `insulated` zone. A 340-WU wreck with a full-hull disc leaves only
a thin warm ring. Seat the liner hull so the start is outside its collider and still inside the warm
bubble: the baseline uses island centre `(-1120, 760)`, `warmRadius 420`, start `(-820, 520)`. If you
keep another centre, run the audit and move the collider or the start until both hold. Never shrink
the hull below what the drawn model needs just to pass the check; move the warm bubble or the hull.

## 3. The committed helpers (read these signatures from disk, do not re-invent)

`src/data/swarmSpaceLevels.js`:

```js
spaceLevelFor(arenaId, at)                  // -> level object, already anchored
isSpaceLevelArena(arenaId)                  // -> boolean
planSpaceDebris(level, { existing, want, rng }) // -> [{x,z,radius,material}]
spaceFieldPullAt(fields, pos)               // -> { x, z, magnitude }
spaceLevelRoute(level, fromX, fromZ, toX, toZ, out) // -> boolean, writes out.x/out.z
spaceGateForBearing(level, bearing)         // -> gate
spaceGateSeat(gate, radius, lateralWu)      // -> {x,z}
```

`src/data/spaceSetpieceCatalog.js`:

```js
solidsForSetpiece({
  id, file, x, z, yaw, y, fit, maxHeight, height,
  solidMode,          // 'solid' | 'disc' | 'corridor'
  corridorWidth,      // corridor mode only, WU
  instance,           // unique collider-id stem for a repeated file
  extra,              // stamped onto every toy's data
}) // -> { id, file, prop, size, footprint, toys, bounds }
```

Valid ids include `place_landmark_wreck_cathedral`,
`place_aftermath_wreck_liner_bow_authored_down`, `place_dead_hulk`, `place_io_reach_wreck`,
`place_quiessence_freighter_c`, `place_rock_ice_monolith`, `place_radiator_bank`,
`place_worklight_tower`, `place_ceres_second_measure_long_plate`, `place_gate_jump_ring`,
`place_interdiction_buoy`. `renderedSizeFor(id, { fit, maxHeight, height })` reproduces
`loadArenaAuthoredProps` exactly. Repeated files need a unique `instance`.

`src/contracts/spaceLevelAudit.js`:

```js
auditSpaceLevel({ levelPlan, planInstall, floorPlan, createStage })
// -> { ok, issues: string[], metrics: {...} }
```

It is pure Node and answers in <2 s. It checks: open space flags; start ≥140 WU from every solid and
`zoneAt(start) === 'insulated'`; every debris pocket zero pull and ≤14 loose bodies; every shop
≥64 WU clear; every gate a clear 260 × 120 WU inward runway; every `lanePairs` lane clear (or an
authored `corridors` route); idle install ≤2 field slots, ≤12 toys, valid arena module, ≤4 lights;
no `RingGeometry`/`TorusGeometry`.

`src/render/arenaSets/cryoSet.js` already delegates to
`createSpaceStageSet(scene, 'cryo_drift', level, opts)` from
`src/render/arenaSets/spaceStageSet.js`. The kit functions are:

```js
mountBelowPlanePlanet(ctx, { x, z, radius, centerY, planetType, seed, skirtOpacity })
mountSingularityVortex(ctx, { x, z, radius, shardTiers, accentHex })
mountThermalPlume(ctx, { from, to, width, accentHex })
mountPerimeterGatesAndBuoys(ctx, { gates, halfX, halfZ, accentHex })
```

The room uses **no vortex**. The below-plane planet is `planetType: 'ice'` (frosted ice giant,
radius `1150`, `centerY -720`). No `RingGeometry` / `TorusGeometry`: the owner's 2026-11-28 ruling
bans rings.

## 4. What to build

1. **`src/data/cryoLevel.js`** — replace the baseline stub with the final room:
   - keep `CRYO_SPACE_LEVEL({ at })` returning local coordinates; `spaceLevelFor` translates.
   - `start`, `startZone: 'insulated'`, `startFieldFree: true`, `halfX/halfZ`.
   - `solids`: the three islands, the two long-plate corridor walls, the radiator bank and the eight
     ice spires, all through `solidsForSetpiece`. Use `solidMode: 'corridor'`, `corridorWidth: 220`
     for the cathedral; `disc` for the wrecks/spires; unique `instance` names.
   - `setpieces`: the same records, so `spaceStageSet` mounts the authored GLBs.
   - `debrisPockets`: three pockets × 4 boulders (`maxDebris: 12`).
   - `gates`: the four Jump-Rings above; `dir` always points INTO the room.
   - `lanePairs`: at least two clear lanes, e.g. `z = -1560`, `x = -1000 … 1000` (420 WU) and
     `x = 0`, `z = -350 … 1400` (420 WU), or narrower authored channel lanes with an explicit
     `clearanceWu`.
   - `corridors`: the cathedral's open W↔E passage (`a (-300,-940)`, `b (300,-940)`, half width
     `110`, `box {x:0,z:-940,hx:260,hz:152}`).
   - `planet` (`ice`), `plume` (`from`, `to`, `width`), `lights`, `stage: { omitDeck: true,
     kind: 'cryo' }`, `islands`, `channels`, `zoneAt`, `fieldSpot`, `floorPlan: CRYO_FLOOR_PLAN`.
   - Do **not** put `planInstall` on the level data. The law lives in `cryoDriftArena.js`; the
     level owns geometry. The audit is handed `planCryoSpaceInstall` from the system.
   - `zoneAt(x,z)`: `insulated` inside any island warm circle, `hot` inside the plume corridor,
     `cold` in the channels, `cold` elsewhere in the room.

2. **`src/systems/cryoDriftArena.js`** — own the final law:
   - keep `CRYO_ARENA_ID`, `CRYO_BOSS_ROLE`, `CRYO_LOCK_STATUS_ID` behaviour, and the canonical
     `resolveThermalShock` usage.
   - `planCryoSpaceInstall({ arenaPhase, at, lane, across, spin })` returns exactly two field
     slots (strength 0 — occupancy only), the thermal map, the two prop docks and the authored
     channel/island data.
   - `planCryoInstall` (the runtime path) must read the same authored room: import
     `CRYO_SPACE_LEVEL` / the level's zone helper, or share the pure zone function, so the live
     `cryoZoneAt` answers `cold | hot | insulated` from the level, not the retired quadrants. Keep
     `applyCryoDrift` copying velocity and scaling control to `0.35` on cold.
   - a frozen enemy knocked into the plume must resolve through `resolveThermalShock` once, with a
     bounded mass-scaled impulse.
   - keep `test/survival-arena-cryo-kernel.test.mjs` green; rewrite only assertions that pin the
     retired quadrant map, with the new rule in the message.

3. **`src/render/arenaSets/cryoSet.js`** — keep the delegation, then mount:
   - `mountBelowPlanePlanet` with `planetType: 'ice'`, radius `1150`, `centerY -720`, seed `2`.
   - `mountThermalPlume` with `from (860,520)`, `to (520,240)`, width `150`, amber `0xff7b38`.
   - `mountPerimeterGatesAndBuoys` with the four gates and `halfX/halfZ`.
   - no vortex.
   - `stageGeometryKinds()` must not include `RingGeometry` or `TorusGeometry`.

4. **`test/cryo-level-layout.test.mjs`** — prove, without a browser:
   - `auditSpaceLevel({ levelPlan: spaceLevelFor('cryo_drift'), planInstall:
     planCryoSpaceInstall, floorPlan: CRYO_FLOOR_PLAN, createStage: () => ({ geometryKinds:
     stageGeometryKinds() }) }).ok === true`.
   - `zoneAt(start) === 'insulated'`; every debris pocket has `spaceFieldPullAt(...).magnitude === 0`;
     12 boulders max.
   - the cathedral corridor is open 220 WU and both walls are colliders.
   - the plume zone contains `(690, 380)` and not `(0, 0)`.
   - `planCryoSpaceInstall` has exactly two strength-0 field markers for every authored phase.
   - the four gates have clear 260 × 120 runways.

## 5. Verification (in this order)

```bash
node --test test/swarm-space-level-foundation.test.mjs
node --test test/cryo-level-layout.test.mjs
node --test test/survival-arena-cryo-kernel.test.mjs test/crucible-swarm-arena.test.mjs
npm run check:plain-words
npm run check:sim
```

`check:sim` must print the same `sha256` as the baseline. If a headless browser is available, one
**≤120 s** time-boxed look at the room is enough; do not loop on browser captures. If it is not
available, say so in the PR and rely on the pure audit plus the stage-graph test.

## 6. PR

Open a PR against `master` titled `Cryo Graveyard — zero-g space arena`. The body lists: the player
experience (bowl boulders down the channels, whip the ice spires, knock frozen hulls into the plume),
the audit metrics, the tests run, and any shared seam you deliberately did not edit. Keep the diff
inside the owned files.
