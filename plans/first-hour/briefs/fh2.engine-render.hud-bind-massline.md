# fh2-engine-render-hud-bind-massline: The rope and throw readouts write the screen only when something changed

- **Player gets:** Holding a rope, lining up a throw or releasing never makes the HUD restyle itself for values that did not move, so a busy fight has fewer small hitches. The picture is identical.
- **Feel / skill / environment:** Feel: level frames while the rope is out. Skill: none. Environment: none.
- **Design call:**
  - The one change-only DOM write path is `src/ui/kit/bind.js` (landed, commit 0cc7b88842f; `setText`, `setAttr`, `setStyle`, `setDisplay`, `setHidden`, `setClass`). `hud.js`, the scanner overlay and the marker canvas already use it. `src/ui/masslineHud.js` (68 raw write sites) was never moved. It reads `dom.previewEl.textContent` to decide whether to write (a DOM read every frame), writes `dom.ghostPath.setAttribute('d', d)` at :2015 and `dom.throwLabel.textContent` at :1960 with no guard, and sets `style.display` by hand.
  - Move every per-frame write in the live paths of `masslineHud.update()` (`:1208` and the helpers it reaches: preview text at :1504, :1550, :1596, :1661, :1724, :1743, :1789, :1882; throw label :1960; ghost path :2015; label :2131; strain text :2250, :2262; the bracket-word writer at :288-296) onto `bind.js`. The JS-side last-value cache in `bind.js` replaces every `el.textContent !== value` read, so no DOM read remains in a frame.
  - Node construction at :2357-2420 (`createElement`, first `setAttribute('role', ...)`) is build-time and stays as is.
  - One cache per property: after this job no per-frame site in this file touches `el.style.*`, `el.textContent` or `setAttribute` directly. Writers that must stay direct (a node bind.js does not own) get a one-line comment naming why.
  - Do not edit `kit/bind.js` (its sha is pinned by tests); if a writer is missing, say so in the report.
- **Build:**
1. Import the binder writers in `masslineHud.js`; replace the per-frame sites above; delete the `!==` DOM reads.
2. Add `test/hud-massline-bind.test.mjs`: drive the real `masslineHud` (init + update) with a counting fake DOM (`test/helpers/hud-fake-dom.mjs`) through a held rope, a throw preview and a release, then 120 further frames with the same state; the DOM write count in the 120 frames is zero.
3. Run the existing massline tests below.
- **Files:** src/ui/masslineHud.js, test/hud-massline-bind.test.mjs (new). **Lane:** screens
- **Deletes:** The `textContent !== value` pre-reads and the raw per-frame writes in masslineHud.js.
- **Done means on:** Always; the only write path.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-presented-reader
- **Wave:** 2

## Lead correction (12-09, verified at HEAD — narrows the build)

Style/attr/class writes in `masslineHud.js` are ALREADY change-only via private copies (`:2618 setStyle, :2626 setCssVar, :2634 setAttr, :2642 setClass`) sharing the `_sfStyle/_sfAttr/_sfClass` caches with `src/ui/kit/bind.js` (landed). The real remainder, and this job's scope, is: (1) migrate every per-frame raw `textContent` write to bind.js `setText` — preview texts (:1503,1549,1595,1660,1723,1742,1788,1881), throw (:1958), ghost (`:2014`), label (`:2130`), strain (`:2249,2261`), bracket (`:285-295`), AND `applyCueState`'s label write (`:2601-2602`, called `:1928,2049` — the brief missed this one; without it the zero-writes test fails); (2) delete the four private binder copies and import `setText/setAttr/setStyle/setClass` (+ `setCssVar` equivalent if bind.js lacks it — check, do not duplicate silently) from `src/ui/kit/bind.js`. Build-time construction writes (`:2361+`) stay raw. Per-frame raw sites are ~17 lines, not 68. The new test must add its own write-counting (extend locally in the test file; `test/helpers/hud-fake-dom.mjs` has none and is not in Files). `masslineHud.js` carries a trivial unrelated dirty hunk (`ensureStyle` import +2/−6) — own-commit begin first, commit only yours.

## Risk tier and checks
Tier 2 (a HUD behaviour in one file). `node --test test/hud-massline-bind.test.mjs test/massline-acquisition-preview.test.mjs test/massline-release-ghost.test.mjs test/line-release-receipt-life.test.mjs test/ui-kit-bind.test.mjs test/cv-throw-1-release-verdict.test.mjs`. `check:sim` does not run (no sim file). One still: `node scripts/ui-bench.mjs --shot=flight-hud`, open the PNG and confirm the rope readouts look as before. One fresh reviewer, one fix round.

## Done when
- Hold a rope, line up a throw and release: the readouts, ghost path and labels look exactly as before.
- Nothing is written to the page on a frame where nothing on the rope readouts changed (the new test proves it through the real `masslineHud`).
- Number: DOM writes per steady frame in the mass-line readouts, before (the new test prints the counter on HEAD in its receipt) -> 0.

## Stop rules
- Budget 60 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer (the real `masslineHud.update`), never by setting the field by hand.
