# FH1-ELECTRON-FUSES — the installed desktop game cannot be turned into a script engine or fed tampered code

Seat: zcode (builder).

Changes: the desktop build's `package.json` `build` block gains electron-builder's own `electronFuses` with all eight fuses set as the brief says; one new test pins the plan and checks a packed binary when one exists. Nothing changes in play.
Number: fuses set explicitly in the build config 0 → 8; new test passes; `test/electron-security-contract.test.mjs` still passes.
Budget: 60 minutes.

## The brief (read it in full; the design call is made)
`.devshots/codex/deep-review/plan/first-hour/audio-save.build-electron-fuses.md`. Build exactly its section 3 and its tests A-E. Do NOT write an afterPack script. Do NOT edit `electron/main.cjs`.

## Shared file warning
Another builder is editing `package.json` right now (the `check:save-import-safety` script line). Before your first edit run `bash scripts/fleet/own-commit.sh begin package.json`, and commit with `bash scripts/fleet/own-commit.sh commit "<message>" package.json test/<your test>`. That commits only your hunks. Files are CRLF: edit with a node script that keeps `\r\n`, never `sed -i`.

## Checks
- Tests only through the watchdog: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 test/<your test> test/electron-security-contract.test.mjs`.
- `node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))"` parses.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
- Do not run `npm run dist`, boots, browsers or captures.

## Rules
Never `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean/stash. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit message: what a player gets in plain words, ending with `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Report
Lead with done or not done; the commit sha; the eight fuse states; test results; what is left (signing needs the owner's certificates; the inspect fuse stays on until the packaged-startup probe stops using it).
