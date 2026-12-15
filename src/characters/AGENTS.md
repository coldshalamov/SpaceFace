# src/characters/

Pure rules for Bracket, Ravel, Rubric, Ruckus, Solstice, and Red Kite. System page:
`docs/systems/characters.md`.

- No state, bus, DOM, or `Math.random`. Rubric text may use `hash32`.
- The matching `src/systems/` file is the sim adapter (for example `src/systems/bracket.js`,
  `src/systems/ravel.js`, `src/systems/redKite.js`). Data lives in `src/data/` (for example
  `src/data/bracket.js`, `src/data/ravel.js`, `src/data/redKite.js`).
- Return forces, scores, or booleans. Positions are integrated by Rapier, not here.
- Gate crossings must use swept tests. Occupancy alone does not score.
