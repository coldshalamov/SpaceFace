# D-FH2-TIDY-B6 — BATCH: HUD leftovers from B8 go, and two stale HUD tests read today's panels

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (2 jobs; write the receipt at minute 0 and update each row as the job lands; commit each job the moment its checks pass; after minute 40 start no refuter or fix round, commit what is green). Do not push. No game boots.
Checklist row: receipt review of D-FH2-FIXSOON-B7 and B8 (12-08 09:56) follow-ups.

Changes: two file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree.

Budget: 45 minutes.

## Job 1 — tidy6-hud-leftovers: what B8 deleted leaves nothing behind
Files: src/render/floatingText.js (or wherever `floorPadDots` lives: `git grep -n floorPadDots -- src`), src/ui/hud.js (one comment), styles/hud.css
- floatingText.js ~477: `if (floorPadDots)` is always true after B8 (c71bb1f594a, 839dab87917, 1c959059838). Drop the guard and keep the body. Behaviour does not change.
- hud.js ~5018: the comment says the readout refreshes at 20 Hz; the code refreshes at 10 Hz. Fix the comment only. hud.js usually carries other agents' lines: commit only your hunk with scripts/fleet/own-commit.sh.
- styles/hud.css: delete the dead `.sf-cmark` rules. First prove they are dead: `git grep -n "sf-cmark" -- src styles index.html` must show no element that still uses the class. If anything still uses it, leave the rule and say so in the receipt.
- After the edits, grep again for anything else only these pieces used, and remove it in the same files.
Checks: `node --check` on each js file; up to 6 tests that import floatingText.js or hud.js (`git grep -l "floatingText\|ui/hud.js" -- test`) through own-tree.

## Job 2 — tidy6-stale-hud-tests: two HUD tests read today's panels
Files: the hud-2 fix test (`git ls-files test | grep "fix-hud-2"`; its line ~161), test/world-site-target-panel.test.mjs (lines ~80-81)
- Both are red at HEAD. For each, read the assertion, find the commit that changed the panel it checks (`git log -5 --format='%h %s' -- <the panel's src file>`, never -S, -G or --all), and decide which side is right.
- If the panel changed on purpose, rewrite the assertion to today's panel and name the commit in the message. If the test caught a real regression that a player would see, leave the test red, change no src, and describe the regression with file:line in the receipt so the lead can brief a fix.
- Test-only: never edit src/. Never weaken an assertion into something that cannot fail.
Checks: both tests through own-tree.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/ui/survivalHud.js, src/ui/masslineHud.js, src/ui/input.js, src/ui/threatHalo.js (other batches own them), and anything outside each job's files.


## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
