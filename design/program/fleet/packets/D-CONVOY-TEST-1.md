# D-CONVOY-TEST-1 — the convoy and living-universe checks fly real ships again (gate 8 on d0621663b25)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: pre-push gate 8, fix-soon on d0621663b25 ("One flight system").

Changes: Commit d0621663b25 deleted the legacy fallback flight controller and swapped flightV3 in by alias. Two headless checks still run on physicsBackend 'custom'. On that backend flightV3 returns early ("waiting for rapier-dynamic physics authority") and sends no motion commands, so convoy haulers are never flown. The end-to-end case "the convoy physically arrives and presses the market once" is red, or passes without testing anything.
- test/convoy-transit-critical.test.mjs: :28 imports, :53 sets physicsBackend='custom'.
- scripts/check-living-universe-events.mjs: :351, :380, :402, same stack.
Boot these cases on rapier-dynamic and call physics.prepareBackend the way the other native tests do (find one with `git grep -n "prepareBackend" -- test | head`). If a case only ever proved the old kinematic legacy-flight stack, delete that case and say so in the commit. Tests and the check script only; no src change.

Number: `node --import ./scripts/test-kit/register.mjs --test test/convoy-transit-critical.test.mjs` passes, and the convoy case actually moves a hauler (assert its position changed). `node scripts/check-living-universe-events.mjs` exits 0.

Budget: 40 minutes.

## Files
test/convoy-transit-critical.test.mjs
scripts/check-living-universe-events.mjs

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

## Check
The two commands under Number. No game boot. No simulation source touched, so check:sim is unaffected.

## Do not touch
Anything outside the two files above.
