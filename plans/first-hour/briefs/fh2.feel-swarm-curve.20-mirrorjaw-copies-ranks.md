# fh2-feel-swarm-curve-20: Mirrorjaw fires your volley back, ranks and all

- **Player gets:** The Mirrorjaw boss answers your build: the gun that last hit it comes back with your ranks.
- **Feel / skill / environment:** Feel: the boss is a mirror. Skill: you pick what to show it, so you control the fight. Environment: the 3x thrown-body collision trick stays, so the room still beats it.
- **Design call:**
  - Keep the working trick: the boss copies the last gun that hit it, and that signal stays as the readable tell. Additionally the copy carries your primitive ranks capped at the lower of your rank and 3 (not the cap constant, a fixed 3).
  - Mechanism: the boss attack spec is compiled with the player primitives through attackModifiersFromRun, ranks clamped per primitive, so it takes the same compile path.
- **Build:**
1. swarmBossTricks.js: on copy, compile with clamped ranks.
2. Test: a copy at shot 5 fires 4 bolts (1+3).
3. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/systems/swarmBossTricks.js, src/combat/adventureAttackReaders.js, test/swarm-boss-tricks.test.mjs. **Lane:** sim
- **Deletes:** Nothing; the last-gun copy stays.
- **Done means on:** The Mirrorjaw boss. No flag.
- **Check:** node --test test/swarm-boss-tricks.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 55 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-02, fh2-feel-swarm-curve-03, fh2-feel-swarm-curve-15
- **Wave:** 3
