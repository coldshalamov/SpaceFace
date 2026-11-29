# SNAPSHOT-REDS-2 — the remaining red tests outside the fast tier

Seat: ZCode GLM 5.3 Flash (or DeepSeek). Scoped test truth. Commit each file's fix alone (stage only your
own hunks, never `git add -A`). RECEIPT.md with RAW output per file. Do not boot the game.

For EACH: run it, read the failure, find what it was meant to protect, fix the RIGHT side (stale test ->
pin the current rule with the rule in the message; real bug -> smallest source fix). Never delete an
assertion without replacing it.
1. test/help-flight-verbs* — still expects Shove to set off Bomb charges; owner ruling R17 removed that
   ("Bomb: press 4 again to detonate. Shove does not detonate by rule"). Update the test to R17.
2. The onboarding line "Latch it. Massline." uses the word "Massline", which ruling R18 bans from player
   text (design/overhaul/00_RULINGS.md R18; `npm run check:plain-words`). Find it (grep -rn "Massline" src/
   onboarding src/data src/ui) and say "the Line" instead; run check:plain-words.
3. test/ring-working-berth-readers* — the acquisition caption comes back empty.
4. test/zc-seed-st-04* — the scanner prompt.
5. test/swing-01* — thrown kills average 1.9 against a 2.0 bar (decide: real tuning regression vs flaky bar).
6. test/pq-032-00*, test/sg02-contact-spin*, test/chain-reaction-determinism*, and the X-08 case in
   test/tumble-fling-attribution* (the last two test code SWARM-TRUTH-1 changed: check they pin the
   NEW causality rule — player-rooted chains pay, uncaused ones do not — before changing anything).
Finish with a before/after status table.
