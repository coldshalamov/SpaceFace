# Moment Machine live adapter

The default `installLiveClipDirector(bus, { stateOf, tickOf, seedOf })` installs capture of the actual presented flight canvas, but only while Settings > Capture > Record flight clips is on (main installs it conditionally; a host without WebCodecs records no pixels and `status().pixelCaptureAvailable` says so).

`src/systems/killReplay.js` owns copied poses: 10 Hz, nearest twelve actors, thirty seconds. The worker mirrors only `replay.latestPoseSample`; the UI retains the bounded metadata history. Native video, renderer, Blob and bitmap objects stay out of GameState. Kill-cam body-ring behavior remains intact.

Capture is bounded to thirty seconds, ten frames per second, 640 px width and 32 MiB of encoded WebCodecs chunks. Pause and hidden windows stop capture. New game, load, menu and disposal release streams and clear recordings.

There is no in-game export surface: the Clips/Replay screens and their export path are deleted, and `exportSelectedMomentRequest` is deleted with them. Exportable encoding stays in git history for whoever builds an export button.

`tools/moment-machine/headedCapture.mjs` can consume the capture ring from an already-running public flight page for offline encoding. Without that page it reports `live-flight-page-required`; opening a menu or generating a title card never verifies video.

Focused checks: `test/flight-footage.test.mjs`, the existing kill-cam tests, and `test/moment-machine/moment-machine.test.mjs`. The obsolete unapplied patch was removed.
