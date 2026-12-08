# D-FH2-B1 — BATCH: dead tooling and dead switches deleted

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md. Do not push. No game boots.

Changes: every job below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; `npm run -s check:sim` stays exact.

Budget: 60 minutes.

The jobs below share no file. Build, refute, fix and check each as the protocol says. A job whose refuter still objects after one fix round is reverted and reported, never retried.

## D-T1 bot feel scoreboard (banned by AGENTS.md)

Brief: plans/first-hour/catalog/converge-queue.md (section 3, row D-T1)
Files: delete the whole scripts/converge/ folder (about 19 files) and scripts/ten-minute-card.mjs; delete test/converge-card.test.mjs, converge-moments, converge-review, converge-rule, converge-score (.test.mjs). KEEP src/testing/bots. This also retires packet D-FH2-RUBRIC (it edited scripts/converge/rubric.json); that file goes with the folder.
Checks: `git grep -n "scripts/converge\|ten-minute-card" -- . ":!design" ":!plans" ":!docs"` must show no live reader left (fix package.json or a doc pointer only if it is a live reader); `node --test` on the fast tier list still loads (npm run -s test:fast if it exists, else node --test over test/ with the five deleted)
Replays: exact ((no game file))

## D-T2 orphan benches and handoff notes

Brief: plans/first-hour/catalog/converge-queue.md (section 3, row D-T2)
Files: scripts/bench/webgpu-draw-cost/ (3 files); src/features/breakwaterSpur/handoff/READY.md, src/features/cinderglassJob/handoff/READY.md, src/features/counterweightCircuit/handoff/READY.md; src/perfToolsBootstrap.js line ~54 (the `// ev.key === F3` comment) and the console text at ~96 (find the real path with git ls-files -- "*perfToolsBootstrap*"; skip it and report it if the file is dirty)
Checks: `node --check` on the edited file; `git grep` shows no reader of the deleted paths
Replays: exact

## D-S10c small dead switches and stale comments (clean files only)

Brief: plans/first-hour/catalog/converge-queue.md (section 3, row D-S10)
Files: the tensionDirector.js never-set off switch (~line 19, `settings.gameplay.tensionDirector === false` only if nothing in src sets it: git grep first); behavior.maxLines and the pilotHas rigger_second_line leftovers in src/systems/lineProgression.js (~197) only if the writer side is gone; the LINE_CLASS_BUDGET_MULT duplicate in src/systems/masslineController.js (~311, keep one export, point the other at it); stale comments in src/systems/lagrangeCrucible.js (~108-113, ~233-235) and src/systems/encounterComposer.js (~4); the SF_PROBE6 console.error and the stale comments at ~64-65 in src/systems/travelLanes.js (locate each with git ls-files). SKIP factions.js, tetherGameplay.js, automation.js, laneSimulationService.js and hudAdapter.js: other builders have them dirty.
Checks: src/systems/tensionDirector.js, lineProgression.js, masslineController.js, lagrangeCrucible.js, encounterComposer.js, travelLanes.js (6) plus any test that pins a removed switch; the focused tests for each (git grep -l the file name -- test); `npm run -s check:sim` exact through own-tree
Replays: exact

## fh2-feel-verbs-tk-cast-sound: telekinesis cast gets its own cue

Brief: plans/first-hour/briefs/fh2.feel-verbs.tk-cast-sound.md
Files: src/audio/feelVerbCues.js (new), src/audio/combatVerbCues.js, test/feel-verb-cues-telekinesis.test.mjs (new)
Checks: `node --test test/feel-verb-cues-telekinesis.test.mjs`; the existing audio cue tests (git grep -l combatVerbCues -- test)
Replays: exact ((audio presentation only))

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
Any file not named above. If a named file is dirty with someone else's hunks, edit only your own lines and commit only your own hunks; if you cannot, skip that file and report it.
