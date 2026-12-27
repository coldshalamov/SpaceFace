# Combat

`src/systems/combat.js` uses these mechanics for weapons, hits and targeting.
Duplicate events should leave damage, loot and cues unchanged. Adding a field
to a hashed packet changes replay results.

For rope behavior, consider `src/systems/tetherGameplay.js`, physics and camera focus together.
