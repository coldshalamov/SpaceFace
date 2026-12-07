# FH1-HUD-BINDER — the flight HUD stops rewriting styles and attributes that did not change

Seat: zcode (builder).

Changes: one change-only DOM binder (`src/ui/kit/bind.js`, new) that skips any style, attribute, class or text write whose value is unchanged, and the flight HUD's per-frame writers (the hud.js helper block, the spectrum overlay, the marker label) route through it. Several private caches that disagree about one CSS property become one cache per property. Nothing on screen changes; the browser stops re-laying-out the HUD for writes that change nothing.
Number: per-frame HUD style/attribute writes in steady flight with nothing changing (count them in the new test's harness: drive the HUD update twice with the same state and count DOM writes on the second call) → 0 for every writer the brief names; before = whatever the bypassing writers do today (state the count).
Budget: 150 minutes.

## The brief (read it in full, including LEAD ANSWERS at the end; the design call is made)
`plans/first-hour/briefs/uiflight.hud-binder.md`. Build its steps in order, one commit per step, the game working after each.

## Shared files
- `src/ui/hud.js` and `index.html`: before your first edit of each run `bash scripts/fleet/own-commit.sh begin <file>`; commit them only with `bash scripts/fleet/own-commit.sh commit "<message>" <file> <your other paths>`. Never hand-edit the index.html preload block: run `node scripts/sync-modulepreload.mjs`, then `--check`, and `npm run -s check:src-imports`.
- Never touch: `src/ui/kit/dom.js`, `src/ui/hudGeometry.js`, `src/ui/loadingPresenter.js`, `src/ui/screens/*`, `src/main.js`, `src/render/*` other than `src/render/spectrum/overlay.js`, `src/core/*`, `src/systems/*`, `src/save/*`, `package.json` (other builders are in them).
- Line endings: check `git ls-files --eol <file>` and keep each file's ending (edit with a node script that keeps `\r\n` where the file has it, never `sed -i`); `git diff --stat <file>` must show a small count.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`; the brief lists them.
- `node --check` every edited file; `node scripts/check-ui-frame-sleep.mjs`.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry; ignore it).
- No boots, browsers, captures or ui-bench.

## Rules
Never `git merge`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git commit -m "<msg>" -- <paths>`, or own-commit.sh for the shared files); message says what a player gets in plain words and ends with `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Report
Lead with done or not done; commit shas; the write count before and after; every writer you moved with file:line; tests with pass/fail; anything left red with proof it was red before you.
