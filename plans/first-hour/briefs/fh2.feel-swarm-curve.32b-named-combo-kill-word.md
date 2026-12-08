# fh2-feel-swarm-curve-32b: The combo word draws in stencil, once

- **Player gets:** A stencilled word (FIRESTORM) slaps up near the action, once per combo per run.
- **Feel / skill / environment:** Feel: a moment. Skill: the word is your reward for reading the room. Environment: the word sits at the event point, not on the HUD.
- **Design call:**
  - Advisor call 1: kill words are stencilled and shown only for multi-kills and hero beats; combo words join that same surface and its rate limit (one word at a time, 1.2 s).
- **Build:**
1. Add the run:comboSeen listener to the kill-word surface (find it with git grep for the multi-kill word source in src/ui and src/data/swarmJuice.js).
2. Shoot a swarm-hud still with a combo word; open the PNG.
- **Files:** src/data/swarmJuice.js, src/ui/orrery/hudAdapter.js. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** First occurrence of each combo. No flag.
- **Check:** node scripts/ui-bench.mjs --shot=swarm-boss (and the hud still that carries kill words); open the PNG
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-32, fh2-feel-swarm-curve-05, fh2-converge-kill-words-sim-marker
- **Wave:** 3
