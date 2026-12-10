# fh2-feel-environment-machine-kill-word: A machine kill is stencilled on the floor and pays out loud

- **Player gets:** When the furnace, press or crusher takes a hull you threw, a stencilled word (FURNACE, PRESSED, CRUSHED) slaps up at the machine and a pay pop shows the 2.5x Scrap, so you know the throw was the skill and the room paid for it.
- **Feel / skill / environment:** Feel: the machine eats and the room shouts. Skill: the word marks a thrown kill, never an idle one. Environment: the word sits at the machine, not on the HUD.
- **Design call:**
  - Advisor call 1: kill words are stencilled, shown only for multi-kills and hero beats, one at a time (1.2 s rate limit). A machine kill with player provenance is a hero beat on that same surface; no second surface.
  - Words: furnace "FURNACE", press "PRESSED", crusher "CRUSHED", billet "FLATTENED". The pay pop reuses the existing pay line at the kill point with the multiplier shown (x2.5).
  - Only kills that pass the player-provenance rule (R11) show the word; a machine eating an unmoved hull stays silent.
- **Build:**
  1. Find the kill-word surface (`git grep` the multi-kill word source in `swarmJuice.js` and `hudAdapter.js`) and add the four machine words as rows keyed by the kill cause plus machine id.
  2. Emit the machine id on the room-kill event from `survivalArena.js` only if it is not already on the payload (read-only otherwise).
  3. Shoot a swarm-hud still with a machine word; open the PNG.
- **Files:** `src/data/swarmJuice.js`, `src/ui/orrery/hudAdapter.js`. Read only: `src/systems/survivalRewards.js`, `src/systems/survivalArena.js`. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** The first thrown machine kill of a round shows its word on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** node scripts/ui-bench.mjs --shot=swarm-hud (open the PNG); node --test on swarm juice tests (git grep -l swarmJuice -- test). Never a game boot.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-foundry-machines-catch-throws, fh2-feel-swarm-curve-32b, fh2-converge-kill-words-sim-marker, fh2-converge-kill-words-one-surface, fh2-converge-kill-words-sim-marker, fh2-converge-kill-words-one-surface
- **Wave:** 3
