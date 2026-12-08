# W2-DEAD-DELETES-1 — delete the code nothing reaches (owner's waste audit #2, the parts that cannot touch the player)

Seat: deepseek. Build it with your parallel subagents, one per finding below (they touch disjoint files). Commit by exact paths,
one commit per finding. Do not push. No game boots.
Checklist row: none directly; this is the owner's 12-07 waste program (plans/first-hour/README.md owner rows 34-37, 42).

READ FIRST: .devshots/waste-audit-3-2026-12-07.md (findings W2-F3, F4, F10, F12, F13, with file:line).

Changes: (each is code that no player route reaches; verify that yourself before deleting anything):
- W2-F3: delete src/ui/effects/gaugeSettle.js, src/testing/powersScenario.js, src/sports/kineticLeague/workerEntry.js.
- W2-F4: delete src/ui/commandDeckRefit.js, src/ui/orrery/flightInstruments.js, src/ui/orrery/flightPreview.js; re-point
  test/orbital-presentation.test.mjs (and any other test or type-floor check that imports them) at the live
  src/ui/views/flightInstruments.js, or delete the assertions that only pinned the dead skins.
- W2-F10: delete src/data/intentGlyphs.js + scripts/check-intent-glyphs.mjs (and its package.json script entry, if any);
  delete src/combat/masslineOrbitTelemetry.js and its test-only users; delete runGamepadIdlePollMicrobench
  (src/systems/gamepad.js ~2085), getKilnbackBindScanLatchForBench (kilnback.js), getMothlightBindScanLatchForBench (mothlight.js)
  and any bench script that only calls them; move scripts/check-m3-starter-builds.mjs's assertions onto src/data/newGameDefaults.js
  (what the game boots) and delete src/data/starterBuilds.js.
- W2-F12: delete the 21 alias lines `export const plXXX...Plant = plXXX...;` in src/systems/plants/pl333..pl353.
- W2-F13: delete src/ai/index.js, src/ai/counterplay/index.js, src/matter/reactive/index.js, src/data/reactiveMatter/index.js,
  src/response/mercyService/index.js.
PROOF BEFORE EACH DELETE: `git grep -n -w <symbol or file basename without .js> -- src test tests scripts tools electron index.html *.html`
must show nothing outside the thing being deleted (and its own test). Dynamic imports count: also search the file path string.
src/ui/gameGraphModules.js and src/render/runtimeWorkers.js list streamed/worker modules: anything named there is LIVE. If any
reference turns up, skip that item and list it.

Number: files and exported symbols deleted (count), with zero new reds; `npm run -s check:sim` hash unchanged
(5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb).

Budget: 90 minutes.

## Files
Only the files named above, their own tests, and check scripts that reference them. BEFORE editing any file:
`git diff --quiet -- <file>`; if it fails another agent has uncommitted work there: SKIP it and list it. Never touch
src/systems/flight*.js, heroManeuvers.js, src/core/registry.js, src/runtime/*, src/render/loadSession.js,
src/render/hitchClassifier.js, src/ui/loadingPresenter.js, src/ui/screens/mainMenu.js, src/save/*. Preserve line endings
(`file <path>` before and after).

## Check
Many writers, ONE tester: subagents check only `node --check` on edited files and the edited file's own test (<= 4 files per call)
through `node scripts/test-kit/own-tree.mjs --own=<their files> -- node --import ./scripts/test-kit/register.mjs --test <tests>`.
At the end, ONE run: `node scripts/test-kit/own-tree.mjs --own=<all your files> -- npm run -s check:sim`. A moved hash means a
deletion was not dead: find it (re-run without each finding's files) and revert that finding's commit by path.

## Do not touch
Anything else. W2-F11 (src/data catalog symbols) is held: authored tables are product calls for the regression pass.
