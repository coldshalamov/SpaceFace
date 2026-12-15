# src/ai/ agent notes

This library supplies the live tactical AI used by `src/systems/tacticalAI.js` and executed through
`src/systems/aiPorts.js`. System pages: `docs/systems/enemies.md`, `docs/systems/law.md`, and
`docs/systems/combat.md`.

- `src/ai/engagementAuthority.js` is the final hostility/fire authorization seam. Squad votes,
  perception, and target selection are advisory and may not bypass it.
- Lawful behavior uses canonical WANTED heat from `src/systems/heat.js`; compatibility fields are not
  a hostility source, and team mismatch alone does not imply hostility.
- Enemy placement, motive, telegraph, response time, doctrine, formation, disengagement, and station
  jurisdiction are player-facing behavior—not interchangeable tuning constants.
- Decisions are deterministic with stable tie-breaking.
- Focused tests: `test/ai-engagement-authority.test.mjs`,
  `test/47a-jurisdiction-engagement.test.mjs`, `test/47a-doctrine-staging.test.mjs`.
