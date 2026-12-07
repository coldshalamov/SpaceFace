# FH1-DEL-DEAD-MAPS — delete the Star Map and Local Map screens no player opens

Seat: builder (neon, deepseek or flash; whichever the lead seats).

Changes: the legacy starmap.js and localmap.js screens, dead since galaxyMap.js became the one chart, are deleted with every caller, check script, catalog alias and pinned test, per the brief. The live M and N keys, the pad and touch tables, the place finder, dangerGradient and the aftermath latch stay, and so do the words players see everywhere the brief lists.
Number: lines deleted (`git ls-files src | xargs wc -l` total before and after) and modules in the game graph (`node scripts/gen-game-graph-waves.mjs --check` count before and after).
Budget: 240 minutes.

## The brief (read it in full, including "LEAD ANSWERS (20:40 2026-12-06)"; the design call is made)
`plans/first-hour/briefs/ui-screens.del-dead-maps.md`. Build its steps in order, one commit per step, the game working after each.

## Files
- Yours: the brief's owned list.
- Held files: the settings builder holds src/ui/screens/settings.js (the Star Map / Local Map words there), and Ember holds tools/ui-bench.js and scripts/lib/uiBenchCatalog.mjs. Those hunks go LAST, behind a clean `git status --short -- <file>`. If a file is still dirty, finish everything else and report the exact hunk you could not land.
- package.json: the brief's script deletions and check-chain edits are made by you in one exact-path commit. Before it, `git diff -- package.json` must be empty; if someone has it dirty, report the exact lines instead.
- Before editing ANY file run `git status --short -- <file>`; skip a file someone else holds and report it.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job; never build a revert list from git status or git diff.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending; never `sed -i`.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`.
- `node --check` every edited file. Then run each of these:
  - `npm run -s check:src-imports`
  - `node scripts/sync-modulepreload.mjs --check`
  - `node scripts/gen-game-graph-waves.mjs --check`
  - the localization regeneration the brief names (`--write --commit=HEAD`)
- `npm run -s check:sim` prints 63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e; this job must not move it.
- Screens: `node scripts/ui-bench.mjs --shot=<id>` for the chart (galaxy map), help and the touch deck (`--phone`), before and after. Open each PNG and look, and run `--walk` on each.
- No game boots.

## Rules
- Never `git merge`, `pull`, `stash`, `add -A` or `commit -a`, and no tree-wide reset, restore, `checkout -- .` or clean.
- Never `grep -r` from the repo root; never `git log -S/-G/--all`.
- Commit by exact paths. The message says what a player gets in plain words.
- Do not push. Never write the word "demo".

## Report
Lead with done or not done. Then give:
- the commit shas;
- the two numbers before and after;
- every deleted module, with proof nothing reached it;
- the shot paths and what you saw;
- tests;
- held hunks not landed;
- anything left red, with proof it was red before you.
