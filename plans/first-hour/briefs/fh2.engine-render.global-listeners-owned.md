# fh2-engine-render-global-listeners-owned: Every window and document listener the HUD adds is removed when the HUD goes

- **Player gets:** Rebuilding the HUD (after a recovery, a new game or a hot reload) no longer leaves ghost listeners that keep old panels alive and run on every window resize, so memory and resize cost stay flat over a long session.
- **Feel / skill / environment:** Feel: resizing the window mid-session stays smooth in hour three. Skill: none. Environment: none.
- **Design call:**
  - `createHud` already keeps `hudUnsubscribers` and runs them in `destroy` (hud.js :1883, :7698). Five window listeners bypass it: `hud.js:2305` (`flightHelm.resize`, an anonymous arrow), `hud.js:7230` (anonymous arrow clearing the clip cache), `hud.js:6048` (`invalidateObjectiveEdgeBoxes`, removed at :7700 only by a hand-written line), `src/ui/cargoBag.js:683` (anonymous, never removed although the file has `destroy`), and `src/ui/screens/base.js:531` (anonymous, guarded by a flag on the root so it is added once per root but never removed). `src/ui/capitalBossOverlayMount.js:137` and `src/ui/effects/flickerGrid.js`, `glyphMatrix.js` have one add and one remove each and are left alone unless the test names them.
  - One rule for all: a global listener is added through `ownListener(target, type, fn, opts)` in a new `src/ui/kit/listeners.js` that returns the remover and registers it with the owner's disposer list (`hudUnsubscribers`, the cargo bag's `destroy`, the screen's unmount). No anonymous arrow goes to `window` or `document` again.
  - `hud.js` has one more writer in this wave (`fh2-engine-render-lean-gates-delete-hud`, `fh2-engine-render-readers-hud-move`): this job runs after both and takes only its own hunks.
  - The test is the contract: `test/hud-listener-ledger.test.mjs` wraps `window.addEventListener`/`removeEventListener` on the fake DOM with a ledger of live (target, type, handler) triples, builds the real `createHud`, destroys it, builds it again five times, and asserts the live count after destroy equals the count before the first build. Do the same for `cargoBag` create/destroy and `BaseScreen` mount/unmount.
- **Build:**
1. `src/ui/kit/listeners.js` (`ownListener`).
2. Move the five sites; delete the hand-written removes at hud.js :7699-7700 once they ride `hudUnsubscribers`.
3. `test/hud-listener-ledger.test.mjs`.
- **Files:** src/ui/kit/listeners.js (new), src/ui/hud.js, src/ui/cargoBag.js, src/ui/screens/base.js, test/hud-listener-ledger.test.mjs (new). **Lane:** screens
- **Deletes:** The anonymous window listeners and the hand-written removes.
- **Done means on:** Always.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-lean-gates-delete-hud, fh2-engine-render-readers-hud-move
- **Wave:** 3

## Risk tier and checks
Tier 2. `node --test test/hud-listener-ledger.test.mjs test/reinit-listener-drain.test.mjs test/hud-g-lag.test.mjs test/hud-flight-helm.test.mjs test/hud-marker-canvas.test.mjs`. `check:sim` does not run. One still: `node scripts/ui-bench.mjs --shot=flight-hud` and `--walk` on one screen that extends `BaseScreen` (a station screen), to confirm resize still re-lays the HUD. One fresh reviewer, one fix round.

## Lead correction (12-09, verified at HEAD)

1. **Sibling listener the brief missed:** `publishClusterReserve` — add at `hud.js:2000`, hand-remove at `:7704`, same destroy block as `invalidateObjectiveEdgeBoxes` (add :6053/fn :6012, remove :7705). BOTH hand-written removes in that block move to the owned remover; the brief's ":7699-7700 delete" means both, explicitly.
2. **`base.js` has no `unmount`** — lifecycle is `onHide()` (`base.js:1206`). Wire remover + clear `_orrBaseFieldResize` from `onHide`, and test mount/hide cycles (not mount/unmount). The add at `base.js:531` sits under the `_orrBaseFieldResize` guard (:528-530).
3. Line refs drifted a few lines at HEAD (hudUnsubscribers :1884, destroy :7659, helm resize :2306, clip-cache :7235, cargoBag resize :688); functions named are exact. Paired sites (`capitalBossOverlayMount`, `flickerGrid`, `glyphMatrix`) stay untouched.
4. Dirty hunks in hud.js/cargoBag.js are unrelated refactors outside the five sites — own-commit begin first, commit only yours.

## Done when
- Resize the window in flight and on a station screen: the HUD, helm, cargo bag and screens re-lay out exactly as before.
- Number: live window listeners after five HUD rebuilds, before (the new test on HEAD) -> equal to after the first build.

## Stop rules
- Budget 60 minutes is hard: at the budget commit what is green and wired in, or revert, and write two lines.
- A moved sim golden you did not intend: note the hash and replay, stop; the lead re-records.
- Edge cases off the ordinary route (debug flags, windows under 1280x720, saves from builds nobody has) get a note, not a fix, unless they crash, lose input or corrupt a save.
- A test red before you started is not yours: name it and move on. One review fix round, then land or revert.
- Test through the live producer (the real `createHud`, `cargoBag`, `BaseScreen`), never by setting the field by hand.
