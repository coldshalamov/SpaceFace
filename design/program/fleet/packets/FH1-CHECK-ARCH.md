# FH1-CHECK-ARCH — one script that fails when the simulation breaks its architecture rules

Seat: ember.

Changes: plan job `engine.check-arch` (read its full intent: `node -e 'const j=require("./plans/first-hour/jobs-v2.json");const a=j.jobs||j;console.log((Array.isArray(a)?a:Object.values(a)).find(x=>x.id==="engine.check-arch").intent)'`). One commit.

Build `scripts/engine/check-arch.mjs` (new) that lists files with `git ls-files src` (never a recursive walk of the repo root) and fails, naming file and line, on:
1. Any import of `three` (or a `three/...` path) and any use of `document` or `window` in files under src/core, src/systems, src/sim, src/ai, src/combat. `src/systems/onboarding.js` is the one known violation: it sits in an allowlist in ratchets.json that may only shrink.
2. `Math.random`, `Date.now` and `performance.now` in those same folders (state.rng and state.simTime only). Count today's uses per file into the ratchet; a file may never go above its count and no new file may appear.
3. `Math.sin`, `cos`, `tan`, `atan2`, `pow`, `exp`, `log` in those folders outside `src/core/detMath.js`: a single total ratchet number (today's count).
4. Any file in src over 3,500 lines: today's list is the ratchet (a listed file may shrink or leave the list; no file joins).
5. Any import cycle among src/core files (static `import ... from './x.js'` edges only): today's cycles are the ratchet list.
Every number lives in one file, `scripts/engine/ratchets.json`, written by `node scripts/engine/check-arch.mjs --record` once in this job; after that the script only ever accepts the same or lower numbers (when a number drops, it prints the new lower value to put in the file; it never raises one). Strip comments and string literals before matching so a word in a comment does not count.

Wire it in: `"check:arch": "node scripts/engine/check-arch.mjs"` in package.json, and add `npm run -s check:arch` as a line in test/tiers/fast.txt. package.json is often dirty in the shared tree and a commit by path takes the whole file: check `git diff -- package.json` is empty right before you edit it and again right before you commit; if another agent's change is in it, do not edit package.json (leave the script runnable by path), say so in the receipt, and still commit the rest.

Test `test/check-arch.test.mjs` (new): feed the checker small in-memory fixtures (export its scan function; do not touch real src files): a sim file importing three fails, a comment mentioning Math.random passes, a ratchet number that rises fails, a number that falls passes and reports the new value.

Number: the ratchet totals recorded (three/DOM allowlist size, raw-clock uses, trig uses, files over 3,500 lines, core cycles), and `npm run -s check:arch` exit 0 at HEAD.
Budget: 90 minutes.

Files: scripts/engine/check-arch.mjs (new), scripts/engine/ratchets.json (new), test/check-arch.test.mjs (new), package.json (the check:arch line only), test/tiers/fast.txt (one line).

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. The checker reads each src file once per run; never loop it.

## Checks
- `node --import ./scripts/test-kit/register.mjs --test test/check-arch.test.mjs`
- `node scripts/engine/check-arch.mjs` exits 0 at HEAD after --record; then make a throwaway in-memory check (the test) rather than editing a real src file to see it fail.
- `node --check` on each new file.
- `npm run -s check:sim` must stay exactly as before (this job touches no game code).

## Rules
- Edit only the files this packet names. Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`). If .git/index.lock is busy, retry in a short loop. Keep line endings. Do not push.

## Report
Lead with done or not done. Then the commit sha, the Number, the checks with their output, and anything left and why.
