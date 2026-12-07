# Schedule v2 (reorder.mjs)

938 jobs left (28 landed and dropped: gameplay.del-ai-test-hooks 66a61bc900d, gameplay.del-bench-setters fbb59d9266b 0729a25875d, gameplay.del-dead-combat c53db09a61a,671f29afca3,9081e0a7bba,04456c9a17d, gameplay.del-feel-zombie 324586fe565, uiflight.cut-cargo-hold bdea0a951ad, ui-screens.hide-dev-surfaces dca2cd2c6d4 5d01882aabf d79d856d172 b541ac78a07 df269f195cd 9378be0b1fb, audio-save.save-autosave-constants 196d6ec399b, audio-save.build-electron-fuses 3466f50c2f2, audio-save.build-update-gate ac0729962ad, uiflight.hud-binder 0cc7b88842f, uiflight.in-text-entry 9d38ddd1606, audio-save.save-keys-one d0866d24222, engine.del-dead-modules e3c2317ba4c, uiflight.layout-slot-table af042d27830 (superseded: the declared slot table was replaced by the hudGeometry cache owner and hudSlots.js deleted), ui-screens.footage-hook-null 7ef432a90b5, uiflight.layout-hud-geometry e536968bbad f173c4f2834 af042d27830 cb24c2ca231, F3-MANIFEST ea4e5a5a28a 1339233aa72 a8dbebd73f4 fc4bb29886f 1a8186a4191 3ce11646336 a182650e93e c7e926eb423, content.purge-frontier-dead 32985ae75a3 306de225ce6 67f6f991a49 dea6bfb2e4d, render-frame.program-trace-freeze 1cb01e12573,7f8cb0d7e1c, content.pack-enemy-accessor 453a3d72c08,7a60ddf7e98,cffe1bdd807,929bcf5ed3d,06a4e20fba4, render-frame.startup-ceilings-delete 6739942fcd3 9b092b469c5 6091d07b764 a85e9a1eed9 7ad44953fa6, render-frame.jump-sector-load 52d0af1e441,db58e3448cc,e6ba7994511,8efc0ebe4e9,856515dbc3a,527991c4a99, render-frame.title-dwell-runner c147d9fb743 69e7ed635ce f0e76d884e8 3322ac838ba, engine.adventure-sim-early 13d7830c34b,1cae9a790e9,938afa5967f,d9f6db389ac,ba044ca63d2, meta.law-one-ladder ffe522bde05 (merge of lane 2 PR #1327, bc60494e276), content.boss-iron-maw-clock abdb7927685 (merge of lane 1 PR #1326), engine.dev-flag-build-time aa0c8fd1e95, content.pack-derived-tables f28e116d4d2 7c987e43d02 3adbf16930f b24a9ad7e17 e8f22eebeea); building now: ui-screens.focus-walker, ui-screens.del-media-dead, audio-save.save-continue-nowait, engine.three-resolve-hook, gameplay.boss-record, uiflight.cut-fortify-legacy-swarm, render-frame.load-session, audio-save.save-physics-slice, engine.boot-chunk-split, content.pack-sector-index; first hour 610 (609 marked + 1 pulled in), EXT 328. Ranks 0/1/2/3: 468/128/0/14. First-hour waves: **282**; EXT waves: 143.
Rules: one job per lane per wave, one movesSim per wave (107 movesSim jobs, so at least that many waves), files normalised (notes stripped, globs expanded against git ls-files, directory = everything under it). Rank 3 (AUDIO / 'last') is held until every rank 0-2 job is scheduled unless a rank 0-2 job needs it. Ignored external packet deps (landed/building): W1-HUD-FLOOR, ui-screens.hide-dev-surfaces, gameplay.del-feel-zombie, uiflight.cut-cargo-hold, W1-LAW-ONE-STORY, uiflight.in-text-entry, uiflight.hud-binder, audio-save.save-keys-one, engine.del-dead-modules, gameplay.del-dead-combat, audio-save.build-electron-fuses, uiflight.layout-slot-table, ui-screens.footage-hook-null, uiflight.layout-hud-geometry, W2-SHORT-HUD, gameplay.del-ai-test-hooks, W1-OPENING-GRACE, F3-MANIFEST, content.pack-enemy-accessor, content.purge-frontier-dead, W2-MAW-FEED, W1-BOSS-ACTOR, render-frame.program-trace-freeze, W2-FOCUS-LADDER, render-frame.title-dwell-runner, audio-save.build-update-gate, render-frame.startup-ceilings-delete, render-frame.jump-sector-load, engine.adventure-sim-early, audio-save.save-autosave-constants, content.pack-derived-tables.

## First 15 waves
**Wave 1**
- ui-screens.del-media-dead | SCREENS | 6h | -/r0 | Delete the unreachable clip, replay and theater overlays and the raw-RGB MP4 encoders
- gameplay.boss-record | SIM | 3h | -/r0 | One Boss record created at spawn
- audio-save.save-continue-nowait | SAVE | 3h | -/r0 | Continue never waits on the loopback mirror
- render-frame.load-session | RENDER | 3.5h | P1/r0 | LoadSession replaces the 45-field reset
- engine.boot-chunk-split | ASSETS | 4h | P1/r0 | Boot chunk split: the title chunk imports no game graph, bootRingWorker deleted, the I1 worker allowlist enforced

**Wave 2**
- ui-screens.focus-walker | SCREENS | 4h | -/r0 | Scripted focus walker in ui-bench --walk
- engine.three-resolve-hook | SIM | 2.5h | -/r0 | Node resolve hook: bare three imports in tests resolve to the vendored r184
- audio-save.save-physics-slice | SAVE | 4h | P2/r0 | Autosave physics export in slices: worst blocking slice <= 4 ms, no warm-ups
- render-frame.asset-index-build | ASSETS | 4h | P1/r0 | Build-time asset index JSON replaces renderPackageManifest.js and runtime hashing
- render-frame.render-interface-writers | RENDER | 4h | P1/r0 | Typed state.render interface; outside writers become events

**Wave 3**
- uiflight.cut-fortify-legacy-swarm | SCREENS | 4h | -/r0 | Delete Swarm Fortify and the unreachable legacy Swarm run card
- render-frame.asset-loader-one-retain | RENDER | 4h | P1/r0 | assetLoader: one retain path with roles as an enum
- engine.del-probe-scaffolding | SIM | 3h | -/r0 | Delete probe injectors, stall harness and reference-tape compare from the shipping sim host
- render-frame.cook-lods | ASSETS | 4h | -/r0 | Cook LOD1/LOD2 for crowd bodies and rocks, flat archetype table, texture budgets

**Wave 4**
- render-frame.residency-plan-core | RENDER | 4h | P1/r0 | Residency Plan and gate in residencyManager.js (the one owner)
- ui-screens.style-tokens-lint | SCREENS | 4h | -/r0 | One token root (Deckplate --dp-*), layer order and a style lint; no visual change
- engine.clock-fixedstep | SIM | 3h | -/r0 | Extract the pure FixedStepClock from the worker, pinned to its current arithmetic
- ui-screens.title-recompose-art | ASSETS | 4h | -/r0 | Recompose the title plate and brighten the Adventure postcard

**Wave 5**
- render-frame.program-cache | RENDER | 4h | P1/r0 | ProgramCache: compile the whole table in load via compileAsync
- ui-screens.kit-helpers-one | SCREENS | 3h | -/r0 | One copy each of getManager, escapeHtml, prettyId and canvasRoles
- engine.check-sim-production-host | SIM | 3h | -/r0 | check:sim, behaviour-lock and the bench drive the production sim host on production flags
- content.pack-sector-index | ASSETS | 2h | -/r1 | One SECTOR_BY_ID: delete the ~48 private SECTORS row maps

**Wave 6**
- render-frame.swarm-load | RENDER | 4h | P1/r0 | Swarm LevelLoader: whole cast resident behind the loading screen, Launch never waits
- ui-screens.settings-first-hour-fixes | SCREENS | 6h | -/r0 | Settings first-hour fixes and the Master ornament deleted
- engine.frame-clock-grow | SIM | 3.5h | -/r0 | FrameClock: worldFrame.js grown in place with integer sub-ticks and REAL/GAME domains

**Wave 7**
- render-frame.precompile-stubs-delete | RENDER | 4h | P1/r0 | Delete hand-written precompile stubs and the dummy catalog
- render-frame.stock-hold-removal | SIM | 2h | P1/r0 | Delete run:waveStockHold from the Swarm run (sim stops reading render)
- render-frame.crucible-draft-no-waits | SCREENS | 2h | P1/r0 | Crucible draft and launch never await render promises

**Wave 8**
- render-frame.draw-guards-delete | RENDER | 4h | P1/r0 | Delete the unready-draw guards and the renderBufferDirect patches
- ui-screens.del-dead-maps | SCREENS | 7h | -/r0 | Delete starmap, localmap and the dead chart branches
- engine.legacy47a-reads | SIM | 3.5h | -/r0 | Delete the 155 legacy-profile flag reads: combatFlag, massline2Flag and travelFlag

**Wave 9**
- render-frame.partslibrary-throttles | RENDER | 3.5h | P1/r0 | Delete the parts-library upgrade queue admission throttles
- ui-screens.kit-components-a | SCREENS | 5h | -/r0 | Kit components: Panel, Row, Toggle, Slider, Select, Tabs, List, Keycap, Meter, Badge, Skeleton
- engine.tests-delete-pins | SIM | 3.5h | -/r0 | Delete the tests that pin old rules, wording and process; rewrite the rest with the new rule

**Wave 10**
- render-frame.adventure-opening-load | RENDER | 4h | P1/r0 | Adventure opening and Continue onto load(); delete the opening plan and admission lane
- ui-screens.shell-surface-state | SCREENS | 4h | -/r0 | Build uiSurfaceState and the uiGate shape (pure selector, tested)
- engine.trace-test | SIM | 3.5h | -/r0 | The I2 trace test: six synthetic traces over a real worker_threads writer

**Wave 11**
- render-frame.residency-ledgers-collapse | RENDER | 4h | P1/r0 | Collapse the residency ledgers and CPU detach into the one table
- uiflight.style-floor-ratchet | SCREENS | 3h | -/r0 | Text floor ratchet on every flight HUD skin
- engine.budget-table | SIM | 3h | -/r0 | Per-system budget table from bench-sim-fight --profile; the bench fails on a 25% regression

**Wave 12**
- F3-READINESS | RENDER | 4h | P1/r0 | Readiness capstone: stand-in tiers, ready flags and the sim hold are gone
- ui-screens.language-picker-english-only | SCREENS | 2h | -/r0 | The language picker lists only English; machine translations stay on disk
- engine.input-ring-sample | SIM | 3h | -/r0 | Freeze the input ring sample and the per-tick intent frame

**Wave 13**
- meta.onboarding-ui-01 | SCREENS | 3h | -/r0 | Teaching card presenter in src/ui
- engine.legacy47a-profile-delete | SIM | 3h | -/r0 | Delete the legacy 47-A runtime profile, its host path and the LEGACY47A constants
- render-frame.material-ratchet | RENDER | 3h | -/r0 | Ratchet: no new Mesh*Material or onBeforeCompile outside the library

**Wave 14**
- ui-screens.text-scale-one-variable | SCREENS | 5h | -/r0 | One text-size variable, 14 px menu floor, TV presets; typeGovernor dies
- engine.tests-tier-t0 | SIM | 3h | -/r0 | Test tier T0: under 60 seconds, no boot, one command
- F3-SHADERS | RENDER | 4h | -/r0 | Hull families onto shared models with per-instance attributes; delete clone sites

**Wave 15**
- ui-screens.shell-descriptors-a | SCREENS | 5h | -/r0 | Surface descriptors and the contract check for the first-hour screens
- engine.raw-clock-lint | SIM | 2.5h | -/r0 | Raw-clock lint with a per-directory baseline that only shrinks
- render-frame.shadows-freeze-delete | RENDER | 4h | -/r0 | Freeze shadows per preset; delete per-frame shadow decisions and staging

## Wave index, old vs new
| job | old wave | new wave | new, 2 SIM writers |
|---|---|---|---|
| render-frame.title-dwell-runner | n/a | undefined | 0 |
| F3-READINESS | 179 | 12 | 12 |
| engine.adventure-sim-budget | 267* | 219 | 139 |
| audio-save.save-physics-slice | 1* | 2 | 2 |
| F9-ONE-BRAIN | 218 | 179 | 108 |
| F8-PHYSICS-CONTACT | 274 | 214 | 137 |
| engine.phys-batched-pass | 246 | 198 | 124 |
| F2-GRID | 211 | 145 | 87 |

old = old waves() logic on jobs-merged.json first-hour jobs (* = id absent from merged, old logic run on jobs-v2).

## First-hour hours per lane
| lane | jobs | hours (serial, one writer) | longest dependency chain starting in lane (h) | jobs by rank 0/1/2/3 |
|---|---|---|---|---|
| SIM | 268 | 866.5 | 246.5 | 220/48/0/0 |
| RENDER | 113 | 384 | 240 | 87/26/0/0 |
| SCREENS | 156 | 654.5 | 269 | 123/33/0/0 |
| AUDIO | 14 | 39 | 22 | 0/0/0/14 |
| ASSETS | 34 | 103.5 | 222.5 | 20/14/0/0 |
| SAVE | 25 | 68 | 233.5 | 18/7/0/0 |

Total first-hour work 2115.5h; longest single dependency chain overall 269h. A lane's serial path is its hours column, since a lane runs one writer.

## Pulled in
1 non-first-hour prerequisites pulled into the first-hour schedule (pulledIn: true): render-frame.del-rigid-batch.

## Lane cap (for the lead's decision, not adopted)
- One writer per lane (adopted): **282** first-hour waves.
- Two file-disjoint SIM writers (hypothetical; movesSim still one per wave, other lanes still one): **172** waves.
