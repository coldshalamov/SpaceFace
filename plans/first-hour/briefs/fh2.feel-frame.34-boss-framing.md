# fh2-feel-frame-34-boss-framing: A boss bigger than the screen is framed as a fight, not a wall

- **Player gets:** Against a boss the camera backs out to hold you and the part of the boss you are fighting, the hull never fills the screen, and when a phase breaks the shot gives it a beat and returns to you.
- **Feel / skill / environment:** Feel: the climax of the first hour has a director. Skill: pilots read the boss's whole shape and learn to fly its edge. Environment: a boss is a room-sized thing and the frame treats it as part of the room.
- **Design call:** The Swarm boss is the first-hour climax and no camera brief covered it. Call: (a) a hull whose radius is above 0.35 of the fit's maximum visible half-span is a large subject: the fit uses the boss hull point nearest the player and a radius of min(hullRadius, 0.30 of the visible half-span) so the camera frames the engagement arc, never the centre of a thing it cannot hold; the player central 70% law and the min-hull fraction (job 02) still apply; (b) with a lock on the boss the same rule applies; (c) a phase break calls requestLook({ kind: 'bossBreak', subject: boss, priority: 3, holdS: 0.9, returnS: 0.6 }) through job 10's queue, preempting nothing above priority 3 and never while the player is mid-throw (job 11). Parts are not lock targets today, so the frame follows the hull only.
- **Build:**
  1. In src/render/cameraFraming.js add the large-subject rule inside the one fit function (a clamp on the radius and anchor, not a second path); data row bossFraming { largeHullFraction 0.35, engagementRadiusFraction 0.30 } in src/data/cameraFraming.js.
  2. Hook the boss phase-break presentation event (the existing boss break camera cause in src/render/feel.js) to requestLook.
  3. Tests: an oversized hull keeps the player in the central 70% and never zooms past the ceiling; a phase break issues one look that returns.
  4. A still pair via node scripts/engine/world-stills.mjs with a boss at far and near, opened by eye.
- **Files:** src/render/cameraFraming.js, src/data/cameraFraming.js, src/render/feel.js, test/cx-019-camera-framing.test.mjs. **Lane:** render.
- **Deletes:** Any boss-specific zoom constant in feel.js that the request queue replaces (git grep boss in src/render/feel.js and camera.js).
- **Done means on:** Every Swarm boss and Adventure boss on the ordinary route.
- **Check:** node --test test/cx-019-camera-framing.test.mjs test/camera-director-governor.test.mjs through own-tree; still pair opened by eye. Render-only.
- **Budget:** 80 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-10-camera-request-queue, fh2-feel-frame-11-throw-release-second-point
- **Wave:** 4
