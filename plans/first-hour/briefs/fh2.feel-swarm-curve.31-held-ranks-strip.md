# fh2-feel-swarm-curve-31: A one-line strip of what you hold: at the break, in pause and on Run Over

- **Rebased on b5d7be239e3:** No run.primitives: the strip reads each ranked card with swarmRunRank(run, id) from src/data/swarmRanks.js (SWARM_RANK_MAX and SWARM_RANK_SHOT_MAX give the pip totals). pilotCards.js already prints pip rows on cards (b5d7be239e3); reuse that pip helper.
- **Player gets:** A single line such as "Shot 3  Bounce 2  Pierce 1  Flame 2" shows the build you can say out loud, under the hand at each break, on the pause screen and on Run Over.
- **Feel / skill / environment:** Feel: pride in a build you can read. Skill: the strip is your skill gain in one glance. Environment: n/a.
- **Design call:**
  - One helper reads the pilot node counts through swarmRunRank and renders ordered by family; stencil face from the house voice. In the break it sits under the cards; in pause and Run Over it is one line below the stats. Never over the play area.
- **Build:**
1. Create the strip helper in pilotCards.js and reuse it in pause.js and the Run Over layout.
2. ui-bench shots: pilot-cards-ranked, pause, run-over; --walk pause.
- **Files:** src/ui/pilotCards.js, src/ui/screens/pause.js, src/ui/orrery/crucibleResultsLayouts.js, scripts/lib/uiBenchCatalog.mjs. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** Visible from the first pick on all three surfaces. No flag; wired into the ordinary route.
- **Check:** node scripts/ui-bench.mjs --shot=pilot-cards-ranked, --shot=pause, --shot=run-over; open the PNGs; --walk pause
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-05
- **Wave:** 2
