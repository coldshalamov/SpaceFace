# fh2-look-screens-bottom-third-calm-dim: The lower HUD fades back when nothing is changing and rises when something does

- **Player gets:** When nothing is hitting you and nothing is changing, the bottom cluster sits at about 55 percent strength; it returns to full the moment hull, shield, ammo or a power changes, or you are hit.
- **Feel / skill / environment:** Feel: the frame breathes; the fight owns the screen. Skill: what rises is what mattered. Environment: nothing hides the ship.
- **Design call:** Advisor call 3, UI ruling 4: "Dim the cluster in calm after the show. Never fold the readouts into the hull silhouette." The one owner is `src/ui/hudAttention.js`. Its existing `calm` state cannot carry the dim: `resolveHudAttention` returns `fight` for the whole of a live Swarm round, so a dim keyed on it would never fire in Swarm (this is why the critic's "extend calm" was not taken literally). The same file gains one sibling `resolveHudQuiet(state, tracker)`, true after 2.5 s with no hull, shield, ammo or power change, no hull hit (the existing `lastPlayerHullHitAt`), and no lock change. It is the only quiet definition: any other idle fade in `hud.js` is deleted. Attribute `data-sf-quiet` on the HUD root. Dim: opacity 0.55 on numerals and bars only; labels stay at 0.8 and keep their 14 px floor (a rule, not a measurement). 120 ms rise, 900 ms fall, none under `sf-reduce-motion`. No blur, no layout change.
- **Build:**
1. Add `resolveHudQuiet` and its change tracker to `hudAttention.js`; call it from the HUD slow pass in `hud.js` and set `data-sf-quiet`.
2. CSS in `hudStyles.js`: `#hud[data-sf-quiet="1"] .orr-hud-cluster :is(.orr-numeral,.orr-bar)` at .55, labels .8, the transitions above.
3. Delete any other calm or idle fade rule (`git grep -n -i "idle\|calm" -- src/ui/hud.js src/ui/views/hudStyles.js`).
4. Test: the attribute flips on a synthetic hull hit, a power change, a lock change, and after 2.5 s of nothing; it also runs when `run.kind === "survival"`.
5. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
6. Run the ui-bench contrast report on `flight` and `swarm-round1` with large text on; every numeral meets the report floor at 0.55.
- **Files:** `src/ui/hudAttention.js`, `src/ui/hud.js`, `src/ui/views/hudStyles.js`, `styles/hud-flight.generated.css`, `test/hud-calm-dim.test.mjs`. **Lane:** screens
- **Deletes:** Any other idle fade on the HUD.
- **Done means on:** Every flight, Swarm and Adventure, after 2.5 s of quiet.
- **Check:** `node --test test/hud-calm-dim.test.mjs test/hud-flight-attention.test.mjs`; `node scripts/ui-bench.mjs --shot=flight,swarm-round1` and open the PNGs.
- **Lead correction (12-09, verified at HEAD — overrides selector/placement details above):**
  1. **Selector re-anchor:** `.orr-bar` does not exist in the flight HUD (only station `.orr-bar-wave`). Dim the live cluster's real bars: `.sf-bar/.sf-bar__fill` (`hudStyles.js:77-91`) and the hull/shield gauge strokes in/around `.orr-hud-cluster` (host at `hudAdapter.js:620`), keeping `.orr-numeral` at the dim level. Assert the dimmed selectors' targets exist in the real flight DOM in your test — do not ship a selector that matches nothing.
  2. **Labels:** `.orr-label` is 13px (`tokens.js:40-41`); the 0.8 label rule needs its selector named against the live cluster DOM. Do not raise label sizes to meet the brief's mistaken 14px claim.
  3. **Quiet tick placement:** tick quiet every `runSlowTetherBlock` beside `resolveHudAttention` (`hud.js:5086,5110`), `setAttr(root,...)` there — NOT inside `paintSlowTetherReadouts` (gated by `leanFamilyDue(READOUTS)` at :5112, so dim would stutter with lean cadence). `resolveHudAttention` returns `fight` in live survival (`hudAttention.js:32-33`); quiet is its own tracker keyed on hull/shield/ammo/power/lock changes, reading live fields from `runSlowReadouts` (`hud.js:5063-5074`) — name the exact fields you use in your report.
  4. Dirty hunks in all three src files are tiny converge chores outside these regions — own-commit begin first, commit only yours.
  5. Contrast check uses the `flight-large-text` catalog entry for the large-text claim; regenerate sidecars and list changed `styles/*.generated.css`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-speed-not-largest
- **Wave:** 2
