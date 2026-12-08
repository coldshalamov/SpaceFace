# fh2-feel-swarm-curve-14: Rope and telekinesis throws carry your Flame and Knockback

- **Rebased on b5d7be239e3:** Ranks are read from the pilot node counts (swarmRunRank in src/data/swarmRanks.js); there is no run.primitives. Flame's per-rank burn and Knockback's 0.35 per rank are the landed numbers.
- **Player gets:** A rope-thrown rock burns and shoves; a telekinesis-flung hull sets what it hits alight.
- **Feel / skill / environment:** Feel: the part only this game has: build meets physics. Skill: choose what to throw because your build makes it deadly. Environment: every rock, wreck and enemy is a carrier for your ranks.
- **Design call:**
  - Record shape, stamped on the body at rope release and at telekinesis release: body.carry = {flame: r, knock: r, pierce: r, bounce: r, expiresTick}. Ranks are copied from the pilot node counts at that tick.
  - Lifetime: cleared when speed falls under the existing tumble-end threshold, or 4 s (240 ticks) after release, whichever is first.
  - Two readers in collisionConsequences.js, both existing: _routeImpactDamage (about line 776) applies flame ignite and spread to the body hit, and the contact-impulse publish applies knock impulse x(1+0.5r) extra. Pierce and bounce are job 15.
  - Test case that proves it: a thrown rock at Flame 2 ignites the first Wasp it hits and, by contact spread, the second.
- **Build:**
1. Stamp in telekinesis.js release and the tether release in tetherGameplay.js.
2. Readers in collisionConsequences.js.
3. Test: the Flame 2 rock; expiry at 4 s and at tumble end.
4. Golden: moves Swarm replays; record only into a private folder through own-tree and tell job 38 (or the lead) which goldens moved.
- **Files:** src/systems/collisionConsequences.js, src/systems/telekinesis.js, src/systems/tetherGameplay.js, test/thrown-carry.test.mjs. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Throw a rock with Flame held. No flag.
- **Check:** node --test test/thrown-carry.test.mjs; npm run -s check:sim through own-tree
- **Budget:** 85 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-03, fh2-feel-swarm-curve-32
- **Wave:** 2
