# fh2-feel-verbs-tk-shatter: A frozen body that hits hard shatters

- **Player gets:** A frozen body that slams into something near-lethally bursts into six crystal shards that hurt what is near; it does not also drop its normal wreck chunks.
- **Feel / skill / environment:** Feel: crunch. Skill: freeze, throw, shatter is a learned combo. Environment: walls and rocks are anvils.
- **Design call:** Unit: hull points (the `entity.hull` number collisionConsequences subtracts from). Rule: a body carrying the cryo lock (from `tk-fire-freeze`) that takes a contact impact whose damage exceeds its current hull minus 20 dies by SHATTER: six shard bodies, each dealing 15 percent of that impact damage on contact, placed on a ring at its radius. Shatter REPLACES the normal death: no seam split and no `wreck:split` for that kill; the six shards count against the shared live-piece cap (`PHYSICAL_BREAKUP_LAW.livePieceCap` = 32 in hullFracture.js), so a frozen hull killed by a throw never adds a second set of chunks, and shards are refused when the cap is full. Presentation (shard family look) is `fh2-feel-verbs-tk-shatter-shards`.
- **Build:**
  1. Add `shatterFrozen(state, body, impactDamage)` to `src/combat/emergentPrimitives.js`, called from the collision damage path when the body has the cryo status; emits `combat:shattered { pos, count }`.
  2. Count shards through the shared live-piece budget in `src/systems/hullFracture.js` (exported helper, no second counter).
  3. Test `test/tk-shatter.test.mjs`: threshold at hull minus 20, six shards at 15 percent, no wreck split, cap respected.
- **Files:** src/combat/emergentPrimitives.js, src/systems/hullFracture.js, src/systems/collisionConsequences.js, test/tk-shatter.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Freeze then throw. Lands switched on, no flag.
- **Check:** node --test test/tk-shatter.test.mjs; npm run -s check:sim
- **Budget:** 55
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-tk-fire-freeze, fh2-feel-verbs-wreck-split-chunks
- **Wave:** 4
