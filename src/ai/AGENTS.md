# Tactical AI

`src/systems/tacticalAI.js` proposes actions and `src/systems/aiPorts.js` executes them.
`engagementAuthority.js` decides who can fire.

Squad votes and team differences alone don't authorize a shot. Law uses WANTED heat from `src/systems/heat.js`.

For edge cases, consider `test/ai-engagement-authority.test.mjs`.
