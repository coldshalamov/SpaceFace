# W3-NOW-WRAPPER-2 — finish the one wall-clock now() wrapper (waste audit W14), post-cut

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Continues W3-NOW-WRAPPER-1, which was parked uncommitted. Same change, same number: 25 wrapper copies -> 1; no behaviour change.

Changes: copy .devshots/director/park/W3-NOW-WRAPPER-1/untracked/src/core/wallNow.js to src/core/wallNow.js. Re-apply .devshots/director/park/W3-NOW-WRAPPER-1/seat-verified.patch with `git -c core.autocrlf=false apply --unidiff-zero` (no index, no --3way). It touches 25 files (24 src plus scripts/engine/ratchets.json and scripts/one-world-clock-inventory.mjs). If it fails for HEAD movement, apply .devshots/director/park/W3-NOW-WRAPPER-1/full-backup.patch the same way, or redo the file by hand-checking its diff. Apply per file only when a file is clean (git diff --quiet); skip and list dirty ones.

Finish: the 3 copies the first run skipped (src/render/bloom.js, src/render/residencyManager.js, src/ui/uiStage.js) when clean. renderUpdatePhase.js and stuntCallout.js HEAD wrappers return 0 without performance.now; wallNowMs falls back to Date.now(); that is fine, say so in the receipt. Make clock.js re-export nowMs = wallNowMs (invariant I3). Confirm each import alias matches the deleted local name and nothing is left dangling (git grep each local name). Then run the exact-body scan (git grep for the typeof performance guard) for any copy left in non-sim code and convert it.

Number: copies -> 1 (the raw-clock lint ratchet counts one helper; update scripts/engine/ratchets.json and scripts/one-world-clock-inventory.mjs to match).

Budget: 60 minutes.

## Files
src/core/wallNow.js (new), src/core/clock.js, and the files holding a copy (the 25 in the parked patch plus bloom.js, residencyManager.js, uiStage.js).

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`, in chunks of 30 files or fewer. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim:quick` must stay exact through own-tree with your files as --own; a moved hash is a bug in your change. Also node --test test/one-frame-loop.test.mjs, the raw-clock lint test (git grep -l "raw-clock\|rawClock" -- test scripts), and tests of touched files, at most 8 per call. `node --check` every touched file. Do not boot the game.

## Do not touch
Any simulation-path logic; only the wrapper helper line, its call sites, clock.js and the two ratchet files.


## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
