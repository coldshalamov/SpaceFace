# fh2-look-screens-sizes-flight-desktop: Flight is clean at both desktop sizes

- **Player gets:** In flight at 1536x864 and 1280x720 nothing overlaps and the play area stays clear.
- **Feel / skill / environment:** Feel: a HUD that never fights you. Skill: none. Environment: the play area stays clear.
- **Design call:** Checklist "HUD: the play area around the ship unobstructed; no overlap at desktop sizes". Run the shoot command once and number the printed findings. Fix at most the first eight by severity (overlap, clipped text, offscreen control, then everything else), in the owning module; list the rest in the report as numbered lines. Do not edit `scripts/lib/uiBenchCatalog.mjs`; a finding the catalogue itself causes is reported, not fixed. 
- **Build:**
1. Shoot `flight,flight-alerts,flight-first-use,swarm-round1,swarm-teach,swarm-boss` at 1536x864 and 1280x720.
2. Fix the capped findings in `hudStyles.js` and `hud.js`.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
- **Files:** `src/ui/views/hudStyles.js`, `src/ui/hud.js`, `styles/hud-flight.generated.css`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** All flight.
- **Check:** The shoot command above, first eight findings cleared.
- **Lead correction (12-09, verified at HEAD):** Scope expanded to shot owners (brief says fix in owning module): add `src/ui/swarmTeaching.js` (teach mounts it, tools/ui-bench-overlays.js:62-64), `src/ui/swarmJuiceHud.js` (boss card .sf-sj :38,958 own stylesheet), `src/ui/survivalHud.js` (:9 never touches hud.js) to Files. Exact shoot: `node scripts/ui-bench.mjs --audit --shot=flight,flight-alerts,flight-first-use,swarm-round1,swarm-teach,swarm-boss --viewports=1536x864,1280x720` (audit keeps explicit shots). Number/sort findings yourself, fix first ≤8 severity, list rest; verify counts MOVE before->after on identical command (sibling lesson: inert CSS wasted a round — check specificity/geometry, artefact findings get rect evidence + drop inert rules). Dirty hud.js/hudStyles.js hunks are unrelated refactors — own-commit begin, commit only yours + attributable sidecars.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-tk-time-stop-hud
- **Wave:** 3
