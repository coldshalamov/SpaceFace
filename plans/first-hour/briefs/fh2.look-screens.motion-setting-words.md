# fh2-look-screens-motion-setting-words: Settings says exactly what Motion does

- **Player gets:** The Motion setting in Settings > Access says in one line what each choice does: Full plays all shake and zoom, Reduce calms them, System follows your computer's animation setting.
- **Feel / skill / environment:** Feel: no surprise. Skill: none. Environment: none.
- **Design call:** Words only, in the option copy of the `motionPreference` select in `src/ui/accessibility.js` (line 182). Lines: "Full: all camera shake, zoom and hit effects." / "Reduce: calm camera and softer hit effects." / "System: follow your computer's animation setting." Default stays Full (owner ruling 2026-09-20).
- **Build:**
1. Edit the three option descriptions at the `motionPreference` select.
2. Shoot `settings-access` and open it; the lines fit at 1280x720 and at large text.
- **Files:** `src/ui/accessibility.js`. **Lane:** screens
- **Deletes:** The old option copy.
- **Done means on:** Settings > Access, every launch.
- **Check:** `node --test test/motion-setting-is-the-one-owner.test.mjs`; `node scripts/ui-bench.mjs --shot=settings-access,settings-large-text`.
- **Budget:** 15 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
