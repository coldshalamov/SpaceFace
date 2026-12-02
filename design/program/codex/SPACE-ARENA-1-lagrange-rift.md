# SPACE-ARENA-1 — Lagrange Rift (`lagrange_crucible`)

**Status:** ready for one Cloud session. **Owner of record:** this packet. **Base:** `master` after the
zero-g foundation commit (the commit that added `src/data/swarmSpaceLevels.js`,
`src/systems/swarmSpaceLevelRuntime.js`, `src/data/spaceSetpieceCatalog.js`,
`src/render/arenaSets/spaceArenaKit.js`, `src/contracts/spaceLevelAudit.js`, the `0★` ladder rows,
and the two baseline level stubs).

Read first: root `AGENTS.md`, `design/overhaul/01_THE_GAME.md` §3/§4/§6, and
`design/overhaul/00_RULINGS.md` R11, R12, R18, R23, R26, R27. The rule is **make a good game**; this
packet is not a second rulebook.

## 1. Owned files (edit ONLY these)

- `src/data/lagrangeLevel.js`
- `src/systems/lagrangeCrucible.js`
- `src/render/arenaSets/lagrangeSet.js`
- `test/lagrange-level-layout.test.mjs` (new)
- Existing `test/*lagrange*` assertions that pin the retired two-pylon **180 WU** law may be updated
  with the new rule in the message. Nothing else.

Do not edit `src/data/swarmSpaceLevels.js`, `src/systems/survivalArena.js`,
`src/systems/swarmArena.js`, `src/systems/swarmSafety.js`, `src/systems/waveMaterialization.js`,
`src/systems/tacticalAI.js`, `src/data/swarmFloor.js`, `src/render/arenaSets/arenaStageSet.js`,
`src/render/renderer.js`, `src/data/spaceSetpieceCatalog.js`, `src/render/arenaSets/spaceArenaKit.js`,
or `src/contracts/spaceLevelAudit.js`. If a shared seam genuinely needs a change, describe it in the
PR body instead of editing it.

## 2. The room

`lagrange_crucible`, **true zero-G open space**, `4400 × 3200 WU`, `halfX = 2200`,
`halfZ = 1600`, `omitDeck: true`, `floorGravity: false`. Fixed `at` once per run (already supplied
by `spaceLevelFor` / `ensureSwarmSpaceLevel`). `+x` east, `+z` south (screen up).

| Place | Room-local position | What it is |
|---|---|---|
| Start | `(80, 220)` | calm saddle: zero net ambient pull |
| Collapsed Singularity Core | `(-1050, 0)` | field slot 1 `well`, `radius 1050`, `strength 185`, `falloff 1.15`; inner throat `crusher radius 95 strength 780` |
| Slingshot Vault / The Forge | `(-1720, 0)` | moored pier behind the core; `crucible-forge` |
| Ship-breaker spine | `x = -320 … +360`, `z = -840 … +840` | split keels with **480+ WU gaps**; long plates, crossbeam, sensor mast, radiator bank |
| North calm ore cove | `(140, -760)`, radius `160` | 6 resting boulders |
| South calm ore cove | `(140, +760)`, radius `160` | 6 resting boulders |
| Burning Planetoid Shelf | centre `(2150, 180)`, limb edge `≈ +1170` | below-plane baked planet `radius 980`, `centerY -640`; annular limb pull `innerRadius 960`, `innerSoft 220`, `radius 1950`, `strength 135` |
| Jump-Ring gates | `(0,-1540)` in `(0,1)`; `(900,-1540)` in `(-0.15,0.99)`; `(0,1540)` in `(0,-1)`; `(-2140,0)` in `(1,0)` | 300 WU runways |
| Nocturne lights | core `0x6ad4ff`, spine `0x9bc8ff`, shelf `0xff7b38`, forge `0xffb84d` | **exactly 4, stationary** |

### Floor shops (`LAGRANGE_FLOOR_PLAN`, offsets from `at`)

| Pad | defId | dx, dz | wave |
|---|---|---|---|
| `crucible-gun-south` | `wpn_pulse_laser_m` | `80, 520` | 2 |
| `crucible-gun-north` | `wpn_railgun_m` | `110, -540` | 3 |
| `crucible-tap-west` | — | `-110, -140` | — |
| `crucible-tap-east` | — | `310, 120` | — |
| `crucible-forge` | — | `-1720, 0` | — |

Three crate spots: `(210, -40)`, `(-150, -300)`, `(40, 120)`. Every shop must keep **64 WU** clear
of every static hull (the audit checks it).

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

Valid ids include `place_ceres_second_measure_keel`,
`place_ceres_second_measure_long_plate`, `place_ceres_second_measure_crossbeam`,
`place_sedna_ringworld_arc`, `place_phoebe_shard_sphere`, `place_gate_jump_ring`,
`place_interdiction_buoy`, `place_sensor_mast`, `place_radiator_bank`,
`place_landmark_wreck_cathedral`, `place_aftermath_wreck_liner_bow_authored_down`, `place_dead_hulk`,
`place_io_reach_wreck`, `place_quiessence_freighter_c`, `place_rock_ice_monolith`,
`place_drill_platform_cold`, `place_anvil_condensate_pod`, `place_slurry_tank`,
`place_worklight_tower`. `renderedSizeFor(id, { fit, maxHeight, height })` reproduces
`loadArenaAuthoredProps` exactly. Repeated files need a unique `instance`.

`src/contracts/spaceLevelAudit.js`:

```js
auditSpaceLevel({ levelPlan, planInstall, floorPlan, createStage })
// -> { ok, issues: string[], metrics: {...} }
```

It is pure Node and answers in <2 s. It checks: open space flags; start ≥140 WU from every solid and
zero ambient pull; every debris pocket zero pull and ≤14 loose bodies; every shop ≥64 WU clear; every
gate a clear 260 × 120 WU inward runway; every `lanePairs` lane ≥420 WU clear (or an authored
`corridors` route); idle install ≤2 field slots, ≤12 toys, valid arena module, ≤4 lights; no
`RingGeometry`/`TorusGeometry`.

`src/render/arenaSets/lagrangeSet.js` already delegates to
`createSpaceStageSet(scene, 'lagrange_crucible', level, opts)` from
`src/render/arenaSets/spaceStageSet.js`. The kit functions are:

```js
mountBelowPlanePlanet(ctx, { x, z, radius, centerY, planetType, seed, skirtOpacity })
mountSingularityVortex(ctx, { x, z, radius, shardTiers, accentHex })
mountThermalPlume(ctx, { from, to, width, accentHex })
mountPerimeterGatesAndBuoys(ctx, { gates, halfX, halfZ, accentHex })
```

No `RingGeometry` / `TorusGeometry` anywhere. The owner's 2026-11-28 ruling bans rings.

## 4. What to build

1. **`src/data/lagrangeLevel.js`** — replace the baseline stub with the final room:
   - keep `LAGRANGE_SPACE_LEVEL({ at })` returning local coordinates; `spaceLevelFor` translates.
   - `start`, `startZone: 'vacuum'`, `startFieldFree: true`, `halfX/halfZ`, `isSpaceLevel` is added
     by `spaceLevelFor`.
   - `solids`: `solidsForSetpiece` output for the split spine. The three keels sit at
     `(-320,-840)`, `(-320,0)`, `(-320,840)` with `yaw = π/2`, `fit 420`, **480+ WU gaps**. Add the
     two long plates, crossbeam, sensor mast, radiator bank, and the two containment jaws. Use
     unique `instance` names.
   - `debrisPockets`: the two calm coves with 6 resting boulders each (the runtime caps at 14).
   - `gates`: the four Jump-Rings above; `dir` always points INTO the room.
   - `lanePairs`: at least the two 420-WU clear open lanes (`z = ±1520`, `x = -1800 … 1600`).
   - `setpieces`: the `solidsForSetpiece` records, so `spaceStageSet` mounts the authored GLBs.
   - `planet`, `vortex`, `forge`, `lights`, `stage: { omitDeck: true, kind: 'lagrange' }`.
   - `fieldSpot(x,z,r)` returns false inside the core well (`radius 1050`) and inside the planet
     body/limb (`innerRadius 960`).
   - `floorPlan: LAGRANGE_FLOOR_PLAN` with the table above.
   - Do **not** put `planInstall` on the level data. `survivalArena` imports
     `planLagrangeSpaceInstall` from `src/systems/lagrangeCrucible.js`; the level owns geometry,
     the system owns the law. The audit is handed the same function.

2. **`src/systems/lagrangeCrucible.js`** — own the final law:
   - keep `LAGRANGE_ARENA_ID`, `LAGRANGE_BOSS_ROLE`, and the retired two-pylon helpers if other
     code still imports them.
   - `planLagrangeSpaceInstall({ arenaPhase, at, lane, across, spin })` returns exactly two field
     specs: the core `well` (`radius 1050`, `strength 185`, `falloff 1.15`) and the shelf `well`
     (`radius 1950`, `strength 135`, `falloff 1.2`). `shutter_slow` may reduce the core to `65`
     strength. No `id` is needed; the caller stamps slot ids.
   - add pure helpers for the inner throat (`radius 95`, `strength 780`) and the 2.5× slingshot
     reading (tangent band `350..750 WU`); test them.
   - The room law must never be anchored to the pilot. `at` is the fixed room anchor.

3. **`src/render/arenaSets/lagrangeSet.js`** — keep the delegation, then mount:
   - `mountBelowPlanePlanet` with `planetType: 'scorched'`, radius `980`, `centerY -640`, seed `1`.
   - `mountSingularityVortex` at the core with 3 shard tiers, cyan `0x6ad4ff`.
   - `mountPerimeterGatesAndBuoys` with the four gates and `halfX/halfZ`.
   - no plume on this room (the reentry burn is a hazard lip, not a jet).
   - return the same `{ root, center, arenaId, spec, ready, frame, dispose }` contract that
     `createSpaceStageSet` already returns.
   - `stageGeometryKinds()` must not include `RingGeometry` or `TorusGeometry`.

4. **`test/lagrange-level-layout.test.mjs`** — prove, without a browser:
   - `auditSpaceLevel({ levelPlan: spaceLevelFor('lagrange_crucible'), planInstall:
     planLagrangeSpaceInstall, floorPlan: LAGRANGE_FLOOR_PLAN, createStage: () => ({ geometryKinds:
     stageGeometryKinds() }) }).ok === true`.
   - six boulders in each cove plan, all at rest (`spaceFieldPullAt(install.fields, pocket)` is 0).
   - the three keel gaps are ≥480 WU; every `solidsForSetpiece` collider footprint matches
     `renderedSizeFor` within 0.01 WU.
   - `spaceLevelRoute` returns false on a clear lane and a waypoint when the spine blocks the line.
   - the four gates have clear 260 × 120 runways.
   - `planLagrangeSpaceInstall` has exactly 2 fields for every authored phase, and the start has
     `magnitude < 1e-6`.

## 5. Verification (in this order)

```bash
node --test test/swarm-space-level-foundation.test.mjs
node --test test/lagrange-level-layout.test.mjs
node --test test/crucible-arena.test.mjs test/crucible-swarm-arena.test.mjs
npm run check:plain-words
npm run check:sim
```

`check:sim` must print the same `sha256` as the baseline. If a headless browser is available, one
**≤120 s** time-boxed look at the room is enough; do not loop on browser captures. If it is not
available, say so in the PR and rely on the pure audit plus the stage-graph test.

## 6. PR

Open a PR against `master` titled `Lagrange Rift — zero-g space arena`. The body lists: the player
experience (slingshot around the core, throw hulls into the inner throat, raid the far-side vault),
the audit metrics, the tests run, and any shared seam you deliberately did not edit. Keep the diff
inside the owned files.
