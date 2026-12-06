# FH1-DEL-FEEL-ZOMBIE — one DESTROYED voice; the refused feel plumbing is deleted

Seat: zcode (builder). This is first-hour wave 1 of the program plan. The full build brief, already checked against the live code by an adversarial reviewer, is:
`.devshots/codex/deep-review/plan/first-hour/gameplay.del-feel-zombie.md`
Read it whole and build exactly what it says. The design call is made there; do not reopen it.

Changes: when the player kills a ship, one "DESTROYED" prints over the wreck, not two. Kills made by other ships (wingmen, enemies killing each other) print none. The feel channels the game refused long ago (dead flags, unused tunables and their plumbing in `feel.js`, the second DESTROYED voice in `uiRoot.js`, the two flags in `velocityLanguage.js`) are deleted, with every caller moved and every test that pinned them rewritten.

Number: DESTROYED voices per player kill: 2 → 1. `feel.js` lines: 2,599 → about 1,750 (the brief's deletion target).

Budget: 3 hours.

## Landing (this overrides the brief's "builders do not commit")
- Commit by exact paths when your checks pass, one commit for step A and one for step B: `git add -- <new files>`, then `git commit -m "<what a player now gets>" -- <paths>`. End each message with the trailer line `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.
- Never `git add -A` or `commit -a`. Never run tree-wide `git reset`, `restore`, `checkout -- .`, `clean` or `stash`.

## Rules
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`.
- `npm run -s check:sim` must print sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`; this is a render and screens change.
- No game boots, no browsers, no captures, no `ui-bench`, no `behaviour-lock`. Some repo scripts boot a browser even when given `--help`: do not run scripts you have not read.
- Other builders own these files right now. Do not edit them; if the brief needs a line in one, report it instead:
  - `src/ui/hud.js`, `src/systems/heat.js`, `src/ui/wantedReason.js`;
  - flight-HUD style sources (`hudStyles.js`, `visorHudSkin.js`, `powerRail.js`, `radar.js`), `src/ui/hudSize.js`, `src/ui/markerCanvas.js`, the station People layout;
  - roster, faction-kit and cargo-continue data.
- Never `grep -r` from the repo root; never `git log -S`, `-G` or `--all`.

## Report
Lead with done or not done. Give the commit shas, the DESTROYED behaviour as a player sees it, `feel.js` line count before and after, and anything left red, with proof that it was red before you started.
