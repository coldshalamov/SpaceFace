# FH1-PHONE-LAYOUT — on a landscape phone every first-hour screen keeps its escape and its main action on screen

Seat: neon1.

Changes: the phone (landscape, 844x390, `data-sf-mobile="1"` / max-height 520px) layout of the first-hour screens. The screen-look scout shot every screen on a phone at HEAD and found ten breaks; they are rows with "cls":"A" and "Phone" in the title in `.devshots/codex/deep-review/sweep-0107/rows/look-screens.json` (each row has what the player sees, the evidence and a proposed fix). Open the scout's cited shot or take your own before you change anything; a row may already be fixed.

The calls (made; build them, in this order, one commit each):
1. Pause on a phone: Main Menu and every row reachable; rows at least 44 px, the panel scrolls inside itself below the Paused title; the keyboard footer (function-key hints) is hidden under `data-sf-mobile="1"`.
2. Settings, Controls and Help on a phone: a Back/Close control of at least 44 px pinned in the header, always on screen; the content scrolls inside its pane.
3. Station on a phone: plan job `ui-screens.station-phone-dockbar` (read its intent: `node -e 'const j=require("./plans/first-hour/jobs-v2.json");const a=j.jobs||j;console.log((Array.isArray(a)?a:Object.values(a)).find(x=>x.id==="ui-screens.station-phone-dockbar").intent)'`): the dock bar is a layout row, never an overlay, so the four station doors and each tab's main action and list sit above it; the Undock key keeps a 12 px inset like the cards above it.
4. Swarm round 1 on a phone: the teaching card never covers the speed dial or the Hull/Shield/Heat readout (seat it in the upper-left safe band below the LV badge on viewports under 520 px tall).
5. Title on a phone: the wordmark is not clipped and the Swarm card's top border clears the viewport.
6. Swarm door on a phone: Back is reachable; the setup pickers are not buried under the sticky Launch button; the Enter keycap is hidden under `data-sf-mobile="1"`.
7. Run Over on a phone: Play again never overlaps the round/kills/chain numbers.
8. Save/Load on a phone: the slot list and Load/Save/Back are reachable (scroll inside the list; actions pinned).
Skip the Pilot Tree row. Desktop (1920x1080 and 1280x720) must stay exactly as it is: put every rule under the phone selectors the file already uses.

Number: phone breaks from look-screens.json fixed (target 8 of 10, the two left named with why); desktop shots unchanged.
Budget: 150 minutes.

Files: src/ui/orrery/mobileScreenLayouts.js, src/ui/orrery/stationFlatLayouts.js (phone blocks only), styles/station-workbench.css (phone blocks only), src/ui/orrery/tokens.js, and the phone rules of the pause, settings, help, title, Swarm door, Run Over and save/load layout files (git grep -l for the selector you change; phone-only blocks). Another builder is editing src/ui/loadingFlightCard.js, src/ui/screens/newGame.js, src/ui/screens/crucible.js (words only), src/ui/station/stationDepartureModel.js and src/core/newGameStartTransition.js right now: do not edit those files.

## How to look (this is the check)
- Before and after each change: `node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=<id> --phone --viewports=844x390 --out=.devshots/phone-0107/<step>-<before|after>` and open every PNG yourself. Then the same shot at `--viewports=1920x1080` (no --phone) after, opened, to prove desktop did not move. `node scripts/ui-bench.mjs --help` lists the shot ids. Add `--walk` on the screens you change and report any focus stop outside the frame.
- A passing test is not a look. Judge the opened frames.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. One ui-bench call at a time, always inside game-lock; no test sweeps, builds or game boots; at most 8 test files per test call.

## Checks
- `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files that import or read the files you changed>`.
- `node scripts/check-ui-screen-imports.mjs` stays green.

## Rules
- Edit only the files this packet names. Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`). If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done per step. Then the commit shas, the before/after PNG paths you opened for each step, the Number, and anything left and why.
