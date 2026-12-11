# fh2-feel-swarm-curve-15: Thrown bodies pierce and bounce

- **Player gets:** A thrown rock punches through light hulls and ricochets off the wall into the next pack.
- **Feel / skill / environment:** Feel: the rock keeps going; the chain gets longer. Skill: aim the throw to use a wall. Environment: walls and crates become bounce pads.
- **Design call:**
  - Pierce, decided exactly: a body of mass at most 1.5 times the thrown mass is passed through and takes full impact damage; the thrown body loses 20% speed per body passed; at most r bodies per throw (r = carry.pierce).
  - Bounce reuses the existing tumble restitution TUMBLE_RESTITUTION = 0.6 in src/core/sg02DynamicBodyOwner.js. No second constant; the 0.8 in the old brief is dropped. carry.bounce = r allows r reflections before the tumble rules take over.
  - Hook: a pass-through flag read by the sg02DynamicBodyOwner contact resolution (add the file if it needs the hook).
- **Build:**
1. collisionConsequences.js reads carry.pierce and carry.bounce.
2. sg02DynamicBodyOwner.js: pass-through hook; reuse the restitution constant.
3. Test: a rock at pierce 2 passes two light bodies and stops at a heavy one; bounce count.
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/systems/collisionConsequences.js, src/core/sg02DynamicBodyOwner.js, test/thrown-pierce-bounce.test.mjs. **Lane:** sim
- **Deletes:** No second bounce constant is added.
- **Done means on:** Throw a rock with Pierce held. No flag.
- **Check:** node --test test/thrown-pierce-bounce.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 85 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-14
- **Wave:** 3

## Changed approach

- Run 1 (terra) failed: a post-solve position/velocity override made the thrown body skip the heavy target. Do NOT correct after the solve. Pass-through must happen BEFORE the solve: use Rapier physics hooks (`ActiveHooks.FILTER_CONTACT_PAIRS` on the thrown body's collider, a `filterContactPair` hook given to `world.step(eventQueue, hooks)`) that returns null (no contact) for a pair whose target is in the thrown body's pierce set (light enough, pierce count left). Add the target to the set on the first overlap receipt, apply impact damage through the existing consequence receipt, cut speed 20%. A heavy target is never added, so it stops the body normally. Bounce stays on the existing restitution path.
- Keep the test on the real Rapier world: two light targets passed, heavy one stops it.
