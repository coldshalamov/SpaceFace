# ECONOMY-TABLE-1 — what an hour of each kind of work pays, measured (lock-free; no price changes today)

Seat: DeepSeek. No game boot, no game lock. Build map Chunk F item 1: no income-per-hour number exists, so prices
cannot be set against it.

## Do
1. Run the headless public-route balances (`src/balance/courierPublicRoute.js`, `hunterPublicRoute.js`,
   `prospectorPublicRoute.js`, and any sibling `*PublicRoute.js`). Run each for one simulated hour at every ladder phase
   they support, with fixed seeds, three seeds each. Read the files to learn how to drive them; add a small driver script
   under `scripts/` if none exists.
2. Write the table into `design/overhaul/06_PROGRESSION_AND_ECONOMY.md` §5 (create the section if missing). Columns:
   - activity;
   - ladder phase;
   - credits per hour (median and range over the seeds);
   - XP per hour;
   - risk events per hour.
3. Under it, a second table: every hull and every gear item in `src/data/` with its price, and the hours of each
   activity needed to buy it.
   - Flag anything that costs under 10 minutes or over 15 hours of the activity a player at that phase would actually
     be doing.
4. Write a **proposal** (not an edit) of the price and pay changes that make every activity at a phase pay within a
   third of every other (ruling R21: each rung its own game, none strictly beaten), as a table in the receipt.
   - **Do not edit any price or pay value in `src/` today.** The owner plays Adventure live tonight. The lead lands
     prices after the show.
5. Receipt: `.devshots/director/marathon/ECONOMY-TABLE-1.RECEIPT.md`. Commit the doc, the receipt and any driver
   script by exact paths.

## Rules
Shared checkout; never stash, reset, amend or rebase. Never write the word "demo".

## Continue (2026-12-01 22:30, lead)
The 15:40 run was cut off and never wrote an exit. It left three things, which are yours:
- the untracked `scripts/economy-hour-table.mjs`;
- edits in `src/balance/prospectorPublicRoute.js`;
- a deleted `.devshots/economy/README.md`.

1. Save them first: `git diff -- src/balance/prospectorPublicRoute.js > .devshots/codex/orphans/ECONOMY-TABLE-1.patch`, and copy the untracked script into `.devshots/codex/orphans/ECONOMY-TABLE-1/`.
2. Finish the packet: the table script runs and writes its table, and the balance change has a test.
3. `npm run check:sim` must pass. If the balance change is meant to move the simulation, re-record the golden in the same commit and say so; if not, a moved hash is your bug.
4. Restore `.devshots/economy/README.md` (`git checkout -- .devshots/economy/README.md`) unless the packet replaces it.
5. Commit each tested slice by exact paths, then `git push origin HEAD:master` (if it is rejected, `git pull --no-rebase --no-edit origin master` and push again).
6. Write the receipt the packet names, or `.devshots/codex/ECONOMY-TABLE-1.RECEIPT.md`, starting in plain words with done or not done.
