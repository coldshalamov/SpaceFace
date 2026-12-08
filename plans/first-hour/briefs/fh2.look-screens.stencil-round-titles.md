# fh2-look-screens-stencil-round-titles: Round titles and chapter plates are stencil-cut

- **Player gets:** ROUND 3, THE PACK and the round-clear slam read as stencil lettering with a little spray edge over the floor.
- **Feel / skill / environment:** Feel: loud signage; a round is an event. Skill: the chapter name tells you which star you are chasing. Environment: the slam sits over the room without covering the ship.
- **Design call:** UI ruling 6: the slam title and chapter name use `--dp-face-stencil`; sub-lines stay in the read face. A 2 px spray-edge text-shadow in the plate colour at 35 percent, no blur above 2 px, no new motion. The slam waits on `document.fonts.load('800 28px "SpaceFace Stencil"')` before it paints, so a one-second slam never flashes fallback. The chapter name is whatever string the plate already carries; when `fh2-content-first-hour-zone-chapter-plates` lands, its name arrives through the same field, so there is no hard dependency on it. Rule removed: the display-weight sans `font-family` and `font-weight` declaration on the slam title in `hudStyles.js`.
- **Build:**
1. In `src/ui/swarmHudLayer.js` set the slam title and chapter name to the stencil class and gate the first slam paint on the font promise.
2. In `hudStyles.js` replace the old title face declaration with the stencil token and add the shadow.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
4. Check 1280x720 and phone: the longest chapter name fits on one line or wraps at a space.
5. Contrast: shoot `swarm-slam` with large text on; the slam text meets the bench contrast report.
6. Shoot `swarm-slam,swarm-slam-1,swarm-slam-5,swarm-clear` and open them.
- **Files:** `src/ui/swarmHudLayer.js`, `src/ui/views/hudStyles.js`, `styles/hud-flight.generated.css`. **Lane:** screens
- **Deletes:** The display-weight sans override on the slam title.
- **Done means on:** Every Swarm round.
- **Check:** `node scripts/ui-bench.mjs --shot=swarm-slam,swarm-slam-1,swarm-slam-5,swarm-clear` at 1536x864 and 1280x720.
- **Budget:** 35 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-stencil-face-build
- **Wave:** 2
