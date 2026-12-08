# fh2-converge-kill-words-one-surface: Kill words appear for multi-kills and hero beats only, in one place

- **Player gets:** A stencilled word slaps up when you wipe a pack in one throw or land a hero beat. Ordinary kills stay quiet, so the word means something.
- **Feel / skill / environment:** Feel: the room shouts only when you did something. Skill: the word marks a multi-kill or hero throw, the clearest read of skill gain. Environment: the word rides the kill point in the world.
- **Design call:** Advisor call 1 (README, Feel): stencilled kill words, multi-kills and hero beats only, one at a time (1.2 s limit). The sim half is `fh2-converge-kill-words-sim-marker` (emits `swarm:word`). This job is the screen half: `_onPopup` (`src/ui/swarmJuiceHud.js:696`, dead) becomes the one surface and subscribes to `swarm:word`, not to per-kill popups. It shows `swarmPopupText` words in the stencil face with the multiplier ("x2.5") when `mult` is present; one word on screen; a second word inside 1.2 s of the last replaces nothing and is dropped unless it is `hero` and the current one is `multi`, in which case it replaces it. The rate limit is a plain `lastWordAt` compare against `state.simTime` in this file; no ledger. `fh2-feel-environment-machine-kill-word` adds its four machine words as rows on this surface and depends on this job.
- **Build:**
  1. Subscribe `_onPopup` to `swarm:word` beside the `swarm:announce` subscription (line ~233); delete the "FIX-04 retired subscription" comment and the `swarm:killPopup` screen path nobody else reads.
  2. Add the 1.2 s `lastWordAt` gate and the hero-replaces-multi rule.
  3. Extend `test/swarm-kill-words.test.mjs` (screens half) with a stubbed bus: one `multi` shows one word; two `multi` inside 1.2 s show one; `hero` after `multi` replaces it.
- **Files:** `src/ui/swarmJuiceHud.js`, `test/swarm-kill-words.test.mjs`. **Lane:** screens
- **Deletes:** The retired-subscription remnants and the per-kill popup screen path.
- **Done means on:** In a Swarm run a multi-kill throw shows one stencilled word at the kill point; a single kill shows none.
- **Check:** node --test test/swarm-kill-words.test.mjs; `node scripts/ui-bench.mjs --shot=swarm-chain` and open the PNG (the multi-kill still).
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-converge-kill-words-sim-marker
- **Wave:** 1
