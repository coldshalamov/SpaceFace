# fh2-feel-frame-16-delete-dom-reticle-and-pip: No screen-space gunsight or lead dot: one pointer, in the world

- **Player gets:** Only one aiming mark exists in flight; the DOM gunsight beside the cursor and the floating lead dot are gone, and the HUD weapon row says AUTO when autofire is on.
- **Feel / skill / environment:** Feel: clean, nothing stacked at the pointer (four marks today). Skill: none lost, the glyph teaches lead. Environment: nothing hides the target.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": delete #aim-reticle and the DOM pip (sanctioned by the 12-08 ruling). Call: remove the aim-reticle element, its CSS (the hudStyles.js #aim-reticle block, hit ticks, autofire pulse, mode label) and the pip overlay paint in hud.js (the computeLeadPipOverlay caller and the pip element). The OS cursor stays hidden by flightCursor once the world pointer is live and returns on menus; the combat-stick sight is the world pointer drawn at the stick aim (job 14). Autofire and aim mode: one short word AUTO in the weapon readout row (the existing gunnery row in hud.js), no pulse animation. Hit sounds are untouched, and so are hit ticks as a cue: job 14 already draws them at the world glyph from the same combat:damage and entity:killed feed, so this job deletes only the DOM element and its triggerHitTick.
- **Build:**
  1. Delete the reticle block in src/ui/uiRoot.js (element, triggerHitTick, destroy hooks) but keep createFlightPointerTracker and the native cursor handling.
  2. Delete the #aim-reticle CSS rows in src/ui/views/hudStyles.js and the selector mention in src/ui/orrery/titleDoorsLayouts.js.
  3. Remove the pip element and its update in src/ui/hud.js (the leadAnchor / pipOverlay block); add AUTO to the weapon readout row.
  4. Run node scripts/ui-bench.mjs --shot=flight --viewports=1536x864,1280x720 --walk and open the PNGs.
- **Files:** src/ui/uiRoot.js, src/ui/views/hudStyles.js, src/ui/hud.js, src/ui/orrery/titleDoorsLayouts.js, test/hud-g-lag.test.mjs, test/lean-presentation-hud.test.mjs, test/hud-power-bar.test.mjs. **Lane:** screens.
- **Deletes:** #aim-reticle and its CSS, the DOM lead pip element and paint.
- **Done means on:** Every flight frame.
- **Check:** node scripts/ui-bench.mjs --shot=flight --walk at 1536x864 and 1280x720, open the PNGs; node --test on tests that reference aim-reticle (rewrite or delete the pin with the new rule in the message) through own-tree. Replays must not move.
- **Budget:** 80 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-14-hard-lead-glyph
- **Wave:** 2
