# fh2-feel-frame-10-camera-request-queue: One camera request queue for kills, bosses and docks

- **Player gets:** A boss entrance or a hero kill gets a short, readable look and the shot always returns to you, never stuck, never fighting a lock.
- **Feel / skill / environment:** Feel: directed moments, one at a time (R10, R23). Skill: a hero beat you earn gets a beat of cinema. Environment: bosses can be introduced by the room.
- **Design call:** R23: "Other systems ask it for a look through a single request queue with priorities and a return path." Call: src/render/cameraDirector.js owns requestLook({ kind, subject, priority, holdS, returnS }) with priorities: boss entrance 3, hero beat 2, dock 2, scripted 1; one active, higher preempts only if the active one is lower, the rest wait up to 1.5 s then drop. A lock or the Line outranks everything in a fight (R10: in a fight the camera only answers the player): looks queue while a lock or Line is held, except boss entrance. Hold uses the framing's fit for the subject, return uses followSettleS 0.35. Callers: the existing camera-cause table users (feel.js, camera.js _holdCameraBeat). Two more kinds join: death (priority 3: on the player's death the frame HOLDS the last composition with no pull toward the dead ship and no fit change for the 1.2 s before the Run Over card opens, then stays held) and rest (priority 3: while the hand of 3 is open or a round ends the focus eases to the ship over followSettleS 0.35 and stays, so cards never open over a lurching frame). The earned throw-release zoom is owned by job 11: do not port it here.
- **Build:**
  0. Add the death and rest kinds above to the kind table (same record shape, no extra code path).
  1. Add the queue (fixed array of 4 records, no allocation) to cameraDirector.js with a pure tick(now, state) returning the current subject and blend.
  2. Move the direct camera pokes (boss entrance, dock, perfect release, boss break) to requestLook, deleting the direct writes in camera.js.
  3. Test: preemption, drop after 1.5 s, return path, lock outranks a hero look, death holds the last frame, rest recentres.
- **Files:** src/render/cameraDirector.js, src/render/camera.js, src/render/feel.js, test/camera-director-governor.test.mjs. **Lane:** render.
- **Deletes:** Direct camera writes for kills, bosses, docks.
- **Done means on:** All named look moments on the ordinary route.
- **Check:** node --test test/camera-director-governor.test.mjs test/cx-019-camera-framing.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed.
- **Budget:** 90 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-08-delete-chase-composition, fh2-feel-frame-02-lock-two-point-fit
- **Wave:** 4
