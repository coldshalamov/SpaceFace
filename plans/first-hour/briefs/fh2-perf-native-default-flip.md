# Apply a measured native default only to eligible new profiles

`fh2-perf-native-default-flip` · Risk 3 · 45 minutes · Player value 2/5

## Build

Use one existing lead batch result from the post-merge graph on the reference iGPU. Until a complete Balanced native GPU total is at most 11 ms p50 and the moving batch holds pace and frame delivery, retain 720 + CAS + FXAA. No repeat benchmark assignment. When eligible, change only auto defaults for the measured class. Preserve explicit choices including 720 and ambiguous legacy profiles. Keep the Settings fallback. No blanket rewrite of saves.

**Files:** `src/core/videoSettingsDefaults.js`, `src/core/defaultSettings.js`, `src/core/graphicsProfileBootstrap.js`, `src/ui/screens/settings.js`, `test/pq-165-00-presets.test.mjs`, `test/frame-cap-fixed.test.mjs` **Lane:** render

**Depends on:** fh2-engine-render-post-graph-default, fh2-perf-composite-pass-merge

## Done in play

Load fresh eligible and ineligible profiles, then old explicit 720 and 1080 choices. Only the eligible new default moves. An incomplete GPU capture cannot authorize the change.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected. Include check:sim, affected replays and an old fixture for any save change.

**Bench** · Apply a measured native default only to eligible new profiles · `node --test test/pq-165-00-presets.test.mjs test/frame-cap-fixed.test.mjs`
