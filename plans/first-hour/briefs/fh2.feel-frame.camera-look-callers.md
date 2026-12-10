# fh2-feel-frame-camera-look-callers: Every look the camera queue knows has a live caller

- **Player gets:** A champion's arrival and a shatter kill each get the short, readable look the queue was built for, and docking gets one look instead of a second zoom writer; the shot always returns to you.
- **Feel / skill / environment:** Feel: directed moments, one at a time (R10, R23). Skill: a kill you earned gets a beat of cinema. Environment: the room introduces its champion.
- **Design call:** The queue (`cameraDirector.requestLook`, job 10) is the one owner of looks. At HEAD only `death` and `bossBreak` are ever requested: `bossEntrance`, `heroBeat`, `dock` and `scripted` are rows no live code sends, and the dock still goes through `pushZoom(0.25, 0.9)` in `uiRoot.js` (the queue's `dock` row holds the same 0.25 for the same 0.9 s). Producers: `bossEntrance` where `feel.js` arms the champion-kill beat for a wave, subject the champion hull; `heroBeat` on `combat:shattered` (a TK shatter kill; emitted today, no listener), subject the kill position; `dock` where `uiRoot.js` calls `pushZoom` today. `scripted` has no named producer in any brief: its row goes.
- **Build:**
  1. Request the three looks from their producers, through `requestLook` only.
  2. Delete the dock `pushZoom` call they replace and the `scripted` row with its test.
  3. Rewrite the governor test so each kind is requested the way the game requests it (through its producer), not by calling `requestLook` by hand.
- **Files:** `src/render/feel.js`, `src/render/camera.js`, `src/render/cameraDirector.js`, `src/ui/uiRoot.js`, `test/camera-director-governor.test.mjs`. **Lane:** render
- **Deletes:** The dock `pushZoom` call and the `scripted` look row.
- **Done means on:** A champion wave, a shatter kill and a dock, on the default launch.
- **Check:** own-tree `node --test test/camera-director-governor.test.mjs test/cx-019-camera-framing.test.mjs`; one clip of a champion entrance, judged by playing it once.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-feel-frame-10-camera-request-queue, fh2-feel-frame-11-throw-release-second-point
- **Wave:** 4
