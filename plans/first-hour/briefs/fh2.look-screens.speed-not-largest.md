# fh2-look-screens-speed-not-largest: The speed number is never the loudest type in the flight HUD

- **Player gets:** In flight the speed dial reads as a small instrument; the biggest type on screen is the thing you are fighting, not "0 M/S".
- **Feel / skill / environment:** Feel: a calmer lower third. Skill: none. Environment: the area around the ship, where the fight arrives, is clear.
- **Design call:** Advisor call 3, UI ruling 4: "speed is never the largest type (now)". The 68 px numeral lives in `src/ui/orrery/speedDial.js` (`.orr-speeddial .orr-numeral`, 54 px for `is-l4`, 44 px for `is-l5`), not in hudStyles (which already sets `.sf-stat--speed .sf-stat__v` to `--dp-fs-read`). New sizes: `.orr-numeral` = `var(--dp-fs-read)` (about 24 px), `is-l4` 22 px, `is-l5` 20 px; the unit label keeps `--orr-lab`; the dial arc keeps its size, ticks and weight 260. Pinned by a test: no `.orr-numeral` font-size exceeds the weapon and hull numeral size. No redesign, no folding into the hull silhouette (ruling 4).
- **Build:**
1. In `speedDial.js` set the three numeral sizes above and tighten `line-height` so the cluster is one row shorter; keep the 14 px floor on every other readout.
2. If the mobile overrides near `hudStyles.js` lines 966-967 name `.orr-numeral`, match them to the new sizes.
3. Add `test/speed-numeral-not-largest.test.mjs`: parse the dial CSS and assert the numeral sizes are at most the weapon and hull numeral size.
4. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
5. Shoot `swarm-round1,flight` at 1536x864 and 1280x720; open the PNGs; confirm the cluster is visibly shorter and speed is not the largest glyph run.
- **Files:** `src/ui/orrery/speedDial.js`, `src/ui/views/hudStyles.js`, `styles/hud-flight.generated.css`, `test/speed-numeral-not-largest.test.mjs`. **Lane:** screens
- **Deletes:** The 68/54/44 px numeral rules.
- **Done means on:** Every flight, Swarm and Adventure: the dial is on the default flight HUD.
- **Check:** `node --test test/speed-numeral-not-largest.test.mjs test/hud-flight-helm.test.mjs`; `node scripts/ui-bench.mjs --shot=swarm-round1,flight` at 1536x864 and 1280x720 (open the PNGs).
- **Budget:** 25 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 0
