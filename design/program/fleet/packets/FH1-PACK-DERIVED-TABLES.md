# FH1-PACK-DERIVED-TABLES — one home for each derived data table

Seat: zcode (builder).

Changes: every private projection built from a data table (id-to-name maps, FACTION_SHORT, FACTION_PERSONALITY, ENEMY_KIND_WORD, COMMODITY_VALUE and the others the brief lists) becomes one exported table beside the index that owns its rows (commodities.js, factions/index.js re-exported by factions.js, enemies.js, sectors.js), built once at load in row order; every private copy is deleted and its readers import the shared table. Nothing on screen changes; two screens can no longer show a faction, enemy or commodity under different words.
Number: count of private projection maps (the brief's section 5 guard grep plus the loop-built ones it names): state the count before; after = only the definitions in the four owner files.
Budget: 180 minutes.

## The brief (read it in full, including LEAD ANSWERS at the end; the design call is made)
`plans/first-hour/briefs/content.pack-derived-tables.md`. Build its steps in order, one commit per step, the game working after each.

## Files
- Yours: the brief's section 4 "Owned" list. Your previous job (content.pack-enemy-accessor) has fully landed, including the faction palette step (06a4e20fba4): the 14 faction row files are committed and clean now, so the colour reader moves in Step B may go ahead.
- Before editing ANY reader run `git status --short -- <file>`. If someone else has it modified, skip that one reader, finish the rest, and list it in the report as "left, file busy".
- Live builders right now: the jump-sector builder (`src/render/*`, `scripts/...route` files), the boot-chunk builder (`src/ui/bootEntry.js`, `src/ui/hud*`, `src/ui/screenManager.js`, `src/ui/uiRoot.js`, `src/core/*` leaves), and a dead-code builder (`src/systems/fields.js`, `src/combat/damage.js`, `src/systems/input.js`, `src/systems/encounterScripts.js`, `src/systems/scramblePlant.js`, `src/systems/fenderBenderPlant.js`, `src/systems/haulerOriginSystem.js`, `src/combat/masslineTargetScoring.js`, `src/combat/stuntTaxonomy.js`, `src/systems/swarmCallins.js`, `src/ui/hudLeanInputs.js`, `src/ui/orrery/hudAdapter.js`). Do not edit their files; render readers go last and only if clean.
- Never touch: `src/render/renderer.js`, `src/render/sectorArchetypeBank.js`, `src/data/rowIndex.js`, `src/data/ships.js`, `src/data/weapons.js`, `package.json`, `index.html`, `design/program/engine/inventory.json`, `src/ui/bootEntry.js`.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending (a node script keeping `\r\n` where present, never `sed -i`, never inline `node -e` with `$1` in bash); `git diff --stat <file>` must show a small count.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`; the brief's section 7 lists them, plus `test/depth-program-k1.test.mjs`, `test/depth-program-faction-modules.test.mjs` and `node scripts/check-faction-kit.mjs`. `test/depth-program-flavor-loader.test.mjs` "flavor packs meet the V2 count" is already red on HEAD (not yours).
- `node --check` every edited file; `npm run -s check:src-imports`.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry; ignore it). This job must not move it.
- No boots, browsers, captures or ui-bench.

## Rules
Never `git merge`, `git pull`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git commit -m "<msg>" -- <paths>`); the message says what a player gets in plain words and ends with `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Report
Lead with done or not done; commit shas; the copy count before and after; every reader moved with file:line; every reader left (busy or on purpose) with why; tests with pass/fail; anything left red with proof it was red before you.
