# fh2-feel-swarm-curve-29b: the Round 30 Strong Mind line tells the truth

- **Player gets:** The Run Over plate after Round 30 no longer says Strong Mind is "stocked at Helios Shipworks" when no such item exists. Strong Mind's Adventure form is the Pilot Tree node behind Telekinesis (level 3).
- **Design call:** Make the Round 30 milestone do what its words say, the smaller way: the milestone opens the Strong Mind Pilot Tree node regardless of its Telekinesis/level-3 gate (read the milestone through `swarmMilestoneBlueprintsForBestRound` where the node gate is evaluated), and the blurb says "Strong Mind rank 1 is open on your Pilot Tree." If the node gate cannot be read from one place, change only the blurb to "Strong Mind rank 1 is proven" and stop.
- **Files:** `src/data/swarmCrossover.js`, `src/data/pilotAdventure.js` (only the node gate), `test/swarm-milestone-blueprints.test.mjs`. **Lane:** sim
- **Done means on:** the Run Over plate after a Round 30 clear, and the Pilot Tree on the Adventure side.
- **Check:** `node --test test/swarm-milestone-blueprints.test.mjs` through own-tree; `check:sim:quick` twice, same hash.
- **Budget:** 40 minutes.
