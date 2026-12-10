# fh2-d-rig-shelves: One list of what you can fit, in two shelves: the Swarm shelf (run-earned only) and the Adventure shelf (bought)

- **Player gets:** Nothing visible yet; both doors fit gear from one shelf model, so the Rig screen has one thing to show.
- **Design call:** rigShelves.js defines a slot list (guns, hull, engines, shield, tools) and, per door, a shelf of what can occupy each slot. The Swarm shelf holds nothing bought: every in-run power is earned in the run (12-08 ruling), so it carries only what the run has granted plus the free looks. The Adventure shelf holds what you own and can buy. swarmHangar.js reads from it. No power routing between slots (lead call 12-10).
- **Build:**
  1. rigShelves.js: slots and per-door shelf readers.
  2. Point swarmHangar.js and pilotAdventure.js at it.
  3. Test: Swarm shelf contains nothing purchasable; Adventure shelf lists owned and buyable parts.
- **Files:** src/data/rigShelves.js, src/data/swarmHangar.js, src/data/pilotAdventure.js, src/systems/swarmHangar.js, test/rig-shelves.test.mjs. **Lane:** sim.
- **Deletes:** The parallel slot tables in swarmHangar.js and pilotAdventure.js.
- **Done-when:** Both doors read slots from rigShelves.js on the ordinary route. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/rig-shelves.test.mjs; npm run -s check:sim through own-tree.
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-feel-swarm-curve-10, fh2-feel-swarm-curve-27
