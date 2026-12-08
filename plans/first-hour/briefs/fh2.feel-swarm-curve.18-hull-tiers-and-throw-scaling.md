# fh2-feel-swarm-curve-18: Tougher hulls after round 10, and throws keep pace

- **Player gets:** Later rounds field sturdier hulls, and rope and telekinesis throws still crush them because they scale on the same curve.
- **Feel / skill / environment:** Feel: the late game pushes back. Skill: a god build still needs the room; ranks and throws both scale. Environment: throws stay the strongest answer to a big hull.
- **Design call:**
  - Checked finding written in: contact damage comes from the physics kernel receipt.impactDamage (collisionConsequences.js _routeImpactDamage about line 776), an ABSOLUTE number from impact energy, not a share of the target. So it must scale on the same tier function or a throw falls behind the gun.
  - One function swarmHullTier(round) in swarmMode.js: tier 0 below round 11; tiers at rounds 11, 16, 21, 26 with factor 1.25 per tier (x1.25, x1.56, x1.95, x2.44). Applied at spawn to hull and shield of non-boss combatants (NOT through scaleCombatant: swarmLevel stays 1). _routeImpactDamage multiplies impactDamage on a tiered target by the same factor when the cause is a thrown body or room hit, so a throw keeps its proportion.
  - 00_RULINGS: the swarmMode.js comment "hit-point inflation, which this mode is forbidden to use" and the 11-20 rule are amended in this change: add a dated ruling "12-08: tiers after round 10, throws scale with them (advisor call 1)" and fix the doc comment.
- **Build:**
1. swarmHullTier in swarmMode.js; spawn applies it.
2. collisionConsequences.js: scale thrown and room impact on tiered targets.
3. Amend 00_RULINGS.md (keep LF endings) and the swarmMode.js comment.
4. Test: tier at rounds 10, 11, 16, 26; a thrown body does the same fraction of hull at round 21 as at round 10.
5. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/data/swarmMode.js, src/systems/collisionConsequences.js, design/overhaul/00_RULINGS.md, test/swarm-hull-tiers.test.mjs. **Lane:** sim
- **Deletes:** The no-scaling comment and rule for hulls.
- **Done means on:** Round 11. No flag.
- **Check:** node --test test/swarm-hull-tiers.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-16, fh2-feel-swarm-curve-15
- **Wave:** 3
