# D-VFX-LEANPOOL-1 — the vfx tests read the lean effects pool

Seat: deepseek. Single job, no subagents. Do not push. No game boots.
Checklist row: D-GATE9-FIX-B1 job 5 (gate9-vfx-tests), which timed out uncommitted inside that batch; seat-ledger 12-08: "do not put it back into a batch".

Changes: test/vfx-priority-admission.test.mjs and the other vfx test files that are red at HEAD because of the lean-effects flip (commit 843ad91893c) read the lean pool instead of the retired legacy pool. Tests only; never edit src.
Number: every vfx test file you touch passes at HEAD through own-tree; the receipt lists each file with its pass count before and after.

Budget: 40 minutes. Commit each file as soon as it is green.

## What to do
- test/vfx-priority-admission.test.mjs already holds the timed-out run's unfinished edit (it is dirty). Read `git diff -- test/vfx-priority-admission.test.mjs` first. Finish it if it is on the right track; otherwise restore only that one file (`git checkout HEAD -- test/vfx-priority-admission.test.mjs`) and redo it.
- Find the other red vfx tests: `git grep -l "_leanEffects\|vfx" -- test` narrowed to the files that import src/render/vfx.js or the effects pool. Run each through own-tree; work only on the ones that are red at HEAD.
- Change the live-count and spawn assertions to read the lean pool: `system._leanEffects.liveCount('shard'|'streak'|'puff')` and `system._leanEffects.stats.spawns`. Read the pool's own module for the exact names before you write an assertion.
- Delete tests of legacy-only mechanics (packed slots, for example), with the reason in the commit message. A test that pins behaviour the lean pool really has must stay and must pass.
- At most 8 test files per command. Commit by exact path: `git commit -m "<plain sentence> [fh2:gate9-vfx-tests]" -- <paths>`.

## Checks
`node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test <files>`. A red that shows only without --own is someone else's in-flight work.

Shared checkout: several agents edit this folder at once. Preserve line endings (`file <path>` before and after). Never run git reset, restore of more than your one file, checkout -- of anything but test/vfx-priority-admission.test.mjs, clean, stash, merge or rebase.

## Do not touch
Anything under src/, and any test file that is green at HEAD.
