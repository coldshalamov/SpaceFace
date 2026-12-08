# fh2-feel-swarm-curve-32: A combination of two primitives gets a name the first time it happens

- **Rebased on b5d7be239e3:** There is no swarmPrimitives.js: combos[] is data in src/data/swarmRanks.js beside the meta rows (job 01). Needs the landed rank cap per card (+1 Shot stops at 2).
- **Player gets:** The first time a burning hull is knocked into another and ignites it, a stencil word says FIRESTORM; the first time a wall of bolts bounces back through a pack, RICOCHET WALL.
- **Feel / skill / environment:** Feel: "the fun comes from combining powerups" becomes a moment you can see. Skill: naming the combo teaches the player to look for the next one. Environment: combos run through bodies and walls, so the room is part of every one.
- **Design call:**
  - Combos are table data, never code: swarmRanks.js gets combos[] = {id, name, needs: [[primitive, minRank], ...], event}. Four to start: FIRESTORM (flame 2 + knockback 1: a knocked burning body ignites a second), RICOCHET WALL (shot 2 + bounce 1: a bounced bolt hits a body), LANCE WALL (shot 2 + pierce 1: one volley pierces 3 bodies), BURN THROUGH (flame 1 + pierce 2).
  - Sim emits run:comboSeen {id} once per combo per run, on the first live occurrence detected from existing events (status spread with a knocked source, projectile:bounced then hit, pierce count). Screens job 32b draws it.
- **Build:**
1. Add combos[] and detection in runSession.js listeners.
2. Test: each combo fires once, only when its ranks are held, deterministic.
3. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/swarmRanks.js, src/systems/runSession.js, test/swarm-combos.test.mjs. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Fires in normal play. No flag.
- **Check:** node --test test/swarm-combos.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-03, fh2-feel-swarm-curve-38
- **Wave:** 2
