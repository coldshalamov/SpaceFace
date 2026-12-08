# fh2-feel-verbs-time-beats-presentation: One owner for every beat that bends time: hero stop, boss slow, death slow

- **Player gets:** A heavy hit stops the whole fight for 60 ms: ship, enemies, sparks and camera freeze together, then snap back. Nothing else holds the camera alone any more.
- **Feel / skill / environment:** Feel: the world flinches as one, a punch. Skill: only the four hard moves earn it, at most once per 0.8 s, so a clean chain reads as rhythm. Environment: the stop is skipped for reduced-effects players, so accessibility is never traded for weight.
- **Design call:** Advisor call 1 (binding): hero stop at most 60 ms through timeEffects, 0.8 s cooldown. One presentation file, `src/render/timeBeats.js`, owns a table of beats; each row is `{ scale, holdMs, easeOutMs }`: `hero` = 0.001 / 45 / 15 (60 ms total), later rows added by `fh2-feel-verbs-death-beat` (0.3 / 400 / 100) and `fh2-feel-verbs-boss-kill-moment` (0.35 / 600 / 150). Each row calls `timeEffects.holdFor(source, row)` from the sim-owned `hero:beat` event; the lowest scale wins by the existing composition (telekinesis slow time and a beat never stack deeper than the lower one). The full-effects gate stays in front of every row: `arcadeEffectsLevel(settings) === 'full'` and `!motionReduce` (the gate feel.js had at line ~1433; keep it, do not lose it). This same file exports `beatEffectsAllowed(state)` that rumble, boss slow and death slow reuse, so reduced-effects is one rule. The existing camera-only hold is deleted, and with it the dead second slow-time remnants in `feel.js` named below.
- **Build:**
  1. Create `src/render/timeBeats.js`: the row table, `beatEffectsAllowed`, and a subscriber registered from the renderer that listens to `hero:beat` and requests the `hero` row.
  2. Delete from `src/render/feel.js`: `_holdCameraBeat` (~1348-1354) and both callers (the razor line ~1249 and the boss-break block ~1428-1437 with `_pendingSwarmBossBeat`, `_swarmHeroHoldCooldownS`, `SWARM_HERO_HOLD_REARM_S`, `HS_CAMERA_HOLD_MAX`); the razor `punch.hsDur` field in `masslinePresentation.js` rows is then unread: delete it too. Delete the `hitstop()` path in `src/render/camera.js` (~884-896) except the death-camera hold (`DEATH_CAM_HOLD_S` push stays) and `hitstop()` in `shakeAdmission.js` (the sim gate replaced it); keep `CAMERA_CAUSE_CLASS` for kick and trauma admission.
  3. Test `test/time-beats.test.mjs`: a `hero:beat` requests the source once; it expires at 60 ms on a fake wall clock and the scale returns; with telekinesis active the lower scale wins; with reduced effects nothing is requested.
  4. `npm run -s check:sim` must not move (presentation only).
- **Files:** src/render/timeBeats.js (new), src/render/feel.js, src/render/camera.js, src/render/shakeAdmission.js, src/render/masslinePresentation.js, src/render/renderer.js (one subscribe call), test/time-beats.test.mjs (new). **Lane:** render
- **Deletes:** The 50 ms camera-only hold, its second cooldown copy, `_holdCameraBeat` and the `hsDur` field; this also absorbs the old feel-deletes job (the dead bullet-time remnants of feel.js are exactly the hold path above; the Gyre Snare camera branch belongs to `fh2-feel-frame-09-delete-gyre-camera-branch`).
- **Done means on:** Any heavy throw kill, plough kill, razor release or boss break in Swarm or Adventure.
- **Check:** node --test test/time-beats.test.mjs test/shake-admission*.test.mjs test/feel*.test.mjs; npm run -s check:sim
- **Budget:** 60
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-hero-beat-world-stop
- **Wave:** 2
