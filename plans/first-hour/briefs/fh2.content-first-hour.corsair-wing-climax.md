# fh2-content-first-hour-corsair-wing-climax: Round 10 is the Corsair Wing, and breaking it is the payoff before the first Bench

- **Player gets:** Five raiders fly one mind. Tie two together or put a body through the line and the formation shatters, a stencil FORMATION BROKEN lands, and the Bench after it carries a boss-spoils item.
- **Feel / skill / environment:** Feel: the first boss you beat by thinking about the room, ten rounds in. Skill: the break is the mark of a thrown body or a tie, not of gun damage. Environment: the formation is physical, five hulls with 60 WU spacing, so the room (a rock, a plate) is the lever.
- **Design call:** The trick is built (`src/systems/swarmBossTricks.js`: one squad id, 60 WU spacing, a tie or body through the line breaks every slot inside two seconds; it emits `swarmBoss:formationBroken`). This job authors the moment, mirroring `maw-climax`: (1) on the FIRST `formationBroken` of a fight, 60 ms world stop (the hero-beat primitive), stencil kill word FORMATION BROKEN through the existing kill-word path, Kiln line "Five minds. Now none." (eight words or fewer, `swarmBossTricks.js` data); (2) the round-10 clear sets `run.bossSpoils = true` and `first-bench-shelf` lists one extra rare-framed item marked BOSS SPOILS when it is set (this job writes the flag and the shelf reads it); (3) a clear with the break earns the mastery mark `corsair_break` from `fh2-feel-verbs-mastery-marks`. Clearing without the break still pays the spoils, but not the mark: the skilled path is marked, never gated.
- **Build:**
  1. Emit the beat on the first break in `swarmBossTricks.js` and add the Kiln line to its data.
  2. Set `run.bossSpoils` on the round-10 clear; add the shelf read in `swarmMode.js` one-line hunk.
  3. Test: the first break emits the beat once; the re-formation and second break do not; a clear without a break sets the flag but no mark.
- **Files:** `src/systems/swarmBossTricks.js`, `src/data/swarmBossTricks.js`, `src/data/swarmMode.js`, `test/swarm-corsair-climax.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** Swarm round 10 on the ordinary route.
- **Check:** `node --test test/swarm-corsair-climax.test.mjs test/swarm-boss-tricks.test.mjs`; `npm run -s check:sim`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-maw-climax, fh2-content-first-hour-first-bench-shelf, fh2-feel-verbs-mastery-marks, fh2-feel-verbs-hero-beat-world-stop
- **Wave:** 4
