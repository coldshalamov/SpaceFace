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
