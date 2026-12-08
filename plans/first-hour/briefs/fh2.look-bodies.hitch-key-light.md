# fh2-look-bodies-hitch-key-light: The Hitch carries a real warm key light that lands on rocks and deck

- **Player gets:** Rocks, plates and the deck flare warm as you fly past them.
- **Feel / skill / environment:** Feel: lit like a real place. Skill: see what is ahead of you in the dark. Environment: the ship is a light source that falls on the things you throw.
- **Design call:**
  - One pooled LOGICAL light, never a mounted GPU light: `createSceneLight(scene, 'player:key', 'point', { color: 0xffd9a0, range: 120, priority: 2 })` from src/render/nocturne/bridge.js, the same call and pool as `engine:cooldown` in flightOverheadPresentation.js (priority 1, range 26). The pool is src/render/dynamicLightPool.js (DYNAMIC_LIGHT_POOL_SIZE = NOCTURNE_GPU_POINTS); logical lights compete by priority and a moving light does not invalidate the baked light grid, so cost is one more registry entry.
  - Intensity 1.2 in the pool's units (the engine:cooldown light peaks around 1.0), following the player pose each frame, dropped to 0.6 under reducedFlash.
  - Foundry: the hall's baked light grid supplies the furnace and lamp pools; this light adds on the dynamic term beside it. The explosion event lights (`vfx:i`, vfx.js ~15728) already light Foundry stored-light materials through the same pool, so this light reaches the deck by the same path; step 2 proves it with a before and after still.
  - Judged on the stills, not a unit test alone.
- **Build:**
1. Add the light in flightOverheadPresentation.js next to engine:cooldown; sync position and intensity with the player pose in `sync`.
2. world-stills before and after for foundry-r1-t900 and adv-helios-traffic-t800; open both pairs; the rock and deck nearest the Hitch must read warmer after.
3. Test test/player-key-light.test.mjs: the light registers once, tracks the player, follows reducedFlash.
- **Files:** src/render/flightOverheadPresentation.js, test/player-key-light.test.mjs. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Always on, every mode.
- **Check:** node --test test/player-key-light.test.mjs; world-stills foundry-r1-t900 and adv-helios-traffic-t800 before and after, opened.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-foundry-light-bake-ship
- **Wave:** 1
