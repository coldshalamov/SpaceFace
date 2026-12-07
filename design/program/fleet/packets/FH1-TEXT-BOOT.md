# FH1-TEXT-BOOT — an English player's boot never loads the 2 MB translation catalog

Seat: zcode.

Changes: plan job `F11-TEXT-BOOT`. English is the source language: every English string is already in the code. Yet every boot, `src/localization/gameLocalization.js:17` calls `warmLocalizationCatalogs()` (`src/localization/sourceText.js` about line 230), whose chain fetches and parses `src/localization/catalogs/en-US.generated.json` (2.2 MB; phase 0, about 30-40 ms), builds the reverse index `keyByEnglishMessage()` over every entry (about 90 ms), runs `localeReadiness` per locale and then machine-fills the four translated catalogs. An English player pays all of it for nothing during title and loading.

The design call (made): when the boot locale is English (no `?locale=` token and no saved non-English pick), the boot does no catalog work at all: no fetch of `en-US.generated.json`, no reverse index, no readiness scans, no translated-catalog warm. The catalog and its reverse index load on demand, only when a non-English locale is actually chosen (boot with a saved or `?locale=` non-English pick, or a pick in Settings); that path already exists (`ensureLocalizationReady` / `ensureEnglishCatalogLoaded` in `src/localization/pipeline.js`) and must keep working, so a player who picks Français still gets French. The language picker's rows must not force the catalog either: if building the picker labels touches `englishMessages` or `localeReadiness`, read the generated `READINESS` metadata (`catalogs/readiness.generated.js`, 722 bytes) instead, which the code comment says is what picker labels use. Do not change which languages the picker lists (that is a separate job in `src/ui/screens/settings.js`, which this packet does not touch).

Re-verify every line anchor with `git grep -n` first; HEAD moves.

Number: a node test (new, `test/localization-english-boot-no-catalog.test.mjs`) that boots the localization modules with English as the startup locale, a counting stub for the catalog fetch/parse, drives the warm chain to completion (run its timers), and asserts zero catalog loads and zero reverse-index builds; and a second case with a French startup locale asserting the catalog does load and a French string translates. Report the count before (run the same test body against HEAD to show the loads) and after.
Budget: 2.5 hours.

Files: src/localization/sourceText.js, src/localization/pipeline.js, src/localization/gameLocalization.js, src/localization/runtime.js, test/localization-english-boot-no-catalog.test.mjs, and existing tests that pin the old boot warm (find them: `git grep -l -E "warmLocalizationCatalogs|ensureEnglishCatalogLoaded|isEnglishCatalogReady" -- test`). Scripts that read the catalog file from disk (check-localization-readiness, check-plain-words, extract-localization, contentCensus, releasePackaging) keep working unchanged because the file stays on disk; do not edit them unless one breaks.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. Anything that starts a browser (ui-bench) runs under `node scripts/fleet/game-lock.mjs run -- <command>`.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`. A red that also fails with `--own=` empty is not yours; leave it.
- Run every test that imports a file you changed (git grep -l for its name under test/), at most 8 per call.
- `node --check` on each edited file.
- `npm run -s check:sim` through own-tree must equal the `--own=` empty baseline (a moved hash is a bug in this change).
- A test that pins only the deleted boot warm is rewritten to the new rule (English boot loads nothing; a non-English pick loads on demand), with the new rule in its message.

## Rules
- Edit only the files this packet names. Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Re-verify every line anchor with `git grep -n` before you change it: HEAD has moved since the job was written.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`), one commit per step. If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit shas, the Number before and after, the checks with their output, and anything left and why.
