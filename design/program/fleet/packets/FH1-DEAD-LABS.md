# FH1-DEAD-LABS — about 6,000 lines of dead render experiments leave the shipping tree

Seat: deepseek.

Changes: plan job `render-frame.del-dead-labs` (read its whole intent: `node -e 'const j=require("./plans/first-hour/jobs-v2.json");const a=j.jobs||j;console.log((Array.isArray(a)?a:Object.values(a)).find(x=>x.id==="render-frame.del-dead-labs").intent)'`). One commit.

The call (made; build it). The intent holds two texts that disagree; the RESOLUTION line wins:
- DELETE: the NPU/WebNN experiment (src/render/npu/*, npuLab.js, npuPlayground.js, npu-lab.html, npu-playground.html, scripts/npu-lab.mjs, scripts/record-npu-footage.mjs), graphicsLab.js + graphics-lab.html + styles/graphics-lab.css, statusLab.js + status-lab.html + scripts/capture-status-lab.mjs, webgpuPresent.js, backendDecision.js + scripts/check-backend-decision.mjs, batchedInstanceRenderer.js + scripts/check-batched-instance-renderer.mjs, poseContinuity.js, reactiveMatter/pass.js, and the one-line ?npuLab query in src/render/renderer.js (re-find it with git grep -n npuLab).
- DO NOT delete or move: shipShot.js, shipPreview.js, asteroidInteriorPreview.js, _astlab.html and their src/main.js routes (render-frame.labs-to-tools moves them to tools/dev-labs/ later), ui/shipPreviewMount.js, fleetLook.js, fleetLookCost.js, trailerStaging.js.
- Tests: delete a test that only exercises a deleted file (pro-status-lab, pro-powers-lab, npu-filter-graph, reactive-matter-configurations, pose-continuity, snapshot-fence-playout-buffer if it only tests poseContinuity); in a test that merely imports a deleted module, remove that import and its assertions, never leave a stub. Find every reference with `git grep -n "<basename without .js>" -- src scripts tools test electron *.html *.json` for each deleted file before you delete it; the count after must be 0 outside git history. Three test lists name npuPlayground.js (git grep -n npuPlayground -- test scripts): remove those entries.
- package.json scripts that call a deleted script go too.

Number: lines deleted (git show --stat); `git grep -c -E "npuLab|npuPlayground|graphicsLab|statusLab|webgpuPresent|backendDecision|batchedInstanceRenderer|poseContinuity" -- src scripts tools test` before and after (after: 0).
Budget: 90 minutes.

Files: the files listed above (deleted), src/render/renderer.js (the npuLab line only), src/main.js only if it routes a deleted file, package.json (scripts lines only), the test files that import a deleted module, src-reachability baseline if it lists a deleted file.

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
