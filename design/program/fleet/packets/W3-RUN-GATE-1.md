# W3-RUN-GATE-1 — one live-survival-run gate (waste audit W5)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: The live-survival-run gate exists 8 times (survivalAnnounce.js:209, survivalArena.js:956, survivalDraft.js:176, survivalResults.js:40, survivalRun.js:106, survivalWave.js:146, aftermathWrecks.js:449 liveSurvivalRunFor, combatOutcome.js:45 boolean variant). Add `liveSurvivalRun(state)` and `isLiveSurvivalRun(state)` in src/core/runState.js next to liveSwarmRun, with a per-tick cache in the existing RUN_STATE_TICK_CACHE shape so validateRunStateForTick runs once per (run, tick). Move all 8 callers to the shared ones, delete the 8 private copies. Fan out in-process: read W5 section in .devshots/waste-audit-2026-12-08.md for the exact files and lines, then split the work into disjoint file sets and run them as parallel subagents (at most 6, never two on one file, no game boots in subagents). ONE tester (you, after they finish) runs the checks sequentially so this adds no processes. Other packets run at the same time on other families; a file that is dirty is skipped and reported.

Number: 8 private copies -> 1 definition (git grep proves it); validator calls per tick in a live Swarm run drop from 8 to 1; no behaviour change.

Budget: 60 minutes (the runner stops at 60; commit each finished file group as you go so a stop never strands work).

## Files
src/core/runState.js, the 8 files named above, test/run-state-tick-gate.test.mjs (extend it for the broader gate). Add a grep-style assertion in the test that only runState.js defines the gate.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim` must stay exact: run it through own-tree with your files as --own and compare with the golden at HEAD (hash 5d8d588f..., or whatever the golden at HEAD is when you run). This change moves no behaviour; a moved hash is a bug in your change. Also `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/<packet>`-style replays only if a fast one exists; do not boot the game. Plus node --test on test/run-state-tick-gate.test.mjs and every test that imports a touched survival file (git grep -l), at most 8 files per call.

## Do not touch
src/core/simLaneMain.js, src/systems/input.js, src/render/telekinesisVfx.js, src/render/bloom.js, src/systems/flight*.js, src/core/registry.js, src/runtime/* unless the audit names them for this family and the file is clean. Anything outside this family.
