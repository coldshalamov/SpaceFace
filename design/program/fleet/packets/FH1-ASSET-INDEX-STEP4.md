# FH1-ASSET-INDEX-STEP4 — commit the test swap you already made, finish the loader test

Seat: zcode.

Changes: your last session (FH1-ASSET-INDEX-RESUME) stopped with "engine did not start the turn" partway through step 4. The engine side landed (897ba793ed2, 85acbbd641b, 2fbdb8409b9). Your test swaps for the deleted `src/render/renderPackageManifest.js` are still uncommitted in the tree. Until they land, 42 tests at HEAD import a file that no longer exists, and every other agent sees them red.
Number: test files at HEAD that import `renderPackageManifest` (42 now; target 1, `pq019-receiver-facility-material-truth-pipeline`, which mirrors a frozen evidence manifest; leave it and say why in the commit).
Budget: 60 minutes.

## What is in the tree now (yours, uncommitted)
- The codemod swap in about 39 test files: the manifest import is now an asset-index row lookup.
- The three string-ref files and the hand rewrites:
  - intro-signal-remix-bundle
  - mobile-worker-contract (prepass-only)
  - mobile-runtime-workers (digester block dropped)
  - render-package-consumer-retention
  - render-package-slow-network
- The remaining hand rewrite is `test/render-package-loader.test.mjs` (2,146 lines). You had surveyed its hash-claim sections and confirmed `isStalePackageCacheError` still matches `trust-anchor mismatch`.
- `git grep -l renderPackageManifest -- test` in the tree lists only pq019. Run `git grep -l renderPackageManifest HEAD -- test` for the list to land.

## Steps
1. For each file in the HEAD list, `git diff -- <file>` and confirm every hunk is yours. Another agent's hunk (for example the render builder's `stageLoadSession` lines) stays uncommitted: commit only your lines with `scripts/fleet/own-commit.sh`, as you did for render-package-pilots.
2. Finish render-package-loader.test.mjs. Claims about the runtime hash become claims about the build-time index row and the declared-length bind. Fail-closed tests keep failing closed with the new messages.
3. Check against HEAD plus only your files, in batches of at most 8 tests, one call at a time:
   `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 -Own <comma list of the files in that batch> <the same test files>`
   A red that also shows at HEAD without your change is pre-existing: name it, do not chase it.
4. Commit by exact paths in two or three commits (codemod swap, hand rewrites, loader test). The message says what changed in plain words.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per safe-test call, one call at a time.

## Rules
- Never `git merge`, `pull`, `stash`, `add -A` or `commit -a`, and no tree-wide reset, restore, `checkout -- .` or clean.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `grep -r` from the repo root.
- Keep each file's line endings: many test files are CRLF.
- Do not push.

## Report
Lead with done or not done. Then give the commit shas, the HEAD importer count before and after, the test batches with their pass counts, and every hunk you left uncommitted and why.

LEAD 22:58 RESUME: the 02:49Z zcode run committed 2fbdb8409b9 (pilot tests) and then stopped with "engine did not start the turn". Its uncommitted edits to test/render-package-consumer-retention.test.mjs, test/render-package-loader.test.mjs, test/render-package-pilots.test.mjs and test/render-package-slow-network.test.mjs are yours: read `git diff -- <file>` for each, finish them, check through `node scripts/test-kit/own-tree.mjs --own=<those files> -- node --test <files>`, and commit by exact path. Then finish whatever importers of renderPackageManifest.js remain.
