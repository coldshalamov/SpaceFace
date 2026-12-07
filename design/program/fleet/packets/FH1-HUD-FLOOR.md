# FH1-HUD-FLOOR — every flight HUD word at 14 px or more, and one shield-break glitch

Seat: neon2.

Changes: two plan jobs. Read both intents in plans/first-hour/jobs-v2.json.

1. `uiflight.style-floor-ratchet`
   - Every fixed font size under 14 px left in the flight skins moves onto the --dp-fs-* ramp. That covers visorHudSkin.js (re-find each line with `git grep -n "font-size" -- src/ui/orrery/visorHudSkin.js`), hudStyles.js, hullIntegrityStyles.js and velocityRailStyles.js.
   - Critical readouts (speed, hull, shield, ammo, the target name) take --dp-fs-read (20) or larger.
   - Secondary labels take --dp-fs-body (16), and legends --dp-fs-data (14).
   - No HUD rule keeps a literal px font size.
   - If a bigger size overflows, change the layout. Never shrink below the floor.
   - As the LAST step, raise FLOOR in scripts/check-type-floor.mjs from 12 to 14 and delete the --dp-fs-etch 12 px role from src/ui/deckplate/tokens.js. If that turns files outside this packet red, list them in your report and do not edit them.
2. `uiflight.fix-disruption-once`
   - In src/ui/hud.js, the sim's combat:damage brokeShield event becomes the only trigger of triggerElectronicDisruption.
   - Delete the polled shield-drop trigger and the emp-path duplicate.
   - Add a re-entry guard.
   - The audio:cue ui_deny is emitted once, by the audio owner.
   - Add a test: one shield break yields one disruption and one cue.

Number: literal px font sizes under 14 in the four skin files, before and after (target 0). Also ui_deny cues per shield break, 2 before and 1 after.
Budget: 120 minutes.

Files: src/ui/orrery/visorHudSkin.js, src/ui/views/hudStyles.js, src/ui/views/hullIntegrityStyles.js, src/ui/views/velocityRailStyles.js, src/ui/hudSize.js, scripts/check-type-floor.mjs, src/ui/deckplate/tokens.js, src/ui/hud.js, and new or edited tests.

Shots (ui-bench passes straight through the game lock):
- `node scripts/ui-bench.mjs --shot=flight --viewports=1280x720`, then 844x390 with --phone, before and after.
- Open every PNG and look: nothing clipped, nothing overlapping, and no readout pushed off its panel.
- If a shot times out, retry one viewport at a time.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. Anything that starts a browser (ui-bench) runs under `node scripts/fleet/game-lock.mjs run -- <command>`.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`. A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file.
- `npm run -s check:sim` through own-tree must equal the `--own=` empty baseline (a moved hash is a bug in this change).
- A test that pins only the deleted code is deleted with it; a test that pins live behaviour stays and must pass.

## Rules
- Edit only the files this packet names (plus test files that pin the deleted code). Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Re-verify every line anchor with `git grep -n` before you delete: HEAD has moved since the job was written.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`), one commit per step. If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit shas, the Number before and after, the checks with their output, and anything left and why.
