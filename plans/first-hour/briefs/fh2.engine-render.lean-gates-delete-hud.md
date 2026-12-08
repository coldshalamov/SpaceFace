# fh2-engine-render-lean-gates-delete-hud: The HUD's old repaint-everything arms are deleted

- **Player gets:** The HUD only repaints panels that changed, with no old path to fall back to; frames stay even.
- **Feel / skill / environment:** Feel: even frames. Skill: none. Environment: none.
- **Design call:**
- Built-but-off row 5: `PRESENTATION_LEAN_DEFAULT` (`hudLeanInputs.js` 30) is already `true` at HEAD. Delete the switch, the 62 non-lean arms in `hud.js`, the `markerCanvas.js` legacy DOM reader (about 400 lines, `uiflight.wm-record-path`) and the mirror rescan in `worldActivityManager.js` 32-35 (activityRuntime).
- The one stale test (`test/lean-presentation-hud.test.mjs` 609) pins a shield polled at zero glitching the HUD; `hud-g-lag.test.mjs` 636 pins the current rule (only the `combat:damage brokeShield` event triggers it). Rewrite the lean test to send that event.
- **Build:**
1. Delete the constant and env read; keep the lean body.
2. Delete non-lean `hud.js` arms (find with `git grep -n "leanPresentation\|PRESENTATION_LEAN" -- src/ui`).
3. Delete the legacy reader in `markerCanvas.js`; rewrite the stale test.
- **Files:** src/ui/hudLeanInputs.js, src/ui/hud.js, src/ui/markerCanvas.js, src/core/worldActivityManager.js, test/lean-presentation-hud.test.mjs, test/hud-marker-canvas.test.mjs. **Lane:** screens
- **Deletes:** PRESENTATION_LEAN_DEFAULT, 62 hud.js arms, markerCanvas legacy reader.
- **Done means on:** Already on; this deletes the switch.
- **Check:** `node --test test/lean-presentation-hud.test.mjs test/hud-g-lag.test.mjs test/hud-marker-canvas.test.mjs`; `node scripts/ui-bench.mjs --shot=flight-hud` and open it.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
