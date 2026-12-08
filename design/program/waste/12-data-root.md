# src/data root + special-dir waste audit — 2026-12-08

**Scope:** `src/data/*.js` (480 files, 132,245 lines), plus `spectrum/` (5), `reactiveMatter/` (8),
`frontierRegions/` (5), `wreckCourt/` (9), `causalFoundry/` (3), `scenarios/` (1 JS + 11 JSON),
`sample-content/` (5 JSON) and the 3 root JSON tables. 511 JS + 19 JSON total.
**Excluded by assignment:** `encounters/`, `special500/`, `flavor/`, `factions/` (other auditor).
**Read first:** `AGENTS.md`, `.devshots/perf-audit-2026-12-07.md`, `.devshots/waste-audit-2026-12-08.md`,
`plans/first-hour/jobs-v2.json` + `jobs-merged.json`. Nothing below re-reports their findings except
where explicitly marked as an extension.
**Method:** export/import graph over every `src`, `test`, `scripts`, `tools` file (multiline and
dynamic imports resolved); per-file export census; ID census; full reads of the executable seams.
No build, no boot, no runtime measurement. **I changed nothing except this report.**

---

## 1. Coverage ledger

C1 runtime · C2 dead · C3 competing · C4 fragile · C5 context · C6 shouldn't · C7 save/load.
**C** clean, **F** finding, **Q** already queued/reported (not re-proposed), **—** no surface.

| Area | Surface read | C1 | C2 | C3 | C4 | C5 | C6 | C7 |
|---|---|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| root `src/data/*.js` | 480 files; all exports/imports parsed; full reads of the executable seams (`arsenalPresentation`, `collisionProxyManifests`, `environmentalMachinery`, `modelTruth`, `powerPreview`, `sectors`, `contactHail` imports, `reactiveMatter/*`, `spectrum/liveBodies`+`scenarios`, `wreckCourt/physics`+`cases`) | F | F | F | F | F | Q | F |
| `spectrum/` | 5 files; constants consumed by `systems/spectrum/model.js`; only 4 unused exports (W6) | C | Q | C | C | C | C | — |
| `reactiveMatter/` | 8 files; budgets derive from `environmentMaterials`; catalogs frozen; barrel exports 4 unread names | C | F | C | C | C | C | — |
| `frontierRegions/` | 5 files; all five exported sets merged by `sectors.js`; purge job landed | C | C | C | C | C | C | — |
| `wreckCourt/` | 9 files; cases/physics/reconstruct read; variants from one JSON; 2 unread barrel exports | C | F | C | C | C | C | C |
| `causalFoundry/` | 3 files; test/tool-only | — | Q | — | — | C | C | — |
| `scenarios/` | 1 JS (live 47-A scene) + 11 JSON (lab/route contracts) | — | C | — | — | C | C | — |
| `sample-content/` | 5 JSON, exercised by `check:pq172` (user-content fixture) | — | C | — | — | C | C | — |
| root JSON | `modelTruthCensus.json`, `anvilOrchardGeometry.json`, `occupationalSilhouettes.json` — all consumed/asserted | C | C | C | C | C | C | — |

Table row bodies were scanned for exports/IDs/values, not line-read row by row; executable modules
were read in full where they make claims below. Every finding states its evidence.

---

## 2. Ranked findings

### D1 — Six world-site descriptors carry a save-versioning block that nothing reads, and three of four discovery fields are dead
**Class 2/7. Highest-value data finding: it is a false save contract.**

**Sites:** `src/data/worldSiteManifests.js:264-265,411-412,550-551,659-660`,
`src/data/ceresShipbreak.js:77-78`, `src/data/sectorWonders.js:131-132` — 6 site descriptors.

**Proof (grep over `src`, `test`, `scripts`, `tools`):**
- `persistence: { collection: 'state.sites.worldById', serializer: 'asteroidSites', recordSchemaVersion: 1|2|3 }`
  is declared 6× and read 0×. `recordSchemaVersion` occurs exactly 6 times in the repo, all on those
  declaration lines. The save path does not use it: `src/save/sectionTable.js:140` hardcodes
  `save._callSerialize('asteroidSites')` for the `sites` section.
- `discovery: { naturalProducer, visibleOnDefaultRoute, revealRadius, initialDiscovered }`: only
  `initialDiscovered` is read, at `src/systems/worldSiteKernel.js:302`. `naturalProducer`,
  `visibleOnDefaultRoute` and `revealRadius` occur only on those 6 declaration lines (0 readers).
- The versions disagree (1, 2, 3) across descriptors for one serializer, so the block also reads as
  if per-site migrations exist when they do not.

**Scale:** 6 descriptors × 6 unread fields = 36 authored values that describe persistence/discovery
behavior the game does not have. A future site-shape change believes it is versioned and cannot
migrate; a future author tuning `revealRadius` sees no effect.

**Convergence:** `worldSiteKernel`/`asteroidSites` is the one authority. Either (a) consume the block
there — read `revealRadius`/`visibleOnDefaultRoute` for seeding and key the migration off the
descriptor version — or (b) delete all six fields and keep `initialDiscovered`. Keep save output
identical (these fields are not serialized).

**Risk:** low; no behavior change if deleted. **Guard:** a shape test that every descriptor field has
a reader (or a shrinking grep ratchet), plus the existing site save round-trip test.

---

### D2 — `killMachinesForSector()` allocates a frozen array and linear-scans on the 60 Hz flight tick, while its sibling in the same file is memoised for exactly that reason
**Class 1. The only per-tick data finding with a direct caller.**

**Code:** `src/data/environmentalMachinery.js:797` — `SECTOR_LAW_MACHINES.find(...)` then
`Object.freeze([machine])` in 10 per-sector branches (or `Object.freeze([])`). Caller:
`src/systems/environmentalMachinery.js:445`, inside `update()`, every flight tick; line 446 uses the
result only as `sectorMachines.length > 0`.

**Same file, better pattern:** `weatherVolumesForSector` (`:1224-1232`) memoises per sector with a
`Map` and the comment says "the tick loop queries this every frame and every caller only iterates or
maps (never mutates) the result". `killMachinesForSector` sits ~400 lines above with the opposite
shape.

**Scale:** 60 calls/s in flight, one `.find` + one array + one `Object.freeze` each, for data that is
constant per sector.

**Convergence:** memoise `killMachinesForSector` per sector (`Map<sectorId, frozen array>`) like its
sibling; or give the caller the cheaper `sectorHasKillMachine(sectorId)` (a `Set`) because `.length`
is all it uses. Keep the data module the authority.

**Risk:** none (pure data). **Guard:** unit test every sector id returns the same membership before/
after; `check:sim` exact.

---

### D3 — Data is not a leaf: ~20 root data modules import gameplay/render domains, and three files are full read models living under `src/data`
**Class 3/4/5. Context and cycle risk, against the folder's own note ("avoid hiding gameplay control
flow inside data files").**

**Evidence (import graph):**
- `src/data/powerPreview.js` (~680L) imports 14 runtime modules: `core/fields/fieldKernel`,
  `core/physicsAuthority`, `combat/physicalEffects`, `combat/bombDynamics`, `systems/bombs`,
  `systems/powerVerbs`, `systems/playerModifiers`, `systems/massSeed`, `missions/furnaceWorksite`,
  `world/livingWorldViews`, `ui/powerRail`, `ui/sim/stableSelection`, plus data tables. It builds the
  whole held-power plan; its only caller is `render/vfx.js:8399`.
- `src/data/contactHail.js` (2,187L) imports 13 runtime modules including `systems/ships`,
  `systems/deedRecord`, `systems/fieldDepletion`, `systems/anvilWork`, four `world/anvil*` reads and
  `core/rng`; it owns the 190-line `createContactHailOffer` and 163-line `createContactHailResponse`
  builders (lines 1119, 2005) as well as the authored rows.
- `src/data/arsenalPresentation.js` (471L) imports `systems/cloak`, `combat/attackSpec`,
  `combat/adventureAttackReaders`, `world/livingWorldViews`, `ui/orrery/arsenalGlyphs` and builds a
  cached presentation reader.
- `src/data/survivalArenas.js` imports six system files just to read arena ids; `wreckHulkCollision.js`
  and `wholeShipVisualIdentity.js` import `render/assetIndex.js` (data → render).
- `src/data/economyDerived.js` (2,292L, generated) imports `deepFreeze` from
  `economy/economyModel.js`, so every balance consumer also pulls the authoring model + `economyMath`.

**Scale:** ~66 root data files import at least a `core` leaf (fine); ~20 import a gameplay/presentation
domain (the problem). No player bug proven today — the cost is that "data" cannot be read or moved as
content, import cycles are hidden behind module order, and any worker/main split pays these graphs.

**Convergence:** keep authored rows/ids in `src/data`; move readers/planners to the owning domain.
Mechanical slices, in order: (1) `contactHail` offer/response builders → `src/systems/contactHail.js`
(already exists as the runtime owner); (2) `powerPreviewPlan` → `src/presentation/powerPreviewRead.js`
(only caller is render); (3) `arsenalPresentation` reader → `src/presentation/`. `economyDerived` should
freeze with a leaf helper instead of importing the economy model.

**Risk:** medium (imports move, functions are pure). **Guard:** an import-direction check that
`src/data/**` may import only `src/data`, `src/core` leaves and third-party — fire it in `check:arch`;
per-file unit tests around the moved readers.

---

### D4 — The station-role vocabulary exists in three shipping copies (plus commodity strings), and the copy's own comment admits it
**Class 3/4. Same family as W10 (market role classifier), but the vocabulary, not the classifier.**

**Copies:**
- `src/data/sectors.js:28` — `STATION_TYPES = ['trade_hub', 'refinery', 'mining', 'fab', 'military', 'blackmarket', 'research']`.
- `src/data/regionalEconomyProfiles.js:14` — `STATION_ROLES`, byte-identical 7 ids; line 13 says
  "mirrors sectors.js STATION_TYPES / commodities producedBy|consumedBy".
- `scripts/content/schemas/sector.schema.json:114` — the same 7 ids as a JSON enum.
- `src/data/commodities.js` uses those role strings in every `producedBy`/`consumedBy` row.

The economy validator uses the copy (`src/economy/regionalSupply.js:58,261-271`) and only catches a
drift when a profile uses the new role against live station types. Adding a station type is 3-4 edits,
and the content schema silently accepts the old set. The file's header is already stale: it says "one
frozen profile per live sector (24)" while `REGIONAL_ECONOMY_PROFILES` and the checker use 25.

**Convergence:** one leaf `src/data/stationRoles.js` exporting the frozen list; `sectors.js` re-exports
it (same precedent as `sectorPaletteClasses.js`), `regionalEconomyProfiles.js` imports it as
`STATION_ROLES`, and the schema test reads it. **Guard:** extend `check-economy-regional-supply.mjs`
or `check-station-glyphs.mjs` to assert the three lists are equal; keep one authority.

**Risk:** low; identical values today.

---

### D5 — A dead cue vocabulary sits inside the live combat table: `WEAPON_CUE_TABLES` + `resolveWeaponCueTable` have no production caller
**Class 2/3. A dead island that a name-only export census misses.**

**Code:** `src/data/combatDefs.js:647-667` — 8 family rows × 3 cue ids (24 ids: `vfx.muzzle.*`,
`vfx.proj.*`, `vfx.impact.*`) and a 10-line resolver. Production references: **none**. The only
references are `scripts/check-juice-contract.mjs:9,415-416` and one test id at
`test/pq-158-05-mix.test.mjs:182`. The actual VFX/audio cue vocabulary lives in the render/audio recipe
tables (`rc.fx-recipes-data`).

**Why it survived the W6 census:** the table is used by the dead resolver, so the name occurs more
than once and the "declaration-only" scan does not flag it. This is the exemplar for D6's 1,244
"exported but only used inside its own file" names.

**Convergence:** delete both. If the juice contract still wants the mapping, move the table into
`scripts/lib/` and test it there; never keep a second cue vocabulary in the shipping combat table.
**Risk:** low. **Guard:** delete the check's import/assert with it.

---

### D6 — 384 data exports have no production importer; 1,244 more are exported but used only inside their own file; 108+ are test/check-only
**Class 2/5. Context surface; W6 named only five data files, this is the rest.**

**Census (511 JS files; imports resolved through multiline, `export *`, and dynamic import):**
- **384** exports are never imported by a production module and never used in their own file.
- **1,244** exports are not imported by anyone but are used inside their own file (redundant `export`
  keyword — API surface with no consumer).
- **108+** of the 384 are imported only by `test/` or `scripts/` — mostly `validate*`, `assert*`,
  `*Issues`, `*Coverage` helpers (e.g. `validateAttackTraitCatalog`, `validateSwarmEvents`,
  `bloomLadderIssues`, `swarmBroodIssues`). These are test scaffolding shipped in production modules.

**New clusters not named by W6:** `modelTruth.js` 11 (9 test/tool; the `content.purge-frontier-dead`
brief explicitly defers modelTruth to the render domain), `environmentalMachinery.js` 7,
`everydaySpaceKitDressing.js` 7, `alienFauna.js` 4, `lampChannels.js` 4,
`occupationalYardDressing.js` 4, `pirateDoctrines.js` 4, `worksContracts.js` 4. Queued clusters (do
not re-propose): `swarmBrood.js` 15, `sectorActivityPockets.js` 12, `techVerbLadder.js` 8,
`swarmBossTricks.js` 6, `namedAces.js` 4, `palettes.js` 4, `regionalEcology.js` 4,
`shipRoleLattice.js` 4, `survivalUnlocks.js` 5.
W6 already owns `discoveryPresentation` (27), `alienEcology` (7), `bloomLadder` (6),
`modelTruthMath` (7), `spectrum/constants` (3) — counted there, not here.

**Convergence:** (a) delete the 384 after removing files/jobs that own them; (b) drop `export` on the
1,244 internal-only names in one codemod; (c) move test-only validators to `scripts/lib/` or return
them from a test-only module. **Guard:** `scripts/check-dead-exports.mjs` with a shrinking baseline,
counting "declaration-only" and "internal-only" separately so islands like D5 are visible.

**Risk:** low; mechanical. Some "unused" exports are deliberate documented contracts; read the list
before deleting.

---

## 3. Convergence shortlist (benefit per risk)

1. **World-site descriptor truth** (D1): one shape owner (`worldSiteKernel`); delete 36 dead fields or
   wire reveal/version. No save output changes.
2. **Station-role leaf** (D4): `src/data/stationRoles.js`; sectors re-exports, economy imports, schema
   generated. Three copies → one, with an equality check.
3. **Memoise kill machines** (D2): same pattern as `weatherVolumesForSector`; 60 allocations/s gone.
4. **Read models leave data** (D3): `contactHail` builders → existing `systems/contactHail.js` first;
   then `powerPreview` → `presentation/`; then `arsenalPresentation`.
5. **Delete the dead cue island** (D5): table + resolver + check import.
6. **Export-surface codemod** (D6): delete the 384 unowned names, de-export the 1,244 internal-only
   names, relocate test-only validators.

Runner-up: `reactiveMatter/index.js` and `wreckCourt/index.js` barrels re-export names no caller uses
(4 + 2); trim the barrel to the names the runtime actually imports (both are small).

---

## 4. Suspicions (unproven)

1. **Cross-table species ids.** `furnace_maw`, `lantern_cyst`, `casket_worm`, `glassback`, `wake_eel`,
   `hive_hulk`, `mite` are declared across `alienFauna.js`, `bloomLadder.js`, `enemies.js`,
   `swarmBrood.js`, `swarmMode.js`. They are cross-references, not duplicate rows, and the only
   guards (`bloomLadderIssues`, `swarmBroodIssues`) are test-only. A rename could drift silently;
   not traced end to end.
2. **`asteroidMotion.js` (275L) has zero importers** (scripts/check-asteroid-motion only). The purge
   job's own note says it stays because index.html and three special500 rows reference it; that is a
   design-doc reference, not a runtime consumer. It also contains private `fallbackHash32`/
   `fallbackMulberry32` copies of `core/rng` — if it is ever wired, it adds a second RNG.
   Product call: wire it or move it to `design/` (do not silently delete).
3. **`economyDerived.js` data → economy import** may be the first edge of a cycle as generators move;
   `scripts/generate-economy.mjs` is the authority and should emit a leaf freeze helper instead.
4. **`sectorActivityPockets.js` (3,253L)** has 12 unused exports and a merge job open; row reachability
   (which pockets the director can actually select) was not traced.
5. **`contactHail.js` import graph** may already contain a cycle (`systems/ships` ↔ data); no cycle
   detector was run. A cycle would be order-dependent, not visible in tests.
6. **`regionalEconomyProfiles.js` header says 24 live sectors; the table and checker use 25.** Doc
   drift only; confirms the file's contract text is not maintained with the table.

---

## 5. Clean bills

- **Determinism:** no `Math.random`, `Date.now` or `performance.now` in the in-scope data modules
  (only comments). `wreckCourt/physics.js` is fixed-step and pure; encounter/data rng comes from
  `core/rng`.
- **Save version:** one source — `src/data/saveVersion.js` `CURRENT_VERSION = 26`, re-exported by
  `src/save/migrations.js`; no second constant in data.
- **Freeze/clone/math:** no local `deepFreeze`/`freezeDeep`/`clamp`/`lerp`/`smoothstep` definitions in
  root or special data (only `encounters/`, out of scope). Data uses `Object.freeze` or imports
  `core/numberFormat`/`core/rng`.
- **Reactive matter:** budgets derive thresholds from `environmentMaterials` (one ignition scale);
  model/family catalogs are frozen at module load; `emptyLaws` is only allocated on world load.
- **Wreck Court:** cases/physics/reconstruct are live, pure and fixed-step; variants come from one
  JSON; only two barrel exports are unread.
- **Spectrum:** constants are consumed by `systems/spectrum/model.js` (TOW_RANGE/PAYOFF radius are the
  same values the model uses, not a second copy).
- **Frontier regions:** all five exported sets are merged into `sectors.js`; the aggregation throws on
  an incomplete list; the purge job landed.
- **Collision proxy manifests:** cached per entity per sim step (`_collisionProxyResolve`), measured
  skins memoised (`MEASURED_PROXY_CACHE`, `DYNAMIC_SKIN_CACHE`, `_worldPrimitiveMemo`); no per-call
  rebuild of the manifest found.
- **Sector/station indices:** `SECTOR_BY_ID`/`STATION_BY_ID`/`STATION_SECTOR_BY_ID` come from one
  `frozenIndex`; the last private renderer/system maps job landed.
- **Sample content** is a checked user-content fixture (`check:pq172`), not dead content.

**Already owned elsewhere — do not re-report:** W6 (dead exports in `discoveryPresentation`,
`alienEcology`, `bloomLadder`, `modelTruthMath`, `spectrum/constants`), W20 (freeze/clone/math across
`src`), E3/W10 (economy classifiers), and the open data jobs: `content.purge-dead-data` (causalFoundry,
tabletopPictureRecipes, silhouetteRoles, starterBuilds), `content.purge-tools-to-scripts`
(contentFactoryExamples, waveRecipeSimulator, intentGlyphs, factionPaletteClaims),
`content.pack-kind-weapons` / `content.pack-enemy-accessor` (weapon/hull accessors),
`content.sector-pockets-merge`, `content.swarm-mode-split`, `content.swarm-brood-table`, `rc.livery`,
`F-PRIMITIVES` (palettes), `content.names-table` (namedAces), `content.sector-ecology-lookup`
(regionalEcology), `meta.del-research-01` (techVerbLadder/shipRoleLattice), `audio-save.aud-recipes-merge`
(audioRecipes), `content.voice-*` (barks/barkSituationFill), `content.feed-fh-slice` (mail/news).
