# fh2-engine-render-resolution-setting: Settings: 720p or 1080p scene

- **Player gets:** A Video setting chooses the scene resolution: 720p (default) or 1080p for a stronger machine. It applies on the next launch.
- **Feel / skill / environment:** Feel: sharp by choice, never switched behind your back. Skill: none. Environment: none.
- **Design call:**
- Screens half of `frame-contract-one-cap`: one row "Scene resolution: 720p / 1080p" in the Video tab, stored as the existing render-scale key, read once at boot. No Auto option (owner rule: no runtime adaptive quality).
- **Build:**
1. Add the row to the Video tab with a plain note "Takes effect next launch".
2. Map it onto the existing render-scale key in `videoSettingsDefaults.js` (default 720p).
3. Bench still of the Video tab (`--shot=settings-video`); open it and `--walk` the row.
- **Files:** src/ui/screens/settings.js, src/ui/views/settingsControls.js, src/core/videoSettingsDefaults.js, test/settings-resolution.test.mjs (new). **Lane:** screens
- **Deletes:** Any Auto resolution option.
- **Done means on:** Settings, Video tab.
- **Check:** `node --test test/settings-resolution.test.mjs`; `node scripts/ui-bench.mjs --shot=settings-video --walk` opened by eye.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-frame-contract-one-cap
- **Wave:** 2
