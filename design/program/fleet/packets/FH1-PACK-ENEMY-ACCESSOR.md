# FH1-PACK-ENEMY-ACCESSOR — one enemy, faction and station index

Seat: zcode (builder).

Changes: every place that rebuilds its own `ENEMY_BY_ID`, faction metadata map or station/commodity lookup imports the one index instead (`src/data/rowIndex.js` new; `STATION_BY_ID` / `STATION_SECTOR_BY_ID` in `sectors.js`), and each faction kit's colour is read from `FACTION_PALETTES[id].primary` so no faction colour hex literal is left in the kit files (Step E is mandatory). Nothing on screen changes; two lists can no longer disagree about an enemy's name or a faction's colour.
Number: count of private copies (`git grep -n "const ENEMY_BY_ID\|new Map(ENEMIES\|FACTION_META *=\|STATION_BY_ID *=" -- src` plus faction colour hex literals in `src/data/factions/*.js`): state the count before; after = only the definitions in rowIndex.js / sectors.js / palettes.js.
Budget: 180 minutes.

## The brief (read it in full, including LEAD ANSWERS at the end; the design call is made)
`plans/first-hour/briefs/content.pack-enemy-accessor.md`. Build its steps in order, one commit per step, the game working after each. Section 7 ("Wave 2") is not this job.

## Files
- Yours: the brief's section 4 "Owned" list. The bench-setter and AI-hook lane files it lists as busy are now free (both landed), but you only need them if a section 2 caller lives there.
- `src/render/saveEnvelopeSectorWarm.js`: SKIP. The jump-sector builder is deleting it right now.
- `src/render/contentManifest.js` and any other `src/render/*` caller: do them LAST, and only if `git status --short <file>` shows the file clean; if it is modified, leave it and list it in the report as the one remaining copy (the lead moves it after that builder lands).
- Never touch: `src/render/renderer.js`, `src/render/sectorArchetypeBank.js`, `src/runtime/laneSimulationService.js`, `src/input/*`, `src/core/inputCapture.js`, `src/ui/input.js`, `src/ui/screens/pause.js`, `src/save/*`, `src/systems/titles.js`, `src/combat/stuntWitnesses.js`, `src/combat/lineOfSight.js`, `scripts/build-bundle.mjs`, `src/core/devMode.js`, `package.json`, `index.html`.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending (node script keeping `\r\n` where present, never `sed -i`); `git diff --stat <file>` must show a small count.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`; the brief's section 6 lists them, plus `test/depth-program-k1.test.mjs`, `test/depth-program-faction-modules.test.mjs` and `node scripts/check-faction-kit.mjs`.
- `node --check` every edited file; `npm run -s check:src-imports`.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry; ignore it). This job must not move it.
- No boots, browsers, captures or ui-bench.

## Rules
Never `git merge`, `git pull`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git commit -m "<msg>" -- <paths>`); the message says what a player gets in plain words and ends with `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Report
Lead with done or not done; commit shas; the copy count before and after; every caller moved with file:line; tests with pass/fail; anything left red with proof it was red before you.
