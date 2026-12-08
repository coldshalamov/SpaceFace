# fh2-feel-swarm-curve-28: The Shipworks fit screen shows primitive ranks

- **Player gets:** At Shipworks you see your fitted ranks as the same cards and pips as Swarm and can buy and fit more.
- **Feel / skill / environment:** Feel: one visual language across both doors. Skill: your build is visible on the ship you own. Environment: n/a.
- **Design call:**
  - The Shipworks station tab (src/ui/station/screens/shipworks.js, layouts in src/ui/orrery/station-shipworksLayouts.js) gains a fit panel reusing the pilotCards faces from job 05. No new screen.
- **Build:**
1. Fit panel; add a catalog id station-shipworks-fit to uiBenchCatalog.mjs; shoot station-shipworks-fit; --walk; open the PNG.
- **Files:** src/ui/station/screens/shipworks.js, src/ui/orrery/station-shipworksLayouts.js, src/ui/pilotCards.js, scripts/lib/uiBenchCatalog.mjs. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** Shipworks tab. No flag.
- **Check:** node scripts/ui-bench.mjs --shot=station-shipworks-fit then --walk; open the PNG
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-27b, fh2-feel-swarm-curve-05
- **Wave:** 4
