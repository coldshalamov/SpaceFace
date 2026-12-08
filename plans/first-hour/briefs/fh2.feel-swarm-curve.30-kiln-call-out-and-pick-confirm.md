# fh2-feel-swarm-curve-30: Round 1 ends with one Kiln line, then the hand; taking a card is a beat

- **Player gets:** As round 1 ends Kiln says one line in her voice, the hand drops in, and picking a card gives a short confirm: the others fall away and the next shot flares.
- **Feel / skill / environment:** Feel: a first moment, not a menu; the Pit announces it. Skill: the player learns that a rank changes the next shot before round 2 begins. Environment: Kiln speaks for the arena (advisor call 2: Kiln gets one round-1 line, plus the wager card and the Run Over line).
- **Design call:**
  - Advisor call 2: "Kiln gets one round-1 line"; the neutral announcer is deleted. The existing teach card stays; it is not replaced.
  - Order at the round-1 clear: stencil round-clear beat, one Kiln line (deadpan, under 8 words, naming the choice), then the hand. The line shows once per run, round 1 only.
  - Pick confirm, 300 ms total and never a timer on the player: the chosen card holds and brightens, the other two fall away, the pips fill, then the round starts; the first shot after it gets the rank flare (job 08) and the pick sound (job 07).
- **Build:**
1. Add the Kiln round-1 line to the one surface the house voice uses (the round-banner text source; find with git grep "Kiln" in src/data and src/ui).
2. pilotCards.js confirm animation (CSS transform and opacity only).
3. Shoot swarm-teach and pilot-cards; open the PNGs.
- **Files:** src/ui/pilotCards.js, src/ui/pilotCardsCss.js, src/data/swarmJuice.js. **Lane:** screens
- **Deletes:** The neutral announcer line for round 1, if it is still there.
- **Done means on:** Every run, at the end of round 1. No flag; wired into the ordinary route.
- **Check:** node scripts/ui-bench.mjs --shot=swarm-teach and --shot=pilot-cards; open the PNGs
- **Budget:** 55 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-05, fh2-converge-kill-words-sim-marker
- **Wave:** 2
