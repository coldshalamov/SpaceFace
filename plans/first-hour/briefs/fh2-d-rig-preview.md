# fh2-d-rig-preview: Try before you fit: focus a part and the ship wears it, with the stat change shown

- **Player gets:** Highlight a part on the shelf and your ship shows it mounted, with the change in damage, mass and handling beside it; leave and it goes back.
- **Design call:** The preview is a throwaway override on the ship render pose, never a state write: nothing changes until Fit. Stat deltas come from the same compile the fight uses. In Swarm the preview shows only what the run holds. powerPreview.js is the model for the override and is folded in if it duplicates.
- **Build:**
  1. rigPreview.js: apply and clear the override on focus change.
  2. Hook it to the shelf focus; stat delta strip from the live compile.
  3. Test: focus changes the render pose; leaving restores it; state is untouched.
- **Files:** src/render/rigPreview.js, src/ui/screens/rig.js, src/render/powerPreview.js, test/rig-preview.test.mjs. **Lane:** render.
- **Deletes:** Any duplicate of the override in powerPreview.js.
- **Done-when:** Preview works in the Rig for both doors. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/rig-preview.test.mjs; node scripts/ui-bench.mjs --shot=rig-adventure and open the PNG.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 80 minutes.
- **Depends on:** fh2-d-rig-screen
