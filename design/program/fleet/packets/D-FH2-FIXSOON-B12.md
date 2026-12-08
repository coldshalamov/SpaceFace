# D-FH2-FIXSOON-B12 — BATCH: two stale first-hour tests read today's game

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass). Do not push. No game boots.
Checklist row: receipt review of D-FH2-FIXSOON-B6 (12-08 09:15) follow-ups.

Changes: two test-only jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; both tests pass at HEAD plus the batch through own-tree.

Budget: 45 minutes.

## Job 1 — fix12-first-shift-unit-test: the Helios first-shift test reads "1 unit"
Files: test/helios-first-shift-return.test.mjs
- D-FH2-FIXSOON-B6 (fix6-one-unit) made the game say "1 unit" instead of "1 units" (src/data/heliosFirstIronContact.js ~201 and shipLedger.js). test/helios-first-shift-return.test.mjs:53 still asserts the literal '1 units for', so it is red.
- Assert today's words. Read the source line first; if the test builds its expectation from a count, use the same singular/plural rule as the source, never a second copy of the string.
- Test-only: never edit src/.
Checks: that test through own-tree.

## Job 2 — fix12-ship-ledger-panel-test: the mounted ship-ledger panel test runs in the fake DOM
Files: the test that names depth-program-a2 and the ship ledger (`git grep -l "depth-program-a2" -- test`, the one that mounts the panel)
- Its mounted-panel case fails on `classList` in the fake DOM: the stand-in element has no classList, while the panel now toggles a class. It was not caused by B6; find when the panel started using classList (`git log -5 --format='%h %s' -- <the panel's src file>`, never -S, -G or --all) and name the commit in your message.
- Give the test's stand-in element a minimal classList (add, remove, toggle, contains over a Set). If the repo already has a shared fake-element helper under test/helpers/, use it. Never weaken an assertion.
- Test-only: never edit src/.
Checks: that test through own-tree.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/, and anything outside each job's file.
