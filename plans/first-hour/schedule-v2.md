# Schedule v2 (reorder.mjs)

933 jobs left (53 landed and dropped: gameplay.del-ai-test-hooks 66a61bc900d, gameplay.del-bench-setters fbb59d9266b 0729a25875d, gameplay.del-dead-combat c53db09a61a,671f29afca3,9081e0a7bba,04456c9a17d, gameplay.del-tether-legacy b44150eabb2, gameplay.del-feel-zombie 324586fe565, uiflight.cut-cargo-hold bdea0a951ad, ui-screens.hide-dev-surfaces dca2cd2c6d4 5d01882aabf d79d856d172 b541ac78a07 df269f195cd 9378be0b1fb, audio-save.save-autosave-constants 196d6ec399b, audio-save.build-electron-fuses 3466f50c2f2, audio-save.build-update-gate ac0729962ad, gameplay.weapon-identity-data f50b2bf325b, uiflight.hud-binder 0cc7b88842f, uiflight.in-text-entry 9d38ddd1606, ui-screens.style-tokens-lint b2da648b65a, ui-screens.focus-walker c92c7e3f656, ui-screens.settings-first-hour-fixes 47fbab65e31, audio-save.save-keys-one d0866d24222, engine.del-dead-modules e3c2317ba4c, meta.del-economy-scaffold-01 0e486f6c045, rc.del-looks-dead a899c493b6b 9bd0647ccf4 7ec9d8670ba b51ce81e275, ui-screens.del-dead-maps 5d02ff0b937, audio-save.save-continue-nowait 75900b19646, engine.three-resolve-hook 4ecfd399b5b, engine.del-probe-scaffolding 2080191b995, uiflight.cut-travel-tape c9684604764, gameplay.boss-record 68e8916c34a, uiflight.layout-slot-table af042d27830 (superseded: the declared slot table was replaced by the hudGeometry cache owner and hudSlots.js deleted), meta.del-dead-misc-01 7302390f267 99e0cf623ad c27708787ed f35efd60218, ui-screens.kit-components-a b1f01f4ec79 3bb8373d721 c0b63681551, uiflight.cut-hud-dead-paths 262a8b41770 af042d27830, ui-screens.footage-hook-null 7ef432a90b5, uiflight.cut-fortify-legacy-swarm bef5f0f0810, uiflight.layout-hud-geometry e536968bbad f173c4f2834 af042d27830 cb24c2ca231, F3-MANIFEST ea4e5a5a28a 1339233aa72 a8dbebd73f4 fc4bb29886f 1a8186a4191 3ce11646336 a182650e93e c7e926eb423, content.purge-frontier-dead 32985ae75a3 306de225ce6 67f6f991a49 dea6bfb2e4d, render-frame.program-trace-freeze 1cb01e12573,7f8cb0d7e1c, render-frame.asset-index-build 744bcf0bb49, content.pack-enemy-accessor 453a3d72c08,7a60ddf7e98,cffe1bdd807,929bcf5ed3d,06a4e20fba4, render-frame.load-session a104902dc8a, render-frame.residency-plan-core 5a3862d5338 be919a92062 819020d8f0b 6ecfe7db2f5 5a447e455e0 ccb35094e84, render-frame.swarm-load 58fca82208f, render-frame.stock-hold-removal c5f2ade3d9a, render-frame.startup-ceilings-delete 6739942fcd3 9b092b469c5 6091d07b764 a85e9a1eed9 7ad44953fa6, render-frame.jump-sector-load 52d0af1e441,db58e3448cc,e6ba7994511,8efc0ebe4e9,856515dbc3a,527991c4a99, render-frame.foundry-light-splat 8108bfca2af 6ebf5d9e676 381ab2b3dc8, render-frame.title-dwell-runner c147d9fb743 69e7ed635ce f0e76d884e8 3322ac838ba, gameplay.powers-bends-live e7177e5e278, engine.adventure-sim-early 13d7830c34b,1cae9a790e9,938afa5967f,d9f6db389ac,ba044ca63d2, meta.law-one-ladder ffe522bde05 (merge of lane 2 PR #1327, bc60494e276), content.boss-iron-maw-clock abdb7927685 (merge of lane 1 PR #1326), engine.dev-flag-build-time aa0c8fd1e95, content.pack-derived-tables f28e116d4d2 7c987e43d02 3adbf16930f b24a9ad7e17 e8f22eebeea, ui-screens.station-focus-fixes 3db8d97de69 e7083c89cd6 2f5898f001b e34d3bd8306 f685b8a48b6 8a2bbc45d77); building now: gameplay.del-dead-swarm, gameplay.del-camera-husk, uiflight.style-floor-ratchet, audio-save.aud-voice-pools, meta.del-latches-01, ui-screens.del-media-dead, gameplay.throw-physical, engine.clock-fixedstep, uiflight.fix-disruption-once, engine.flags-sim-core-ai, content.swarm-harness-move, audio-save.save-physics-slice, engine.boot-chunk-split, content.swarm-course-shape-check, gameplay.calm-contact-one-rule, content.pack-sector-index, ui-screens.station-chip-contrast; first hour 601 (601 marked + 0 pulled in), EXT 332. Ranks 0/1/2/3: 140/438/9/14. First-hour waves: **282**; EXT waves: 146.
Rules: one job per lane per wave, one movesSim per wave (112 movesSim jobs, so at least that many waves), files normalised (notes stripped, globs expanded against git ls-files, directory = everything under it). Rank 3 (AUDIO / 'last') is held until every rank 0-2 job is scheduled unless a rank 0-2 job needs it. Ignored external packet deps (landed/building): W1-HUD-FLOOR, ui-screens.hide-dev-surfaces, gameplay.del-feel-zombie, uiflight.cut-cargo-hold, W1-LAW-ONE-STORY, ui-screens.settings-first-hour-fixes, uiflight.in-text-entry, uiflight.hud-binder, rc.del-looks-dead, gameplay.boss-record, gameplay.del-dead-combat, gameplay.weapon-identity-data, ui-screens.del-dead-maps, audio-save.build-electron-fuses, uiflight.layout-slot-table, engine.del-probe-scaffolding, engine.del-dead-modules, ui-screens.footage-hook-null, engine.three-resolve-hook, ui-screens.kit-components-a, uiflight.cut-fortify-legacy-swarm, uiflight.layout-hud-geometry, W2-SHORT-HUD, audio-save.save-continue-nowait, gameplay.del-ai-test-hooks, W1-OPENING-GRACE, F3-MANIFEST, content.pack-enemy-accessor, content.purge-frontier-dead, W2-MAW-FEED, W1-BOSS-ACTOR, render-frame.program-trace-freeze, render-frame.asset-index-build, W2-FOCUS-LADDER, render-frame.load-session, render-frame.swarm-load, render-frame.title-dwell-runner, audio-save.build-update-gate, render-frame.startup-ceilings-delete, render-frame.jump-sector-load, render-frame.stock-hold-removal, render-frame.residency-plan-core, engine.adventure-sim-early, audio-save.save-autosave-constants, render-frame.foundry-light-splat, content.pack-derived-tables, ui-screens.station-focus-fixes.

## First 15 waves
**Wave 1**
- engine.clock-fixedstep | SIM | 3h | -/r0 | Extract the pure FixedStepClock from the worker, pinned to its current arithmetic
- engine.boot-chunk-split | ASSETS | 4h | P1/r0 | Boot chunk split: the title chunk imports no game graph, bootRingWorker deleted, the I1 worker allowlist enforced
- audio-save.save-physics-slice | SAVE | 4h | P2/r0 | Autosave physics export in slices: worst blocking slice <= 4 ms, no warm-ups
- uiflight.style-floor-ratchet | SCREENS | 3h | P2/r0 | Text floor ratchet on every flight HUD skin
- gameplay.del-camera-husk | RENDER | 2.5h | -/r0 | Delete the dead camera shake husk and refused emitters

**Wave 2**
- gameplay.calm-contact-one-rule | SIM | 2h | P1/r0 | In Swarm, bumps the player did not cause do no hull damage
- ui-screens.station-chip-contrast | SCREENS | 1h | P2/r0 | Every station filter chip shows its focus ring; the More cue never covers a card
- render-frame.asset-loader-one-retain | RENDER | 4h | P1/r0 | assetLoader: one retain path with roles as an enum
- ui-screens.title-recompose-art | ASSETS | 4h | P3/r0 | Recompose the title plate and brighten the Adventure postcard
- audio-save.save-reg-api | SAVE | 3h | -/r1 | SaveRegistry: one ordered section table replaces the capture and serialize lists

**Wave 3**
- content.swarm-course-shape-check | SIM | 1.5h | P1/r0 | Extend test/swarm-course-cast.test.mjs (do not add a parallel file) with a pure data check, no sim, no boot...
- render-frame.program-cache | RENDER | 4h | P1/r0 | ProgramCache: compile the whole table in load via compileAsync
- render-frame.crucible-draft-no-waits | SCREENS | 2h | P1/r0 | Crucible draft and launch never await render promises
- content.swarm-floor-economy | ASSETS | 2h | P2/r0 | Foundry floor guns and freight inside the fight ring
- audio-save.save-reg-restore-table | SAVE | 3h | -/r1 | Restore order generated from the same table

**Wave 4**
- render-frame.adventure-opening-load | RENDER | 4h | P1/r0 | Adventure opening and Continue onto load(); delete the opening plan and admission lane
- content.dir-ledger-classes | SIM | 3h | -/r0 | spawnBudget becomes the real population ledger: classes, rings, one ceiling
- uiflight.lh-preview-pure | SCREENS | 3h | -/r0 | Line acquisition preview becomes pure
- rc.foundry-deck-art | ASSETS | 4h | P3/r0 | Author the Foundry deck as a real surface, one shared KTX2 PBR set (albedo ETC1S, normal UASTC, ORM ETC1S),...
- audio-save.save-env-v27-sections | SAVE | 3h | -/r1 | Envelope v27: a version per section; v26 saves migrate

**Wave 5**
- render-frame.draw-guards-delete | RENDER | 4h | P1/r0 | Delete the unready-draw guards and the renderBufferDirect patches
- uiflight.lh-model-split | SCREENS | 4h | -/r0 | Line glass: model split out
- content.swarm-mode-split | SIM | 3h | -/r0 | Split swarmMode.js into waveCurve, roster and course
- rc.foundry-kit-art | ASSETS | 3h | P3/r0 | Foundry set pieces: bevelled, AO-baked billet stack, press column, gatehouse arch, smelter bank, hazard bumper
- F1-SAVE-L1 | SAVE | 2h | -/r1 | F1-SAVE-L1 close-out: registry coverage gate, three hand lists gone

**Wave 6**
- render-frame.render-interface-writers | RENDER | 4h | P1/r0 | Typed state.render interface; outside writers become events
- gameplay.intercept-one | SIM | 2h | -/r0 | One lead and intercept solver
- ui-screens.ds-bench-audit | SCREENS | 3.5h | P2/r0 | Add a seconds-long no-boot report mode `node scripts/ui-bench.mjs --audit` (npm run check:ui-audit), also p...
- content.pack-sector-index | ASSETS | 2h | -/r1 | One SECTOR_BY_ID: delete the ~48 private SECTORS row maps
- F1-SAVE-L2 | SAVE | 3h | -/r1 | F1-SAVE-L2: unload-save home, Electron before-quit, safe-point note

**Wave 7**
- render-frame.partslibrary-throttles | RENDER | 3.5h | P1/r0 | Delete the parts-library upgrade queue admission throttles
- gameplay.rope-aim-latch | SIM | 3h | P1/r0 | Latch the thing the player points at
- content.copy-first-hour-lines | SCREENS | 2h | P2/r0 | The missing player lines: sentence-case HUD alerts, graphics preset and frame-cap descriptions, web refusal pages
- F11-CONTENT-PACK | ASSETS | 3h | -/r1 | Content check: one hand-written schema per kind, Ajv standalone at build, wired into the T0 gate
- audio-save.save-chain-fixtures | SAVE | 3h | -/r1 | Migration chain contiguous; fixture ladder; no silent load-as-is

**Wave 8**
- render-frame.precompile-stubs-delete | RENDER | 4h | P1/r0 | Delete hand-written precompile stubs and the dummy catalog
- gameplay.swarm-ruleset | SIM | 3h | -/r0 | RulesetDef table for Swarm
- ui-screens.journal-strip | SCREENS | 3h | -/r0 | Persistent journal strip (objective and next step) on concourse, pause and chart
- content.boss-record-schema | ASSETS | 3h | -/r1 | Boss record schema and validator
- audio-save.save-profile-scope | SAVE | 3h | -/r1 | Profile-scope sections: one profile store written on main

**Wave 9**
- render-frame.residency-ledgers-collapse | RENDER | 4h | P1/r0 | Collapse the residency ledgers and CPU detach into the one table
- gameplay.swarm-wave-ledger | SIM | 3h | P1/r0 | WaveDirector cohort ledger and one owed queue
- ui-screens.station-first-hour-concourse | SCREENS | 7h | P2/r0 | Concourse first hour: one next step, four doors, departure law check
- F11-TEXT-BOOT | ASSETS | 3h | -/r1 | Take the 6.3 MB locale catalogs and the text patchers off the boot path
- audio-save.save-restore-worker-async | SAVE | 3h | -/r1 | Default lane restores through the async path

**Wave 10**
- content.onb-dom-out | SIM | 3h | -/r0 | The DOM leaves src/systems/onboarding.js; check:arch bans document and window there (part of F-ONBOARDING)
- F3-READINESS | RENDER | 4h | P1/r0 | Readiness capstone: stand-in tiers, ready flags and the sim hold are gone
- uiflight.cl-orrery-layout | SCREENS | 5h | -/r0 | Single cluster layout; hudSkin and speedDial forks deleted
- render-frame.cook-lods | ASSETS | 4h | -/r1 | Cook LOD1/LOD2 for crowd bodies and rocks, flat archetype table, texture budgets
- audio-save.save-settings-owner | SAVE | 3h | -/r1 | One settings owner module

**Wave 11**
- content.dir-request-api | SIM | 3h | -/r0 | director.request: spawners ask, the director admits
- uiflight.ac-captions | SCREENS | 4h | -/r0 | Captions family on notices; one announcer; replayable log
- render-frame.visibility-pass | RENDER | 4h | -/r0 | One visibility pass: frustum, shadow-caster flag and LOD tier written into table flags
- content.pack-cook | ASSETS | 3h | -/r1 | The cook: one deterministic, content-hashed pack built at build time
- uiflight.te-hints-save | SAVE | 3h | -/r1 | Hints-seen and competence save section

**Wave 12**
- F-ONBOARDING | SIM | 3h | -/r0 | F-ONBOARDING: the first-hour beats as tracked data (Swarm S0-S11, Adventure A0-A10)
- render-frame.exposure-one-writer | RENDER | 3h | P3/r0 | Exposure has one writer
- ui-screens.del-media-dead | SCREENS | 6h | -/r1 | Delete the unreachable clip, replay and theater overlays and the raw-RGB MP4 encoders
- content.sector-schema | ASSETS | 3h | -/r1 | Sector record schema from the frontier-pack shape
- content.pack-hash-save | SAVE | 2h | -/r1 | Content hash recorded in saves and in the replay goldens

**Wave 13**
- content.dir-swarm-provider | SIM | 3h | -/r0 | Swarm round director: one planner, authored envelope for rounds 1 to 30
- render-frame.material-ratchet | RENDER | 3h | -/r0 | Ratchet: no new Mesh*Material or onBeforeCompile outside the library
- uiflight.fix-disruption-once | SCREENS | 2h | -/r1 | Shield-collapse glitch fires once, from the sim brokeShield event
- F11-TEXT | ASSETS | 3h | -/r1 | One names module and one formatter; delete the 14 humanize and 18 commodityName copies
- audio-save.save-import-validation | SAVE | 3h | -/r1 | Untrusted-input validation at the save, run-share-code and ghost boundary

**Wave 14**
- content.onb-beats-data | SIM | 3h | -/r0 | The first-hour beats as tracked data, and a test that walks every trigger
- F3-SHADERS | RENDER | 4h | P3/r0 | Hull families onto shared models with per-instance attributes; delete clone sites
- uiflight.in-action-map | SCREENS | 5h | -/r1 | Data ActionMap and context stack
- render-frame.env-bake-tool | ASSETS | 4h | -/r1 | Per-sector environment cubes and the Foundry probe baked at build
- audio-save.save-context-docked | SAVE | 3h | -/r1 | A docked pilot comes back docked

**Wave 15**
- content.swarm-rounds-1-5 | SIM | 3h | P1/r0 | Rounds 1 to 5 each spotlight one verb
- rc.look-table-a | RENDER | 3h | -/r0 | LookTable as data: one row per body kind, the dispatcher reads it
- uiflight.in-rebind | SCREENS | 4h | -/r1 | Rebind capture: device-aware cancel, 5 s timeout, swap, primary and secondary
- content.text-id-core | ASSETS | 3h | -/r1 | The id-keyed text layer: text.t(id, params), ICU-lite, id modules next to features
- audio-save.save-crash-injection | SAVE | 3h | -/r1 | Crash-injection tests against the current writers

## Wave index, old vs new
| job | old wave | new wave | new, 2 SIM writers |
|---|---|---|---|
| render-frame.title-dwell-runner | n/a | undefined | 0 |
| F3-READINESS | 179 | 10 | 10 |
| engine.adventure-sim-budget | 256* | 64 | 42 |
| audio-save.save-physics-slice | 1* | 1 | 1 |
| F9-ONE-BRAIN | 218 | 55 | 38 |
| F8-PHYSICS-CONTACT | 274 | 88 | 53 |
| engine.phys-batched-pass | 246 | 25 | 18 |
| F2-GRID | 211 | 74 | 19 |

old = old waves() logic on jobs-merged.json first-hour jobs (* = id absent from merged, old logic run on jobs-v2).

## First-hour hours per lane
| lane | jobs | hours (serial, one writer) | longest dependency chain starting in lane (h) | jobs by rank 0/1/2/3 |
|---|---|---|---|---|
| SIM | 268 | 865.5 | 62.5 | 88/178/2/0 |
| RENDER | 108 | 363 | 31.5 | 27/77/4/0 |
| SCREENS | 152 | 631 | 33 | 17/133/2/0 |
| AUDIO | 14 | 39 | 8 | 0/0/0/14 |
| ASSETS | 35 | 106.5 | 24 | 7/28/0/0 |
| SAVE | 24 | 65 | 30 | 1/22/1/0 |

Total first-hour work 2070h; longest single dependency chain overall 62.5h. A lane's serial path is its hours column, since a lane runs one writer.

## Pulled in
0 non-first-hour prerequisites pulled into the first-hour schedule (pulledIn: true): none.

## Lane cap (for the lead's decision, not adopted)
- One writer per lane (adopted): **282** first-hour waves.
- Two file-disjoint SIM writers (hypothetical; movesSim still one per wave, other lanes still one): **166** waves.
