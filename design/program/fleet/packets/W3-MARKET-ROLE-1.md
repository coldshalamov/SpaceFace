# W3-MARKET-ROLE-1 — one market role classifier (waste audit W10)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: The producer/consumer classifier exists 3 times: src/economy/marketModel.js:562 roleFor (keep), src/ui/market/tradeLogic.js:221 stationRoleFor, src/ui/navigation/cargoDeck.js:69 stationRoleForCommodity. Export roleFor from marketModel.js, import it in tradeLogic.js (caller :180) and cargoDeck.js (caller :99), delete the two private copies. Add one table test: a commodity against every station type gives the same role from all three call sites (or assert a single definition by git grep). Verify the import direction creates no cycle (ui importing economy is the allowed direction).

Number: 3 definitions -> 1; the trade screen and cargo deck can no longer disagree with the market model.

Budget: 30 minutes.

## Files
src/economy/marketModel.js, src/ui/market/tradeLogic.js, src/ui/navigation/cargoDeck.js, test/market-role-one.test.mjs (new).

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
`npm run -s check:sim` must stay exact: run it through own-tree with your files as --own and compare with the golden at HEAD (hash 5d8d588f..., or whatever the golden at HEAD is when you run). This change moves no behaviour; a moved hash is a bug in your change. Also `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/<packet>`-style replays only if a fast one exists; do not boot the game. node --test the new test plus the existing market/trade/cargo tests (git grep -l roleFor).

## Do not touch
src/core/simLaneMain.js, src/systems/input.js, src/render/telekinesisVfx.js, src/render/bloom.js, src/systems/flight*.js, src/core/registry.js, src/runtime/* unless the audit names them for this family and the file is clean. Anything outside this family.
