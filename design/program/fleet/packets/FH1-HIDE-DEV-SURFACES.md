# FH1-HIDE-DEV-SURFACES — a player never meets the sandbox, the Combat Lab or the race boards, and the title stops paying for them

Seat: zcode (builder).

Changes: the title builds no hidden lab buttons, a player boot no longer fetches, registers or prewarms the sandbox / Combat Lab / physics-venue screens, and the physics-venue hooks install only when dev surfaces are open; the dev launcher still reaches all of them. The Practice room, the Boss Circuit and the race-result screen stay (they are player paths).
Number: lab/sandbox modules loaded on a player boot (count them before and after from the import graph and `uiRoot.js` registration) → 0; hidden lab buttons in the title DOM 5 → 0.
Budget: 120 minutes.

## The brief (read it in full, including LEAD ANSWERS at the end; the design call is made)
`plans/first-hour/briefs/ui-screens.hide-dev-surfaces.md`. Build its steps in order, one commit per step.

## Shared files
- `index.html` is shared with two other builders: before your first edit run `bash scripts/fleet/own-commit.sh begin index.html`; commit it only with `bash scripts/fleet/own-commit.sh commit "<message>" index.html <your other paths>`. Never hand-edit the preload block: run `node scripts/sync-modulepreload.mjs`, then `--check`, and `npm run -s check:src-imports`.
- Never touch: `src/ui/loadingPresenter.js`, `src/ui/screens/crucibleDraft.js`, `src/main.js`, `src/render/*`, `src/core/physics.js`, `src/core/newGameBoot.js`, `src/save/*`, `package.json` (other builders are in them).
- Line endings: check `git ls-files --eol <file>` and keep each file's ending (edit with a node script that keeps `\r\n` where the file has it, never `sed -i`); `git diff --stat <file>` must show a small count.

## Checks
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`; the brief lists them.
- `node --check` every edited file; `node scripts/check-ui-screen-imports.mjs` if the brief names it.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
- No boots, browsers, captures or ui-bench.

## Rules
Never `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean/stash. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Commit by exact paths (`git commit -m "<msg>" -- <paths>`); message says what a player gets in plain words and ends with `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Report
Lead with done or not done; commit shas; the module count before and after; every entry you hid with file:line; tests with pass/fail; anything left red with proof it was red before you.
