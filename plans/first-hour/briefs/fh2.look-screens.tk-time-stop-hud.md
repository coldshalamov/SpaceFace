# fh2-look-screens-tk-time-stop-hud: When time nearly stops the HUD steps back and the Telekinesis socket lights

- **Player gets:** Hold right mouse: the radar, objective and lower cluster fall to a third strength while time is nearly stopped and the Telekinesis socket shows an active frame; let go and everything returns.
- **Feel / skill / environment:** Feel: the world holds its breath and only your choice is bright. Skill: none (the box and the throw are the skill). Environment: the room and your targets stay the brightest things.
- **Design call:** Advisor call 3, items 1 and 2 (summoning circle: red on enemies, gray on objects, blue on friendly) are owned by render (`fh2-feel-frame-12`, `-22`, `-23`); this is the HUD half. Trigger: `state.timeScale <= 0.25` (the target `timeEffects.js` writes; read it in the HUD slow pass, never a second flag). Attribute `data-sf-timestop="1"` on the HUD root. CSS: radar, objective line and lower cluster go to opacity .33 over 120 ms and return over 200 ms; the lead socket gets a 2 px lit frame (no pulse). Under `sf-reduce-motion` the change is instant. Menus and the pause plate are untouched. No contrast floor applies to dimmed chrome while the attribute is on (it is not read during bullet time); socket labels stay full.
- **Build:**
1. In `hud.js` set `data-sf-timestop` from `state.timeScale` in the slow pass.
2. CSS in `hudStyles.js` for the dim and the socket frame (`[data-rail-lead]`).
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
4. Add bench state `flight-timestop` to `scripts/lib/uiBenchCatalog.mjs`; shoot it and `flight` and open both.
5. Test the attribute flips at 0.25 and back at 1.
- **Files:** `src/ui/hud.js`, `src/ui/views/hudStyles.js`, `styles/hud-flight.generated.css`, `scripts/lib/uiBenchCatalog.mjs`, `test/hud-timestop.test.mjs`. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** Every Telekinesis cast, Swarm and Adventure.
- **Check:** `node --test test/hud-timestop.test.mjs`; `node scripts/ui-bench.mjs --shot=flight-timestop,flight` (open the PNGs).
- **Lead correction (12-09, verified at HEAD):**
  1. **Add two files:** `tools/ui-bench.js` (seed `state.timeScale=0.1` via a new shot opt, following the tk precedent at `:1986` — catalog entry alone photographs plain flight) and `src/ui/hudAttention.js` (pure `resolveHudTimeStop(state)` beside `resolveHudQuiet`, threshold ≤0.25; moment slow-mo 0.80 must not trigger). Test drives that helper plus pins hud.js ticking `data-sf-timestop` from it beside the `data-sf-quiet` setAttr (`hud.js:5117`).
  2. **CSS anchors are live DOM:** radar `.sf-kit-radar` (`hudStyles:2092`), objective strip (`:3125`), lower cluster `.orr-hud-cluster` (`:107ff`); the timestop 2px lead-socket frame must out-specify the existing 1px ready/armed rim (`:1788-1798`). Verify the power rail (`hud.js:6067`) is NOT inside the dimmed cluster, else socket labels/art fall below the brief's labels-stay-full rule — exempt it explicitly if needed. Timestop dim stacks with calm-dim (data-sf-quiet) without fighting it.
  3. Dirty hunks in hud.js/hudStyles.js are unrelated refactors outside these regions — own-commit begin first, commit only yours.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-tk-lead-socket-style, fh2-look-screens-bottom-third-calm-dim
- **Wave:** 2
