# fh2-content-first-hour-kiln-wager-and-run-over-line: Kiln offers a wager and has the last word on Run Over

- **Player gets:** Round 1 carries a Kiln wager card (skippable) and Run Over ends on one Kiln line, with her portrait and a room line for each arena she hosts.
- **Feel / skill / environment:** Feel: Swarm is the colony's blood sport on Kiln's floor. Skill: the wager rewards a stated goal. Environment: three rooms, one host.
- **Design call:** Advisor call 2: Kiln's round-1 line is owned by `feel-swarm-curve.30`; this job writes the wager card (three wagers: no hull damage in round 1, chain 10, boss without losing the sigil; pay +10% scrap each, deadpan ledger voice, text first), the Run Over line (one of eight by cause of death, data in `swarmCourseCast.js`) and the portrait at the Run Over header. Room lines are the room-line-variants job.
- **Build:** 1. Wager data and card. 2. Run Over line table. 3. Portrait draw. 4. Test wager payout.
- **Files:** `src/data/swarmCourseCast.js`, `src/ui/screens/crucible.js`, `src/ui/orrery/crucible-resultsLayouts.js`, `test/swarm-kiln-wager.test.mjs`. **Lane:** screens
- **Deletes:** none
- **Done means on:** Swarm round 1 and Run Over.
- **Check:** `node --test test/swarm-kiln-wager.test.mjs`; `node scripts/ui-bench.mjs --shot=crucible-results --walk`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-30, fh2-content-first-hour-one-press-play, fh2-feel-swarm-curve-19, fh2-feel-environment-foundry-first-frame, fh2-feel-swarm-curve-16, fh2-content-first-hour-kill-record-delete, fh2-content-first-hour-run-over-build-and-again, fh2-content-first-hour-rounds-11-14-answer-rocks
- **Wave:** 4
