# fh2-converge-photo-mode-way-in: Pause gets its Photo door back

- **Player gets:** Pause the game on a big moment, press P or choose Photo on the pause bar, frame a clean shot (free camera, exposure, a Look control), and capture it. Settings already tells players this exists.
- **Feel / skill / environment:** Feel: a held beat to admire what you caused. Skill: the shot of a rock hitting a carrier is the player's mark of mastery. Environment: the wrecked room, held still.
- **Design call:** Converge queue row 56 and built-but-off, "photo mode is built and has had no way in since 12-06". Verdict ON, by restoration: bring back `enterPhoto` and the P handler from `44ee0f4e23d^:src/ui/screens/pause.js` into today's `src/ui/screens/pause.js` (read the old file with `git show 44ee0f4e23d^:src/ui/screens/pause.js`), and give its bar button gamepad focus (the reason it was removed). The photo state, free camera, exposure and Look cycle already live in `src/render/camera.js` (`isPhotoModeActive`, `cyclePhotoFilterLook`, looks chrome / warm / mono). Filters: delete `PHOTO_FILTERS_DEFAULT` (`camera.js:222`, in `test/fixtures/off-switch-baseline.json`); a photo starts with the first Look (chrome) applied, and the Look control cycles chrome, warm, mono, off. Esc or P leaves. `camera.js` edits are two constants only: the default Look (chrome) and the cycle list gaining `off`. Photo uses the existing pause freeze: it does not advance `simTime`, and the free camera moves on wall time only. Text the Settings hint at `settings.js:533` so it names the real control.
- **Build:**
  1. Read the old `enterPhoto` and the P handler; port them onto the current pause surface (keyboard P, mouse button, pad focus, touch button).
  2. Delete `PHOTO_FILTERS_DEFAULT`; initial photo state applies the default Look; add "off" to the cycle.
  3. Rewrite `test/pq-159-03-photo-mode.test.mjs` (assertion: first Look chrome on entry, message "a photo starts with the chrome Look") and `test/fb-photo-filters.test.mjs` (cycle chrome, warm, mono, off, back to chrome); add one assertion that the pause bar lists Photo and is pad-focusable.
  4. Leave the baseline entry to the closeout job.
- **Files:** `src/ui/screens/pause.js`, `src/render/camera.js`, `src/ui/screens/settings.js`, `test/pq-159-03-photo-mode.test.mjs`, `test/fb-photo-filters.test.mjs`, `test/photo-render-update.test.mjs`. **Lane:** screens (the `camera.js` hunk is two constants, read as data)
- **Deletes:** `PHOTO_FILTERS_DEFAULT`.
- **Done means on:** Pause shows Photo; entering holds the frame with free camera; leaving resumes the run.
- **Check:** `node scripts/ui-bench.mjs --shot=pause` and `--walk` the pause bar (keyboard and pad focus), and `--shot=settings-controls` (the hint now names the real control); open both PNGs; node --test on the three photo tests and test/no-new-off-switches.test.mjs.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-motion-one-owner-render, fh2-feel-frame-01-presented-pose-camera, fh2-feel-frame-03-free-pointer-no-pull, fh2-feel-verbs-time-beats-presentation, fh2-feel-verbs-big-throw-shake, fh2-engine-render-one-hitstop-writer, fh2-engine-render-readers-camera-vfx-move
- **Wave:** 2
