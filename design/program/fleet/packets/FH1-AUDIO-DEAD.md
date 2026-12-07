# FH1-AUDIO-DEAD — dead audio clauses, aliases and the mix ledger leave audioSystem.js

Seat: ember.

Changes: plan job `audio-save.aud-del-dead` (intent: `node -e 'const j=require("./plans/first-hour/jobs-v2.json");const a=j.jobs||j;console.log((Array.isArray(a)?a:Object.values(a)).find(x=>x.id==="audio-save.aud-del-dead").intent)'`). One commit.

The call (made; build it), anchored by symbol (line numbers in the intent are old; audioSystem.js moved tonight, including your own EMP blip fix 93647cd81f7, which stays): delete the unused AUTHORED_STEM_SAMPLES import; the dotted alias spellings fields.deployed.* and field.deploy.* (git grep each spelling in src first: delete only those with no emitter); the duplicated rejection the intent names; the export keyword on symbols no other file imports (for each exported name, `git grep -n "<name>" -- src test scripts tools`; drop export only when the only hits are inside audioSystem.js); and the mix ledger _writeMixLedger with its call and its test block in test/audio-mix-direction.test.mjs. KEEP the navigator.webdriver mute, the _isPriorityVoice substring exemptions and _ensurePressureBed.

Number: audioSystem.js line count before and after; exported symbol count before and after.
Budget: 75 minutes.

Files: src/audio/audioSystem.js, test/audio-mix-direction.test.mjs. Tests to run: test/audio-mix-direction.test.mjs, test/audio-recipe-integrity.test.mjs, test/audio-lifecycle.test.mjs, test/shield-break-blip-owner.test.mjs.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. The checker reads each src file once per run; never loop it.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`: the tests that import or pin what you changed (find them with git grep). A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file.
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- npm run -s check:sim` must equal the `--own=` empty run exactly (a moved hash is a bug in this change).
- A test that pins only the deleted code is deleted with it; a test that pins live behaviour stays and must pass.

## Rules
- Edit only the files this packet names. Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`). If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit sha, the Number, the checks with their output, and anything left and why.
