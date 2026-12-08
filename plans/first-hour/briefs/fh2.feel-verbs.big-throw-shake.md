# fh2-feel-verbs-big-throw-shake: A big throw landing kicks the camera, once

- **Player gets:** The camera gives one short directional kick when a heavy thrown body lands, aligned with the hit; nothing else shakes it.
- **Feel / skill / environment:** Feel: weight on the beats that earn it. Skill: only a throw that connects hard moves the camera, so it marks mastery. Environment: no room-blast shake (R10 stands).
- **Design call:** R10 and dossier 06: shake only for your own hull hits (8 percent of hull) and hero beats; regression row 4 suggests heavy throw impacts as hero beats. Kick = 0.18 world units, 120 ms, critically damped, direction = `impactNormal` from the `hero:beat` payload projected to screen, one per beat, no rotation, no random noise. It goes through the existing `shakeAdmission` gate (`gate.motion('kick', cause, ...)`, causes `throwKillHeavy`, `ploughKill`, `bossBreak`), which is already the one admission path for every camera kick. It does NOT go through the camera request queue of `fh2-feel-frame-10`: that queue owns framing looks (subject, hold, return); a kick is motion on top of the frame, so there is no second camera input.
- **Build:**
  1. In `src/render/camera.js` add the directed kick, fed from the `hero:beat` subscriber in `time-beats-presentation` (one call per beat, so it never doubles with the stop); payload has `impactNormal` (owned by `hero-beat-world-stop`).
  2. Reduced effects: no kick when `beatEffectsAllowed(state)` is false.
  3. Test `test/big-throw-kick.test.mjs`: one kick per beat, none under cooldown, none for reduced effects, direction follows the normal.
- **Files:** src/render/camera.js, src/render/shakeAdmission.js, test/big-throw-kick.test.mjs (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Land any heavy thrown kill. Lands switched on, no flag.
- **Check:** node --test test/big-throw-kick.test.mjs test/shake-admission*.test.mjs
- **Budget:** 40
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-hero-beat-world-stop, fh2-feel-verbs-time-beats-presentation
- **Wave:** 2
