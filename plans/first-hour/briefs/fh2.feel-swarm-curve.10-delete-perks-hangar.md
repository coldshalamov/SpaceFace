# fh2-feel-swarm-curve-10: Perks and Hangar rank code leave the repo (DELTA on the landed ranked draft)

- **Player gets:** No perk loadout and no Hangar ranks; their effects are cards now.
- **Feel / skill / environment:** Feel: one escalation system. Skill: power is earned in the run only. Environment: n/a.
- **Already landed (b5d7be239e3):** SWARM_PERKS_REACH_RUN is deleted with its branch in runSession.js (no perk reaches a run) and its off-switch baseline entry is gone; the Swarm setup-screen Perks row and the Hangar Rerolls track are deleted (src/ui/screens/crucible.js, src/data/swarmHangar.js).
- **Design call (kept):** pure deletion after job 10b moved the consumers; 00_RULINGS 12-08 sanctions removing the perk loadout and the hangar rank code.
- **Still missing (this job builds only this):**
  1. Delete src/data/swarmPerks.js and everything that imports it: the crucible.js imports and the perk-loadout setters (setCruciblePerkLoadout), the Run Over perks line in crucible.js (about line 5057) and result.perks in survivalResults.js (the screens part is job 11), crucibleEarnedPerkIds in survivalRecords.js, the perk readers in swarmElites.js (moved by 10b). Find them with git grep swarmPerks.
  2. Delete the remaining Hangar rank tracks and their system wrapper src/systems/swarmHangar.js. Keep what the bank, purse bonus and hull rack still read (hangarBankInput, purseBonusFor, hangarHullRackView): find readers with git grep first and delete only the rank tracks.
  3. Fix tests that import them (test/swarm-depth.test.mjs and neighbours).
- **Files:** src/data/swarmPerks.js, src/data/swarmHangar.js, src/systems/swarmHangar.js, src/systems/survivalRecords.js, src/systems/runSession.js, test/swarm-depth.test.mjs. **Lane:** sim
- **Deletes:** The perk catalog, the perk-loadout path, the Hangar rank tracks.
- **Done means on:** Gone from play and from the profile's loadout. Old profiles that carry perks or ranks still load. No flag.
- **Check:** node --test test/no-new-off-switches.test.mjs test/swarm-depth.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 45 minutes. **Seat:** deepseek
- **Depends on:** fh2-feel-swarm-curve-10b
- **Wave:** 2
