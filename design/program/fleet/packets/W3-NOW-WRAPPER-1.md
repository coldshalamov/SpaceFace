# W3-NOW-WRAPPER-1 — one wall-clock now() wrapper (waste audit W14)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: 25 exact copies of the `performance.now() ?? Date.now()` wrapper in non-sim code (9x taskNow/nowMs: compilePresentSlice.js:431, poseAgeRecorder.js:67, comms.js:1016, deepSkyPlates.js:373 ...; 7x defaultNow: frameTaskScheduler.js:22, titleDwellRunner.js:28, assetLoader.js:36, bloom.js:1763, residencyManager.js:439 ...; 6x defaultNow: errorBoundary.js:105, frameTruth.js:87, hitchRecorder.js:22, perfRuntime.js:61, simLaneMain.js:415, main.js:1845; 3x: renderUpdatePhase.js:284, uiStage.js:1506, stuntCallout.js:302). Create the leaf src/core/wallNow.js (no imports) exporting wallNowMs(); make src/core/clock.js re-export nowMs = wallNowMs (invariant I3: one now() lives in clock.js); replace all 25 copies; delete them. Run the exact-body scan yourself to get the full list (git grep for the typeof performance guard). Sim code (src/core src/systems src/sim src/ai src/combat deterministic paths) is untouched: it uses state.simTime. A copy that sits in a sim-path file is left and listed in the receipt. Worker realms may import the leaf safely. Fan out in-process: read W14 section in .devshots/waste-audit-2026-12-08.md for the exact files and lines, then split the work into disjoint file sets and run them as parallel subagents (at most 6, never two on one file, no game boots in subagents). ONE tester (you, after they finish) runs the checks sequentially so this adds no processes. Other packets run at the same time on other families; a file that is dirty is skipped and reported.

Number: 25 wrapper copies -> 1 (the existing raw-clock lint ratchet counts one helper); no behaviour change.

Budget: 60 minutes.

## Files
src/core/wallNow.js (new), src/core/clock.js, and the files holding a copy. src/core/simLaneMain.js and src/render/bloom.js: only the wrapper line, and only if the file is clean (git diff --quiet).

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim` must stay exact: run it through own-tree with your files as --own and compare with the golden at HEAD (hash 5d8d588f..., or whatever the golden at HEAD is when you run). This change moves no behaviour; a moved hash is a bug in your change. Also `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/<packet>`-style replays only if a fast one exists; do not boot the game. node --test test/one-frame-loop.test.mjs and the raw-clock lint test (git grep -l "raw-clock\|rawClock" -- test scripts), plus tests of touched files, at most 8 per call.

## Do not touch
Any simulation-path logic; only the wrapper helper line and its call sites.
