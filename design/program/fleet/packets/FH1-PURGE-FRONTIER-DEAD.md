# FH1-PURGE-FRONTIER-DEAD — delete the frontier regions' dead gate data and copied tables

Seat: zcode (builder).

Changes: the dead gate descriptors, the unused cluster exports, west.js's private region index and danger maths, the copied vocabulary lists and the four copied palette tables in src/data/frontierRegions/*.js are deleted; the palette classes move to one leaf (src/data/sectorPaletteClasses.js) that sectors.js re-exports and the region files import. Frontier sectors, stations, gates, zones and POIs stay byte-identical; frontier sectors now pick up their palette class's music bed (the copies broke the identity check).
Number: lines in the four region files (east.js 863, south.js 795, north.js 941, west.js 927 on HEAD): state before and after; the brief expects about 700 fewer. Plus `git grep -n "PALETTE_FRINGE\|PALETTE_ANOMALY\|PALETTE_CORE\|NORTH_PALETTE" -- src/data/frontierRegions` = 0 after.
Budget: 120 minutes.

## The brief (read it in full, including LEAD ANSWERS (18:32) at the end; the design call is made)
`plans/first-hour/briefs/content.purge-frontier-dead.md`. Build its steps in order, one commit per step, the game working after each.

## Files
- Yours: the brief's "Files owned" list (the four region files, the new leaf, the one sectors.js hunk, the m2b-frontier tests and seed tests it names).
- `src/data/sectors.js`: ONE hunk (import and re-export of the leaf), the LAST step, and only when `git status --short -- src/data/sectors.js` is clean (your previous job edited it: make sure your own commits are in first).
- Before editing ANY file run `git status --short -- <file>`; if someone else has it modified, skip it and report it.
- Live builders right now: a render builder (src/render/renderer.js and src/render/*), a sim builder on boss records (src/systems/*, src/combat/*, src/audio/audioSystem.js, src/ui/survivalHud.js), the title/boot split builder (src/ui/*, src/main.js, src/core leaves), Ember from 19:01 (Swarm Fortify cut: src/ui/*, tools/ui-bench.js). Do not edit their files. src/audio/audioSystem.js is only read for the music-bed note: do not edit it.
- Never touch: `src/data/frontierRegions/index.js` (the brief says it is not edited), `package.json`, `index.html`, `design/program/engine/inventory.json`.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending (a node script keeping `\r\n` where present, written with the Write tool, never `sed -i`, never inline `node -e` with `$1` in bash); `git diff --stat <file>` must show only your hunks.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`: the brief's tests, plus the m2b-frontier tests and `test/depth-program-k1.test.mjs`.
- `node --check` every edited file; `npm run -s check:src-imports`; `node scripts/sync-modulepreload.mjs --check` (the new leaf is a module: if it reports a missing preload line, run `node scripts/sync-modulepreload.mjs` and commit index.html's one added line only if `git status --short -- index.html` was clean before; otherwise report it).
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry; ignore it). This job must not move it.
- No boots, browsers, captures or ui-bench.

## Rules
Never `git merge`, `git pull`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git commit -m "<msg>" -- <paths>`); the message says what a player gets in plain words and ends with `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Report
Lead with done or not done; commit shas; line counts before and after; every deleted name with proof nothing in src, scripts or tools read it; tests with pass/fail; anything left red with proof it was red before you.
