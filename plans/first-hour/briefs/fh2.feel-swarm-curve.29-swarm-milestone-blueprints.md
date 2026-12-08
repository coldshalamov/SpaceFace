# fh2-feel-swarm-curve-29: Swarm milestones stock Adventure fittings earlier

- **Player gets:** Reaching round 10, 20 and 30 in Swarm puts a named fitting on sale at Shipworks in Adventure.
- **Feel / skill / environment:** Feel: the god build you reached becomes something to climb toward. Skill: depth in Swarm opens options, never stats. Environment: n/a.
- **Design call:**
  - Advisor call 2: every item has an Adventure-only path; Swarm progress only stocks it earlier. Milestones (best round reached): round 10 stocks Bounce rank 1 at Shipworks; round 20 stocks Flame rank 1; round 30 stocks Strong Mind rank 1. In Adventure the same fittings are buyable anyway after the first ticket (job 27b), so the milestone only moves the shelf earlier. No stat is ever granted outside the run.
  - GOD_RANK_TOTAL is not a milestone input here; milestones use round reached.
- **Build:**
1. swarmCrossover.js milestone table plus a new test that each milestone stocks exactly one fitting and that an Adventure-only purchase route exists for it.
- **Files:** src/data/swarmCrossover.js, test/swarm-milestone-blueprints.test.mjs. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Adventure Shipworks. No flag.
- **Check:** node --test test/swarm-milestone-blueprints.test.mjs
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-27b
- **Wave:** 4
