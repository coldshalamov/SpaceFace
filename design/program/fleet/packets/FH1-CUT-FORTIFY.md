# FH1-CUT-FORTIFY — delete Swarm Fortify's hidden screen and the dead Swarm half of the run card

Seat: ember (builder).

Changes: the permanently hidden Swarm "Fortify the field" screen, its layouts, bench still, player-truth and soak visits and CI route are deleted (Part A), and inside `src/ui/survivalHud.js` every branch of the `.sf-crun` card that only runs when the ruleset is Swarm (it never is there: the Swarm case returns early) is deleted with the DOM, state and CSS that serve only it (Part B). The `.sf-crun` card itself, the Gauntlet readout and the Swarm layer's exports stay. Nothing visible changes in Swarm; the shop and refit key rows lose a hidden slot.
Number: lines deleted (state `git diff --stat` per part; the brief estimates about 1,300) and the Fortify screen id count `git grep -n "swarmFortify\b\|'swarmFortify'\|swarm-fortify" -- src/ui tools scripts .github test` -> 0 UI hits (the live sim half under src/systems, src/data, src/render stays).
Budget: 200 minutes.

## The brief (read it in full; the design call is made)
`plans/first-hour/briefs/uiflight.cut-fortify-legacy-swarm.md`, including section 0 (the correction: the `.sf-crun` card is live for the Gauntlet; only its Swarm branches are dead). LEAD OVERRIDE: the brief's "the builder does not commit / stop after Part A" is void. Commit Part A yourself, then Part B, each leaving the game working.

## Files
- Yours: exactly the brief's section 7 list.
- Shared (another builder edits narrow ranges of these right now for the title boot split): `src/ui/uiRoot.js`, `src/ui/screenManager.js`, `package.json`. Before your first edit of each run `bash scripts/fleet/own-commit.sh begin <file>`; commit them only with `bash scripts/fleet/own-commit.sh commit "<message>" <file> <your other paths>`. `package.json` is CRLF: edit with a node script that keeps `\r\n`.
- Never touch: `src/ui/bootEntry.js`, `src/main.js`, `src/ui/screens/mainMenu.js`, `src/ui/loadingPresenter.js`, `src/ui/titleEntry.js`, `index.html`, `src/render/*`, `src/systems/*`, `src/data/*`, `src/save/*`, `src/combat/*`, `src/ui/screens/clips.js`, `src/ui/hud.js`.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending; `git diff --stat <file>` must show a small count.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`; the brief's section 8 lists them.
- `node --check` every edited file; `npm run -s check:src-imports`; `node scripts/sync-modulepreload.mjs --check` (if it fails, say so; do not hand-edit index.html).
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry; ignore it).
- Screens: `node scripts/ui-bench.mjs --shot=crucibleDraft` and `--shot=crucible-refit` (seconds, no game boot): open each PNG and confirm the key row has no gap; then `--walk` on both so every control is still reachable. The `crucible-fortify` bench entry goes with Part A.
- No game boots, browsers or captures beyond that bench shot.

## Rules
Never `git merge`, `git pull`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git rm -- <deleted>`, `git commit -m "<msg>" -- <paths>`, or own-commit.sh for the shared files); the message says what a player gets in plain words, never the word "demo". Do not push.

## Report
Lead with done or not done; commit shas; lines deleted per part; tests with pass/fail; anything left red with proof it was red before you (put back the old version of your own file, run the one test, restore).
