# W2-RENDER-REDS — four render-readiness test files that fail on HEAD are diagnosed and fixed

Seat: Claude builder (render tests; reads render source, edits only the four test files unless a fix below says otherwise). Commit by exact paths when your checks pass. Do not push.

Changes: seven tests in four render-readiness files fail on HEAD 6447ac3890e. The title-warm builder proved that by swapping its own files back:
- `test/authored-admission-no-visible-fallback.test.mjs`
- `test/authored-precompile-residency.test.mjs`
- `test/first-flight-gpu-hold.test.mjs`
- `test/post-opening-pipeline-admission.test.mjs`

These pin how authored ships, rocks and pipelines are admitted before and after the opening. The F3-READINESS rewrite will replace much of that machinery, so its brief needs to know which of these reds are real. After this job each of the seven is one of:
- **green**, because the test was stale or its fake drifted, fixed in the test with today's rule in its message;
- **a named game bug**, with the cause at file:line, left red, and written up for the F3-READINESS brief.

Number: unexplained reds in these four files: 7 → 0.

Budget: 75 minutes.

## How
1. Run the four files through the watchdog:
   `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`, output redirected to a file, then grep `^ℹ (tests|pass|fail)|^✖`.
2. For each red, find the commit that changed the behaviour the test pins. Use `git log --oneline -8 -- <source file>` and read the diffs. Do not use `git log -S`, `-G` or `--all`.
   - Some may come from the optic-cell warm group (OPTIC-LOOK-1) that the global precompile warm now adds.
   - Some may come from a missing `document` in a Node test.
   - Some may come from the asteroid upgrade cohort, the active-job cap at `partsLibrary.js:~8665-8672`, or the opening admission.
3. Classify each red:
   - **STALE_RULE**: the code changed on purpose. Rewrite the assertion with the new rule in its message.
   - **BROKEN_FAKE**: the harness lacks something the real path has. Fix the fake in the test file. Prefer the existing helpers (`test/helpers/fake-dom.mjs`, `fake-dom-markup.mjs`, `mini-dom.mjs`) over new stubs.
   - **GAME_BUG**: the source is wrong. Do NOT edit render source; another builder owns `partsLibrary.js` right now. Leave the test red and write the cause, at file:line, plus the one-paragraph fix in your report.
   - Never weaken an assertion just to make it pass.

## Rules
- Edit only these four test files. The Iron Maw builder is editing `partsLibrary.js`, `modelTruth.js`, `collisionProxyManifests.js`, `ironMawFirebox.js` and the forge; zcode is editing `canvasTextureStore.js`, `main.js`, `saveLoad.js`, `slotStill.js` and `flightFootageCapture.js`.
- `node --check` on each touched file.
- No game boots, no captures, no `ui-bench`.

## Report
Lead with done or not done. Give the commit sha, then one line per red: the test name, its kind, the cause commit or file:line, and the fix applied or the game bug written up.
