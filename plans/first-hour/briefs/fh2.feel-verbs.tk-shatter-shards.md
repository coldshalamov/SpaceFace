# fh2-feel-verbs-tk-shatter-shards: The crystal burst looks like ice breaking

- **Player gets:** When a frozen body shatters, six pale-blue crystal shards spray out with a glassy flash, and the cold spreads a faint frost on the floor for a second.
- **Feel / skill / environment:** Feel: a crisp crunch, the payoff of freeze-throw. Skill: the burst shows the combo landed. Environment: the same burst reads in the Foundry and in open space.
- **Design call:** Reads `combat:shattered { pos, count }` from `tk-shatter` and draws a shard family (angular, 6 per event, cool white to pale blue, 0.5 s life, additive flash 80 ms) on the existing fragment families in `src/render/vfx/fragmentFamilies.js`, through the one emitter path shards already use (the helper R4 moves later). Cool colours are allowed here because ice is the player's own power (hostile trims stay warm).
- **Build:**
  1. Add the `crystal` family to `fragmentFamilies.js` and subscribe to `combat:shattered` in the combat vfx owner.
  2. Test `test/tk-shatter-shards-vfx.test.mjs`: six shards, life, no emission without the event.
  3. Look: a still of the burst from `fh2-feel-verbs-verb-stills`; open the PNG.
- **Files:** src/render/vfx/fragmentFamilies.js, src/render/vfx/combatContactVfx.js, test/tk-shatter-shards-vfx.test.mjs (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Freeze then throw into a wall. Lands switched on, no flag.
- **Check:** node --test test/tk-shatter-shards-vfx.test.mjs
- **Budget:** 30
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-tk-shatter
- **Wave:** 5
