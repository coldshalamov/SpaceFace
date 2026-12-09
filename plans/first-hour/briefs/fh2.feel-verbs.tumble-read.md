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
- **Lead amendment (12-09, verified at HEAD — overrides owner/files/dependency above):**
  1. **Seat: deepseek 3D route.** Built via `opencode run -m opencode/deepseek-v4.1-flash-free`, iterated several rounds against stills (tumbling hull readable at play zoom, trail present, recovery burst visible, no double emission). Ember does not build it.
  2. **Real owner is `src/render/vfx.js`** — its tumble loop (~:15412-15700) already emits recovering RCS jets, motion-trail streaks, centrifugal sparks, shards and corkscrew wisp. Add `src/render/vfx.js` to Files and extend THERE (one emitter helper called from that loop, existing families); do NOT emit a second time from `shipMicroMotion.js` (it has no VFX owner/camera — step 1's premise is void). `emitTumbleTrail(owner,entity,dt)` does not exist yet; create it in `shipManeuverVfx.js` following its `(owner,payload,helpers)` pattern (wired only from vfx.js:927,11401,15520). Recovery burst must integrate with existing recovering jets — no double burst. Emitter cap 12 nearest camera lives in vfx.js where camera exists.
  3. **Plume flicker re-scoped:** sustained plume lives in thruster material files NOT in scope — that claim is dropped. Stutter = plume dash-flash stutter on tumbling hulls via `shipManeuverVfx` (_plumeDashPending pattern), 14 Hz. Say so in report; do not edit plumeFoldField/flowFlipbookMaterial.
  4. **Mode string:** `shipMicroMotion.js:376` checks `mode==='recover'` vs canonical `'recovering'` (masslinePresentation:635) — fix to canonical if your path reads it.
  5. **Dependency void:** `fh2-feel-verbs-verb-stills` was reverted (eb7988da3d; stages files absent at HEAD) despite status-tool "landed". Proceed without it: proof = unit test (cadence/cap/burst-once/no-emission-when-not-tumbling through live vfx loop helpers) + existing world-stills foundry stills opened for tumble read; state honestly if no still shows a tumbling hull.
  6. `shipMicroMotion.js` carries an unrelated dirty bench-toggle hunk — own-commit begin first, commit only yours.
- **Budget:** 75
- **Seat:** deepseek (amended)
- **Depends on:** fh2-feel-verbs-verb-stills
- **Wave:** 1
