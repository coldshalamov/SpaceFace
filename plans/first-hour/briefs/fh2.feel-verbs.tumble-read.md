# fh2-feel-verbs-tumble-read: Knocked ships visibly tumble: smoke, sparks, stuttering jets, a hot recovery burst

- **Player gets:** A Wasp hit hard spins end over end trailing smoke and sparks, its engine plume stutters, and on recovery its jets flare hot; at 40 px it still reads as a tumbling bowling ball.
- **Feel / skill / environment:** Feel: a bowling ball with a visible spin. Skill: the player sees which enemies are helpless projectiles and which have recovered, so throws chain. Environment: with Foundry floor law on, tumbling bodies skid and settle and the trail follows them.
- **Design call:** Advisor call 1 (binding): "Tumble: add the smoke-and-spark trail, flickering running lights and a hot RCS burst on recovery, with no rim glow." Decisions: (a) the trail goes out through ONE emitter helper, `emitTumbleTrail(owner, entity, dt)` in `src/render/vfx/shipManeuverVfx.js`, on today's smoke-puff and spark families in `vfx.js`; the one-particle-engine job `F4-VFX` (R4) moves that single helper onto the GPU pool later, so this job does not depend on the pool flip and builds nothing on code R4 deletes. (b) Trail: a puff every 40 ms and a spark every 90 ms from the hull centre while `entity.presentation.tumble.mode === 'tumbling'` (already streamed), 0.6 s life, grey-brown smoke, orange sparks, scaled by hull radius. (c) The "running lights" flicker is cut: no per-hull light hook is verified to exist on every hull, so the stutter is on the engine plume (the plume already in `shipManeuverVfx.js`): intensity flickers at 14 Hz, 50 percent duty while tumbling. (d) Recovery (`tumble.recovering` edge): a 150 ms hot-white burst at the four corner jets. (e) No spin floor: the presentation shows the real spin from the sim, never a faked rate. No rim glow. Cap live trail emitters at 12 hulls, nearest the camera first.
- **Build:**
  1. In `src/render/shipMicroMotion.js` read the tumble state once per hull and call the helper; emit the recovery burst on the `recovering` edge once.
  2. Plume flicker in `shipManeuverVfx.js`.
  3. Test `test/tumble-read-presentation.test.mjs`: cadence, emitter cap of 12, burst once on the recovery edge, no emission when not tumbling.
  4. Look: `verb-stills` stage `tumble` at chase zoom; open the PNG.
- **Files:** src/render/shipMicroMotion.js, src/render/vfx/shipManeuverVfx.js, test/tumble-read-presentation.test.mjs (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Knock any enemy hard in Swarm round 1 (cannon or rope throw). Lands switched on, no flag.
- **Check:** node --test test/tumble-read-presentation.test.mjs; world-stills tumble still judged
- **Budget:** 75
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-verb-stills
- **Wave:** 1
