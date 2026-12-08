# fh2-feel-swarm-curve-17: The champion wears its name in stencil for the whole round

- **Player gets:** The champion carries a stencilled name and trick over its hull and on its off-screen arrow for as long as it lives.
- **Feel / skill / environment:** Feel: you know who you are hunting. Skill: read the trick, answer it. Environment: the nameplate never covers the play area; it sits over the hull and on the arrow.
- **Design call:**
  - Never fades (the fight is when the name matters). Draws on the existing boss-bar and target-label surface used by swarm-boss; hudAdapter.js only supplies the data (it is the read adapter, not a drawing surface). Stencil face from the house voice; warm tint, hull-attached, scaled so it reads at the Swarm base zoom.
  - Off-screen: the existing off-screen arrow gains the same short name.
- **Build:**
1. Data in hudAdapter.js; draw in the boss-bar and target-label surface (find the owner with git grep in tools/ui-bench-overlays.js and src/ui/hudBrackets.js).
2. Add catalog id swarm-champion to uiBenchCatalog.mjs; shoot swarm-champion and swarm-boss; open the PNGs.
- **Files:** src/ui/orrery/hudAdapter.js, src/ui/hudBrackets.js, tools/ui-bench-overlays.js, scripts/lib/uiBenchCatalog.mjs. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** Round 6 onward. No flag.
- **Check:** node scripts/ui-bench.mjs --shot=swarm-champion and --shot=swarm-boss; open the PNGs
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-16, fh2-feel-swarm-curve-05
- **Wave:** 3
