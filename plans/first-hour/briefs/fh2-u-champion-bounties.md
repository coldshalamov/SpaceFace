# fh2-u-champion-bounties: Swarm champions loose in the Reach: Pit champions return as Adventure bounties

- **Player gets:** A champion you broke in the Pit shows up in the open world as a bounty on its own ground, where your yard and your guns are yours.
- **Design call:** Pit champions reuse their boss sheets as Adventure actors. First slice: one champion, one sector, one bounty; the Forge Regent never leaves the Pit. The same lesson (feed the Maw, break the Wing) pays off in the open world.
- **Build:**
  1. In src/systems/missions.js add a champion bounty offer after a champion has been beaten in a run.
  2. In src/systems/waveMaterialization.js spawn the champion in the Reach from its boss sheet as an Adventure actor.
  3. Add test/u-champion-bounties.test.mjs: the offer appears after the defeat; the actor spawns once.
- **Files:** src/systems/waveMaterialization.js, src/systems/missions.js, test/u-champion-bounties.test.mjs. **Lane:** sim.
- **Done means on:** A defeated champion is offered as a bounty in a normal save. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-champion-bounties.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 80 minutes.
- **Depends on:** none
