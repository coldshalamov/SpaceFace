# Flight step: same behaviour, a fraction of the cost

DeepSeek. Read AGENTS.md first; its rules are mandatory (shared checkout: edit only the files this job needs, never run tree-wide git reset/restore/checkout/stash/clean, never git rm or restore paths you did not edit, never push, commit only by exact paths with `git add -- <paths> && git commit -m "..." -- <paths>` and check `git diff --cached --stat` first). NO game boots, probes, captures or play scripts in this job: verify with focused `node --test`, `node --check`, `npm run -s test:fast` and `npm run -s check:sim` (must report deterministic true with the hash unchanged). Write your receipt (what changed, the numbers, commit hashes) to the fleet run folder.

Measured by the lead with `node scripts/bench-sim-fight.mjs --scene=swarm12 --steps=1800 --warm=600 --profile` (headless, allowed): `flight` (src/systems/flight.js) costs 1.5 ms per simulation step, against a 4 ms budget for the whole step. Use the bench's `--profile` rows and Node's `--cpu-prof` on the bench to find where that time goes.

Then make it cost what a shipped game's would:
- No scan over every entity where a lane or a shared spatial query (src/core/spatialQuery.js) gives the same set in the same order.
- Preallocated scratch, with no allocation per step.
- No repeated math for inputs that have not changed.
- Today's iteration order and arithmetic order kept exactly, so behaviour is bit-identical.
- Do not edit src/core/physics.js, src/core/sg02DynamicBodyOwner.js, src/ai/**, src/systems/tacticalAI* or src/systems/fields.js: other agents are working there.
Changes: src/systems/flight.js, plus a new helper file if needed.
Number: `flight` ms/step on that bench goes from 1.5 to 0.4 or less. Run the bench twice before and twice after, and report all four numbers. `node scripts/engine/behaviour-lock.mjs check` passes all 17 replays and the check:sim hash is unchanged. A moved replay is a bug: never re-record.
Budget: 2 hours.
