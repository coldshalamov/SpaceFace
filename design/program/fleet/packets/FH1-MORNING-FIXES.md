# FH1-MORNING-FIXES — the first-hour defects the morning review found are fixed

Seat: DeepSeek (OpenCode). Build, test, commit by exact paths (never `git add -A`). Do not push. No game boots.

Changes: `.devshots/codex/deep-review/sweep-0107/verified/review-morning.json` holds 8 verified rows (file, line,
problem, evidence, fix). Fix these six (the other two are in files another builder holds right now):
1. `src/ui/station/stationMissionModel.js:~39` — a fresh pilot at the Helios board gets no recommended first job
   because the installed 47-A counts as active. Restore the desk-job rule (`deskJobCount(state) === 0` or the
   current equivalent) and add a test: a fresh Helios board holding only the installed 47-A still recommends one.
2. `src/ui/hud.js:~703` — after the 47-A sample is aboard the HUD says "Deliver 47-A to Helios Station" while
   every other surface says "Bring back the 47-A sample". One exported constant, both branches read it.
3. `scripts/check-galaxy-map-search-pointer.mjs:~456` — waits for the deleted label "47-A Recovery Site";
   match the mission id/story tag instead of a display word (and the same in any look script that does it).
4. `test/swarm-one-teaching-card.test.mjs:~629` — uses the deleted `SWARM_TEACH_MECHANIC.lineObject`; use the
   live token and assert the offered card's mechanic so an undefined token cannot pass.
5. `test/swarm-first-play-seat.test.mjs` — the deleted seat regression test: rewrite it against the current
   launch (`swarmPlaySetup` + the front's launch call): pilot and physics body seat together at the Foundry.
6. `src/ui/crucibleLaunch.js:~587` — delete the dead second builder `swarmQuickStartSetup` and move its only
   test (test/swarm-play-door.test.mjs) onto the front's real `swarmPlaySetup` call.
Re-read each line at HEAD first (`git grep -n`); master moves. If a row is already fixed, say so and skip it.

Number: open first-hour defects from the morning review: 6 → 0 (rows 1, 2 are player-facing).

Budget: 75 minutes.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests>` (≤8 test files per call).
- the 47-A hash compare under the machine lock, `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2` (once with `--own=` empty for the base, once with your files; compare the hashes; never the 20-repeat check:sim, which starved the machine 12-07 and is red until the golden re-record) stays exit 0.

## Do not touch
`src/ui/swarmTeaching.js`, `src/ui/orrery/cruciblePreparation.js`, `src/ui/screens/{crucible,crucibleDraft,help,settings}.js`,
`src/ui/{powerRail,pilotCards,pilotCardArt,pilotCardsCss,loadingFlightCard}.js`, `src/systems/input.js`, `src/core/**`,
`src/render/**`, `index.html` (other builders hold them now).
