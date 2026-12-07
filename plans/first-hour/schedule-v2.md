# Schedule v2 (reorder.mjs)

931 jobs left (35 landed and dropped: gameplay.del-ai-test-hooks 66a61bc900d, gameplay.del-bench-setters fbb59d9266b 0729a25875d, gameplay.del-dead-combat c53db09a61a,671f29afca3,9081e0a7bba,04456c9a17d, gameplay.del-feel-zombie 324586fe565, uiflight.cut-cargo-hold bdea0a951ad, ui-screens.hide-dev-surfaces dca2cd2c6d4 5d01882aabf d79d856d172 b541ac78a07 df269f195cd 9378be0b1fb, audio-save.save-autosave-constants 196d6ec399b, audio-save.build-electron-fuses 3466f50c2f2, audio-save.build-update-gate ac0729962ad, uiflight.hud-binder 0cc7b88842f, uiflight.in-text-entry 9d38ddd1606, ui-screens.focus-walker c92c7e3f656, ui-screens.settings-first-hour-fixes 47fbab65e31, audio-save.save-keys-one d0866d24222, engine.del-dead-modules e3c2317ba4c, audio-save.save-continue-nowait 75900b19646, engine.three-resolve-hook 4ecfd399b5b, engine.del-probe-scaffolding 2080191b995, gameplay.boss-record 68e8916c34a, uiflight.layout-slot-table af042d27830 (superseded: the declared slot table was replaced by the hudGeometry cache owner and hudSlots.js deleted), ui-screens.footage-hook-null 7ef432a90b5, uiflight.cut-fortify-legacy-swarm bef5f0f0810, uiflight.layout-hud-geometry e536968bbad f173c4f2834 af042d27830 cb24c2ca231, F3-MANIFEST ea4e5a5a28a 1339233aa72 a8dbebd73f4 fc4bb29886f 1a8186a4191 3ce11646336 a182650e93e c7e926eb423, content.purge-frontier-dead 32985ae75a3 306de225ce6 67f6f991a49 dea6bfb2e4d, render-frame.program-trace-freeze 1cb01e12573,7f8cb0d7e1c, content.pack-enemy-accessor 453a3d72c08,7a60ddf7e98,cffe1bdd807,929bcf5ed3d,06a4e20fba4, render-frame.startup-ceilings-delete 6739942fcd3 9b092b469c5 6091d07b764 a85e9a1eed9 7ad44953fa6, render-frame.jump-sector-load 52d0af1e441,db58e3448cc,e6ba7994511,8efc0ebe4e9,856515dbc3a,527991c4a99, render-frame.title-dwell-runner c147d9fb743 69e7ed635ce f0e76d884e8 3322ac838ba, engine.adventure-sim-early 13d7830c34b,1cae9a790e9,938afa5967f,d9f6db389ac,ba044ca63d2, meta.law-one-ladder ffe522bde05 (merge of lane 2 PR #1327, bc60494e276), content.boss-iron-maw-clock abdb7927685 (merge of lane 1 PR #1326), engine.dev-flag-build-time aa0c8fd1e95, content.pack-derived-tables f28e116d4d2 7c987e43d02 3adbf16930f b24a9ad7e17 e8f22eebeea); building now: audio-save.aud-voice-pools, gameplay.weapon-identity-data, meta.del-economy-scaffold-01, rc.del-looks-dead, ui-screens.del-dead-maps, ui-screens.del-media-dead, engine.clock-fixedstep, render-frame.asset-index-build, render-frame.load-session, audio-save.save-physics-slice, engine.boot-chunk-split, content.pack-sector-index, ui-screens.station-focus-fixes; first hour 603 (603 marked + 0 pulled in), EXT 328. Ranks 0/1/2/3: 60/513/16/14. First-hour waves: **279**; EXT waves: 142.
Rules: one job per lane per wave, one movesSim per wave (106 movesSim jobs, so at least that many waves), files normalised (notes stripped, globs expanded against git ls-files, directory = everything under it). Rank 3 (AUDIO / 'last') is held until every rank 0-2 job is scheduled unless a rank 0-2 job needs it. Ignored external packet deps (landed/building): W1-HUD-FLOOR, ui-screens.hide-dev-surfaces, gameplay.del-feel-zombie, uiflight.cut-cargo-hold, W1-LAW-ONE-STORY, ui-screens.settings-first-hour-fixes, uiflight.in-text-entry, ui-screens.focus-walker, uiflight.hud-binder, gameplay.boss-record, gameplay.del-dead-combat, audio-save.build-electron-fuses, uiflight.layout-slot-table, engine.del-probe-scaffolding, engine.del-dead-modules, ui-screens.footage-hook-null, engine.three-resolve-hook, uiflight.cut-fortify-legacy-swarm, uiflight.layout-hud-geometry, W2-SHORT-HUD, audio-save.save-continue-nowait, gameplay.del-ai-test-hooks, W1-OPENING-GRACE, F3-MANIFEST, content.pack-enemy-accessor, content.purge-frontier-dead, W2-MAW-FEED, W1-BOSS-ACTOR, render-frame.program-trace-freeze, W2-FOCUS-LADDER, render-frame.title-dwell-runner, audio-save.build-update-gate, render-frame.startup-ceilings-delete, render-frame.jump-sector-load, engine.adventure-sim-early, audio-save.save-autosave-constants, content.pack-derived-tables.

## First 15 waves
**Wave 1**
- render-frame.asset-index-build | ASSETS | 4h | P1/r0 | Build-time asset index JSON replaces renderPackageManifest.js and runtime hashing
- engine.clock-fixedstep | SIM | 3h | -/r0 | Extract the pure FixedStepClock from the worker, pinned to its current arithmetic
- render-frame.load-session | RENDER | 3.5h | P1/r0 | LoadSession replaces the 45-field reset
- audio-save.save-physics-slice | SAVE | 4h | P2/r0 | Autosave physics export in slices: worst blocking slice <= 4 ms, no warm-ups
- ui-screens.del-dead-maps | SCREENS | 7h | -/r1 | Delete starmap, localmap and the dead chart branches

**Wave 2**
- engine.boot-chunk-split | ASSETS | 4h | P1/r0 | Boot chunk split: the title chunk imports no game graph, bootRingWorker deleted, the I1 worker allowlist enforced
- render-frame.residency-plan-core | RENDER | 4h | P1/r0 | Residency Plan and gate in residencyManager.js (the one owner)
- render-frame.stock-hold-removal | SIM | 2h | P1/r0 | Delete run:waveStockHold from the Swarm run (sim stops reading render)
- ui-screens.del-media-dead | SCREENS | 6h | -/r1 | Delete the unreachable clip, replay and theater overlays and the raw-RGB MP4 encoders
- audio-save.save-reg-api | SAVE | 3h | -/r1 | SaveRegistry: one ordered section table replaces the capture and serialize lists

**Wave 3**
- render-frame.adventure-opening-load | RENDER | 4h | P1/r0 | Adventure opening and Continue onto load(); delete the opening plan and admission lane
- engine.ids-monotonic | SIM | 3.5h | -/r0 | Monotonic u32 ids: one allocator, per-family sequence numbers, liveness by slot id
- ui-screens.station-focus-fixes | SCREENS | 3h | -/r1 | undefined
- content.pack-sector-index | ASSETS | 2h | -/r1 | One SECTOR_BY_ID: delete the ~48 private SECTORS row maps
- audio-save.save-reg-restore-table | SAVE | 3h | -/r1 | Restore order generated from the same table

**Wave 4**
- render-frame.draw-guards-delete | RENDER | 4h | P1/r0 | Delete the unready-draw guards and the renderBufferDirect patches
- engine.bodies-ship-rows | SIM | 3.5h | -/r0 | Ships, bosses and stations: pos/vel become views on the transform table
- uiflight.in-action-map | SCREENS | 5h | -/r1 | Data ActionMap and context stack
- audio-save.save-env-v27-sections | SAVE | 3h | -/r1 | Envelope v27: a version per section; v26 saves migrate
- F11-CONTENT-PACK | ASSETS | 3h | -/r1 | Content check: one hand-written schema per kind, Ajv standalone at build, wired into the T0 gate

**Wave 5**
- render-frame.asset-loader-one-retain | RENDER | 4h | P1/r0 | assetLoader: one retain path with roles as an enum
- F9-ONE-BRAIN | SIM | 3h | P3/r0 | F9-ONE-BRAIN: delete the other brains
- uiflight.cl-orrery-layout | SCREENS | 5h | -/r1 | Single cluster layout; hudSkin and speedDial forks deleted
- content.boss-record-schema | ASSETS | 3h | -/r1 | Boss record schema and validator
- F1-SAVE-L1 | SAVE | 2h | -/r1 | F1-SAVE-L1 close-out: registry coverage gate, three hand lists gone

**Wave 6**
- render-frame.program-cache | RENDER | 4h | P1/r0 | ProgramCache: compile the whole table in load via compileAsync
- engine.bodies-hot-readers | SIM | 3.5h | -/r0 | Move the hottest object-shape readers onto the typed arrays
- uiflight.in-rebind | SCREENS | 4h | -/r1 | Rebind capture: device-aware cancel, 5 s timeout, swap, primary and secondary
- F1-SAVE-L2 | SAVE | 3h | -/r1 | F1-SAVE-L2: unload-save home, Electron before-quit, safe-point note
- F11-TEXT-BOOT | ASSETS | 3h | -/r1 | Take the 6.3 MB locale catalogs and the text patchers off the boot path

**Wave 7**
- render-frame.swarm-load | RENDER | 4h | P1/r0 | Swarm LevelLoader: whole cast resident behind the loading screen, Launch never waits
- engine.ids-save-section | SIM | 3h | -/r0 | The freeIds section migration: nextId and the id counters saved as their own section
- ui-screens.style-tokens-lint | SCREENS | 4h | -/r1 | One token root (Deckplate --dp-*), layer order and a style lint; no visual change
- render-frame.cook-lods | ASSETS | 4h | -/r1 | Cook LOD1/LOD2 for crowd bodies and rocks, flat archetype table, texture budgets
- audio-save.save-profile-scope | SAVE | 3h | -/r1 | Profile-scope sections: one profile store written on main

**Wave 8**
- render-frame.render-interface-writers | RENDER | 4h | P1/r0 | Typed state.render interface; outside writers become events
- render-frame.crucible-draft-no-waits | SCREENS | 2h | P1/r0 | Crucible draft and launch never await render promises
- F6-BODIES-IDS | SIM | 2.5h | -/r0 | F6-BODIES-IDS: ship rows, monotonic ids, the freeIds section migration (golden re-record 4)
- content.pack-cook | ASSETS | 3h | -/r1 | The cook: one deterministic, content-hashed pack built at build time
- audio-save.save-chain-fixtures | SAVE | 3h | -/r1 | Migration chain contiguous; fixture ladder; no silent load-as-is

**Wave 9**
- render-frame.precompile-stubs-delete | RENDER | 4h | P1/r0 | Delete hand-written precompile stubs and the dummy catalog
- engine.schedule-reorder | SIM | 3h | -/r0 | The I13 reorder: AI first, flight after abilities, weapons spawn only
- uiflight.sc-scope-host | SCREENS | 4h | -/r1 | Scope: delete the legacy dial and the second census; phone uses the minimap
- content.sector-schema | ASSETS | 3h | -/r1 | Sector record schema from the frontier-pack shape
- audio-save.save-restore-worker-async | SAVE | 3h | -/r1 | Default lane restores through the async path

**Wave 10**
- render-frame.residency-ledgers-collapse | RENDER | 4h | P1/r0 | Collapse the residency ledgers and CPU detach into the one table
- F0-SCHEDULE | SIM | 2.5h | P3/r0 | F0-SCHEDULE: schedule.js with read/write sets and the I13 reorder
- uiflight.ac-captions | SCREENS | 4h | -/r1 | Captions family on notices; one announcer; replayable log
- F11-TEXT | ASSETS | 3h | -/r1 | One names module and one formatter; delete the 14 humanize and 18 commodityName copies
- audio-save.save-settings-owner | SAVE | 3h | -/r1 | One settings owner module

**Wave 11**
- render-frame.partslibrary-throttles | RENDER | 3.5h | P1/r0 | Delete the parts-library upgrade queue admission throttles
- engine.check-sim-production-host | SIM | 3h | -/r0 | check:sim, behaviour-lock and the bench drive the production sim host on production flags
- ui-screens.kit-components-a | SCREENS | 5h | -/r1 | Kit components: Panel, Row, Toggle, Slider, Select, Tabs, List, Keycap, Meter, Badge, Skeleton
- ui-screens.title-recompose-art | ASSETS | 4h | -/r1 | Recompose the title plate and brighten the Adventure postcard
- uiflight.te-hints-save | SAVE | 3h | -/r1 | Hints-seen and competence save section

**Wave 12**
- F3-READINESS | RENDER | 4h | P1/r0 | Readiness capstone: stand-in tiers, ready flags and the sim hold are gone
- meta.scheduler-01 | SIM | 3h | -/r0 | Meta cadences on the one scheduler: work queue and per-tick budget
- uiflight.sc-scope-feed | SCREENS | 4h | -/r1 | Minimap fed by model.contacts; layers split
- content.pack-hash-save | SAVE | 2h | -/r1 | Content hash recorded in saves and in the replay goldens
- render-frame.env-bake-tool | ASSETS | 4h | -/r1 | Per-sector environment cubes and the Foundry probe baked at build

**Wave 13**
- render-frame.visibility-pass | RENDER | 4h | -/r0 | One visibility pass: frustum, shadow-caster flag and LOD tier written into table flags
- F-FACTIONS-DORMANCY | SIM | 4h | P3/r0 | Unseen factions and places cost nothing until visited, then catch up
- ui-screens.run-over-view | SCREENS | 5h | -/r1 | Run Over plate: killer, best moment, build line, Again, shop window
- content.text-id-core | ASSETS | 3h | -/r1 | The id-keyed text layer: text.t(id, params), ICU-lite, id modules next to features
- audio-save.save-import-validation | SAVE | 3h | -/r1 | Untrusted-input validation at the save, run-share-code and ghost boundary

**Wave 14**
- render-frame.bodies-ships-object3d-delete | RENDER | 4h | P2/r0 | Delete the Object3D body path, build queue and persistent submit lanes
- engine.budget-table | SIM | 3h | -/r0 | Per-system budget table from bench-sim-fight --profile; the bench fails on a 25% regression
- ui-screens.shell-descriptors-a | SCREENS | 5h | -/r1 | Surface descriptors and the contract check for the first-hour screens
- render-frame.arena-bake-ship | ASSETS | 3.5h | -/r1 | Ship the baked Foundry light grid; verify its hash at build
- audio-save.save-context-docked | SAVE | 3h | -/r1 | A docked pilot comes back docked

**Wave 15**
- engine.adventure-sim-budget | SIM | 4h | P2/r0 | Adventure sim closing gate: dormant unseen rows on the schedule, budgets.json adventure row, mean <= 8 ms and p95 <= 12 ms
- F4-INSTANCE | RENDER | 3h | P2/r0 | Instance layer is the only draw path; budget table passes
- uiflight.hs-tracker | SCREENS | 4h | -/r1 | Mission tracker as a hud family; objective text extracted
- content.sector-records-fh | ASSETS | 3h | -/r1 | First-hour sectors as records: Helios Prime, Ceres Belt, Pallas Drift
- audio-save.save-crash-injection | SAVE | 3h | -/r1 | Crash-injection tests against the current writers

## Wave index, old vs new
| job | old wave | new wave | new, 2 SIM writers |
|---|---|---|---|
| render-frame.title-dwell-runner | n/a | undefined | 0 |
| F3-READINESS | 179 | 12 | 12 |
| engine.adventure-sim-budget | 186* | 15 | 11 |
| audio-save.save-physics-slice | 1* | 1 | 1 |
| F9-ONE-BRAIN | 218 | 5 | 4 |
| F8-PHYSICS-CONTACT | 274 | 32 | 22 |
| engine.phys-batched-pass | 246 | 19 | 15 |
| F2-GRID | 211 | 23 | 18 |

old = old waves() logic on jobs-merged.json first-hour jobs (* = id absent from merged, old logic run on jobs-v2).

## First-hour hours per lane
| lane | jobs | hours (serial, one writer) | longest dependency chain starting in lane (h) | jobs by rank 0/1/2/3 |
|---|---|---|---|---|
| SIM | 265 | 858 | 37 | 39/220/6/0 |
| RENDER | 112 | 380 | 31.5 | 17/90/5/0 |
| SCREENS | 154 | 643.5 | 33 | 1/149/4/0 |
| AUDIO | 14 | 39 | 8 | 0/0/0/14 |
| ASSETS | 34 | 103.5 | 24 | 2/32/0/0 |
| SAVE | 24 | 65 | 30 | 1/22/1/0 |

Total first-hour work 2089h; longest single dependency chain overall 37h. A lane's serial path is its hours column, since a lane runs one writer.

## Pulled in
0 non-first-hour prerequisites pulled into the first-hour schedule (pulledIn: true): none.

## Lane cap (for the lead's decision, not adopted)
- One writer per lane (adopted): **279** first-hour waves.
- Two file-disjoint SIM writers (hypothetical; movesSim still one per wave, other lanes still one): **168** waves.
