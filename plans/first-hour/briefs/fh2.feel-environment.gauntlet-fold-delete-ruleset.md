# fh2-feel-environment-gauntlet-fold-delete-ruleset: The Gauntlet ruleset leaves the sim

- **Player gets:** No visible change; there is one course and one wave owner, not two.
- **Feel / skill / environment:** Feel: unchanged. Skill: n/a. Environment: one good system, never two.
- **Design call:**
  - Advisor call 1: Gauntlet folds into Swarm. After the door job nothing reaches the `scored` ruleset. This job deletes its authored thirty-wave table and the readers only it uses. Capital boss and survival systems that Swarm also uses stay; anything with a Swarm importer stays.
  - Replays stay exact: none flies the `scored` ruleset. If `check:sim` moves, restore the one deletion that moved it and report.
- **Build:**
  1. First step: `git grep -n -i -E "gauntlet|'scored'|ruleset === 'scored'" -- src test scripts` and list every importer in the report, marked keep (Swarm or Adventure uses it) or delete.
  2. Delete the `scored` wave table and its branches in the wave owner, draft and announce readers, and tests that only pinned them.
  3. `node --check` every edited file, the focused tests and `check:sim` exact.
- **Files:** `src/data/survivalWaves.js`, `src/systems/survivalWave.js`, `src/systems/survivalDraft.js`, `src/systems/survivalAnnounce.js`, `src/systems/runSession.js`, `src/data/survivalDraft.js`. Read only: `src/systems/capitalBossRuntime.js`, `src/systems/missions.js`, `src/save/saveSystem.js`. **Lane:** sim
- **Deletes:** The Gauntlet `scored` ruleset: its thirty-wave table and the branches that only it reaches.
- **Done means on:** One course runs on the ordinary route; no Gauntlet code path remains. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test on tests naming the ruleset (git grep -l -i -E "gauntlet|'scored'" -- test); npm run -s check:sim exact. Never a game boot.
- **Budget:** 80 minutes. **Seat:** deepseek
- **Depends on:** fh2-feel-environment-gauntlet-fold-door, fh2-feel-environment-delete-law-only-rooms-systems, fh2-content-first-hour-one-teaching-ledger
- **Wave:** 6
