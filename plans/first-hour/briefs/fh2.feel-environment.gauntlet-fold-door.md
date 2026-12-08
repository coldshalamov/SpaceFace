# fh2-feel-environment-gauntlet-fold-door: One course at the Swarm door

- **Player gets:** The door offers Swarm, Daily and Ghost over one authored thirty-round course in the three rooms. No second thirty-wave course of the same rooms.
- **Feel / skill / environment:** Feel: one game, one course, one set of rooms. Skill: mastery carries through one course. Environment: the rooms are the same three places; a mode card for a second course adds nothing.
- **Design call:**
  - Advisor call 1 (rooms): "Gauntlet folds into Swarm." Dossier 03: two authored thirty-round courses (Swarm's and Gauntlet's). This job is the door half: the Gauntlet card, the `scored` ruleset launch mapping and its tile leave the Swarm door. The ruleset's sim code is deleted by `fh2-feel-environment-gauntlet-fold-delete-ruleset`.
  - Banked salvage from Gauntlet already goes to the Swarm hangar, so nothing a player earned is lost; saves that recorded a `scored` last-ruleset load as Swarm.
- **Build:**
  1. `git grep -n -i -E "gauntlet|'scored'" -- src/ui test` and list every use in the report, marked door or sim.
  2. Delete the Gauntlet entry from `CRUCIBLE_MODE_CARDS`, the `scored` branch of the launch mapping and its tile reference; make the door read one mode.
  3. Map a saved `scored` ruleset to Swarm on load (a migration row in the save layer if one exists for rulesets; otherwise at the reader).
  4. Rewrite `test/swarm-first-run-1.test.mjs` assertions: the door lists Swarm, Daily and Ghost and no Gauntlet ("one course replaces two" in the message).
- **Files:** `src/ui/screens/crucible.js`, `src/ui/crucibleLaunch.js`, `test/swarm-first-run-1.test.mjs`. Read only: `src/save/saveSystem.js`. **Lane:** screens
- **Deletes:** The Gauntlet mode card, its launch mapping and its tile reference.
- **Done means on:** The Swarm door shows no Gauntlet on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node --test test/swarm-first-run-1.test.mjs (git grep -l crucibleLaunch -- test); node scripts/ui-bench.mjs --shot=crucible (open the PNG). Never a game boot.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-delete-law-only-rooms-door, fh2-content-first-hour-kill-record-delete
- **Wave:** 5
