# FH1-BOSS-SCHEMA — every boss fight is checked at build time: a beat with no cue, an unreadable telegraph or an act with no way out fails the build

Seat: zcode.

Changes: plan job `content.boss-record-schema` (intent: `node -e 'const j=require("./plans/first-hour/jobs-v2.json");const a=j.jobs||j;console.log((Array.isArray(a)?a:Object.values(a)).find(x=>x.id==="content.boss-record-schema").intent)'`), built on the content check you landed tonight (scripts/content/check.mjs, F11-CONTENT-PACK). One or two commits.

The call (made; build it):
1. A fourth content kind, `boss`, in scripts/content/check.mjs: its rows are the capital-boss encounter definitions (src/data/encounters/capital-boss/*.js, collected through src/data/encounters/capital-boss.js; read how it exports the list). `scripts/content/schemas/boss.schema.json` (hand-written, like the other three) describes the structure: ids, score version, three acts, beats with `cue`, `shapes` (lane or sector), tick fields, packet, plates.
2. Rules JSON Schema cannot say (cross-field) live in the check beside the schema, one named rule each, printing encounter id, beat or act id and the rule: every rule in src/data/encounters/capital-boss/validate.js today (read it whole: tell at least 90 locked ticks after tracking, bounded active and recovery, requirements vocabulary, explicit counterplay, bounded geometry, no protection bypass, damage channels, bounded statuses, honest exposure including the Iron Maw CX-113 exception, range response, descending act hull thresholds, stall thresholds, act sequences that name real beats, wing limits and vocabularies, plates 2-4 with their shed order), plus the job's new ones: every beat names a `cue` id; every beat's telegraph (tellTicks - trackTicks) is at least 36 ticks (the 0.6 s floor; today's 90-tick rule is stricter and stays); every act except the last has an exit (enter.hullAtMost below the prior act, or a stall threshold); the fight has a finish rule (the last act carries a stall threshold, so a stalled fight always ends). If a boss today fails a new rule, do not invent data for it: list it in the receipt and leave the rule in place only if every boss passes; otherwise make it a warning that names the bosses, and say so.
3. Delete src/data/encounters/capital-boss/validate.js. Its seven test callers (git grep -l "capital-boss/validate" -- test) call the check's exported validator for kind boss instead (`validateRows('boss', [encounter])` or the function you export); keep every assertion's meaning, rewrite only how it calls.
4. Do not touch src/systems/capitalBossRecord.js (the hull's Boss record is a separate simulation job). Add a test case in test/content-check.test.mjs: one bad boss fixture per new rule fails with its message.

Number: content kinds checked 3 -> 4; bosses checked (all of them); `git grep -c "capital-boss/validate" -- src test` after: 0; `npm run -s content:check` exits 0.
Budget: 100 minutes.

Files: scripts/content/check.mjs, scripts/content/schemas/boss.schema.json (new), test/content-check.test.mjs, src/data/encounters/capital-boss/validate.js (deleted), the seven tests that import it (git grep), test fixtures for the bad boss rows.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. The checker reads each src file once per run; never loop it.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`: test/content-check.test.mjs and the seven moved tests. A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file; `npm run -s content:check` exits 0.
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- npm run -s check:sim` must equal the `--own=` empty run (data checks must not move the simulation).

## Rules
- Edit only the files this packet names. Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`). If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit sha, the Number, the checks with their output, and anything left and why.
