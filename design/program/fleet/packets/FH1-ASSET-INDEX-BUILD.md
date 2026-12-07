# FH1-ASSET-INDEX-BUILD — one build-time asset index, no runtime hashing of the game's own files

Seat: zcode (builder).

Changes: the release cook emits one sorted JSON asset index (`src/render/assetIndex.json`, key -> release GLB, bytes, tris, bounds, sockets, hash) checked byte-for-byte by `scripts/build-asset-index.mjs --check`. A three-free leaf, `src/render/assetIndex.js`, is the one lookup, re-exported by renderPackageLoader.js. The sector cast resolves through it, and `getPilotLookup()` in sectorArchetypeBank.js is deleted. renderPackageManifest.js (4,265 lines), the digest worker and every runtime SHA-256 of first-party files are deleted. A player gets a lighter loader with one fewer worker and no hashing on the load path.
Number: JS lines deleted (`git ls-files src | xargs wc -l` total before and after; the brief expects net ~4,550 removed) and RUNTIME_WORKERS count (4 -> 3).
Budget: 300 minutes.

## The brief (read it in full, including "LEAD NOTE (2026-12-06 16:40)"; the design call is made)
`plans/first-hour/briefs/render-frame.asset-index-build.md`. Build its steps in order, one commit per step, the game working after each.

## Changed since the brief was written (read first)
- HEAD moved a lot since the brief's `25cdec898fd`: the sector chart now has one shared id-to-row index (`d4a53909d50`..`be56fe448e8`), and the title loads from a small first chunk (`src/ui/titleEntry.js`, `src/core/defaultSettings.js`). Re-verify every line number with `git grep -n` before editing.
- A render builder is mid-edit on the load session. `src/render/renderer.js`, `src/render/partsLibrary.js`, `src/render/pipelineReadiness.js`, `src/render/vfx.js`, `src/render/deferredAdventureStock.js` and `src/render/runtime/residencyAdmissionQueries.js` are its files right now.
  - Any hunk this job needs in one of them goes LAST.
  - Run `git status --short -- <file>` first. If the file is dirty, leave the hunk, finish everything else, and report the exact hunk you could not land.
- The title-chunk builder holds `src/ui/titleEntry.js`, `src/ui/bootEntry.js`, `src/main.js`, `scripts/build-bundle.mjs` and `index.html`. The brief's `index.html:173` preload line follows the same rule: last, behind a clean `git status`, or reported.

## Files
- Yours: the brief's owned list (section 4), minus the held files above until they are clean.
- Before editing ANY file run `git status --short -- <file>`; if someone else has it modified, skip it and report it.
- NEVER revert or `git checkout --` a file you did not edit in this job, and never build a revert list from `git status` or `git diff`; inside a shared file remove only your own hunks.
- Never touch: `assets/ships/render-packages/pilots.json` (editing it invalidates all 423 content hashes), `assets/ships/release/**`, `src/contracts/renderPackage.js`, `src/render/contentManifest.js`, `src/core/manifestRegistry.js`, `electron/*`, `package.json`, `src/{core,systems,sim,ai,combat}/`.
- Line endings: check `git ls-files --eol <file>` and keep each file's ending; never `sed -i`; never inline `node -e` with `$1` in bash.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`.
- `node --check` every edited file. Then run each of these:
  - `node scripts/build-asset-index.mjs --check`
  - `npm run -s check:src-imports`
  - `node scripts/sync-modulepreload.mjs --check`
  - `node scripts/check-release-manifest-pins.mjs`
  - `node scripts/gen-game-graph-waves.mjs --check`
- `git grep -n "renderPackageManifest\|renderPackageDigest" -- src scripts test index.html` is empty at the end, or lists only lines in held files you reported.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry). This job must not move it: dropping `sourceSha256` disables 15 wreck colliders and moves it.
- No boots, browsers or captures. The lead runs `check:bundle` and one boot.

## Rules
- Never `git merge`, `git pull`, `git stash`, `git add -A` or `commit -a`, and no tree-wide reset, restore, `checkout -- .` or clean.
- Never `grep -r` from the repo root; never `git log -S/-G/--all`.
- Commit by exact paths: `git commit -m "<msg>" -- <paths>`. The message says what a player now gets in plain words and ends with `Co-Authored-By: zcode <noreply@z.ai>`.
- Do not push. Never write the word "demo".

## Report
Lead with done or not done. Then give:
- the commit shas;
- the two numbers before and after;
- every deleted module, with proof nothing reached it (dynamic import strings, worker ids, preload lines);
- tests with pass/fail;
- the held-file hunks you could not land;
- anything left red, with proof it was red before you.
