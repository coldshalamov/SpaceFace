# FH1-CONTENT-PACK — weapons, enemies and sectors are checked against hand-written schemas at build time

Seat: zcode.

Changes: plan job `F11-CONTENT-PACK` (decision memo D27: plain hand-written JSON Schema plus Ajv, not TypeBox). Read the job entry in plans/first-hour/jobs-v2.json for the full intent.
1. `scripts/content/schemas/weapon.schema.json`, `enemy.schema.json`, `sector.schema.json`: one hand-written JSON Schema per kind, describing the rows exported by `src/data/weapons.js`, `src/data/enemies.js` and `src/data/sectors.js` (plus the frontier region records sectors.js carries). Required fields, types, numeric ranges that the game actually relies on (read the consumers for the real bounds; do not invent ranges), enums for ids that reference other tables. `additionalProperties` stays permissive unless the code truly forbids extras.
2. `scripts/content/check.mjs`: imports those data modules, validates every exported row with Ajv (devDependency `ajv`, add it to package.json devDependencies and a `content:check` script; nothing else in package.json changes), and prints `file:line` style errors (row id plus field path) and exits 1 on any error. Wire it into the existing T0 gate script (`npm run gate`; find where gate lists its checks).
3. `test/fixtures/content-bad/`: one bad fixture row per rule kind (missing required, wrong type, out of range, unknown id reference) and `test/content-check.test.mjs` asserting each fixture fails with the right message and the real data passes.
4. Start-up validation: each of the three data modules has a `validate` pass at start-up (`git grep -n validate -- src/data/weapons.js src/data/enemies.js src/data/sectors.js`). Delete a start-up pass only where the new build-time check covers every rule it checked (list them in the receipt); keep any check that guards runtime-generated data.
If `npm install` is needed for ajv, run `npm install --save-dev ajv` once (it is small) and commit package.json and package-lock.json with the change.

Number: rows validated per kind; rules covered; start-up validate passes deleted (and which kept, why); `npm run -s content:check` exit 0 on real data, 1 on each fixture.
Budget: 2.5 hours.

Files: scripts/content/check.mjs, scripts/content/schemas/*.schema.json, test/content-check.test.mjs, test/fixtures/content-bad/*, package.json, package-lock.json, the gate script you wire it into, and src/data/weapons.js, src/data/enemies.js, src/data/sectors.js (start-up validate passes only).

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. Anything that starts a browser (ui-bench) runs under `node scripts/fleet/game-lock.mjs run -- <command>`.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`. A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file.
- `npm run -s check:sim` through own-tree must equal the `--own=` empty baseline (a moved hash is a bug in this change).
- A test that pins only the deleted code is deleted with it; a test that pins live behaviour stays and must pass.

## Rules
- Edit only the files this packet names (plus test files that pin the deleted code). Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Re-verify every line anchor with `git grep -n` before you delete: HEAD has moved since the job was written.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`), one commit per step. If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit shas, the Number before and after, the checks with their output, and anything left and why.
