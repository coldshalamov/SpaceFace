# D-FH2-TIDY-B4 — BATCH: a pad cancel red, stale weekly tests, harness cargo writes, a Gauntlet pick count, and two doc rows

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md. Do not push. No game boots.
Checklist row: seat-receipt review 12-08 05:10 follow-ups (.devshots/codex/deep-review/seat-ledger.md) and gate 12 (.devshots/director/gates/gate12.md).

Changes: every job below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; `npm run -s check:sim:quick` stays exact; test/swarm-armory-cancel.test.mjs and the three weekly/daily tests pass at HEAD plus the batch.

Budget: 60 minutes.

## Job 1 — tidy-armory-pad-cancel: the Swarm armory's pad cancel
Files: test/swarm-armory-cancel.test.mjs, plus src only under the rule below
- Red at HEAD with no other edits: 'pad cancellation shares the guard, ignores another screen and unbinds on hide'. The rest of the file passes (4 of 5).
- Find the commit that turned it red: `git log -8 --format='%h %s' -- <the src files the test imports>`. Candidates are the 12-07 input changes: 50a3558e0d4 (draw-to-fly deleted), cf071e6689c (selection edges, LB pairs) and 6e539513108 (telekinesis on pad, LB+X). Never search history with -S, -G or --all.
- If a player with a controller can no longer back out of the armory with the pad's cancel button, that is a real regression. Fix the src if the file is clean (`git diff --quiet`), the fix is 20 lines or fewer, and check:sim:quick stays exact. If the test pins an old binding that a landed change replaced on purpose, rewrite the test to the new rule and name the commit in its message.
Checks: the test file through own-tree, and check:sim:quick through game-lock if src changed.

## Job 2 — tidy-weekly-tests: three tests click a button that no longer exists
Files: test/pq-169-02-weekly-mutators.test.mjs, test/pq-169-00-daily-seed.test.mjs, test/crucible-run-seal.test.mjs
- Each one clicks a results-screen button labelled 'Run it again — same seed'. That text exists nowhere in src at HEAD (gate 12, section 1095497c880). The Run Over screen was rebuilt in 68389769f45 and 969d65f15f4: find the current same-seed retry control in src/ui/screens/ (git grep for "same seed" or the retry action id) and drive that instead.
- If no same-seed retry exists at all any more, the test asserts what the screen offers now (Play again restarts the same ruleset and seed) and names the commit.
- Tests only. Never edit src.
Checks: all three files through own-tree.

## Job 3 — tidy-harness-cargo: check harnesses load cargo through cargo's own writer
Files: the scripts/check-*.mjs and test/*.mjs files that assign `cargo.items` directly (find them: `git grep -n "cargo.items *=" -- scripts test`), excluding scripts/check-living-universe-events.mjs (already fixed)
- 0eb41702d4d found that writing `state.player.cargo.items = {...}` skips cargo's slot bookkeeping, so the contraband scan and confiscation saw empty slots. It switched that harness to `addCargo(state, commodityId, qty)` from src/systems/cargo.js. Do the same in every other harness or test that loads cargo that way, where the thing under test reads slots or scans cargo. A test that only reads `items` back as a plain record may stay as is: say which ones you left and why.
- At most 8 files; if more match, take the ones whose subject is cargo, scan, trade or contraband, and list the rest in the receipt.
Checks: each changed file runs green through own-tree (node for scripts, node --test for tests).

## Job 4 — tidy-gauntlet-pick-count: Gauntlet's banked-pick allowance counts only cards it can be dealt
Files: src/data/pilotTree.js, test/pilot-tree-gauntlet-picks.test.mjs (new)
- pilotPicksRemaining (pilotTree.js ~460, called from src/systems/runSession.js:474) still counts the seven swarmOnly cards for Gauntlet ('scored') runs, because door is 'swarm' for every survival kind. Apply the same swarmOnly-only-under-the-Swarm-ruleset filter that _drawPilotCards uses (4b3cd98d718), passing the ruleset in. Do not edit runSession.js unless the call needs the ruleset argument; if it does and runSession.js is dirty, use scripts/fleet/own-commit.sh.
- New test: in a 'scored' run, pilotPicksRemaining never counts a swarmOnly card; in a 'swarm' run it does.
Checks: the new test, test/swarm-ranked-cards.test.mjs and test/pilot-tree-no-dead-cards.test.mjs through own-tree, and check:sim:quick through game-lock (stays exact).

## Job 5 — tidy-profiler-tick: the step profiler reports the simulation tick
Files: src/core/simStepProfiler.js, scripts/bench-sim-fight.mjs, test/sim-step-profiler-tick.test.mjs (new)
- lastTick() (simStepProfiler.js ~374) returns `tick: ticksMeasured`, a count of measured ticks, not the simulation tick, so the bench's worst-steps table cannot be matched to a replay tick. Add `simTick` taken from the step the profiler measured (it is handed the state or tick when a step ends; read how endTick/record is called) and keep `tick` as the measured count. Print simTick in the bench's --gc worst-steps table.
- Profiling only: no simulation behaviour change. check:sim:quick stays exact.
Checks: the new test, `node --check scripts/bench-sim-fight.mjs`, and check:sim:quick through game-lock.

## Job 6 — tidy-doc-rows: two document rows the reviews asked for
Files: design/program/waste/README.md, design/overhaul/07_LOOK_AND_LIGHT.md
- design/program/waste/README.md: add the row for report 24 (24-hitch-gc.md: "production swarm6 long steps are work bursts (physics, fields, tacticalAI, actions), not GC; GC pauses sit under the worst few spikes; 12-08"), in the same style as the rows above it.
- design/overhaul/07_LOOK_AND_LIGHT.md:126: the line that bans rings gets the 12-07 owner exception: the 3D selection circle (red on enemies, gray on objects) is the one ring allowed on screen. Keep the CRLF/LF ending the file already has.
Checks: `git diff --stat` shows only these lines.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use own-commit.sh (PROTOCOL.md rule 2) or skip it and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Stage exact paths and commit with `git commit -m "<msg> [fh2:<job id>]" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/ui/hud.js, src/ui/screens/crucible.js, src/data/survivalDraft.js, src/data/attackTraits.js, and anything outside each job's files.


## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
