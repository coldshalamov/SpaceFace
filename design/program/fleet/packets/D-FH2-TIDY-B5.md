# D-FH2-TIDY-B5 — BATCH: an unfinished vfx test, a dead sale block, the Run Over reading guard, two test reds and a stale comment

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md. Do not push. No game boots.
Checklist row: gate 15 (.devshots/director/gates/gate15.md), the D-GATE9-FIX-B1 run that timed out at 60 min with job 5 unfinished, and the seat-ledger follow-ups of 12-08 (.devshots/codex/deep-review/seat-ledger.md "Best next job kinds").

Changes: every job below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; `npm run -s check:sim` stays exact (sha256 5d8d588f...); each job's named tests pass at HEAD plus the batch.

Budget: 60 minutes. Commit each job as soon as it is green; do not hold finished jobs for the others.

## Job 1 — tidy5-vfx-tests: vfx tests read the lean pool (finish D-GATE9-FIX-B1 job 5)
Files: test/vfx-priority-admission.test.mjs, plus the other vfx test files that are red at HEAD for the same reason (find them: the lean-effects flip, commit 843ad91893c)
- test/vfx-priority-admission.test.mjs already holds the timed-out run's unfinished edit (it is dirty). Read `git diff -- test/vfx-priority-admission.test.mjs` first: finish it if it is on the right track, otherwise replace it.
- The lean-effects flip left about 5 of 13 tests red. Change the live-count and spawn assertions to read the lean pool: system._leanEffects.liveCount('shard'|'streak'|'puff') and _leanEffects.stats.spawns. Delete tests of legacy-only mechanics (packed slots, for example) with the reason in the commit message.
- Tests only. Never edit src.
Checks: those test files through own-tree, all green.

## Job 2 — tidy5-dead-sale-block: delete the weapon-level sale block that can never run
Files: src/systems/survivalDraft.js
- A weapon-level sale block sits behind a hardcoded `false` (about line 106 and lines 1461-1487). Delete the dead branch and anything only it uses. Behaviour does not change.
- The file usually carries another agent's uncommitted lines. Commit only your hunks with scripts/fleet/own-commit.sh (PROTOCOL.md rule 2).
Checks: `node --check`; test/swarm-ranked-cards.test.mjs and up to 5 other tests that import survivalDraft.js (`git grep -l survivalDraft -- test`) through own-tree; check:sim through game-lock, exact.

## Job 3 — tidy5-runover-guard: the Run Over reading plate keeps the long guard, and a test pins the split
Files: src/ui/screens/crucible.js, test/crucible-results.test.mjs
- 1e6a41a4727 gives the win, retired and cashed-out plates a 700 ms mash guard and the defeat plate 280 ms, because a death is announced after a 1.2 s explosion hold. The 'Reading the run back' plate (crucible.js ~4596) is always stamped 'defeat', so it gets 280 ms. It is never the after-explosion beat: give it the cold (700 ms) guard.
- Add one test: mount a 'win' (or 'retired') plate, set _runOverOpenedAt to now minus 400 ms, fire Enter, and assert no game:new. Then a defeat plate at now minus 400 ms: Enter goes through.
- crucible.js is often dirty: commit only your hunks with own-commit.sh.
Checks: test/crucible-results.test.mjs and test/runover-action-layout.test.mjs through own-tree.

## Job 4 — tidy5-hud-slice-test: a Swarm HUD test reads past its own block
Files: test/pq-210-05-*-hud.test.mjs (the single file that matches)
- Its test 'swarm does not restyle the flight HUD into CSS cards' (~line 27) takes everything in styles/crucible.css after the first '.sf-swarm-flight' and asserts there is no border-radius. That slice now runs into the Swarm bench and refit section, which uses border-radius on purpose. End the slice at the next section marker (a `/* ====` comment or the next top-level block), so it checks only the flight-HUD rules.
- Tests only.
Checks: that file through own-tree.

## Job 5 — tidy5-lesson-choice-red: the opening lesson test expects the old hull name
Files: test/crucible-opening-lesson-choice.test.mjs, plus src only under the rule below
- At HEAD, its 'one-enemy start' case fails because the hull name reads 'Hitch', where the test expects 'Hornet'.
- Find the commit that changed it: `git log -8 --format='%h %s' -- <the data file that names that hull>`. Never search history with -S, -G or --all.
- If the rename was on purpose, rewrite the test to the new name and name the commit.
- If the opening fight now shows the wrong ship (a regression), fix the src in 10 lines or fewer, and only if the file is clean.
Checks: that file through own-tree, plus check:sim through game-lock if src changed.

## Job 6 — tidy5-lean-comment: one stale comment
Files: src/render/leanDrawProof.js
- Line ~48 still says 'Track C default. The cutover step flips this; SF_RENDER_PATH=lean|legacy forces either way.' The lean passes are the default now. Reword it to match src/ui/hudLeanInputs.js: 'Lean is the default. SF_RENDER_PATH=legacy (or SF_LEAN_PASSES=legacy) forces the old pass path.' Comment only.
Checks: `node --check src/render/leanDrawProof.js`; `git diff --stat` shows one file, two lines or fewer.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use own-commit.sh (PROTOCOL.md rule 2) or skip it and list it in the receipt. Job 1's file is the exception: it is dirty on purpose. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Stage exact paths and commit with `git commit -m "<msg> [fh2:<job id>]" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/core/wholeSimBrowserWorker.js, src/core/simLaneMain.js, scripts/test-kit/leanWorkerHarness.mjs, src/core/leanTurnPublish.js, test/r2-d214-gamepad-lane.test.mjs, test/line-hold-release-throws-worker.test.mjs (a Sonnet builder owns those), src/ui/hud.js, and anything outside each job's files.
