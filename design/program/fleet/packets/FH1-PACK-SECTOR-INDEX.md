# FH1-PACK-SECTOR-INDEX — one SECTOR_BY_ID, the private sector row maps deleted

Seat: zcode (builder).

Changes: `src/data/sectors.js` exports one frozen `SECTOR_BY_ID` (built once at load with the same `frozenIndex` helper and row order as `SECTOR_NAME_BY_ID`, placed beside it). Every private sector row copy in src (`new Map(SECTORS.map(...))` keyed by id with the whole row as value, and every `SECTORS.find(s => s.id === x)` lookup by id) imports and reads `SECTOR_BY_ID` instead, and the private copy is deleted. `src/data/contentManifest.js` drops its private ENEMY_TYPES row copy and reads `ENEMY_BY_ID` (the jump-sector loader that was editing it has landed). `test/derived-tables.test.mjs` stops allowing plain-row SECTORS loop copies and drops its contentManifest allowlist entry. Nothing on screen changes.
Number: on HEAD, `git grep -c "new Map(SECTORS.map" -- src` lists 42 files and `git grep -n "SECTORS.find(" -- src` 54 lines. State both before and after. After: the only `new Map(SECTORS.map` left is a projection that is not a plain id-to-row copy (say which and why it stays), and every `SECTORS.find(` left is a search by something other than id (say which).
Budget: 120 minutes.

## The design call (made; this packet is the brief)
- Only plain id-to-row copies move. A map keyed by something else (station id, region, palette class) or whose value is not the whole row stays where it is unless an identical shared table already exists in sectors.js; list the ones you leave with one line each.
- Unknown ids keep today's behaviour per reader: `SECTORS.find(...)` returns undefined and so does `SECTOR_BY_ID.get(...)`. If a reader builds a fallback from the missing row (`|| SECTORS[0]`, `|| {}`), the fallback stays at the read.
- Readers that iterate SECTORS in order keep iterating SECTORS; only id lookups move.
- One commit per area (data, systems/sim, ui, render last), the game working after each. Render readers go last and only if `git status --short -- <file>` is clean.

## Files
- Yours: `src/data/sectors.js` (one export hunk), `src/data/contentManifest.js`, `test/derived-tables.test.mjs`, and every src file the two greps above list.
- Before editing ANY file run `git status --short -- <file>`; if someone else has it modified, skip it, finish the rest, and list it as "left, file busy".
- Live builders right now: the title/boot split builder (src/ui/*, src/main.js, src/core leaves), the load-session builder (src/render/*, src/runtime/*), the boss-record builder (src/systems/*, src/combat/*, src/audio/audioSystem.js, src/ui/survivalHud.js), Ember (Swarm Fortify cut: src/ui/*, tools/ui-bench.js). Readers in their files are skipped if dirty, never edited under them.
- Never touch: `src/render/renderer.js`, `src/data/rowIndex.js`, `src/data/frontierRegions/index.js`, `package.json`, `index.html`, `design/program/engine/inventory.json`, `src/ui/bootEntry.js`.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending (a node script keeping `\r\n` where present, written as a file, never `sed -i`, never inline `node -e` with `$1` in bash); `git diff --stat <file>` must show only your hunks.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`: `test/derived-tables.test.mjs`, `test/depth-program-k1.test.mjs`, the m2b-frontier tests, and the tests that import each file you edited (find them with `git grep -l "<module name>" -- test`).
- `node --check` every edited file; `npm run -s check:src-imports`.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry; ignore it). This job must not move it. If a builder lands a sim change mid-run the sha may move for them: run check:sim before your first edit and compare against that.
- `test/al-hud-1-stranger-readable-4242.test.mjs` has 5 fails on HEAD (stale race-tape and roster expectations, not yours). `test/depth-program-flavor-loader.test.mjs` "flavor packs meet the V2 count" is red on HEAD (not yours).
- No boots, browsers, captures or ui-bench.

## Rules
Never `git merge`, `git pull`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git commit -m "<msg>" -- <paths>`); the message says what a player gets in plain words and ends with `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Report
Lead with done or not done; commit shas; both counts before and after; every reader moved (file:line); every copy left with why; tests with pass/fail; anything left red with proof it was red before you.
