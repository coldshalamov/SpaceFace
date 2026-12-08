# fh2-engine-render-hitch-ring-player-build: A quiet record of the worst frames in every session

- **Player gets:** No visible change; every session leaves a short log of its worst frames and what caused each, so hitches are found without extra play sessions.
- **Feel / skill / environment:** Feel: none. Skill: none. Environment: none.
- **Design call:**
- Dossier 07 decision 5, option A (owner left it to us): a silent hitch ring plus the session frame-rate log, no overlay, no hidden key. `core/hitchRecorder.js` and `core/hitchClassifier.js` exist; the player build keeps a 256-frame ring of frames over 25 ms with the classifier's class (compile, upload, GC, catch-up, worker stall) and writes it with the session log when the session ends or the page hides.
- Costs nothing per frame (typed array writes, no strings until the write).
- Wave 1 on purpose: the T4 run after wave 1 reads this ring to prove which hitches are real (advisor call 4 point 1, hitches first). `fh2-engine-render-sim-garbage` fixes the known sources in the same wave without waiting for the log.
- **Build:**
1. Make the recorder always on in the player build; ring is a typed array.
2. Write the ring in the session log on `visibilitychange` and `beforeunload`.
3. Test: 10,000 synthetic frames, ring holds the worst 256, class counts match.
- **Files:** src/core/hitchRecorder.js, src/core/hitchClassifier.js, src/core/frameTruth.js, src/main.js, test/hitch-recorder.test.mjs. **Lane:** sim
- **Deletes:** The dev-only gating of the recorder.
- **Done means on:** Always in the player build.
- **Check:** `node --test test/hitch-recorder.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
