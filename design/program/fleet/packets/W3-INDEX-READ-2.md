# W3-INDEX-READ-2 — BATCH: finish the entity-index readiness reader in six folder jobs (post-cut; waste audit W4)

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: W3-INDEX-READ-1 timed out at 91 minutes as one 122-file run. Its refactor replaces the inline `__spacefaceEntityIndexV1 ... ready` checks and the nine private entityIndexVersion helpers with imports of entityIndexReady / entityIndexVersion / entityIndexLane from src/core/entityIndexRead.js, which is already at HEAD with test/entity-index-read.test.mjs. The refactor was parked per file in `.devshots/director/park/W3-INDEX-READ-1/sections/<path with / as __>.patch`, and README.md beside it explains the leftovers. This batch splits it into six folder jobs that run in parallel.

Number: `git grep -l __spacefaceEntityIndexV1 -- src` lists only src/core/coreSystem.js and src/core/entityIndexRead.js; the private helpers go from 9 to 0; `npm run -s check:sim:quick` stays exact (no behaviour change).

Budget: 60 minutes.

## Rules for every job
- Re-apply only your job's files. For each file: `git diff --quiet -- <file>` must be clean (otherwise skip it and list it). Then `git apply --unidiff-zero .devshots/director/park/W3-INDEX-READ-1/sections/<file with / as __>.patch`. Never use --index or --3way. If a section no longer applies because the file changed since, make the same edit by hand from the section's hunks. Zero-context hunks can land a line off: read `git diff -U0 -- <file>` and run `node --check <file>` after every file.
- Then finish the leftovers in your files: any inline `__spacefaceEntityIndexV1` check still there, and any private entityIndexVersion-style helper.
- **Same rule, never a different value.** Replace an inline reader with the leaf export that has exactly the same rule. Where a helper's rule differs from the leaf export, build the same rule from leaf calls. Example: src/world/livingWorldViews.js:112 exports entityIndexVersion that returns null unless ready === true, while the leaf's returns the version whenever the marker is present. So it becomes `entityIndexReady(s) ? leafVersion(s) : null`, with the import aliased so the two names cannot be confused. Hot-path files (combat, weapons, fields, bombs, mining, activityRuntime, physics) keep their exact semantics.
- Never edit src/core/entityIndexRead.js or src/core/coreSystem.js; no job owns them. Keep the SF_QUERY_VERIFY=1 assertion in the leaf.
- Builders run no check:sim:quick and no bench. The batch lead runs check:sim:quick once per job, through own-tree with that job's files as --own and through game-lock.

## Job 1 — index-read-systems-a: src/systems a-f
Files: src/systems/aftermathWrecks.js src/systems/aiFireIntent.js src/systems/aiPorts.js src/systems/alienEcology.js src/systems/alphabet.js src/systems/anvilWork.js src/systems/asteroidSites.js src/systems/automation.js src/systems/barkDirector.js src/systems/bombs.js src/systems/capitalBossEncounters.js src/systems/choirReliefBerth.js src/systems/claims.js src/systems/combat.js src/systems/countermeasures.js src/systems/environmentalMachinery.js src/systems/factions.js src/systems/fields.js src/systems/flightV3.js
(flightV3.js: re-apply its section only if clean; otherwise skip it.)

## Job 2 — index-read-systems-b: src/systems g-o
Files: src/systems/heistFacilities.js src/systems/heliosClaimOpening.js src/systems/heroManeuvers.js src/systems/hullBurst.js src/systems/ilexArk.js src/systems/impulseCharges.js src/systems/killReplay.js src/systems/lawSecurity.js src/systems/lootShards.js src/systems/masslineImpacts.js src/systems/mines.js src/systems/mining.js src/systems/missionObjectiveOps.js src/systems/missionStoryOps.js src/systems/momentDetector.js src/systems/npcJobsRuntime.js src/systems/onboarding.js
(momentDetector.js: D-GATE10-FIX-B2 job 5 may also touch it. If the file is dirty, skip it.)

## Job 3 — index-read-systems-c: src/systems p-z and plants
Files: src/systems/planetRuntime.js src/systems/plantEntityViews.js src/systems/plants/pl130TheStamp.js src/systems/plants/pl61Stowaway.js src/systems/plants/pl65LooseContainer.js src/systems/playerFight.js src/systems/precursorMachines.js src/systems/recoveryEncounter.js src/systems/salvage.js src/systems/salvageActions.js src/systems/scanner.js src/systems/scavengerOccupationSwitch.js src/systems/survivalArena.js src/systems/survivorPod.js src/systems/swarmArena.js src/systems/swarmCoverSeek.js src/systems/tacticalAI.js src/systems/terrainAnchors.js src/systems/tetherGameplay.js src/systems/theBolus.js src/systems/traffic.js src/systems/trafficEscortOps.js src/systems/volatileExposure.js src/systems/weapons.js src/systems/wingmen.js src/systems/world.js src/systems/worldSiteRuntime.js
(survivalArena.js also has a mixed import to finish; see README.md.)

## Job 4 — index-read-present: render, ui, audio
Files: src/audio/audioSystem.js src/audio/bombAudio.js src/render/bolusView.js src/render/bombPresentation.js src/render/cameraDirector.js src/render/cameraFraming.js src/render/ceresJobActionVfx.js src/render/forceLanguage/flowEnvironment.js src/render/renderer.js src/render/shipPitchPresentation.js src/render/tabletopPolicy.js src/render/vfx.js src/render/vfx/npcJobSignatureMethods.js src/render/vfx/vfxWakeRegistry.js src/render/weapons/presenter.js src/ui/contactCensus.js src/ui/fieldBuild/fieldBuildMode.js src/ui/galaxyMap.js src/ui/hud.js src/ui/hudAttention.js src/ui/powerRail.js src/ui/radar.js src/ui/threatHalo.js
(renderer.js: `const st = owner.state;` must stay above `const entityIndex = st.entityIndex;`. Use .devshots/director/park/W3-INDEX-READ-1/fixrenderer.mjs if the hunk lands a line off. hud.js is usually dirty: skip it if so.)

## Job 5 — index-read-world-combat: world, combat, missions, features
Files: src/combat/industrialBeam.js src/combat/kernel.js src/combat/lineOfSight.js src/combat/physicalEffects.js src/combat/projectileFlight.js src/combat/statuses.js src/combat/stuntFlightEvidence.js src/combat/stuntWitnesses.js src/features/industrialDisasters/workerAdapter.js src/missions/compostRoute.js src/missions/corridorOpeningReadModel.js src/world/activityRuntime.js src/world/anvilSpillRecovery.js src/world/asteroidField.js src/world/cutIntakeCourtesy.js src/world/farActorTable.js src/world/livingWorldViews.js src/world/tethysTallyResidency.js src/world/worldRecords.js
(livingWorldViews.js: see the same-rule example above. Its exported entityIndexVersion keeps its name and rule for its importers.)

## Job 6 — index-read-core-ai-data: ai, core (not the leaf), data, runtime
Files: src/ai/adventureSenses.js src/ai/engagementAuthority.js src/ai/fodderCohort.js src/ai/npcBombMirror.js src/ai/npcFieldDeploy.js src/ai/pack/packBrain.js src/ai/specialistCounterplay.js src/core/entityQuery.js src/core/fields/fieldStepAccelerator.js src/core/physics.js src/core/spatialQuery.js src/data/arsenalPresentation.js src/data/contactHail.js src/data/powerPreview.js src/data/rheaShiftBroadcast.js src/data/stationBubbles.js src/runtime/laneSimulationService.js
(physics.js is a hot path: exact semantics. Never touch src/core/simLaneMain.js or src/core/registry.js.)

## Checks (batch lead, one at a time)
For each job that survives its refuter:
- `node --check` every touched file;
- `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<job files> -- npm run -s check:sim:quick`, which must stay exact;
- `node --import ./scripts/test-kit/register.mjs --test test/entity-index-read.test.mjs` plus up to 7 tests that import that job's hot-path files (`git grep -l <basename> -- test`), with SF_QUERY_VERIFY=1 set.

When all six are done, `git grep -l __spacefaceEntityIndexV1 -- src` and the receipt say which files are left and why.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, skip it and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some src files are CRLF. Patch only from the parked sections or by hand-copying their hunks; never retype whole files. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Stage exact paths and commit with `git commit -m "<msg> [fh2:<job id>]" -- <paths>`.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/core/entityIndexRead.js, src/core/coreSystem.js, src/core/simLaneMain.js, src/systems/input.js, src/render/telekinesisVfx.js, src/render/bloom.js, src/systems/flight.js, src/core/registry.js, and anything outside each job's files.


## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
