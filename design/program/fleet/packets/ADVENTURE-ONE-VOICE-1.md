# ADVENTURE-ONE-VOICE-1 — the Adventure first hour has one objective voice, and the first dock finishes its beat

Seat: fusion6 (Devin local, Gemini Neon + SWE-2.1). Build it, test it, commit by exact paths. Do not push.
Deadline: committed before 22:00 on 12-07 (any sim change must land before the one golden record).

Changes: in the Adventure first hour, two systems talk at once. While onboarding runs, the HUD objective prints
the 47-A contract as if it were the job, the dock lights "new job" for a contract the player has not taken, and a
first-dock accept cuts its own staged moment short. Design call (lead, from the whole-game review 12-07):
1. While onboarding is active, `objectiveLines` prints the live onboarding waypoint, and 47-A is shown as
   "Background contract". The unassigned 47-A is excluded from `activeMissionCount` and from the dock's
   attention light.
2. A first-dock accept queues the job but defers `_finish()` until the staged tableau ends.
   `CLAIMED_WINDOW_S` drops to 25 s. The choice dock opens the Jobs tab.
3. `paidFirstShift` keys on ANY starter step-1 receipt (not one named job).
4. The HUD waypoint shows one line; the full brief lives in the dossier.
Keep the 47-A action line that 7a73b42104e unified ("Bring back the 47-A sample") wherever 47-A IS the job.
Do NOT change starter job rewards in this packet (economy is a separate call).

Number:
- Objective sources speaking at once during onboarding: today 2 → 1 (a test drives an onboarding state with 47-A
  installed and asserts the HUD prints only the waypoint and the dock light is off).
- First-dock accept: the staged tableau runs to its end before `_finish()` (a test asserts the order).

Budget: 150 minutes.

## Files
`src/ui/kit/objectiveLines.js`, `src/systems/missionStoryOps.js`, `src/systems/onboarding.js`,
`src/ui/station/stationApp.js`, `src/ui/station/heliosCampaignHandoff.js`, `src/missions/starterWorkday.js`, and
their tests. Several of these are shared with other agents: run `git diff -- <file>` first and commit ONLY your
hunks (`scripts/fleet/own-commit.sh`).

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests>`
  (at most 8 test files per call). Start with `git grep -l "objectiveLines\|missionStoryOps\|paidFirstShift\|CLAIMED_WINDOW_S" -- test`.
- `src/systems/**` is simulation: the 47-A hash compare under the machine lock,
  `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2`
  once with `--own=` empty and once with your files. If the hash moves, say why in the receipt; do NOT re-record
  any golden (the lead records once at 22:00).
- `node scripts/fleet/head-link-check.mjs` after you commit. No game boots, no captures.

## Do not touch
`src/data/starterJobs.js` (economy), `src/render/**`, any golden or replay file.
