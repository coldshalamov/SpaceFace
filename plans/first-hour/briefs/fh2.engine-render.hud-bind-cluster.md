# fh2-engine-render-hud-bind-cluster: The ship dial and helm write the screen only when a value moved

- **Player gets:** The bottom-left ship dial (speed, heat, energy, power keys) and the helm marks stop restyling the page for numbers that held still, so the HUD costs nothing on a calm frame and less in a fight.
- **Feel / skill / environment:** Feel: a HUD that never adds to a hitch. Skill: none. Environment: none.
- **Design call:**
  - `bind.js` is the one change-only write path (landed). The orrery flight cluster (`src/ui/orrery/flightCluster.js`, 105 raw write sites), its speed dial (`src/ui/orrery/speedDial.js`), the helm (`src/ui/flightHelm.js`, 29) and the band readout (`src/ui/bandHud.js`, 27) were not moved. They keep private change checks (`changed('streaks', seen)` in speedDial, `place()` at flightCluster :340 which writes `left` and `top` every call, `node.fill.style.width` at :1127, `sk.cdWipe.style.setProperty('--cd-rem', ...)` at :956, the arm spring writing six `d`/`cx`/`cy` attributes per spring tick at :543-553).
  - Move the per-frame sites to `bind.js` writers: `setStyle` for left/top/width/opacity/`--cd-rem`, `setAttr` for path `d` and `cx`/`cy`, `setText`, `setClass`, `setHidden`. Spring-driven writes (:543-553) quantise to one decimal already (`f1`), so the binder's compare drops writes when the spring settles. The private `changed(...)` helpers in speedDial are deleted once their callers use the binder (one cache per property).
  - Build-time writes (`createElement`, first `setAttribute('role', ...)`, class adds at construction) stay.
  - Do not edit `kit/bind.js` or `hud.js` (another job owns hud.js); if a writer is missing, say so in the report.
- **Build:**
1. `flightCluster.js`: per-frame update paths (the `update`/`refresh` closures that call `place`, fill widths, cooldown wipe, caption and key states) onto the binder; delete `place()`.
2. `speedDial.js`: delete the private `changed()` cache and use the binder.
3. `flightHelm.js` and `bandHud.js`: their per-frame writers onto the binder.
4. Add `test/hud-cluster-bind.test.mjs`: mount the real flight cluster and helm on the fake DOM (`test/helpers/hud-fake-dom.mjs`), drive them with a changing speed, heat, energy and one power cooldown, then 120 frames of identical state; the DOM write count in those 120 frames is zero.
- **Files:** src/ui/orrery/flightCluster.js, src/ui/orrery/speedDial.js, src/ui/flightHelm.js, src/ui/bandHud.js, test/hud-cluster-bind.test.mjs (new). **Lane:** screens
- **Deletes:** `place()`, speedDial's private `changed()` cache, and the raw per-frame writes in these four files.
- **Done means on:** Always; the only write path.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-lean-gates-delete-hud
- **Wave:** 2

## Lead correction (12-09, verified at HEAD)

Some sites are already change-guarded — scope is migrate the UNGUARDED per-frame writes to `src/ui/kit/bind.js` and delete private caches (one cache per property), as the landed massline sibling did. specifically: `--cd-rem` write (`flightCluster.js:961`) uses bind.js `setCssVar` (:115), not `setStyle`; consolidate ALL private guards — `changed()` in flightCluster (:818) and speedDial (:391), helm's private `setHidden` (`flightHelm.js:224`, name-collides with bind.js on import — alias or inline), helm guarded writes (:280,326,329), bandHud guarded text (`bandHud.js:254`). Line refs drifted a few lines (place :345, arm-spring :551-558, fill :1132); functions named are exact. New test adds its own write-counting locally (massline test pattern `test/hud-massline-bind.test.mjs:17,247`); do not edit `test/helpers/hud-fake-dom.mjs`. Three files carry an identical unrelated `ensureStyle` consolidation dirty hunk — own-commit begin first, commit only yours.

## Risk tier and checks
Tier 2. `node --test test/hud-cluster-bind.test.mjs test/orrery-speed-dial.test.mjs test/hud-flight-helm.test.mjs test/inst-04-prompt-deck-flight-cluster.test.mjs test/power-activation-hud.test.mjs test/arsenal-presentation-cluster.test.mjs test/ui-kit-bind.test.mjs`. `check:sim` does not run. One still: `node scripts/ui-bench.mjs --shot=flight-hud`; open it and confirm dial, power keys and helm look as before. One fresh reviewer, one fix round.

## Done when
- The ship dial, power keys, cooldown wipes and helm marks look and animate exactly as before (the still shows it).
- A calm flight frame writes nothing to these four widgets.
- Number: DOM writes per steady frame in the cluster, helm and band, before (the new test's counter on HEAD) -> 0.

## Stop rules
- Budget 80 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer (the real cluster and helm update), never by setting the field by hand.
