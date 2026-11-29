# SWARM-RAMP-2 — land the forty-body Brood cap without breaking the deep rounds

Seat: Devin SWE-2.1 Max. Data + tests only (no game boot needed). Commit when green, staging ONLY the
files named here by exact path (`git add -- <path>`, `git commit -- <paths>`; never `git add -A`, reset,
restore, stash, checkout or clean — other agents' uncommitted work is in this tree). Push to origin
master (merge, never rebase). Write RECEIPT.md with RAW test output.

## Where it stands
The owner ruled fights are composed episodes of distinct kinds, "dozens, not hundreds" (R19 in
design/overhaul/00_RULINGS.md). The UNCOMMITTED edits in src/data/swarmBrood.js, src/data/swarmBroodLate.js
and src/data/swarmMachine.js cap the Brood at 40 bodies (rounds 1-6 authored 12/14/16/18/12/26, then one
body a round to 40 at round 20, held; champion rounds keep the full room; late/Machine `cohort` numbers
read as a SHARE of the old 400-body room via swarmBroodCohortCount, with `minGroup` floors). The new
test test/swarm-ramp-cap.test.mjs passes. Read `git diff -- src/data/swarmBrood.js src/data/swarmBroodLate.js src/data/swarmMachine.js`.

## Six tests the cap breaks (all deep rounds; fix them)
Each was green with the committed (HEAD) Brood files and red with the cap:
1. test/swarm-brood-bosses.test.mjs (or the file holding it) "the queen wave fields the flood — every body a mite, at the full population curve": pins 400. This pins the OLD rule: rewrite it to the new rule (her flood is every body a mite at SWARM_BROOD_MAX), saying so in the message.
2. "the held share never leaves the population law: alive plus owed equals the plan" — "the held share still reads as owed".
3. "poxsac: births funded by flag — only an explosive cause stops her tide" — "her tide was never held back from the mite share".
4. "poxsac births mites on her own cadence, speaking her authored line once" — "she was assigned no tide".
5. "an assembler cannot consume or mint from a partial cluster at completion" — "a restored full cluster can mint" (0 !== -1).
6. "the cracked shell throws, splashes and spends exactly like the six — and the splash honors kill-gates" — "wave 29 fields the fodder".
Find each with `grep -rn "<title>" test`. For each decide: is the test pinning the old 400-body room size (then fix the fixture/expectation and say why in the message), or does the cap break a real behavior (a family that must keep its tide/reserve/cluster/fodder at 40 bodies — then fix the fold/reserve logic in the three data files so the behavior holds inside the cap: e.g. hold back the poxsac tide from the room's mite share proportionally, keep at least the fodder a family needs, let the assembler's cluster size scale or floor)? Prefer fixing behavior over weakening a test that describes something the player sees.

## Already failing before the cap (NOT yours; leave them)
fix-boss-round-debut, inf-bank-cascade-yield, inf-brood-burst-read, inference-swarm-brood-repair, swarm-942-bank-corridor,
swarm-bank-native-line, swarm-brood-debuts, swarm-late-roster-band3, swarm-machine-families (some cases),
w-bloom-low-remains-late: 11 cases fail identically with the committed Brood files. List them in the receipt only.

## Checks
- `node --test test/swarm-ramp-cap.test.mjs test/swarm-causality.test.mjs` plus every test file that
  imports swarmBrood.js / swarmBroodLate.js / swarmMachine.js (grep -rlE "swarmBrood(Late)?\.js|swarmMachine\.js" test).
- `npm run check:sim` must print sha 4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc.
- Print per-round Brood totals for rounds 1-30 (swarmBroodPopulation and the folded plan total) into the receipt.
Commit early once the six are green, then polish. Never end your turn before RECEIPT.md is written.
