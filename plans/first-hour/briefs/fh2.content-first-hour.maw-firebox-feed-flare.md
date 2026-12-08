# fh2-content-first-hour-maw-firebox-feed-flare: When you feed the Maw, its throat flares white and the jaw gapes

- **Player gets:** Throw a rock into the Iron Maw's firebox and the jaw opens, the throat blazes white-orange for a beat and the room lights up around it, so you see the kill you made.
- **Feel / skill / environment:** Feel: the room answered. Skill: the flare marks a body well thrown. Environment: the furnace is the weapon and looks like it.
- **Design call:** `ironMawFirebox.js` already drives the mandibles (24 degree yaw) and one warm throat light (`FIRE_IN_S` 0.2, `FIRE_OUT_S` 0.4). Add a feed pulse: when `state.swarm.mawFedAt` (stamped by `maw-climax`) advances, the throat emissive goes from 3.0 to 6.0 and the throat light intensity from 8 to 14 for 0.4 s, and the jaw holds open 0.5 s longer than its normal cycle. No new mesh, no card, no screen flash (the existing "light on the body, never a screen flash" rule).
- **Build:**
  1. Read `mawFedAt` in the firebox driver; add the pulse envelope with the constants above.
  2. Test the envelope as a pure function of `simTime - mawFedAt`.
  3. Still the open-jaw frame with `scripts/engine/world-stills.mjs` and open the PNG.
- **Files:** `src/render/ironMawFirebox.js`, `test/iron-maw-feed-flare.test.mjs`. **Lane:** render
- **Deletes:** none.
- **Done means on:** Swarm round 5 on the ordinary route.
- **Check:** `node --test test/iron-maw-feed-flare.test.mjs`; `node scripts/engine/world-stills.mjs` (Maw frame), open the PNG.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-maw-climax
- **Wave:** 4
