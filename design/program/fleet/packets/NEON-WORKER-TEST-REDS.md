# Make the three red worker tests green

Neon. Read AGENTS.md first; its rules are mandatory (shared checkout: edit only the files this job needs, never run tree-wide git reset/restore/checkout/stash/clean, never git rm or restore paths you did not edit, never push, commit only by exact paths with `git add -- <paths> && git commit -m "..." -- <paths>` and check `git diff --cached --stat` first). NO game boots, probes, captures or play scripts in this job: verify with focused `node --test`, `node --check`, `npm run -s test:fast` and `npm run -s check:sim` (must report deterministic true with the hash unchanged). Write your receipt (what changed, the numbers, commit hashes) to the fleet run folder.

Three worker tests fail on master:
- `test/sim-worker-local-clock.test.mjs` (~line 2130)
- `test/ring-working-berth-readers.test.mjs`
- `test/dev-sim-worker-bundle.test.mjs` (~lines 102, 127)

For each, find out whether the GAME is wrong or the TEST is stale, using `git log -p` on the code it tests.
- If the game is wrong, fix the game code.
- If the test pins a rule that was deliberately changed, rewrite the test to the new rule and put the new rule in its message.
- Never delete a test only to get green.
Changes: those three tests, and the game files they prove wrong, if any.
Number: failing tests among these three go from 3 to 0. check:sim hash unchanged, and `node scripts/engine/behaviour-lock.mjs check` still passes all 17 replays (it takes about 2 minutes).
Budget: 90 minutes.
