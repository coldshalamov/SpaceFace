# fh2-perf-native-default: The world renders at 1080 rows by default, with a stamped one-time migration of old 720 profiles

- **Player gets:** A sharp picture on a 1080p panel: every pixel is rendered, not guessed from a 720 raster. Replaces resolution-setting.
- **Design call:** The display-size buffer and CAS already landed (8bf77a02d1f, 4b8212c2448); the browser stretch is gone. The blur that remains is the default 720 raster (DEFAULT_WORLD_RESOLUTION, videoSettingsDefaults.js:622; worldContentScale gives 0.667 on 1080p) plus no anti-aliasing. Set the default to 1080; a 1920x1080 panel then renders 1:1 with no CAS or rtPost pass. Add resolutionDefaultVersion (stamp pattern of graphicsProfileBootstrap.js:152-155): an unstamped profile migrates to 1080 once; a later explicit 720 is respected. Relabel Settings rows: 1080p (sharp, default), 720p (faster), Native. 720 stays the Settings fallback. Presets stay fixed at launch. Read Settings > Video on the laptop first: if the frame cap is 30 the cap alone prevents 60.
- **Build:**
1. First step, before any edit: run the gpu bench at WS_RESOLUTION=720 and 1080 (Balanced, 1920x1080) with bloom-size-table and edge-aa already landed, and write both totals into PERFORMANCE-PLAN.md section 2.
2. If the 1080 total is at most 11 ms: change the default and add the stamp migration.
3. If it is above 11 ms: do not flip. Keep 720 with the CAS that already landed (sharp upscale, not a browser stretch), commit only the Settings relabel and the numbers, and report that the lead must cut passes before 1080 can be the default.
4. Relabel the rows (1080p, 720p, Native).
- **Files:** src/core/videoSettingsDefaults.js, src/core/defaultSettings.js, src/core/graphicsProfileBootstrap.js, src/ui/screens/settings.js, test/pq-165-00-presets.test.mjs, test/frame-cap-fixed.test.mjs, test/settings-resolution.test.mjs. **Lane:** render
- **Deletes:** The 720 default.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-perf-frame-bench-gpu, fh2-perf-bloom-size-table, fh2-perf-edge-aa, fh2-perf-frame-bench
- **Wave:** 1 (performance stage 3, see plans/first-hour/PERFORMANCE-PLAN.md)

## Risk tier and checks

Tier 2. Focused tests through the live route and one still for anything visible. One fresh reviewer reads the diff, one fix round. No game boots.

## Done when

- Bench: `WS_VIEWPORT=1920x1080 node scripts/engine/world-stills.mjs gpu foundry-r12-t300 (and adv-helios-traffic-t800), WS_RESOLUTION=720 then 1080; open the PNG pair.`
- Before number (source): The WS_RESOLUTION=720 run of the same command (first Balanced GPU number).
- Target: Total GPU ms at Balanced at most 11 ms at 1080 or the default does not flip. Pass cuts (bloom-size-table) and edge AA land before this job, not after.
- The job lands wired in and switched on, with the old path deleted in the same change. Run the bench once before and once after; if the number does not move past noise, revert with two lines on why.

## Stop rules

- Hard budget: 60 minutes. At the budget commit what is green and wired in, or revert, and say what is left.
- A moved golden you did not mean to move: write down the hash and which replay moved, then stop; the lead re-records. At most 10 minutes of hash forensics.
- Edge cases off the ordinary route get a note, not a fix, unless they crash, lose input or corrupt a save.
- One review fix round, then commit the part that is right or revert.
- Delete the old path in the same job. Never a capture campaign, a tuning loop or an investigation job.

## Bench gate (2026-12-09)

Blocked on fh2-perf-frame-bench and fh2-perf-frame-bench-gpu: do not start until they have landed and printed a baseline, because this job's before and after numbers come from them. The dependsOn list enforces it.
