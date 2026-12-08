# fh2-feel-verbs-wreck-split-chunks: A medium or larger kill announces its split, and the chunk cap is one number

- **Player gets:** Nothing new to see: the chunks you already get stay. The split now has a name in the event stream so it can be heard, and the live chunk population is capped by one law.
- **Feel / skill / environment:** Feel: every big kill breaks with a sound (the sound is in `silent-verbs-wiring`). Skill: late-run chains feed themselves (kill, rope the chunk, throw it). Environment: chunks obey the Foundry floor law.
- **Design call:** Advisor call 1: "today's chunks stay ... Add a sound-only beat on the wreck split, cap live chunks" and call 2: "small hulls die in one rupture; medium and larger get the long throwable death. This keeps the 40-chunk cap." Facts in code: the break-up is `src/systems/hullFracture.js` (authored seams, `hullClassForMass`), and its shared cap already exists: `PHYSICAL_BREAKUP_LAW.livePieceCap` = 32 (tear-offs, seam pieces and plating share it; new pieces are refused when full, ~line 506 and ~696). 32 is under the density ceiling of 40, so it STAYS the one cap: no second cap, no change to mass fractions or to the split. The only build is the event. Emit `wreck:split { pos, massClass, pieces }` ONCE per kill, at the spawn site of the lethal seam split, only when the victim's class is medium or larger; small hulls (the one-rupture death in `aftermathWrecks.js` arena shards) emit nothing. This job is the sole owner of the event; `silent-verbs-wiring` only consumes it.
- **Build:**
  1. In `src/systems/hullFracture.js` emit `wreck:split` where the seam-split pieces are minted, once per victim, with class and position (events carry no wall time).
  2. Test `test/wreck-split-event.test.mjs`: one event per medium-or-larger kill, none for small, none for refused spawns at the cap, cap stays 32.
  3. `npm run -s check:sim`: events only, so the hash must not move.
- **Files:** src/systems/hullFracture.js, test/wreck-split-event.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Kill a medium or larger hull in Swarm. Lands switched on, no flag.
- **Check:** node --test test/wreck-split-event.test.mjs; npm run -s check:sim
- **Budget:** 40
- **Seat:** lane
- **Depends on:** none
- **Wave:** 1
