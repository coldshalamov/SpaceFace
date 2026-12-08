# fh2-engine-render-instance-ui-adapters: Hover halos and world-object clicks work on instanced bodies

- **Player gets:** The threat halo and click-to-interact on rocks and ships work exactly as before when those bodies are instances.
- **Feel / skill / environment:** Feel: the interface does not notice the change. Skill: unchanged. Environment: unchanged.
- **Design call:**
- Screens half of `instance-appearance-channels` and `instance-picking` (lane split). `threatHalo.js` reads halo state from the appearance channel API; `worldObjectInteraction.js` reads picks from the instance picking API; neither touches a mesh object.
- **Build:**
1. Move `threatHalo.js` onto the appearance channel read.
2. Move `worldObjectInteraction.js` onto the instance pick result.
3. Bench still of a hover on a rock and on a ship (nearest `ui-bench` shot id); open it.
- **Files:** src/ui/threatHalo.js, src/ui/worldObjectInteraction.js, test/world-object-interaction.test.mjs. **Lane:** screens
- **Deletes:** Mesh-object reads in both files.
- **Done means on:** Always.
- **Check:** `node --test test/world-object-interaction.test.mjs`; the hover still opened by eye.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-instance-appearance-channels, fh2-engine-render-instance-picking
- **Wave:** 3
