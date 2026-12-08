# D-HEAD-REDS-1 — five tests red at HEAD get their real cause

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: standing rule, never accept standing known reds (they hid a replay move before).

Changes: Builders tonight reported these reds at HEAD with none of their own edits applied:
- test/seed-sw-13-weapon-levels-4242.test.mjs
- test/part-facts.test.mjs (2 failures)
- test/pb-slice-f-recovery-breath.test.mjs: SF-296 "repeated defeats wreck" and SF-297 "last-hull exhale"
- test/line-release-receipt-life.test.mjs: "native release receipt follows its body but not a recycled target id"
Confirm each red at pure HEAD: `node scripts/test-kit/own-tree.mjs --own= -- node --import ./scripts/test-kit/register.mjs --test <file>`, at most 3 files per call. Then find the commit that turned it red with `git log -8 --format='%h %s' -- <the src files the test imports>`. Never search history with -S, -G or --all. For each red, decide:
- **The test pins an old rule that a landed change replaced on purpose.** Examples: the ranked Swarm draft (b5d7be239e3), which deleted the Perks row and Rerolls and made Twin Mount rank 3; the one-flight-system delete (d0621663b25); the hazard totems on (e612b27bdf7). Rewrite the test to the new rule and name the commit in its message.
- **The test caught a real regression a player would feel** (a defeat that no longer wrecks, a last-hull exhale that no longer plays). Fix the src only if the fix is 20 lines or fewer and `npm run -s check:sim` stays exact through own-tree. If check:sim would move, do not commit the src fix: describe it in the receipt with the exact lines.

Number: All six pass at HEAD plus your commit, or the receipt names each one left red with the exact src fix it needs.

Budget: 45 minutes.

## Files
test/seed-sw-13-weapon-levels-4242.test.mjs
test/part-facts.test.mjs
test/pb-slice-f-recovery-breath.test.mjs
test/line-release-receipt-life.test.mjs
Src only under the rule above, and only a clean file.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

## Check
The three test files through own-tree with your files as --own. Run check:sim through game-lock only if you touched src.

## Do not touch
Anything outside the files above.
