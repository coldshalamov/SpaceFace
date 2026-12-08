# fh2-feel-swarm-curve-16: A named champion every round from round 6

- **Player gets:** From round 6 one champion per round carries a named trick that your build has to answer.
- **Feel / skill / environment:** Feel: a threat with a face. Skill: reading the affix and answering it with rope, throw or ranks. Environment: affixes like rider and diver use the arena law.
- **Design call:**
  - Advisor: "From round 6, one champion per round with a named affix: the swarmThreats affixes, on in the base course." "No flat stat soup in rounds 1-10."
  - Exact gate lines: src/data/swarmThreats.js line 74 SWARM_AFFIX_FROM_WAVE 21 becomes 6; line 84 SWARM_AFFIX_VETERAN_FROM_WAVE 41 becomes 16 (veteran second affix; odds climb 20% to 40% as today, so rounds 6-15 carry exactly one named affix); the validator at line 216 (veteran gate past affix floor) stays true. In swarmElites.js the stamp gate is _stampAffix line ~622 (wave < affixFloor) and the elite-role check at ~623; the doc comments saying "Zone 3" and "Zone 5" are rewritten to rounds. There is no separate zone constant to delete: the zone talk is comment and the 21 and 41 numbers.
  - One per round: swarmCourseCast.js casts exactly one elite-role hull per round from round 6; every other hull is un-affixed. Test: round 6 yields exactly one champion with a named affix; round 5 yields none; round 16+ may roll the veteran second.
- **Build:**
1. Change the two constants, fix comments, cast one elite per round from 6.
2. Update tests that pin 21 and 41 (fb-024, fb-027, fb-120, swarm-champion-wrap; their messages say the rule changed).
3. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/swarmThreats.js, src/systems/swarmElites.js, src/data/swarmCourseCast.js, test/swarm-champion-wrap.test.mjs, test/fb-024-swarm-capital-champions.test.mjs. **Lane:** sim
- **Deletes:** The wave-21 and wave-41 gates (numbers moved to 6 and 16).
- **Done means on:** Round 6. No flag.
- **Check:** node --test test/swarm-champion-wrap.test.mjs test/fb-024-swarm-capital-champions.test.mjs test/fb-027-swarm-champion-tricks.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-38
- **Wave:** 2
