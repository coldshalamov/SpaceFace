# Schedule v2 (reorder.mjs)

954 jobs left (11 landed and dropped: gameplay.del-feel-zombie 324586fe565, uiflight.cut-cargo-hold bdea0a951ad, ui-screens.hide-dev-surfaces dca2cd2c6d4 5d01882aabf d79d856d172 b541ac78a07 df269f195cd 9378be0b1fb, audio-save.build-electron-fuses 3466f50c2f2, audio-save.build-update-gate ac0729962ad, uiflight.layout-slot-table af042d27830 (superseded: the declared slot table was replaced by the hudGeometry cache owner and hudSlots.js deleted), uiflight.layout-hud-geometry e536968bbad f173c4f2834 af042d27830 cb24c2ca231, F3-MANIFEST ea4e5a5a28a 1339233aa72 a8dbebd73f4 fc4bb29886f 1a8186a4191 3ce11646336 a182650e93e c7e926eb423, audio-save.save-physics-slice 331c263d270 18716b4835b 266726c17dd 12ec7b9b908 c39776c2c90 025304d879e, meta.law-one-ladder ffe522bde05 (merge of lane 2 PR #1327, bc60494e276), content.boss-iron-maw-clock abdb7927685 (merge of lane 1 PR #1326)); building now: gameplay.del-ai-test-hooks, gameplay.del-bench-setters, audio-save.save-autosave-constants, render-frame.startup-ceilings-delete, render-frame.title-dwell-runner, engine.adventure-sim-early; first hour 626 (625 marked + 1 pulled in), EXT 328. Ranks 0/1/2/3: 484/128/0/14. First-hour waves: **287**; EXT waves: 143.
Rules: one job per lane per wave, one movesSim per wave (108 movesSim jobs, so at least that many waves), files normalised (notes stripped, globs expanded against git ls-files, directory = everything under it). Rank 3 (AUDIO / 'last') is held until every rank 0-2 job is scheduled unless a rank 0-2 job needs it. Ignored external packet deps (landed/building): W1-HUD-FLOOR, ui-screens.hide-dev-surfaces, gameplay.del-feel-zombie, uiflight.cut-cargo-hold, W1-LAW-ONE-STORY, audio-save.build-electron-fuses, uiflight.layout-slot-table, uiflight.layout-hud-geometry, W2-SHORT-HUD, W1-OPENING-GRACE, F3-MANIFEST, W2-MAW-FEED, W1-BOSS-ACTOR, W2-FOCUS-LADDER, audio-save.save-physics-slice, audio-save.build-update-gate.

## First 15 waves
**Wave 1**
- gameplay.del-bench-setters | SIM | 3h | -/r0 | Delete ForBench setters and test seams from shipping paths
- audio-save.save-autosave-constants | SAVE | 2h | -/r0 | Autosave rules from CX-145
- render-frame.title-dwell-runner | RENDER | 6h | P1/r0 | The one title dwell runner: <=4 ms per frame of intent-ordered warm work, parallel program compile, hand-off to the loading veil
- render-frame.asset-index-build | ASSETS | 4h | P1/r0 | Build-time asset index JSON replaces renderPackageManifest.js and runtime hashing
- uiflight.in-text-entry | SCREENS | 5h | -/r0 | One text-entry predicate (src/input)

**Wave 2**
- gameplay.del-ai-test-hooks | SIM | 3h | -/r0 | Delete test hooks and legacy second paths from the AI stack
- render-frame.startup-ceilings-delete | RENDER | 3h | P1/r0 | Delete startup ceilings, failsafes and fail-open timers
- engine.boot-chunk-split | ASSETS | 4h | P1/r0 | Boot chunk split: the title chunk imports no game graph, bootRingWorker deleted, the I1 worker allowlist enforced
- ui-screens.del-media-dead | SCREENS | 6h | -/r0 | Delete the unreachable clip, replay and theater overlays and the raw-RGB MP4 encoders
- audio-save.save-keys-one | SAVE | 2h | -/r0 | One storage-key table for saves, shared by core, shared store and Electron

**Wave 3**
- engine.adventure-sim-early | SIM | 5h | P2/r0 | Adventure sim, first slice: yaw spin off the physics version, plants on sector cadence, witness radius cap, adventure bench row
- render-frame.program-trace-freeze | RENDER | 3.5h | P1/r0 | Program trace test and frozen program inputs
- engine.dev-flag-build-time | ASSETS | 2h | P2/r0 | The player bundle ships no dev-only code: SF_DEV folds to false at build time across modules
- uiflight.hud-binder | SCREENS | 3h | -/r0 | One change-only DOM binder (kit/bind.js)
- audio-save.save-continue-nowait | SAVE | 3h | -/r0 | Continue never waits on the loopback mirror

**Wave 4**
- render-frame.load-session | RENDER | 3.5h | P1/r0 | LoadSession replaces the 45-field reset
- content.pack-enemy-accessor | ASSETS | 3h | -/r0 | One ENEMY_BY_ID, FACTION_META and station/commodity index
- ui-screens.focus-walker | SCREENS | 4h | -/r0 | Scripted focus walker in ui-bench --walk
- engine.del-dead-modules | SIM | 2.5h | -/r0 | Delete the zero-importer engine modules with their tests and check scripts

**Wave 5**
- render-frame.asset-loader-one-retain | RENDER | 4h | P1/r0 | assetLoader: one retain path with roles as an enum
- content.pack-derived-tables | ASSETS | 3h | P2/r0 | One home for the derived data tables: commodity value, faction short names and personality, enemy kind words
- ui-screens.style-tokens-lint | SCREENS | 4h | -/r0 | One token root (Deckplate --dp-*), layer order and a style lint; no visual change
- engine.del-probe-scaffolding | SIM | 3h | -/r0 | Delete probe injectors, stall harness and reference-tape compare from the shipping sim host

**Wave 6**
- render-frame.jump-sector-load | RENDER | 4h | P1/r0 | Jump and sector: prefetch during charge, load behind the tunnel
- ui-screens.kit-helpers-one | SCREENS | 3h | -/r0 | One copy each of getManager, escapeHtml, prettyId and canvasRoles
- gameplay.del-dead-combat | SIM | 3h | -/r0 | Delete verified-dead combat, AI and input code
- content.purge-frontier-dead | ASSETS | 2h | -/r0 | Delete the dead gate descriptors and duplicated vocabulary in the frontier regions

**Wave 7**
- render-frame.render-interface-writers | RENDER | 4h | P1/r0 | Typed state.render interface; outside writers become events
- ui-screens.settings-first-hour-fixes | SCREENS | 6h | -/r0 | Settings first-hour fixes and the Master ornament deleted
- engine.clock-fixedstep | SIM | 3h | -/r0 | Extract the pure FixedStepClock from the worker, pinned to its current arithmetic
- render-frame.cook-lods | ASSETS | 4h | -/r0 | Cook LOD1/LOD2 for crowd bodies and rocks, flat archetype table, texture budgets

**Wave 8**
- render-frame.residency-plan-core | RENDER | 4h | P1/r0 | Residency Plan and gate in residencyManager.js (the one owner)
- ui-screens.del-dead-maps | SCREENS | 7h | -/r0 | Delete starmap, localmap and the dead chart branches
- engine.check-sim-production-host | SIM | 3h | -/r0 | check:sim, behaviour-lock and the bench drive the production sim host on production flags
- ui-screens.title-recompose-art | ASSETS | 4h | -/r0 | Recompose the title plate and brighten the Adventure postcard

**Wave 9**
- render-frame.program-cache | RENDER | 4h | P1/r0 | ProgramCache: compile the whole table in load via compileAsync
- ui-screens.kit-components-a | SCREENS | 5h | -/r0 | Kit components: Panel, Row, Toggle, Slider, Select, Tabs, List, Keycap, Meter, Badge, Skeleton
- gameplay.boss-record | SIM | 3h | -/r0 | One Boss record created at spawn

**Wave 10**
- render-frame.swarm-load | RENDER | 4h | P1/r0 | Swarm LevelLoader: whole cast resident behind the loading screen, Launch never waits
- ui-screens.shell-surface-state | SCREENS | 4h | -/r0 | Build uiSurfaceState and the uiGate shape (pure selector, tested)
- engine.three-resolve-hook | SIM | 2.5h | -/r0 | Node resolve hook: bare three imports in tests resolve to the vendored r184

**Wave 11**
- render-frame.precompile-stubs-delete | RENDER | 4h | P1/r0 | Delete hand-written precompile stubs and the dummy catalog
- render-frame.stock-hold-removal | SIM | 2h | P1/r0 | Delete run:waveStockHold from the Swarm run (sim stops reading render)
- render-frame.crucible-draft-no-waits | SCREENS | 2h | P1/r0 | Crucible draft and launch never await render promises

**Wave 12**
- render-frame.draw-guards-delete | RENDER | 4h | P1/r0 | Delete the unready-draw guards and the renderBufferDirect patches
- uiflight.style-floor-ratchet | SCREENS | 3h | -/r0 | Text floor ratchet on every flight HUD skin
- engine.frame-clock-grow | SIM | 3.5h | -/r0 | FrameClock: worldFrame.js grown in place with integer sub-ticks and REAL/GAME domains

**Wave 13**
- render-frame.partslibrary-throttles | RENDER | 3.5h | P1/r0 | Delete the parts-library upgrade queue admission throttles
- ui-screens.language-picker-english-only | SCREENS | 2h | -/r0 | The language picker lists only English; machine translations stay on disk
- engine.legacy47a-reads | SIM | 3.5h | -/r0 | Delete the 155 legacy-profile flag reads: combatFlag, massline2Flag and travelFlag

**Wave 14**
- render-frame.adventure-opening-load | RENDER | 4h | P1/r0 | Adventure opening and Continue onto load(); delete the opening plan and admission lane
- meta.onboarding-ui-01 | SCREENS | 3h | -/r0 | Teaching card presenter in src/ui
- engine.tests-delete-pins | SIM | 3.5h | -/r0 | Delete the tests that pin old rules, wording and process; rewrite the rest with the new rule

**Wave 15**
- render-frame.residency-ledgers-collapse | RENDER | 4h | P1/r0 | Collapse the residency ledgers and CPU detach into the one table
- ui-screens.text-scale-one-variable | SCREENS | 5h | -/r0 | One text-size variable, 14 px menu floor, TV presets; typeGovernor dies
- engine.trace-test | SIM | 3.5h | -/r0 | The I2 trace test: six synthetic traces over a real worker_threads writer

## Wave index, old vs new
| job | old wave | new wave | new, 2 SIM writers |
|---|---|---|---|
| render-frame.title-dwell-runner | 1* | 1 | 1 |
| F3-READINESS | 179 | 16 | 16 |
| engine.adventure-sim-budget | 269* | 224 | 140 |
| audio-save.save-physics-slice | n/a | undefined | 0 |
| F9-ONE-BRAIN | 218 | 184 | 109 |
| F8-PHYSICS-CONTACT | 274 | 219 | 138 |
| engine.phys-batched-pass | 246 | 203 | 125 |
| F2-GRID | 211 | 150 | 88 |

old = old waves() logic on jobs-merged.json first-hour jobs (* = id absent from merged, old logic run on jobs-v2).

## First-hour hours per lane
| lane | jobs | hours (serial, one writer) | longest dependency chain starting in lane (h) | jobs by rank 0/1/2/3 |
|---|---|---|---|---|
| SIM | 273 | 883 | 249 | 225/48/0/0 |
| RENDER | 118 | 402.5 | 240 | 91/27/0/0 |
| SCREENS | 158 | 662.5 | 274 | 125/33/0/0 |
| SAVE | 26 | 68 | 237.5 | 19/7/0/0 |
| AUDIO | 14 | 39 | 22 | 0/0/0/14 |
| ASSETS | 37 | 111.5 | 225.5 | 24/13/0/0 |

Total first-hour work 2166.5h; longest single dependency chain overall 274h. A lane's serial path is its hours column, since a lane runs one writer.

## Pulled in
1 non-first-hour prerequisites pulled into the first-hour schedule (pulledIn: true): render-frame.del-rigid-batch.

## Lane cap (for the lead's decision, not adopted)
- One writer per lane (adopted): **287** first-hour waves.
- Two file-disjoint SIM writers (hypothetical; movesSim still one per wave, other lanes still one): **173** waves.
