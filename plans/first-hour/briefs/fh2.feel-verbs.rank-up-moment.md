# fh2-feel-verbs-rank-up-moment: Taking a power card is a moment on your ship

- **Player gets:** When you pick a card, your ship flares in the card's colour for a quarter second and the stencil word names it ("+1 SHOT", "BOUNCE II"). Your next volley visibly shows it.
- **Feel / skill / environment:** Feel: you are getting stronger and the ship says so; the first step of the god-mode curve. Skill: the word and flare make the build a sentence you can say. Environment: it happens at the round break, in the calm, so it never fights a hit stop.
- **Design call:** On `run:primitiveRanked { id, rank }` (`fh2-feel-swarm-curve-01-primitive-table`): (1) the hull flash (`hullHitFlash` machinery, two frames) in the family colour (gun amber-white, body green, mind violet, line cyan) for 250 ms, no screen flash; (2) a stencilled word at the ship through the word path of `impact-chain-table`, 0.9 s; (3) the sound is `pick:rank` from `fh2-feel-swarm-curve-07` (no second voice here); (4) no world stop and no time effect: the break is not a fight. The new bolt look itself is `fh2-feel-swarm-curve-08`.
- **Build:**
  1. Subscribe in the presentation owner next to `hullHitFlash` and spawn the flash and word.
  2. Test `test/rank-up-moment.test.mjs`: one flash and word per ranking, colour by family, none when the event has no id.
- **Files:** src/render/hullHitFlash.js, src/systems/swarmJuice.js, test/rank-up-moment.test.mjs (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Pick any card at a round break. Lands switched on, no flag.
- **Check:** node --test test/rank-up-moment.test.mjs
- **Budget:** 40
- **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-04, fh2-feel-swarm-curve-07, fh2-feel-verbs-impact-chain-table, fh2-feel-verbs-mastery-marks
- **Wave:** 4
