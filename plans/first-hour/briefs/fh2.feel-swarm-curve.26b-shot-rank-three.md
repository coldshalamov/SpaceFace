# fh2-feel-swarm-curve-26b: +1 Shot rank 3: four bolts return after the death-burst fix

- **Player gets:** The bow loaded with more arrows: +1 Shot reaches rank 3 and four bolts leave the muzzle side by side, then on toward five (six bolts, the original cap) as far as the bench holds.
- **Feel / skill / environment:** Feel: the volley widens and the god build finally feels like a wall of arrows. Skill: a wide volley rewards lining up a pack for Pierce and Bounce. Environment: more kills at once, which is exactly what the engine job below pays for.
- **Design call:**
  - The show build capped +1 Shot (mod_twin_mount) at rank 2 = three bolts (commit 134a1749586). The cap was held at `SWARM_RANK_SHOT_MAX = 2` only because Shot 3 + Bounce 3 + Pierce 3 tripled kills and moved physics from 11.8 to 21.8 ms on a loaded machine.
  - It waits on `fh2-engine-sim-45` (spawn and death bursts paid out over a few ticks; job zero showed the long steps are work bursts, not GC). Do not start until that job has landed.
  - Then raise `SWARM_RANK_SHOT_MAX` to 3 (four bolts at laneWu spacing; Twin Mount `maxRank` stays in step), add the rank 3 line to `SWARM_RANK_STEPS`, and step toward 5 (six bolts) only as far as the same bench holds: `node scripts/bench-sim-fight.mjs --profile` with Shot, Bounce 3, Pierce 3 must stay within noise of the rank-2 build. No tuning loop: one bench run decides each step, and a step that fails stays out.
- **Build:**
1. swarmRanks.js: rank cap for Shot and its step lines; attackTraits.js and pilotTree.js maxRank in step.
2. Update the pinned tests with the new rule in the message.
3. One bench run per step.
- **Files:** src/data/swarmRanks.js, src/data/attackTraits.js, src/data/pilotTree.js, test/swarm-ranked-cards.test.mjs. **Lane:** sim
- **Deletes:** The rank-2 Shot cap.
- **Done means on:** On the ordinary Swarm route. No flag.
- **Check:** node --test test/swarm-ranked-cards.test.mjs test/swarm-rank-table.test.mjs; node scripts/bench-sim-fight.mjs --profile; npm run -s check:sim through own-tree (replay-moving: private folder, name the moved replays).
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-26, fh2-engine-sim-45
- **Wave:** 3
