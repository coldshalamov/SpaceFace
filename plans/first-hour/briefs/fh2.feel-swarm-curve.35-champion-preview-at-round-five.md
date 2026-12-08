# fh2-feel-swarm-curve-35: Round 5 ends with a preview of the first champion

- **Player gets:** At the round-5 break a short card names the round-6 champion and its trick, so the first one is never a surprise.
- **Feel / skill / environment:** Feel: the game tells you what is coming, in the arena voice. Skill: the player plans the build pick around it. Environment: n/a.
- **Design call:**
  - Reuse the existing champion-preview data (test/swarm-champion-preview.test.mjs pins it); draw one line under the held-ranks strip at the break (job 31), not a new overlay.
- **Build:**
1. Hook the preview into the break surface; ui-bench pilot-cards-ranked with the preview line; open the PNG.
- **Files:** src/ui/pilotCards.js, src/data/swarmJuice.js. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** Round 5 break. No flag.
- **Check:** node --test test/swarm-champion-preview.test.mjs; node scripts/ui-bench.mjs --shot=pilot-cards-ranked; open the PNG
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-17, fh2-feel-swarm-curve-31, fh2-converge-kill-words-sim-marker
- **Wave:** 3
