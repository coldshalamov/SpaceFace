# fh2-feel-swarm-curve-23: Tidal Engine: the room drags you toward its core, and you can drag it back

- **Player gets:** The Tidal Engine boss in the Lagrange arena pulls loose mass and your ship toward its core; roped, it can be turned on itself.
- **Feel / skill / environment:** Feel: a boss that is a gravity well. Skill: breaking the drag with the Line and throwing the pulled rocks into its core. Environment: the arena saddle law ties to the pull, so the arena is the weapon both ways.
- **Design call:**
  - Trigger: when the boss drops under 60% hull. Tell: its ring light brightens for 1.5 s. Effect: a radial pull on loose mass and the player, 3x the arena saddle pull, for 6 s, then 8 s quiet. Counter: rope a heavy body and anchor; pulled bodies that hit the core do thrown-body damage x3 (the Mirrorjaw collision-mult mechanism reused, same single stamp site). Replaces the borrowed hunter trick id tether-cutter (src/data/arenaBossIdentities.js lagrange_crucible.bossTrickId; the trick lives in src/data/hunterTricks.js).
  - Law-tie: the arena saddle field (lagrangeCrucible.js) supplies the pull through the existing field kernel; no new force code.
  - Visuals: job 24 hull; this sim work does not depend on it.
- **Build:**
1. arenaBossIdentities.js: lagrange_crucible.bossTrickId becomes a new swarm trick id tidal-pull.
2. swarmBossTricks.js: the trick state (trigger, pull window, core damage mult) plus its data row in src/data/swarmBossTricks.js.
3. Test: pull window length, pulled body hits core for x3, determinism.
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/arenaBossIdentities.js, src/data/swarmBossTricks.js, src/systems/swarmBossTricks.js, src/systems/lagrangeCrucible.js, test/swarm-boss-tricks.test.mjs. **Lane:** sim
- **Deletes:** The borrowed hunter trick tether-cutter for this boss.
- **Done means on:** The Lagrange arena boss. No flag.
- **Check:** node --test test/swarm-boss-tricks.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-20
- **Wave:** 3
