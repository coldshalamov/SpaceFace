# Z-CARDS-LOOK-1 — judge the new Swarm level-up hand at a glance

Seat: zcode. Judge and report only: no edits, no commit. No game boots. No bench runs.
Checklist row: plans/first-hour/README.md, Swarm god-mode curve (the ranked draft landed in b5d7be239e3).

Changes: Open these stills that already exist and look at them:
- .devshots/ui-bench/pilot-cards.png (the level-up hand of three ranked cards)
- .devshots/ui-bench/crucible-door.png and .devshots/ui-bench/crucible-door--01-hitch-balanced.png through --14 (the Swarm setup screen)
Judge them as a player seeing them for the first time, in the middle of a fight:
- Does the hand read as "pick one of three" in under a second?
- Are the rank pips readable?
- Is the next-rank line legible at 1280x720?
- Does the +1 Shot card look like the strongest, most exciting pick?
- Does any card text clip, crowd, or repeat its header?
- Does the setup screen read cleanly with the Perks row gone (no hole where it was)?
Find the card's source files with `git show --stat b5d7be239e3` and read them, so every finding names a file and a selector or function.

Number: A ranked list of at most 6 findings in RECEIPT.md, each with what the player sees, why it hurts, the file plus selector or function, and the smallest fix. Then one line: "ship as is" or "fix N first".

Budget: 20 minutes.

## Files
None. Read only. RECEIPT.md in your run folder is the output.

## Do not touch
Every file. This packet edits nothing.
