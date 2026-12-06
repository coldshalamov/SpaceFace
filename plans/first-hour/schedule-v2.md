# Schedule v2 (reorder.mjs)

946 jobs left (19 landed and dropped: gameplay.del-ai-test-hooks 66a61bc900d, gameplay.del-bench-setters fbb59d9266b, gameplay.del-feel-zombie 324586fe565, uiflight.cut-cargo-hold bdea0a951ad, ui-screens.hide-dev-surfaces dca2cd2c6d4 5d01882aabf d79d856d172 b541ac78a07 df269f195cd 9378be0b1fb, audio-save.save-autosave-constants 196d6ec399b, audio-save.build-electron-fuses 3466f50c2f2, audio-save.build-update-gate ac0729962ad, uiflight.hud-binder 0cc7b88842f, uiflight.in-text-entry 9d38ddd1606, audio-save.save-keys-one d0866d24222, uiflight.layout-slot-table af042d27830 (superseded: the declared slot table was replaced by the hudGeometry cache owner and hudSlots.js deleted), uiflight.layout-hud-geometry e536968bbad f173c4f2834 af042d27830 cb24c2ca231, F3-MANIFEST ea4e5a5a28a 1339233aa72 a8dbebd73f4 fc4bb29886f 1a8186a4191 3ce11646336 a182650e93e c7e926eb423, render-frame.startup-ceilings-delete 6739942fcd3 9b092b469c5 6091d07b764 a85e9a1eed9 7ad44953fa6, render-frame.title-dwell-runner c147d9fb743 69e7ed635ce f0e76d884e8 3322ac838ba, meta.law-one-ladder ffe522bde05 (merge of lane 2 PR #1327, bc60494e276), content.boss-iron-maw-clock abdb7927685 (merge of lane 1 PR #1326), engine.dev-flag-build-time aa0c8fd1e95); building now: engine.del-dead-modules, audio-save.save-continue-nowait, uiflight.cut-fortify-legacy-swarm, content.pack-enemy-accessor, render-frame.jump-sector-load, audio-save.save-physics-slice, engine.boot-chunk-split, engine.adventure-sim-early; first hour 618 (617 marked + 1 pulled in), EXT 328. Ranks 0/1/2/3: 476/128/0/14. First-hour waves: **285**; EXT waves: 143.
Rules: one job per lane per wave, one movesSim per wave (108 movesSim jobs, so at least that many waves), files normalised (notes stripped, globs expanded against git ls-files, directory = everything under it). Rank 3 (AUDIO / 'last') is held until every rank 0-2 job is scheduled unless a rank 0-2 job needs it. Ignored external packet deps (landed/building): gameplay.del-bench-setters, W1-HUD-FLOOR, ui-screens.hide-dev-surfaces, gameplay.del-feel-zombie, uiflight.cut-cargo-hold, W1-LAW-ONE-STORY, uiflight.in-text-entry, uiflight.hud-binder, audio-save.save-keys-one, audio-save.build-electron-fuses, uiflight.layout-slot-table, uiflight.layout-hud-geometry, W2-SHORT-HUD, gameplay.del-ai-test-hooks, W1-OPENING-GRACE, F3-MANIFEST, W2-MAW-FEED, W1-BOSS-ACTOR, W2-FOCUS-LADDER, render-frame.title-dwell-runner, audio-save.build-update-gate, render-frame.startup-ceilings-delete, audio-save.save-autosave-constants.

## First 15 waves
**Wave 1**
- engine.del-dead-modules | SIM | 2.5h | -/r0 | Delete the zero-importer engine modules with their tests and check scripts
- audio-save.save-continue-nowait | SAVE | 3h | -/r0 | Continue never waits on the loopback mirror
- content.pack-enemy-accessor | ASSETS | 3h | -/r0 | One ENEMY_BY_ID, FACTION_META and station/commodity index
- uiflight.cut-fortify-legacy-swarm | SCREENS | 4h | -/r0 | Delete Swarm Fortify and the unreachable legacy Swarm run card
- render-frame.jump-sector-load | RENDER | 4h | P1/r0 | Jump and sector: prefetch during charge, load behind the tunnel

**Wave 2**
- audio-save.save-physics-slice | SAVE | 4h | P2/r0 | Autosave physics export in slices: worst blocking slice <= 4 ms, no warm-ups
- engine.boot-chunk-split | ASSETS | 4h | P1/r0 | Boot chunk split: the title chunk imports no game graph, bootRingWorker deleted, the I1 worker allowlist enforced
- engine.adventure-sim-early | SIM | 5h | P2/r0 | Adventure sim, first slice: yaw spin off the physics version, plants on sector cadence, witness radius cap, adventure bench row
- render-frame.program-trace-freeze | RENDER | 3.5h | P1/r0 | Program trace test and frozen program inputs
- ui-screens.del-media-dead | SCREENS | 6h | -/r0 | Delete the unreachable clip, replay and theater overlays and the raw-RGB MP4 encoders

**Wave 3**
- render-frame.asset-index-build | ASSETS | 4h | P1/r0 | Build-time asset index JSON replaces renderPackageManifest.js and runtime hashing
- render-frame.load-session | RENDER | 3.5h | P1/r0 | LoadSession replaces the 45-field reset
- ui-screens.focus-walker | SCREENS | 4h | -/r0 | Scripted focus walker in ui-bench --walk
- engine.del-probe-scaffolding | SIM | 3h | -/r0 | Delete probe injectors, stall harness and reference-tape compare from the shipping sim host

**Wave 4**
- render-frame.asset-loader-one-retain | RENDER | 4h | P1/r0 | assetLoader: one retain path with roles as an enum
- content.pack-derived-tables | ASSETS | 3h | P2/r0 | One home for the derived data tables: commodity value, faction short names and personality, enemy kind words
- ui-screens.style-tokens-lint | SCREENS | 4h | -/r0 | One token root (Deckplate --dp-*), layer order and a style lint; no visual change
- gameplay.del-dead-combat | SIM | 3h | -/r0 | Delete verified-dead combat, AI and input code

**Wave 5**
- render-frame.render-interface-writers | RENDER | 4h | P1/r0 | Typed state.render interface; outside writers become events
- ui-screens.kit-helpers-one | SCREENS | 3h | -/r0 | One copy each of getManager, escapeHtml, prettyId and canvasRoles
- engine.clock-fixedstep | SIM | 3h | -/r0 | Extract the pure FixedStepClock from the worker, pinned to its current arithmetic
- content.purge-frontier-dead | ASSETS | 2h | -/r0 | Delete the dead gate descriptors and duplicated vocabulary in the frontier regions

**Wave 6**
- render-frame.residency-plan-core | RENDER | 4h | P1/r0 | Residency Plan and gate in residencyManager.js (the one owner)
- ui-screens.settings-first-hour-fixes | SCREENS | 6h | -/r0 | Settings first-hour fixes and the Master ornament deleted
- engine.check-sim-production-host | SIM | 3h | -/r0 | check:sim, behaviour-lock and the bench drive the production sim host on production flags
- render-frame.cook-lods | ASSETS | 4h | -/r0 | Cook LOD1/LOD2 for crowd bodies and rocks, flat archetype table, texture budgets

**Wave 7**
- render-frame.program-cache | RENDER | 4h | P1/r0 | ProgramCache: compile the whole table in load via compileAsync
- ui-screens.del-dead-maps | SCREENS | 7h | -/r0 | Delete starmap, localmap and the dead chart branches
- gameplay.boss-record | SIM | 3h | -/r0 | One Boss record created at spawn
- ui-screens.title-recompose-art | ASSETS | 4h | -/r0 | Recompose the title plate and brighten the Adventure postcard

**Wave 8**
- render-frame.swarm-load | RENDER | 4h | P1/r0 | Swarm LevelLoader: whole cast resident behind the loading screen, Launch never waits
- ui-screens.kit-components-a | SCREENS | 5h | -/r0 | Kit components: Panel, Row, Toggle, Slider, Select, Tabs, List, Keycap, Meter, Badge, Skeleton
- engine.three-resolve-hook | SIM | 2.5h | -/r0 | Node resolve hook: bare three imports in tests resolve to the vendored r184

**Wave 9**
- render-frame.precompile-stubs-delete | RENDER | 4h | P1/r0 | Delete hand-written precompile stubs and the dummy catalog
- render-frame.stock-hold-removal | SIM | 2h | P1/r0 | Delete run:waveStockHold from the Swarm run (sim stops reading render)
- render-frame.crucible-draft-no-waits | SCREENS | 2h | P1/r0 | Crucible draft and launch never await render promises

**Wave 10**
- render-frame.draw-guards-delete | RENDER | 4h | P1/r0 | Delete the unready-draw guards and the renderBufferDirect patches
- ui-screens.shell-surface-state | SCREENS | 4h | -/r0 | Build uiSurfaceState and the uiGate shape (pure selector, tested)
- engine.frame-clock-grow | SIM | 3.5h | -/r0 | FrameClock: worldFrame.js grown in place with integer sub-ticks and REAL/GAME domains

**Wave 11**
- render-frame.partslibrary-throttles | RENDER | 3.5h | P1/r0 | Delete the parts-library upgrade queue admission throttles
- uiflight.style-floor-ratchet | SCREENS | 3h | -/r0 | Text floor ratchet on every flight HUD skin
- engine.legacy47a-reads | SIM | 3.5h | -/r0 | Delete the 155 legacy-profile flag reads: combatFlag, massline2Flag and travelFlag

**Wave 12**
- render-frame.adventure-opening-load | RENDER | 4h | P1/r0 | Adventure opening and Continue onto load(); delete the opening plan and admission lane
- ui-screens.language-picker-english-only | SCREENS | 2h | -/r0 | The language picker lists only English; machine translations stay on disk
- engine.tests-delete-pins | SIM | 3.5h | -/r0 | Delete the tests that pin old rules, wording and process; rewrite the rest with the new rule

**Wave 13**
- render-frame.residency-ledgers-collapse | RENDER | 4h | P1/r0 | Collapse the residency ledgers and CPU detach into the one table
- meta.onboarding-ui-01 | SCREENS | 3h | -/r0 | Teaching card presenter in src/ui
- engine.trace-test | SIM | 3.5h | -/r0 | The I2 trace test: six synthetic traces over a real worker_threads writer

**Wave 14**
- F3-READINESS | RENDER | 4h | P1/r0 | Readiness capstone: stand-in tiers, ready flags and the sim hold are gone
- ui-screens.text-scale-one-variable | SCREENS | 5h | -/r0 | One text-size variable, 14 px menu floor, TV presets; typeGovernor dies
- engine.budget-table | SIM | 3h | -/r0 | Per-system budget table from bench-sim-fight --profile; the bench fails on a 25% regression

**Wave 15**
- ui-screens.shell-descriptors-a | SCREENS | 5h | -/r0 | Surface descriptors and the contract check for the first-hour screens
- engine.input-ring-sample | SIM | 3h | -/r0 | Freeze the input ring sample and the per-tick intent frame
- render-frame.material-ratchet | RENDER | 3h | -/r0 | Ratchet: no new Mesh*Material or onBeforeCompile outside the library

## Wave index, old vs new
| job | old wave | new wave | new, 2 SIM writers |
|---|---|---|---|
| render-frame.title-dwell-runner | n/a | undefined | 0 |
| F3-READINESS | 179 | 14 | 14 |
| engine.adventure-sim-budget | 267* | 222 | 139 |
| audio-save.save-physics-slice | 1* | 2 | 2 |
| F9-ONE-BRAIN | 218 | 182 | 108 |
| F8-PHYSICS-CONTACT | 274 | 217 | 137 |
| engine.phys-batched-pass | 246 | 201 | 124 |
| F2-GRID | 211 | 148 | 87 |

old = old waves() logic on jobs-merged.json first-hour jobs (* = id absent from merged, old logic run on jobs-v2).

## First-hour hours per lane
| lane | jobs | hours (serial, one writer) | longest dependency chain starting in lane (h) | jobs by rank 0/1/2/3 |
|---|---|---|---|---|
| SIM | 271 | 877 | 249 | 223/48/0/0 |
| RENDER | 116 | 393.5 | 240 | 89/27/0/0 |
| SCREENS | 156 | 654.5 | 269 | 123/33/0/0 |
| AUDIO | 14 | 39 | 22 | 0/0/0/14 |
| ASSETS | 36 | 109.5 | 225.5 | 23/13/0/0 |
| SAVE | 25 | 68 | 233.5 | 18/7/0/0 |

Total first-hour work 2141.5h; longest single dependency chain overall 269h. A lane's serial path is its hours column, since a lane runs one writer.

## Pulled in
1 non-first-hour prerequisites pulled into the first-hour schedule (pulledIn: true): render-frame.del-rigid-batch.

## Lane cap (for the lead's decision, not adopted)
- One writer per lane (adopted): **285** first-hour waves.
- Two file-disjoint SIM writers (hypothetical; movesSim still one per wave, other lanes still one): **172** waves.
