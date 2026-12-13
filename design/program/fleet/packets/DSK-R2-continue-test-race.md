# DSK-R2-continue-test-race · The Continue tests wait for the restore the way the game does, so they stop flaking

Budget: 45 minutes
Changes: test/continue-tow-line-restore.test.mjs, plus any other committed test that drives a Continue/quick-load on the worker's
own host (createSimTestHost) and sends physicsPrep right after save:loaded: find them with
`git grep -l "physicsPrep" -- test` and read each
Number: test/continue-tow-line-restore.test.mjs passes 10 of 10 runs in a row through own-tree (it is red about 3 runs in 6 today)

## Why

The worker publishes `save:loaded` while the paced physics restore is still running. The game's main thread
(src/runtime/workerContinueTransition.js) finalizes, and only then sends physicsPrep, when `save:restoreCommitted` arrives. The
new Continue test sends physicsPrep right after `save:loaded`, finds the restore lease still held, and fails on
'the physics world is live after Continue' about half the time. A reviewer proved that with main's wait added, both save shapes
pass 10 of 10. A flaky red hides the next real break.

## Build

1. In every test that drives a Continue or quick-load through the worker host, wait for `save:restoreCommitted` (the same event
   main waits for) before sending physicsPrep. Use the game's own event, not a sleep or a retry loop.
2. Add the missing case the brief asked for: a Continue from a small synthetic save made in the test (latch a rock with real cursor
   and F, save, Continue) that checks the ship answers W and A/D afterwards and one F press lets the line go. Drive real input
   frames; never set the field under test by hand.
3. Run test/continue-tow-line-restore.test.mjs 10 times through
   `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test <file>` and write the pass count in the receipt.

## Do not touch

Game code under src/ (this is a test-only job: if you find the game itself sends physicsPrep early, stop and name the file and line),
src/systems/masslineThrow.js, src/systems/input.js, src/systems/tetherGameplay.js, src/systems/mobile/.

## Commit

`git commit -m "<what now holds, plain words> [fix:continue-test-race]" -- <exact paths>`. Never `git add -A`, `commit -a`,
reset, restore, checkout, stash, clean, merge, pull, rebase. Never run the whole suite.
