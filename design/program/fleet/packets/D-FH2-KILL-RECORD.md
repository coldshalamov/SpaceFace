# D-FH2-KILL-RECORD — the unused kill-replay recording leaves the Swarm death path (brief fh2-content-first-hour-kill-record-delete)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence: one system instead of copies; delete the old one in the same commit.

Changes: Sole owner of this delete. Keep the fatal-blow data. Keep the Adventure black box (survivalResults.js ~1103, uniqueWrecks.js, runShareCode.js, killReplay.js itself): those serve ghost wrecks. Delete only the Swarm result path. 1. In src/systems/survivalResults.js remove this._lastKillReplay (lines ~699, ~845), the captureKillReplay call at ~845 and the result.killReplay block at ~1370-1376 (line numbers are approximate; find them with git grep -n). 2. Delete bestMomentFor (~356) and its use at ~1278 only if git grep bestMoment -- src shows no reader in src/ui/screens/crucible.js; delete its test case in test/swarm-run-over.test.mjs (~lines 8, 56-58) and the pin at test/swarm-first-run-1.test.mjs (~370). 3. Update the comment at src/ui/screens/crucible.js ~4552 (comment only).

Number: the Swarm death path allocates 0 replay buffers; check:sim:quick and the behaviour lock stay exact.

Budget: 45 minutes.

## Files
src/systems/survivalResults.js, src/ui/screens/crucible.js (comment only), test/swarm-run-over.test.mjs, test/swarm-first-run-1.test.mjs

Two of these files (survivalResults.js, crucible.js) carry someone else's uncommitted hunks (an import move of liveSurvivalRun, a telekinesis level line). Edit only your own lines, never revert theirs, and commit only your own hunks with scripts/fleet/own-commit.sh (see the repo notes); if that is not possible, wait for their commit and rebase your edit by hand onto HEAD of the file.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Commit with [fh2:fh2-feel-frame-28-rubric-allows-selection-circle] in the message. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work. Commit with [fh2:fh2-content-first-hour-kill-record-delete] in the message.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim:quick` and `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/D-FH2-KILL-RECORD` must stay exact (a pure delete moves no replay), run through own-tree with your files as --own; plus the two tests: `node --test test/swarm-run-over.test.mjs test/swarm-first-run-1.test.mjs`.

## Do not touch
src/systems/uniqueWrecks.js, src/systems/runShareCode.js, killReplay.js, the Adventure black box, src/core/simLaneMain.js, src/systems/input.js, src/render/*.


## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
