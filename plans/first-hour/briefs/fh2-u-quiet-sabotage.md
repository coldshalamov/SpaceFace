# fh2-u-quiet-sabotage: An undetected sabotage run: slip in quiet and finish a reactor job unseen

- **Player gets:** A reactor job with a second way through: stay unseen, plant the charge, leave, and nobody knows it was you.
- **Design call:** A temporary stealth mode where you can sneak around. Detection uses the existing sense model (a perception radius and alert state); unseen completion pays a quiet bonus and leaves reputation alone; being seen turns it into the ordinary fight. One job in one sector for this slice.
- **Build:**
  1. Add one sabotage job in src/systems/missions.js with an unseen flag from the sense model.
  2. Expose the alert state to the job through src/ai/adventureSenses.js.
  3. Add test/u-quiet-sabotage.test.mjs: unseen completion gives the bonus; detection cancels it.
- **Files:** src/systems/cloak.js, src/systems/missions.js, src/ai/adventureSenses.js, test/u-quiet-sabotage.test.mjs. **Lane:** sim.
- **Done means on:** The sabotage job can be done unseen in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-quiet-sabotage.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
