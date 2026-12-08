# fh2-feel-verbs-mastery-marks: The game stamps your firsts: first rope, first throw, first razor, first heavy throw-kill, first plough, first big box

- **Player gets:** The first time you pull off each of six moves, a stencil stamp lands top centre (0.9 s) and never again; the first minute is marked, not only the late game.
- **Feel / skill / environment:** Feel: a moment, like a fighting game announcing a first combo. Skill: the explicit marker of skill gain, one per verb (rope, telekinesis, plough, throw), starting inside the first minute. Environment: the stamp names what the room allowed, e.g. "PLOUGH: 3 KILLS, ONE ROCK".
- **Design call:** Owner: moments tied to skill gain, explicit and implicit. This is the PRESENTATION half only. Detection, persistence and the migration belong to `fh2-content-first-hour-mastery-feats` (store `feats` in the achievements store, event `feat:earned { id, wave }`, old profiles load with `feats: {}`); that job now carries eight rows and this job subscribes to its event, so there is no new save shape here. The six stamps and their detecting events (named in the feats job): first rope latch (`tether:latched`), first throw (`massline:throw`), first razor release (`tether:releaseRated`, `classification === 'razor'`), first heavy thrown kill (`hero:beat` cause `throwKillHeavy`), first plough kill (`hero:beat` cause `ploughKill`), first telekinesis box catching three or more (`telekinesis:cast`, `thrown.length >= 3`). Razor, heavy throw-kill and plough are already hero beats, so their stamp adds NO extra stop and NO extra sound (the hero beat plays its own); the other three play `sfx_mastery_stamp` (quiet). No world stop anywhere in this job, and `sfx_round_clear` is not reused. The aim-tag mass ratio is not here (see `line-aim-mass-tag`).
- **Build:**
  1. Subscribe to `feat:earned` in `src/systems/swarmJuice.js` (after `impact-chain-table` has edited it) and forward to the HUD word path with the stamp text per id.
  2. Render the stamp in `src/ui/swarmJuiceHud.js` with the stencil face.
  3. Test `test/mastery-marks.test.mjs`: each feat id gives one stamp with the right text, a repeated id gives none, hero-beat feats do not request a sound.
- **Files:** src/systems/swarmJuice.js, src/ui/swarmJuiceHud.js, test/mastery-marks.test.mjs (new). **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** Do any of the six in the first hour. Lands switched on, no flag.
- **Check:** node --test test/mastery-marks.test.mjs; node scripts/ui-bench.mjs --shot=swarm-juice (open the PNG)
- **Budget:** 50
- **Seat:** lane
- **Depends on:** fh2-content-first-hour-mastery-feats, fh2-feel-verbs-impact-chain-table, fh2-converge-tumble-pin-credit
- **Wave:** 3
