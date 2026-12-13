# A fair first minute in Adventure: nobody accuses you of a crash you did not cause

**Player today.** A new pilot undocks at Helios, a harbour Pelican drifts into them before they have touched a key, and the
first words on screen are "Rammed Pelican · Security is watching" while Kessler is trying to teach the first tow. The
background 47-A contract is auto-installed on every New Game, and `openingFirstJobAccepted` (src/onboarding/openingQuiet.js:32-35)
counts it as a job the player accepted, which switches off opening grace from tick 0 and re-opens hostile and hunter admission.

**Design call (made).**
1. Grace ends when the *player* accepts a job, never because a background or story contract was installed. Mark the 47-A cold
   start contract (src/systems/missionStoryOps.js:2912, :3207) as installed-by-story and exclude it in openingQuiet.
2. One grace predicate. lawSecurity.js (:1254, :3358 use openingCollisionGrace; :1272 and heat.js:625 use openingContactGrace) and
   heat.js read the same function, so a bump is an accident to every system or to none.
3. Blame follows the hull that drove into the other one. sg02DynamicBodyOwner.js:377-391 already names the causal actor along
   the contact normal (payload.causalActorId). collisionConsequences.js:1654 and :1736 use absolute speed >= 18 WU/s; replace that
   with the causal actor plus a closing-speed threshold. A ship sitting still cannot ram.
4. Harbour traffic yields. A civilian whose path crosses the departure lane while the pilot is inside it holds or steers
   around (src/systems/traffic.js); traffic that bumps the pilot anyway apologises on comms ("Sorry Hitch, my fault") instead of a
   police line. Keep this to the departure corridor and the opening; do not rewrite traffic AI.
5. The 47-A scenario speaks on events, not on a timer (src/systems/scenarioRuntime.js:150-169): its lines fire from the beat that
   they describe (undock, first rope, first tow), so a pilot who sits still is not talked over.
6. Copy: the F verb is "Rope" everywhere (ruling 00_RULINGS.md:450). In src/data/scenarios/47a.scenario.json:212 Kessler says
   "Rope it. If the gauge lies, trust the strain." Keep the mass-discrepancy foreshadowing.

**Files:** src/onboarding/openingQuiet.js (has an earlier agent's uncommitted rename of beat keys: run
`bash scripts/fleet/own-commit.sh begin src/onboarding/openingQuiet.js src/systems/traffic.js` BEFORE editing and commit those two
with own-commit), src/systems/missionStoryOps.js, src/systems/lawSecurity.js, src/systems/heat.js,
src/systems/collisionConsequences.js, src/systems/traffic.js, src/systems/scenarioRuntime.js, src/data/scenarios/47a.scenario.json,
one new test test/fair-start.test.mjs that drives a fresh New Game state through the live systems (install story, tick, collide a
drifting Pelican into a stationary pilot) and asserts no suspicion/heat packet and no "Rammed" line.

**Check** focused tests via own-tree; sim: `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --expect test/47a.telemetry.save-v27.expected.json --hash --repeat 2 --reload-at 600`.
This job is MEANT to move Adventure replays: report which ones move and why; do not re-record. · tier 3 · sim · 90 min
