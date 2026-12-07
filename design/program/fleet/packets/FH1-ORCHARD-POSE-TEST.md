# FH1-ORCHARD-POSE-TEST — the Anvil Orchard package-pose test reads node poses without loading images

Seat: zcode.

Changes: plan job `assets.orchard-package-pose-self`. `test/anvil-orchard-package-pose.test.mjs` has 3 tests failing with `self is not defined` inside the GLTF loader's image path. The orchard package gained external KTX2 images on 12-04 (3cb987de46f), and the test loads the whole GLB through the browser loader under Node. The test only needs node transforms. Read the node poses straight from the GLB JSON chunk instead (see `test/helpers/glb-world-positions.mjs`, which already decodes this repo's release GLBs; extend it with a node-transform reader if it lacks one), or strip images and textures before parsing. Keep every pose assertion and its tolerance as it is. Do not change `render.glb`, the package manifest, or any file under assets/.
First run the test at HEAD (`--own=` empty) and note which tests fail and why, so the before is on record.

Number: failing tests in test/anvil-orchard-package-pose.test.mjs (3 -> 0), with no assertion deleted or loosened.
Budget: 45 minutes.

Files: test/anvil-orchard-package-pose.test.mjs, test/helpers/glb-world-positions.mjs.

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
