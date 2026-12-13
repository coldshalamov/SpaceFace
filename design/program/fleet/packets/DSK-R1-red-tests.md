# DSK-R1-red-tests · Five checks that are red at HEAD go green, each for the right reason

Budget: 75 minutes
Changes: test/hud-flight-attention.test.mjs, test/worker-line-travel-view.test.mjs, test/ceres-player-winching.test.mjs,
test/anvil-orchard-tow-acquisition.test.mjs, scripts/check-b1-tether-teaching.mjs, plus at most one narrow game file per red
if (and only if) the red is a real game bug
Number: all five pass at HEAD plus your edits (`node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test <file>`)

## Why

The owner played today and found the game broken. A red check nobody fixes hides the next real break. These five went red
across today's fixes. Some pin behaviour the owner has since ruled out; some may be catching a real fault.

## The owner's ruling you must test against (design/overhaul/00_RULINGS.md, 12-13)

F attaches the Rope and F again lets it go, with a small launch. There is no throw on F, no hold-to-reel on F, no release
window. Text says "F: rope it. F again: let go." A swung body keeps its own momentum when let go; throwing on purpose is
right-mouse telekinesis.

## How, for each red

1. Run it alone through own-tree and read the failing assertion and the code it drives.
2. Decide which of three it is, and write one line per red in your receipt:
   - **pins removed behaviour** (hold to reel on F, F throws, "let go to throw" words): rewrite the assertion to the new rule,
     with the new rule in the assertion message; or delete the case if the behaviour no longer exists at all;
   - **stale number or fixture** (a count, a position, a label moved by a deliberate change in `git log -5 -- <producer>`):
     update it after reading the producer change that moved it;
   - **real game bug** (the player would see something wrong): fix it in the narrowest game file and say what the player saw.
3. scripts/check-b1-tether-teaching.mjs still expects "Let go to throw": make it check the new words instead.

Tests must drive the live producer: never set the field under test by hand.

## Do not touch

src/systems/input.js, src/systems/tetherGameplay.js, src/systems/masslineInputGrammar.js, src/systems/masslineThrow.js,
anything in save/restore, src/systems/mobile/, src/data/inputBindingLabels.js, test/g18-02-one-set-of-keys.test.mjs
(other agents are in those right now). If a red needs one of them, stop on that red and name it.

## Commit

Commit each fixed red by exact paths: `git commit -m "<what now holds, plain words> [fix:red-tests]" -- <paths>`.
Never `git add -A`, `commit -a`, reset, restore, checkout, stash, clean, merge, pull, rebase. Never run the whole suite.
