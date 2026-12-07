# FH1-ASSET-LOADER-RETAIN — the title never stalls on texture decoder start-up; one way to keep an asset loaded

Seat: deepseek.

Changes: plan job `render-frame.asset-loader-one-retain` (read its full intent: `node -e 'const j=require("./plans/first-hour/jobs-v2.json");const a=j.jobs||j;console.log((Array.isArray(a)?a:Object.values(a)).find(x=>x.id==="render-frame.asset-loader-one-retain").intent)'`). Four steps, one commit each, in this order. Re-verify every anchor with `git grep -n` first; `src/render/assetLoader.js` is ~3.1k lines with ~58 importers.

1. Decoder workers start before the title is on screen. Today `configureCspSafeKtx2Loader` (assetLoader.js about line 390) caps the KTX2 pool with `setWorkerLimit(max(4, min(8, cores - 2)))` and Three's WorkerPool spawns each Basis transcoder worker lazily on the first decode, costing up to 286 ms of main thread while the title is presented. The call (made): the pool's workers are created and initialised (transcoder fetched, wasm handed over) once, eagerly, during the boot load before the first presented title frame, by one pre-warm function the boot already awaits; `setWorkerLimit` runs once at configuration and never again. Add a dev-only log line naming any worker spawn or pool resize that happens after the first title frame (one `console.warn` with its duration when over 8 ms). No second pool, no timer.
2. One retain path. Name every way assetLoader.js keeps an asset resident today (git grep -n -i retain -- src/render/assetLoader.js and the residency manager that calls it: git grep -n "assetLoader" -- src/render/residency*). Keep the one path residencyManager uses, give it a frozen role enum (`ASSET_RETAIN_ROLE = Object.freeze({...})`, the roles that exist today), move every caller of the other retain paths onto it, delete the other paths and the asyncAdmission recursion patches the intent names. Tests that pinned an old retain role are rewritten against the enum with the rule in their message.
3. One decode path. `renderPackageLoader.js` (verified bytes, one GLTFLoader, meshopt) is the single decode path. `src/render/characters/ruckusModel.js` keeps its parsed-document cache but decodes through renderPackageLoader instead of its own parser (`parseRuckusGlb`); delete the private parser.
4. If nothing imports the vendored `src/render/GLTFLoader.js` fallback copy after steps 2-3 (`git grep -n "GLTFLoader.js'" -- src scripts tools test`), delete it; otherwise leave it and say which importer remains.

Number: `wc -l src/render/assetLoader.js` before and after; count of retain entry points before and after (target 1); worker spawns after the first title frame (target 0, by the dev log during the world-stills run).
Budget: 150 minutes.

Files: src/render/assetLoader.js, src/render/renderPackageLoader.js, src/render/glbPrepass.js, src/render/glbPrepassWorker.js, src/render/textureBank.js, src/render/embeddedKtx2Textures.js, src/render/imageSourceDedupe.js, src/render/characters/ruckusModel.js, src/render/GLTFLoader.js, the boot file that awaits the pre-warm (find it; one call site), every importer you move off a deleted retain path, and tests that pin deleted code.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. Anything that starts a browser (ui-bench, world-stills) runs under `node scripts/fleet/game-lock.mjs run -- <command>`.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`. Run the tests that import each file you change (`git grep -l <file basename> -- test`), in batches of 8. A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file.
- `npm run -s check:sim` through own-tree must equal the `--own=` empty baseline (render must not move the simulation).
- `test/sim-worker-graph-no-bare-imports.test.mjs` must pass.
- Look once at the end: `node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs check --jobs=1` (stills of the real renderer over recorded states; every ship, rock and texture must still draw). A still that differs only because a texture is now present where it was missing before is fine; say so.

## Rules
- Edit only the files this packet names. Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Re-verify every line anchor with `git grep -n` before you delete: HEAD has moved since the job was written.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`), one commit per step. If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit shas, the Number before and after, the checks with their output, and anything left and why.
