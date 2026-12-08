# fh2-feel-swarm-curve-10: Perks and Hangar ranks leave the code

- **Player gets:** No perk loadout and no Hangar ranks; their effects are cards now.
- **Feel / skill / environment:** Feel: one escalation system. Skill: power is earned in the run only. Environment: n/a.
- **Design call:**
  - Pure deletion after job 10b moved the consumers. Quote 00_RULINGS 12-08: the perk loadout and hangar rank code are sanctioned removals.
- **Build:**
1. Delete SWARM_PERKS_REACH_RUN and its branch in runSession.js, src/data/swarmPerks.js, src/data/swarmHangar.js and the system wrapper src/systems/swarmHangar.js.
2. Remove the SWARM_PERKS_REACH_RUN entry from test/fixtures/off-switch-baseline.json (removal is the only direction the test allows).
3. Fix tests that import them.
- **Files:** src/data/swarmPerks.js, src/data/swarmHangar.js, src/systems/swarmHangar.js, src/systems/runSession.js, test/fixtures/off-switch-baseline.json, test/swarm-depth.test.mjs. **Lane:** sim
- **Deletes:** The perk switch, perks, hangar rank code.
- **Done means on:** Gone from play. No flag.
- **Check:** node --test test/no-new-off-switches.test.mjs test/swarm-depth.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 45 minutes. **Seat:** deepseek
- **Depends on:** fh2-feel-swarm-curve-10b
- **Wave:** 2
