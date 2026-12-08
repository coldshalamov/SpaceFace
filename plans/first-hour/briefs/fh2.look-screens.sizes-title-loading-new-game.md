# fh2-look-screens-sizes-title-loading-new-game: Title, loading and New Game are clean at every show size

- **Player gets:** The first screens a stranger sees have no clipped word, overlap or unreachable button at any show size.
- **Feel / skill / environment:** Feel: confident first seconds. Skill: none. Environment: the title already looks like the game.
- **Design call:** Checklist rows "Show-size screens" and "no overflow". Run the shoot command once and number the printed findings. Fix at most the first eight by severity (overlap, clipped text, offscreen control, then everything else), in the owning module; list the rest in the report as numbered lines. Do not edit `scripts/lib/uiBenchCatalog.mjs`; a finding the catalogue itself causes is reported, not fixed. Keep the keep-list look (title wordmark, two door panels).
- **Build:**
1. Shoot `title,title-save,new-game,loading,loading-swarm,loading-adventure` at 1920x1080, 1536x864, 1280x720 and `--phone`.
2. Fix the capped findings; `--walk` each; every control reachable by Tab and pad directions.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
- **Files:** `src/ui/screens/mainMenu.js`, `src/ui/screens/newGame.js`, `src/ui/orrery/new-gameLayouts.js`, `src/ui/loadingPresenter.js`, `src/ui/loadingFlightCard.js`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** Default launch.
- **Check:** The shoot command above, first eight findings cleared, the rest listed.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-title-plate, fh2-look-screens-smiley-tag-crisp
- **Wave:** 3
