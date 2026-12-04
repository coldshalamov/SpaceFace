# Force fields: same behaviour, a fraction of the cost

Neon. Read AGENTS.md first; its rules are mandatory (shared checkout: edit only the files this job needs, never run tree-wide git reset/restore/checkout/stash/clean, never git rm or restore paths you did not edit, never push, commit only by exact paths with `git add -- <paths> && git commit -m "..." -- <paths>` and check `git diff --cached --stat` first). NO game boots, probes, captures or play scripts in this job: verify with focused `node --test`, `node --check`, `npm run -s test:fast` and `npm run -s check:sim` (must report deterministic true with the hash unchanged). Write your receipt (what changed, the numbers, commit hashes) to the fleet run folder.

Measured by the lead with `node scripts/bench-sim-fight.mjs --scene=swarm12 --steps=1800 --warm=600 --profile` (headless, allowed):
- `fields` costs 2.7 ms per simulation step: `fields.forces` 1.2, `fields.members` 1.1.
- The whole step's budget is 4 ms.
- The file is src/systems/fields.js, about 4,100 lines; the per-entity loop is near line 4043.

Make it cost what a shipped game's would:
- Find membership once per step from a shared spatial query (src/core/spatialQuery.js), not by scanning every entity for every field.
- Use preallocated scratch arrays, with no per-step allocation.
- Recompute only what changed.
- Keep exactly today's iteration order and arithmetic order, so behaviour is bit-identical.
- Do not edit src/core/physics.js, src/core/sg02DynamicBodyOwner.js, src/ai/** or src/systems/tacticalAI*: other agents are working there.
Changes: src/systems/fields.js, and a new helper file if needed.
Number: `fields` ms/step on that bench goes from 2.7 to 0.7 or less. Run the bench twice before and twice after, and report all four. `node scripts/engine/behaviour-lock.mjs check` passes all 17 replays (about 2 minutes) and the check:sim hash is unchanged. A moved replay is a bug: never re-record.
Budget: 3 hours.
