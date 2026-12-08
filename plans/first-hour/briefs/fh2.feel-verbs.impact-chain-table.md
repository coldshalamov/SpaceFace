# fh2-feel-verbs-impact-chain-table: One impact chain: flash, spark, stop, tumble, sound, score pop on one timeline

- **Player gets:** A heavy hit lands in a fixed, readable order: warm flash and sparks on the struck plate, the stop, the tumble, one heavy sound, a score pop where it happened.
- **Feel / skill / environment:** Feel: cause and effect readable in half a second. Skill: the chain grows with mastery (more bodies, more pops, a chain-tier word). Environment: the body hit is the event; the camera never shakes for the room.
- **Design call:** Owner R10: impact lands on the body hit; camera shake only for your own hull and hero beats. Advisor call 1: "Kill words are stencilled, shown only for multi-kills and hero beats." ONE timeline: the table holds offsets only, in `src/data/killBeat.js`, and every consumer reads t=0 from it (the hero stop's request in `time-beats-presentation` fires at the table's t=0, it has no offset of its own). Offsets: t=0 warm flash (`hullHitFlash`, two frames) and `bodyHitRead` sparks off the struck plate; t=0 hero stop if a hero beat; t+0 to 120 ms fireball sized by class on a kill; t+40 ms score pop at the body; t+60 ms stencil word only for a multi-kill (3 or more within 1.5 s) or a hero beat. Single kills show no word. Words spatter at the kill and fade in 0.8 s; the existing arena words keep their text. `combatPace` call, made: keep the adaptive-pace vignette that `renderer.js` reads (it is the player's own combat-pace texture and is not a runtime quality tier), delete only the unused `combatPace` row from the shake-cause table if nothing reads it; this is not an "adaptive quality" system and is left alone.
- **Build:**
  1. Move the scattered offsets (hullHitFlash timing, killBeat 0-120 ms, swarmJuice word timing) into the one exported table and read it from all three; delete the local constants.
  2. In `src/systems/swarmJuice.js` gate the kill word with the multi-kill/hero rule (consume `hero:beat` for the hero case); the word renderer uses the stencil face already shipped for the title. This job edits swarmJuice.js before `fh2-feel-verbs-mastery-marks` does.
  3. Delete the `?ovh06b=off` A/B switch and `globalThis.__ovh06bOff` in `src/render/vfx/bodyHitRead.js` (lines 16-21).
  4. Test `test/impact-chain-table.test.mjs`: offsets monotone, a single kill has no word, three kills in 1.5 s have one, a hero beat has one.
- **Files:** src/data/killBeat.js, src/render/hullHitFlash.js, src/render/vfx/bodyHitRead.js, src/systems/swarmJuice.js, test/impact-chain-table.test.mjs (new). **Lane:** render
- **Deletes:** The `?ovh06b=off` switch and three local timing constants.
- **Done means on:** Any kill in Swarm or Adventure. Lands switched on, no flag.
- **Check:** node --test test/impact-chain-table.test.mjs test/kill-beat*.test.mjs (swarmJuice.js is read by the sim only through events; run npm run -s check:sim only if the word gate moved a system file)
- **Budget:** 70
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-hero-beat-world-stop, fh2-converge-kill-words-sim-marker
- **Wave:** 2
