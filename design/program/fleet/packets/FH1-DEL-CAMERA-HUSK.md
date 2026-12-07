# FH1-DEL-CAMERA-HUSK — delete the dead camera shake husk (render side, camera files only)

Seat: zcode.

Changes: plan job `gameplay.del-camera-husk` (read its intent in plans/first-hour/jobs-v2.json). Pure deletion, behaviour identical. Delete:
- the camera.js trauma, kick and kill-beat helpers and their header (re-find them with `git grep -n -E "trauma|kick|killBeat" -- src/render/camera.js`);
- the refused shakeAdmission tiers (keep the gate-ledger counters);
- the cameraClearanceGuard ForBench toggles;
- the shipMicroMotion shake plumbing that only the deleted helpers fed;
- the hard-zero CX-019 comments;
- the tests that pin them. Rewrite a test only if it also pins live behaviour, and put "R10: camera shake is gone" in its message.

NOT src/render/renderer.js: a render builder is live in it. List every renderer.js shake hunk that became dead (line and what it is) in your report, and the lead removes it. The camera:shake emitters belong to another job.

Commit early and often. Make one commit per file group as soon as its tests pass. Do not hold everything for one final commit, because your last two runs stalled right before committing.

Number: lines deleted (`git diff --stat` over the commits).
Budget: 75 minutes.

Files: src/render/camera.js, src/render/shakeAdmission.js, src/render/cameraClearanceGuard.js, src/render/shipMicroMotion.js, and the tests that pin only the deleted code.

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
