# fh2-look-screens-sizes-pause-settings-save: Pause, Settings, Save/Load and Help are clean at every show size

- **Player gets:** Pause, Settings (every tab), Save/Load and Help show no clipped word or dead control on desktop or phone.
- **Feel / skill / environment:** Feel: trustworthy menus. Skill: none. Environment: none.
- **Design call:** Same family rule. Ordering: strictly after `fh2-engine-render-resolution-setting`, which owns the Video tab's 720p/1080p row in `settings.js`; this job never edits that row, only the layout around it. Run the shoot command once and number the printed findings. Fix at most the first eight by severity (overlap, clipped text, offscreen control, then everything else), in the owning module; list the rest in the report as numbered lines. Do not edit `scripts/lib/uiBenchCatalog.mjs`; a finding the catalogue itself causes is reported, not fixed. 
- **Build:**
1. Shoot `pause,settings,settings-video,settings-controls,settings-access,settings-large-text,save-load,save-load-empty,help` at the four sizes.
2. Fix the capped findings; `--walk` each.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
- **Files:** `src/ui/screens/pause.js`, `src/ui/screens/settings.js`, `src/ui/screens/saveLoad.js`, `src/ui/screens/help.js`, `src/ui/orrery/pauseLayouts.js`, `src/ui/orrery/helpLayouts.js`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** Default launch.
- **Check:** The shoot command above, first eight findings cleared.
- **Lead correction (12-09, verified at HEAD):** Exact shoots: `node scripts/ui-bench.mjs --shot=pause,settings,settings-video,settings-controls,settings-access,settings-large-text,save-load,save-load-empty,help --viewports=1920x1080,1536x864,1280x720 --walk` and same shots `--viewports=844x390 --phone --walk` (landscape phone cell; plain --phone is wrong portrait cell). Bench findings unsorted — number/sort yourself, fix first ≤8 by severity, list rest. Settings tabs Gameplay/Capture have no shots in this set — note as uncovered, don't invent bench states. Resolution row (720/1080/Native, settings.js:995) is never edited (landed/dropped per audit). Dirty hunks in settings.js/pauseLayouts.js/helpLayouts.js/deckplate.generated.css are other agents' — own-commit begin first, commit only yours + attributable sidecars, preserve theirs.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-resolution-setting, fh2-look-screens-motion-setting-words
- **Wave:** 3
