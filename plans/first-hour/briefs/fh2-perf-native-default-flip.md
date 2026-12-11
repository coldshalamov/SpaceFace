# fh2-perf-native-default-flip: The world renders at 1080 rows by default, with a stamped one-time migration of old 720 profiles

- **Player gets:** A sharp picture on a 1080p panel from the first launch (title, every fight, Helios).
- **Design call:** Settings rows were relabelled (0824d50bf01) but the default stayed 720 because the iGPU bench measured 1080 at 13.3 ms p50 (above the 11 ms line). Once the single post pipeline (fh2-engine-render-post-graph-default) has landed and the 1080 Balanced Foundry total is at most 11 ms (rerun `WS_VIEWPORT=1920x1080 WS_RESOLUTION=1080 node scripts/fleet/game-lock.mjs run -- node scripts/engine/world-stills.mjs gpu foundry-r12-t300` once), set DEFAULT_WORLD_RESOLUTION to 1080 in videoSettingsDefaults.js and add resolutionDefaultVersion (stamp pattern of graphicsProfileBootstrap.js:152-155): an unstamped profile migrates once; a later explicit 720 is respected. If the total is still above 11 ms, append the new number to PERFORMANCE-PLAN.md section 2 and report which pass the lead must cut.
- **Files:** src/core/videoSettingsDefaults.js, src/core/defaultSettings.js, src/core/graphicsProfileBootstrap.js, src/ui/screens/settings.js, test/pq-165-00-presets.test.mjs, test/frame-cap-fixed.test.mjs, plans/first-hour/PERFORMANCE-PLAN.md. **Lane:** render
- **Budget:** 45 minutes. **Seat:** terra
- **Depends on:** fh2-engine-render-post-graph-default
- **Wave:** 2 (performance stage 3)

## Risk tier and checks

Tier 2. Focused tests, old-profile migration test through graphicsProfileBootstrap, one Settings still.

## Done when

- Fresh profile starts at 1080; an old unstamped 720 profile migrates once; an explicit later 720 sticks.
